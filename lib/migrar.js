// Copia de una sola vez de Notion a la base de datos del panel. Se hace por pasos (cada uno cabe
// en una llamada a /api/migrar) y se puede repetir: todo se guarda con el id de Notion, así que
// la segunda vez actualiza en lugar de duplicar. Los ids de los proyectos se conservan también
// para que los tokens cifrados de las conexiones (ligados al id del proyecto) sigan sirviendo.
import {
  BECARIOS_DS, CHAT_DS, CONEXIONES_DS, PETICIONES_DS, PROYECTOS_DS, TAREAS_DS,
  aBecario, aConexion, aMensaje, aPeticion, aProyecto, becariosDe, consultar, notion, texto,
} from './notion.js';
import { ESTADOS, FASES, PRIORIDADES, TIPOS, AREAS, uuid } from './datos.js';
import { eq, rest } from './supabase.js';

export const ENTREGAS_DS = process.env.NOTION_ENTREGAS_DS || '369023a7-d413-411d-adbf-5d5a91d5267c';
export const PASOS = ['proyectos', 'becarios', 'peticiones', 'tareas', 'entregas', 'chat', 'conexiones', 'cuerpos'];
const LOTE_CUERPOS = 12;
const TODAS = 100; // páginas de 100 filas: hasta 10.000 por base

const opcion = (valor, lista) => (lista.includes(valor) ? valor : null);
const largo = (propiedad) => (propiedad?.rich_text || propiedad?.title || []).map((t) => t.plain_text).join('');
const relacion = (propiedad) => (propiedad?.relation || []).map((r) => uuid(r.id)).filter(Boolean);
const upsert = (tabla, filas, conflicto = 'id') => (filas.length
  ? rest(`${tabla}?on_conflict=${conflicto}`, { method: 'POST', body: filas, prefer: 'resolution=merge-duplicates,return=minimal' })
  : null);

async function markdown(id) {
  try {
    const { markdown: md } = await notion(`/pages/${id}/markdown`);
    return String(md || '').trim();
  } catch {
    return '';
  }
}

// De una tarea de Notion a una fila de `tareas` (sin cuerpo: va en el paso «cuerpos»).
export function filaTarea(pagina, conocidas, peticionDe = new Map()) {
  const p = pagina.properties || {};
  const padre = relacion(p['Tarea padre'])[0] || null;
  const estado = p.Estado?.status?.name;
  return {
    id: uuid(pagina.id),
    titulo: (texto(p['Título de la tarea']) || 'Sin título').slice(0, 300),
    proyecto: texto(p['Proyecto relacionado']),
    estado: opcion(estado, ESTADOS) || 'Inbox',
    fase: opcion(p.Fase?.select?.name, FASES),
    becarios: becariosDe(p.Becario),
    prioridad: opcion(p.Prioridad?.select?.name, PRIORIDADES),
    tipo: opcion(p['Tipo de tarea']?.select?.name, TIPOS),
    area: opcion(p['Área']?.select?.name, AREAS),
    encargado: p.Encargado?.select?.name || null,
    estimacion: p['Estimación (horas)']?.number ?? null,
    horas: p['Total (horas) ']?.number ?? p['Total (horas)']?.number ?? null,
    fecha_limite: p['Fecha límite']?.date?.start?.slice(0, 10) || null,
    bloqueo: largo(p.Bloqueo),
    pr: p.PR?.url || null,
    version: texto(p['Versión']) || null,
    notas: largo(p.Notas),
    idea: largo(p['Idea relacionada']),
    padre_id: padre && conocidas.has(padre) && padre !== uuid(pagina.id) ? padre : null,
    peticion_id: peticionDe.get(uuid(pagina.id)) || null,
    creada_por: 'Notion',
    creada_en: pagina.created_time,
    editada_en: pagina.last_edited_time || pagina.created_time,
  };
}

const PASO = {
  async proyectos() {
    const paginas = await consultar(PROYECTOS_DS, {}, TODAS);
    const filas = paginas.map(aProyecto).filter((p) => p.nombre).map((p) => ({
      id: uuid(p.id), nombre: p.nombre.slice(0, 120), clave: p.clave, equipo: p.equipo, repo: p.repo, orden: p.orden, logo: p.logo, color: p.color,
    }));
    await upsert('proyectos', filas);
    return filas.length;
  },

  async becarios() {
    const filas = (await consultar(BECARIOS_DS, {}, TODAS)).map(aBecario).filter((b) => b.id && /^[a-z][a-z0-9-]{1,40}$/.test(b.id)).map((b) => ({
      id: b.id, nombre: b.nombre, papel: b.papel, pausado: b.pausado, instrucciones: b.instrucciones, modelo: b.modelo, esfuerzo: b.esfuerzo,
      peinado: b.avatar.peinado, accesorios: b.avatar.accesorios, piel: b.avatar.piel || null, pelo: b.avatar.pelo || null, ropa: b.avatar.ropa || null, detalle: b.avatar.detalle || null,
    }));
    // Si hay dos fichas con el mismo id, gana la última.
    const unicas = [...new Map(filas.map((f) => [f.id, f])).values()];
    await upsert('becarios', unicas);
    return unicas.length;
  },

  async tareas() {
    // De la más antigua a la más nueva: así los números OSI-n siguen el orden en que se crearon.
    const paginas = await consultar(TAREAS_DS, { sorts: [{ timestamp: 'created_time', direction: 'ascending' }] }, TODAS);
    const conocidas = new Set(paginas.map((p) => uuid(p.id)));
    // De qué petición sale cada tarea (la relación «Tareas» de Peticiones, ya copiadas).
    const copiadas = new Set((await rest('peticiones?select=id')).map((p) => p.id));
    const peticionDe = new Map();
    for (const pet of await consultar(PETICIONES_DS, {}, TODAS)) {
      if (copiadas.has(uuid(pet.id))) for (const t of relacion(pet.properties?.Tareas)) peticionDe.set(t, uuid(pet.id));
    }
    const filas = paginas.map((p) => filaTarea(p, conocidas, peticionDe));
    // En un solo insert: las subtareas pueden apuntar a tareas del mismo lote.
    for (let i = 0; i < filas.length; i += 500) await upsert('tareas', filas.slice(i, i + 500));
    return filas.length;
  },

  async peticiones() {
    const paginas = await consultar(PETICIONES_DS, {}, TODAS);
    let n = 0;
    for (const pagina of paginas) {
      const p = aPeticion(pagina);
      const cuerpo = await markdown(pagina.id);
      await upsert('peticiones', [{
        id: uuid(p.id), titulo: p.titulo, texto: cuerpo || p.titulo, proyecto: p.proyecto,
        estado: opcion(p.estado, ['Guardada', 'Pendiente', 'En curso', 'Con dudas', 'Hecha', 'Descartada']) || 'Pendiente',
        pedida_por: p.pedidaPor, resumen: p.resumen, creada_en: pagina.created_time,
      }]);
      n++;
    }
    return n;
  },

  async entregas() {
    const tareas = new Set((await rest('tareas?select=id')).map((t) => t.id));
    const filas = (await consultar(ENTREGAS_DS, {}, TODAS)).map((pagina) => {
      const p = pagina.properties || {};
      const tarea = relacion(p.Tarea)[0];
      return {
        id: uuid(pagina.id),
        tarea_id: tarea && tareas.has(tarea) ? tarea : null,
        titulo: texto(p['Título']),
        tipo: opcion(p.Tipo?.select?.name, ['Validación', 'Despliegue', 'Revisión', 'Defecto', 'Bloqueo', 'Cierre']),
        fase: p.Fase?.select?.name || null,
        resultado: opcion(p.Resultado?.select?.name, ['Superado', 'Fallido', 'Bloqueado']),
        severidad: opcion(p.Severidad?.select?.name, ['Bloqueante', 'Alta', 'Media', 'Baja']),
        becario: p.Becario?.select?.name || null,
        version: texto(p['Versión']) || null,
        pr: p.PR?.url || null,
        ci: p['Ejecución CI/CD']?.url || null,
        evidencias: largo(p.Evidencias),
        creada_en: pagina.created_time,
      };
    });
    await upsert('entregas', filas);
    return filas.length;
  },

  async chat() {
    const tareas = new Set((await rest('tareas?select=id')).map((t) => t.id));
    const filas = (await consultar(CHAT_DS, {}, TODAS)).map((pagina) => {
      const m = aMensaje(pagina);
      return {
        id: uuid(m.id), texto: (m.texto || '—').slice(0, 20000), autor: m.autor, de: m.deEquipo ? 'equipo' : 'persona',
        estado: opcion(m.estado, ['Pendiente', 'Respondido', 'Respuesta']) || (m.deEquipo ? 'Respuesta' : 'Respondido'),
        proyecto: m.proyecto, tareas: m.tareas.map(uuid).filter((id) => id && tareas.has(id)), creado_en: m.creado,
      };
    });
    await upsert('chat', filas);
    return filas.length;
  },

  async conexiones() {
    const proyectos = new Set((await rest('proyectos?select=id')).map((p) => p.id));
    const filas = (await consultar(CONEXIONES_DS, {}, TODAS)).map(aConexion)
      .map((c) => ({ usuario: c.usuario, proyecto_id: uuid(c.proyectoId), disparador: c.disparador, token: c.token, pista: c.pista }))
      .filter((c) => c.usuario && c.proyecto_id && proyectos.has(c.proyecto_id) && c.disparador && c.token);
    // El token ya viene cifrado (con el id del proyecto, que se conserva): se copia tal cual.
    await upsert('conexiones', filas, 'usuario,proyecto_id');
    return filas.length;
  },

  // El cuerpo de cada tarea, en Markdown, de pocas en pocas: solo las que aún no tienen
  // descripción, así que no pisa lo que se haya escrito ya en el panel.
  async cuerpos(desde) {
    const lote = await rest(`tareas?creada_por=eq.Notion&descripcion=eq.&select=id,editada_en&order=numero.asc&limit=${LOTE_CUERPOS}&offset=${Number(desde) || 0}`);
    let copiados = 0;
    let vacios = 0;
    for (const t of lote) {
      const md = await markdown(t.id);
      if (!md) { vacios++; continue; }
      // Se adelanta la fecha de edición un milisegundo: así no queda como editada hoy.
      const editada = new Date(new Date(t.editada_en).getTime() + 1).toISOString();
      await rest(`tareas?id=${eq(t.id)}&descripcion=eq.`, { method: 'PATCH', body: { descripcion: md.slice(0, 200000), editada_en: editada } });
      copiados++;
    }
    // Las que no tienen cuerpo en Notion se quedan vacías y se saltan en la siguiente vuelta.
    return { hechas: copiados, siguiente: lote.length === LOTE_CUERPOS ? (Number(desde) || 0) + vacios : null };
  },
};

export async function migrar(paso, desde) {
  if (!PASOS.includes(paso)) throw new Error('Paso desconocido.');
  if (paso === 'cuerpos') return PASO.cuerpos(desde);
  return { hechas: await PASO[paso](), siguiente: null };
}

export async function recuento() {
  const tablas = ['proyectos', 'becarios', 'tareas', 'peticiones', 'entregas', 'chat', 'conexiones'];
  const cuentas = await Promise.all(tablas.map((t) => rest(`${t}?select=id`).then((f) => f.length).catch(() => null)));
  return Object.fromEntries(tablas.map((t, i) => [t, cuentas[i]]));
}
