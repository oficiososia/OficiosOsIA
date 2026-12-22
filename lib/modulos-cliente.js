// Redes sociales (RRSS) y Facturas de un cliente, gestionadas desde OficiosOsIA (de momento las tiene
// Cristalería BV). Todo va por la API de gestión de Supabase con el token sbp_ del .env del portátil:
// se lee la base del cliente con SQL de solo lectura, se miran sus secretos (solo los nombres) y sus
// funciones, y se lanzan las tareas del servidor (publicar lo programado, copiar métricas, rescatar
// lecturas paradas…). Ningún token de Meta ni ningún valor de un secreto vuelve al navegador.
import { ErrorPeticion } from './http.js';
import { abrirServicio } from './superadmin.js';

// Secretos de las Edge Functions de cada módulo. «obligatorio» = sin él el módulo no funciona.
export const SECRETOS = {
  rrss: [
    { nombre: 'META_APP_ID', obligatorio: true, para: 'Conectar con Facebook e Instagram', como: 'developers.facebook.com → Mis apps → la app de la cristalería → Configuración de la app → Básica → «Identificador de la app».' },
    { nombre: 'META_APP_SECRET', obligatorio: true, para: 'Conectar con Facebook e Instagram', como: 'En la misma pantalla (Básica) → «Clave secreta de la app» → Mostrar (te pide tu contraseña de Facebook).' },
    { nombre: 'META_LOGIN_CONFIG_ID', para: 'Solo si la app usa «Inicio de sesión con Facebook para empresas»', como: 'En la app → Inicio de sesión con Facebook para empresas → Configuraciones → el número «ID» de la configuración.' },
    { nombre: 'RRSS_CLAVE_TOKENS', para: 'Cifrar los tokens de Meta con una clave propia (recomendado)', como: 'Una frase larga inventada (40 letras o más). En el Terminal del Mac: openssl rand -base64 48. Si la cambias, hay que volver a conectar Facebook.' },
    { nombre: 'IG_ACCESS_TOKEN', para: 'Alternativa: token de usuario del sistema (no caduca)' },
    { nombre: 'IG_USER_ID', para: 'Alternativa: va con IG_ACCESS_TOKEN' },
    { nombre: 'FB_PAGE_ID', para: 'Alternativa: va con IG_ACCESS_TOKEN para publicar en Facebook' },
    { nombre: 'META_API_VERSION', para: 'Opcional: versión de la Graph API (si no, v26.0)' },
    { nombre: 'RRSS_DIAS_FICHEROS', para: 'Opcional: días que se guardan las fotos ya publicadas (si no, 30)' },
    { nombre: 'OPENAI_API_KEY', obligatorio: true, para: 'Ayuda de la IA (textos, ideas y campañas)', como: 'platform.openai.com → API keys → Create new secret key (empieza por sk-). Es la misma para RRSS y Facturas.' },
  ],
  facturas: [
    { nombre: 'OPENAI_API_KEY', obligatorio: true, para: 'Leer las facturas con IA', como: 'platform.openai.com → API keys → Create new secret key (empieza por sk-). Es la misma para RRSS y Facturas.' },
  ],
  comun: [
    { nombre: 'OCR_TRABAJOS_SECRET', obligatorio: true, para: 'Que las tareas programadas puedan llamar a las funciones', automatico: true },
  ],
};
// Los que se pueden subir desde el .env (OCR_TRABAJOS_SECRET no: lo pone «Arreglar tareas» a la vez que el Vault).
const SUBIBLES = new Set([...SECRETOS.rrss, ...SECRETOS.facturas].map((s) => s.nombre));

export const FUNCIONES = {
  rrss: ['rrss-conexion', 'rrss-oauth', 'rrss-publicar', 'rrss-programador', 'rrss-metricas', 'rrss-ia'],
  facturas: ['procesar-factura', 'ocr-trabajo', 'clasificar-productos'],
};
export const TAREAS = {
  rrss: ['rrss-programador', 'rrss-metricas', 'rrss-mantenimiento'],
  facturas: ['reanudar-trabajos-ocr', 'clasificar-productos', 'limpiar-pendientes-ocr'],
};

// ── SQL (solo lectura) ──

const SQL_PRESENCIA = `select
  to_regclass('public.rrss_piezas') is not null and to_regclass('public.rrss_meta_cuenta') is not null as rrss,
  to_regclass('public.facturas') is not null and to_regclass('public.ocr_trabajos') is not null as facturas,
  to_regclass('cron.job') is not null and to_regclass('cron.job_run_details') is not null as cron,
  to_regclass('vault.decrypted_secrets') is not null as vault`;

const SQL_RRSS = `select json_build_object(
  'cuenta', (select json_build_object('estado', c.estado, 'origen', c.origen, 'igUsuario', c.ig_usuario, 'igNombre', c.ig_nombre,
      'fbPagina', c.fb_pagina_nombre, 'permisos', c.permisos, 'tokenCaduca', c.token_caduca_en,
      'accesoDatosCaduca', c.acceso_datos_caduca_en, 'conectadoEn', c.conectado_en, 'comprobadoEn', c.comprobado_en, 'error', c.error)
    from public.rrss_meta_cuenta c where c.id = 1),
  'piezas', (select coalesce(json_object_agg(x.estado, x.n), '{}'::json)
    from (select estado, count(*) as n from public.rrss_piezas group by estado) x),
  'publicadas30', (select count(*) from public.rrss_piezas where publicada_at >= now() - interval '30 days'),
  'ultimaPublicada', (select max(publicada_at) from public.rrss_piezas),
  'proximas', (select coalesce(json_agg(x order by x.para), '[]'::json) from (
    select g.id, g.red, g.programada_para as para, p.formato, coalesce(nullif(p.titulo, ''), left(p.caption, 80)) as titulo
      from public.rrss_programaciones g join public.rrss_piezas p on p.id = g.pieza_id
     where g.estado = 'programada' order by g.programada_para limit 10) x),
  'errores', (select coalesce(json_agg(x order by x.cuando desc), '[]'::json) from (
    select p.id, p.red, p.formato, coalesce(nullif(p.titulo, ''), left(p.caption, 80)) as titulo,
           coalesce(p.error, g.ultimo_error) as error, p.como_arreglarlo as arreglo, greatest(p.updated_at, g.updated_at) as cuando
      from public.rrss_piezas p
      left join lateral (select ultimo_error, updated_at from public.rrss_programaciones
                          where pieza_id = p.id and estado = 'error' order by updated_at desc limit 1) g on true
     where p.estado = 'error' order by p.updated_at desc limit 10) x),
  'seguidores', (select json_build_object('fecha', m.fecha, 'seguidores', m.seguidores)
    from public.rrss_metricas_cuenta m where m.red = 'instagram' order by m.fecha desc limit 1),
  'iaHoy', (select count(*) from public.rrss_ia_peticiones
    where created_at >= (date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid'))
) as datos`;

const SQL_FACTURAS = `select json_build_object(
  'facturas', (select json_build_object('total', count(*),
      'mes', count(*) filter (where coalesce(procesado_en, created_at) >= date_trunc('month', now())),
      'sinRevisar', count(*) filter (where not coalesce(verificada, false)),
      'conAvisos', count(*) filter (where not coalesce(verificada, false) and alertas_validacion is not null
                                      and jsonb_typeof(alertas_validacion) = 'array' and jsonb_array_length(alertas_validacion) > 0),
      'ultima', max(coalesce(procesado_en, created_at)))
    from public.facturas),
  'proveedores', (select count(*) from public.proveedores),
  'trabajos30', (select coalesce(json_object_agg(x.estado, x.n), '{}'::json)
    from (select estado, count(*) as n from public.ocr_trabajos where created_at >= now() - interval '30 days' group by estado) x),
  'coste30', (select coalesce(sum(coste_usd), 0) from public.ocr_trabajos where created_at >= now() - interval '30 days'),
  'enMarcha', (select count(*) from public.ocr_trabajos where estado in ('pendiente', 'pagina1', 'paginas', 'consolidando')),
  'parados', (select count(*) from public.ocr_trabajos where estado in ('pendiente', 'pagina1', 'paginas', 'consolidando')
                                                        and (limite_at < now() or updated_at < now() - interval '5 minutes')),
  'duplicados', (select count(*) from public.ocr_trabajos where estado = 'duplicado'),
  'sinClasificar', (select count(*) from public.productos_factura where producto_id is null),
  'fallidos', (select coalesce(json_agg(x order by x.creado desc), '[]'::json) from (
    select id, nombre_original as nombre, left(coalesce(error, ''), 300) as error, created_at as creado, num_paginas as paginas
      from public.ocr_trabajos where estado = 'fallido' and created_at >= now() - interval '30 days'
     order by created_at desc limit 10) x)
) as datos`;

const lista = (nombres) => nombres.map((n) => `'${n}'`).join(', ');
const SQL_TAREAS = `select coalesce(json_agg(x order by x.nombre), '[]'::json) as datos from (
  select j.jobname as nombre, j.schedule as cuando, j.active as activa,
         r.status as ultimo_estado, r.start_time as ultima_vez, left(coalesce(r.return_message, ''), 200) as mensaje
    from cron.job j
    left join lateral (select status, start_time, return_message from cron.job_run_details d
                        where d.jobid = j.jobid order by d.start_time desc limit 1) r on true
   where j.jobname in (${lista([...TAREAS.rrss, ...TAREAS.facturas])})) x`;

// Solo los nombres de lo que hay en el Vault (nunca el valor).
const SQL_VAULT = `select coalesce(json_agg(name), '[]'::json) as datos from vault.secrets
  where name in ('project_url', 'ocr_trabajos_secret')`;

// ── Lectura ──

async function sql(s, consulta) {
  const filas = await s.llamar('/database/query', { method: 'POST', body: { query: consulta } });
  return Array.isArray(filas) ? filas : [];
}
const datosDe = async (s, consulta) => {
  const [fila] = await sql(s, consulta);
  const d = fila?.datos;
  return typeof d === 'string' ? JSON.parse(d) : d ?? null;
};

// Una parte que falla no tumba las demás: sale con su error.
async function parte(fn) {
  try {
    return await fn();
  } catch (error) {
    return { error: error.message };
  }
}

function estadoSecretos(nombres, modulos) {
  const hay = new Set(nombres);
  const ver = (defs) => defs.map((d) => ({ ...d, esta: hay.has(d.nombre) }));
  return {
    rrss: modulos.rrss ? ver(SECRETOS.rrss) : [],
    facturas: modulos.facturas ? ver(SECRETOS.facturas) : [],
    comun: ver(SECRETOS.comun),
  };
}

function estadoFunciones(funciones, modulos) {
  const porSlug = new Map((Array.isArray(funciones) ? funciones : []).map((f) => [f.slug, f]));
  const ver = (slugs) => slugs.map((slug) => {
    const f = porSlug.get(slug);
    return f ? { slug, esta: true, estado: f.status, version: f.version, actualizada: f.updated_at ? new Date(f.updated_at).toISOString() : null } : { slug, esta: false };
  });
  return { rrss: modulos.rrss ? ver(FUNCIONES.rrss) : [], facturas: modulos.facturas ? ver(FUNCIONES.facturas) : [] };
}

export async function estadoModulos(credenciales) {
  const s = abrirServicio(credenciales, 'supabase');
  const [presencia] = await sql(s, SQL_PRESENCIA);
  const modulos = { rrss: Boolean(presencia?.rrss), facturas: Boolean(presencia?.facturas) };
  if (!modulos.rrss && !modulos.facturas) return { modulos, sinModulos: true };
  const [rrss, facturas, tareas, vault, secretos, funciones] = await Promise.all([
    modulos.rrss ? parte(() => datosDe(s, SQL_RRSS)) : null,
    modulos.facturas ? parte(() => datosDe(s, SQL_FACTURAS)) : null,
    presencia.cron ? parte(() => datosDe(s, SQL_TAREAS)) : { error: 'Su base no tiene pg_cron: las tareas programadas no se pueden instalar.' },
    presencia.vault ? parte(() => datosDe(s, SQL_VAULT)) : { error: 'Su base no tiene el Vault.' },
    parte(() => s.llamar('/secrets')),
    parte(() => s.llamar('/functions')),
  ]);
  const nombresSecretos = Array.isArray(secretos) ? secretos.map((x) => x.name) : [];
  return {
    modulos,
    rrss,
    facturas,
    tareas: Array.isArray(tareas) ? tareas.map((t) => ({ ...t, modulo: TAREAS.rrss.includes(t.nombre) ? 'rrss' : 'facturas' })) : tareas,
    faltanTareas: Array.isArray(tareas)
      ? [...(modulos.rrss ? TAREAS.rrss : []), ...(modulos.facturas ? TAREAS.facturas : [])].filter((n) => !tareas.some((t) => t.nombre === n))
      : [],
    vault: Array.isArray(vault) ? { projectUrl: vault.includes('project_url'), secreto: vault.includes('ocr_trabajos_secret') } : vault,
    secretos: Array.isArray(secretos) ? estadoSecretos(nombresSecretos, modulos) : secretos,
    funciones: Array.isArray(funciones) ? estadoFunciones(funciones, modulos) : funciones,
  };
}

// ── Acciones ──

// Lanzar ahora lo que hacen las tareas programadas. Todas son funciones del propio panel del cliente
// (security definer) que solo llaman a sus Edge Functions con el secreto del Vault.
export const LANZAR = {
  programar: { modulo: 'rrss', sql: "select public.rrss_disparar('programar') as resultado", hecho: 'Publicando lo que tocaba (el programador va a su ritmo).' },
  metricas: { modulo: 'rrss', sql: "select public.rrss_disparar('metricas') as resultado", hecho: 'Copiando las métricas de Instagram y Facebook.' },
  mantenimiento: { modulo: 'rrss', sql: "select public.rrss_disparar('mantenimiento') as resultado", hecho: 'Mantenimiento lanzado (limpieza del cubo y aviso de caducidad).' },
  rescatar: { modulo: 'facturas', sql: 'select public.reanudar_trabajos_ocr()::text as resultado', hecho: 'Rescatadas las lecturas paradas.' },
  clasificar: { modulo: 'facturas', sql: 'select public.productos_despachar_clasificacion()::text as resultado', hecho: 'Clasificando los productos que faltaban.' },
};

export async function lanzar(credenciales, { tarea } = {}) {
  const t = Object.hasOwn(LANZAR, tarea) ? LANZAR[tarea] : null;
  if (!t) throw new ErrorPeticion('Esa tarea no existe.');
  const s = abrirServicio(credenciales, 'supabase');
  const [fila] = await sql(s, t.sql);
  const resultado = String(fila?.resultado ?? '');
  if (resultado === 'sin_vault') {
    throw new ErrorPeticion('No ha hecho nada: a su Vault le falta project_url u ocr_trabajos_secret. Pulsa «Arreglar tareas programadas».', 409);
  }
  return { tarea, resultado, mensaje: t.hecho };
}

// Sube a sus secretos de Supabase los valores que están en el .env (solo los de RRSS y Facturas).
export async function subirSecretos(credenciales, { valores } = {}) {
  if (!valores || typeof valores !== 'object' || Array.isArray(valores)) throw new ErrorPeticion('No hay secretos que subir.');
  const cuerpo = [];
  for (const [nombre, valor] of Object.entries(valores)) {
    if (!SUBIBLES.has(nombre)) throw new ErrorPeticion(`${nombre} no es un secreto de RRSS o Facturas.`);
    const v = String(valor ?? '').trim();
    if (!v || v.length > 20_000) throw new ErrorPeticion(`${nombre} está vacío en tu .env.`);
    cuerpo.push({ name: nombre, value: v });
  }
  if (!cuerpo.length) throw new ErrorPeticion('No hay secretos que subir.');
  const s = abrirServicio(credenciales, 'supabase');
  await s.llamar('/secrets', { method: 'POST', body: cuerpo });
  return { subidos: cuerpo.map((c) => c.name) };
}

// Deja listas las tareas programadas: project_url en el Vault y el mismo secreto en el Vault
// (ocr_trabajos_secret) y en las funciones (OCR_TRABAJOS_SECRET). Si el secreto falta en un sitio,
// se crea uno nuevo y se pone en los dos para que coincidan.
export async function arreglarTareas(credenciales, { cambiarSecreto = false } = {}) {
  const s = abrirServicio(credenciales, 'supabase');
  const [presencia] = await sql(s, SQL_PRESENCIA);
  if (!presencia?.vault) throw new ErrorPeticion('Su base no tiene el Vault (extensión supabase_vault): actívalo en Database → Extensions.', 409);
  const [vault, secretos] = await Promise.all([datosDe(s, SQL_VAULT), s.llamar('/secrets')]);
  const hecho = [];
  if (!vault.includes('project_url')) {
    const url = credenciales.SUPABASE_URL.trim().replace(/\/+$/, '').toLowerCase();
    // La URL ya está validada por abrirServicio (https://<ref>.supabase.co): no lleva comillas.
    await sql(s, `select vault.create_secret('${url}', 'project_url')`);
    hecho.push('project_url en el Vault');
  }
  const enFunciones = Array.isArray(secretos) && secretos.some((x) => x.name === 'OCR_TRABAJOS_SECRET');
  const enVault = vault.includes('ocr_trabajos_secret');
  if (cambiarSecreto || !enFunciones || !enVault) {
    const nuevo = Buffer.from(crypto.getRandomValues(new Uint8Array(36))).toString('base64url');
    await sql(s, enVault
      ? `select vault.update_secret((select id from vault.secrets where name = 'ocr_trabajos_secret' limit 1), '${nuevo}')`
      : `select vault.create_secret('${nuevo}', 'ocr_trabajos_secret')`);
    await s.llamar('/secrets', { method: 'POST', body: [{ name: 'OCR_TRABAJOS_SECRET', value: nuevo }] });
    hecho.push('el secreto de las tareas, igual en el Vault y en las funciones');
  }
  return { hecho, mensaje: hecho.length ? `Hecho: ${hecho.join(' y ')}.` : 'Ya estaba todo bien: no he cambiado nada.' };
}
