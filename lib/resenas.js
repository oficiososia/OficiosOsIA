// Clientes › Reseñas: las reseñas de Google de un cliente (hoy Casa Tomás) y su contestador, desde el
// panel. Lo que es leer o guardar un dato va directo a su base de datos con su clave secreta; lo que
// necesita la IA o Google (proponer, publicar, sincronizar, conectar la cuenta) lo hace su Edge
// Function `resenas-contestador`, que es la única que tiene la clave de OpenAI y el token de Google.
import { ErrorCliente, esId } from './clientes.js';
import { ErrorPeticion } from './http.js';
import { eq } from './supabase.js';

export const MAX_RESPUESTA = 4096;
const MAX_INDICACION = 500;
const COLUMNAS = 'id,nombre_cliente,valoracion,comentario,fecha,fuente,estado,respuesta,fecha_respuesta,respuesta_propuesta,respuesta_estado,respuesta_origen,respuesta_modelo,respuesta_automatica,respuesta_error,gbp_review_name,google_maps_uri';
const COLUMNAS_AJUSTES = 'proponer_automatico,autorespuesta_activa,autorespuesta_estrellas,autorespuesta_sin_texto,firma,indicaciones,gbp_ubicacion,gbp_ubicacion_nombre,gbp_email,gbp_ultima_sincronizacion,gbp_ultimo_error,ultimo_ciclo,ultimo_ciclo_resumen';

// Mismo orden de estados que su admin: pendiente → propuesta → aprobada → publicada (o error).
export function estadoDe(r) {
  if (r.respuesta && String(r.respuesta).trim()) return 'publicada';
  return r.respuesta_estado || 'pendiente';
}

const sinTabla = (error) => error instanceof ErrorCliente && (error.estado === 404 || /does not exist|Could not find the table|column .* does not exist/i.test(error.message));
async function opcional(promesa, defecto) {
  try {
    return await promesa;
  } catch (error) {
    if (sinTabla(error)) return defecto;
    throw error;
  }
}

// Lo que dice su Edge Function cuando falla, en cristiano.
export function textoFuncion(error) {
  if (!(error instanceof ErrorCliente)) return null;
  if (error.estado === 404) return 'Su Supabase aún no tiene desplegada la función de reseñas (resenas-contestador).';
  if (error.estado === 401 || error.estado === 403) return 'Su función de reseñas todavía no acepta al panel: falta desplegar la versión nueva de resenas-contestador en su Supabase.';
  const codigos = {
    sin_clave_ia: 'Falta la clave de OpenAI en su Supabase (secreto OPENAI_API_KEY).',
    ia_vacia: 'La IA ha devuelto una respuesta vacía. Prueba otra vez.',
    google_sin_configurar: 'Google Business Profile no está configurado en su Supabase (faltan GOOGLE_BUSINESS_CLIENT_ID y GOOGLE_BUSINESS_CLIENT_SECRET).',
    google_sin_conectar: 'Conecta antes la cuenta de Google del negocio.',
    volver_no_valido: 'Su función de reseñas no deja volver a este panel: falta desplegar la versión nueva de resenas-contestador.',
    ubicacion_no_valida: 'Esa ficha no está en la cuenta de Google conectada.',
    no_existe: 'Esa reseña ya no existe.',
    texto_vacio: 'La respuesta está vacía.',
    texto_largo: 'Google admite respuestas de hasta 4.096 caracteres.',
    id_no_valido: 'Falta la reseña.',
    error_interno: 'Su función de reseñas ha fallado. Prueba otra vez en un momento.',
  };
  return codigos[error.message] || `Su función de reseñas respondió: ${error.message}`;
}

async function llamar(db, cuerpo) {
  try {
    return await db.funcion('resenas-contestador', cuerpo);
  } catch (error) {
    const texto = textoFuncion(error);
    if (texto) throw new ErrorPeticion(texto, error.estado === 404 || error.estado === 401 || error.estado === 403 ? 409 : 502);
    throw error;
  }
}

// ── Leer ──

export async function resenas(db) {
  const [lista, config, ajustes] = await Promise.all([
    opcional(db.rest(`resenas?select=${COLUMNAS}&order=fecha.desc&limit=500`), null),
    opcional(db.rest('config_google_places?select=id,place_id,place_name,rating_promedio,total_resenas,ultima_sincronizacion&limit=1'), []),
    opcional(db.rest(`resenas_ajustes?select=${COLUMNAS_AJUSTES}&id=eq.true`), []),
  ]);
  if (lista === null) return null;
  let estado = null;
  let avisoFuncion = null;
  try {
    estado = await llamar(db, { accion: 'estado' });
  } catch (error) {
    if (!(error instanceof ErrorPeticion)) throw error;
    avisoFuncion = error.message;
  }
  return {
    resenas: lista.map((r) => ({ ...r, estadoRespuesta: estadoDe(r) })),
    config: config[0] || null,
    ajustes: ajustes[0] || null,
    contestador: estado ? { ia: Boolean(estado.ia), google: estado.google || null } : null,
    avisoFuncion,
  };
}

// ── Validación de lo que manda el navegador ──

const idResena = (v) => {
  if (!esId(v)) throw new ErrorPeticion('Falta la reseña.');
  return v;
};
function textoRespuesta(v) {
  const t = String(v ?? '').trim();
  if (!t) throw new ErrorPeticion('La respuesta está vacía.');
  if (t.length > MAX_RESPUESTA) throw new ErrorPeticion('Google admite respuestas de hasta 4.096 caracteres.');
  return t;
}
// La vuelta de Google solo puede ser este panel (su función también lo comprueba). El panel publicado
// está en oficiosos-ia.vercel.app; oficios-os-ia.vercel.app se deja por si alguna vez se sirve también ahí.
export const volverPermitido = (v) => typeof v === 'string' && /^https:\/\/oficios(?:os-ia|-os-ia)(?:-[a-z0-9-]+)?\.vercel\.app$/.test(v);

// ── Acciones (POST /api/clientes {accion: 'resenas…', credenciales, …}) ──

export const ACCIONES_RESENAS = {
  resenas: async (db) => {
    const datos = await resenas(db);
    return { vista: 'resenas', datos, sinModulo: datos === null };
  },

  resenaProponer: async (db, c) => {
    const indicacion = String(c.indicacion ?? '').trim();
    if (indicacion.length > MAX_INDICACION) throw new ErrorPeticion(`La indicación admite hasta ${MAX_INDICACION} caracteres.`);
    return llamar(db, { accion: 'proponer', id: idResena(c.resenaId), ...(indicacion ? { indicacion } : {}) });
  },
  resenaGuardar: async (db, c) => llamar(db, { accion: 'guardar', id: idResena(c.resenaId), texto: textoRespuesta(c.texto) }),
  resenaAprobar: async (db, c) => llamar(db, { accion: 'aprobar', id: idResena(c.resenaId), texto: textoRespuesta(c.texto), publicar: c.publicar !== false }),
  resenaRespondida: async (db, c) => llamar(db, { accion: 'marcar_respondida', id: idResena(c.resenaId), texto: textoRespuesta(c.texto) }),
  resenaDescartar: async (db, c) => llamar(db, { accion: 'descartar', id: idResena(c.resenaId) }),
  resenasSincronizar: async (db) => llamar(db, { accion: 'ciclo' }),

  // Ocultar o mostrar en su web: es la columna `estado`, que es lo que lee la web pública.
  resenaWeb: async (db, c) => {
    const estado = c.mostrar ? 'publicada' : 'oculta';
    const [fila] = await db.rest(`resenas?id=${eq(idResena(c.resenaId))}&select=id,estado`, { method: 'PATCH', body: { estado }, prefer: 'return=representation' });
    if (!fila) throw new ErrorPeticion('Esa reseña ya no existe.', 404);
    return { resena: fila };
  },

  resenasAjustes: async (db, c) => {
    const a = c.ajustes || {};
    const estrellas = [...new Set((Array.isArray(a.autorespuesta_estrellas) ? a.autorespuesta_estrellas : []).map(Number))]
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 5).sort();
    const firma = String(a.firma ?? '').trim();
    const indicaciones = String(a.indicaciones ?? '').trim();
    if (firma.length > 120) throw new ErrorPeticion('La firma admite hasta 120 caracteres.');
    if (indicaciones.length > 1500) throw new ErrorPeticion('Las indicaciones admiten hasta 1.500 caracteres.');
    if (a.autorespuesta_activa && !estrellas.length) throw new ErrorPeticion('Para responder solas, marca al menos unas estrellas.');
    const cambios = {
      proponer_automatico: Boolean(a.proponer_automatico),
      autorespuesta_activa: Boolean(a.autorespuesta_activa),
      autorespuesta_estrellas: estrellas,
      autorespuesta_sin_texto: Boolean(a.autorespuesta_sin_texto),
      firma: firma || 'El equipo de Casa Tomás',
      indicaciones,
    };
    const [fila] = await db.rest(`resenas_ajustes?id=eq.true&select=${COLUMNAS_AJUSTES}`, { method: 'PATCH', body: cambios, prefer: 'return=representation' });
    if (!fila) throw new ErrorPeticion('Este cliente aún no tiene los ajustes del contestador (falta su migración de reseñas).', 409);
    return { ajustes: fila };
  },

  resenasPlaceId: async (db, c) => {
    const placeId = String(c.placeId ?? '').trim();
    if (!/^[A-Za-z0-9_-]{10,300}$/.test(placeId)) throw new ErrorPeticion('El Place ID de Google Maps empieza por ChIJ y solo lleva letras, números, - y _.');
    const filas = await db.rest('config_google_places?select=id&limit=1');
    if (!filas?.[0]) throw new ErrorPeticion('Este cliente no tiene configuración de Google Places.', 409);
    const [fila] = await db.rest(`config_google_places?id=${eq(filas[0].id)}&select=place_id`, { method: 'PATCH', body: { place_id: placeId, updated_at: new Date().toISOString() }, prefer: 'return=representation' });
    return { config: fila };
  },

  resenasGoogleConectar: async (db, c) => {
    if (!volverPermitido(c.volver)) throw new ErrorPeticion('Solo se puede conectar Google desde el panel publicado (oficiosos-ia.vercel.app).');
    return llamar(db, { accion: 'google_conectar', volver: c.volver });
  },
  resenasGoogleFichas: async (db) => llamar(db, { accion: 'google_ubicaciones' }),
  resenasGoogleFicha: async (db, c) => {
    const ubicacion = String(c.ubicacion ?? '');
    if (!/^accounts\/[\w-]{1,100}\/locations\/[\w-]{1,100}$/.test(ubicacion)) throw new ErrorPeticion('Elige una ficha de la lista.');
    return llamar(db, { accion: 'google_elegir_ubicacion', ubicacion });
  },
  resenasGoogleDesconectar: async (db) => llamar(db, { accion: 'google_desconectar' }),
};
