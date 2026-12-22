// Espacio propio del panel (sustituye a Notion y Linear): páginas, bases de datos e issues.
// Los datos viven en Supabase (sql/espacio.sql); aquí se comprueba la sesión, se limpia lo
// que llega y se evita que dos personas se pisen al editar la misma página.
import { ErrorPeticion, json, leerJson, rutaPanel } from '../http.js';
import { cambiosPermitidos, creaCiclo, esId, nuevaPagina, personasDelPanel } from '../espacio.js';
import { eq, rest } from '../supabase.js';

const TABLA = 'espacio_paginas';
const ARBOL = 'id,tipo,padre_id,titulo,icono,orden,editada_en';
const FILA = 'id,titulo,icono,propiedades,numero,orden,creada_por,creada_en,editada_por,editada_en,version';
// Cambios que no necesitan la versión: se aplican encima de lo último guardado (arrastrar en
// el kanban, editar una celda, mover, archivar). El contenido, el título y el esquema sí.
const SIN_VERSION = new Set(['propiedades', 'orden', 'archivada', 'padre_id', 'icono']);

async function leer(id) {
  const [pagina] = await rest(`${TABLA}?id=${eq(id)}&select=*`);
  if (!pagina) throw new ErrorPeticion('Esa página no existe.', 404);
  return pagina;
}

async function migas(pagina) {
  const cadena = [];
  let padre = pagina.padre_id;
  for (let i = 0; padre && i < 20; i++) {
    const [p] = await rest(`${TABLA}?id=${eq(padre)}&select=id,titulo,icono,padre_id,tipo`);
    if (!p) break;
    cadena.unshift({ id: p.id, titulo: p.titulo, icono: p.icono, tipo: p.tipo });
    padre = p.padre_id;
  }
  return cadena;
}

const limpiarBusqueda = (q) => String(q || '').replace(/[*%,()\\:."']/g, ' ').trim().slice(0, 100);

export default rutaPanel({
  async GET(request, { usuario }) {
    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    const personas = personasDelPanel();

    if (url.searchParams.has('buscar')) {
      const q = limpiarBusqueda(url.searchParams.get('buscar'));
      if (!q) return json({ resultados: [] });
      const resultados = await rest(`${TABLA}?titulo=ilike.${encodeURIComponent(`*${q}*`)}&archivada=is.false&select=id,tipo,titulo,icono,base_id,numero&order=editada_en.desc&limit=30`);
      return json({ resultados });
    }

    if (url.searchParams.has('papelera')) {
      const paginas = await rest(`${TABLA}?archivada=is.true&select=id,tipo,titulo,icono,base_id,editada_por,editada_en&order=editada_en.desc&limit=200`);
      return json({ paginas });
    }

    if (!id) {
      const arbol = await rest(`${TABLA}?base_id=is.null&archivada=is.false&select=${ARBOL}&order=orden.asc,creada_en.asc`);
      return json({ arbol, personas, usuario });
    }

    if (!esId(id)) throw new ErrorPeticion('Página no válida.');
    const pagina = await leer(id);
    const [ruta, filas, comentarios, base] = await Promise.all([
      migas(pagina),
      pagina.tipo === 'base' ? rest(`${TABLA}?base_id=${eq(id)}&archivada=is.false&select=${FILA}&order=orden.asc,creada_en.asc&limit=5000`) : null,
      rest(`espacio_comentarios?pagina_id=${eq(id)}&select=*&order=creado_en.asc&limit=500`),
      pagina.base_id ? rest(`${TABLA}?id=${eq(pagina.base_id)}&select=id,titulo,icono,esquema`).then((r) => r[0] || null) : null,
    ]);
    return json({ pagina, migas: ruta, filas, comentarios, base, personas, usuario });
  },

  async POST(request, { usuario }) {
    const datos = await leerJson(request);
    const personas = personasDelPanel();
    let baseFila = null;
    if (datos.base) {
      baseFila = await leer(datos.base);
      if (baseFila.tipo !== 'base') throw new ErrorPeticion('Eso no es una base de datos.');
    } else if (datos.padre) {
      const padre = await leer(datos.padre);
      if (padre.base_id) throw new ErrorPeticion('Dentro de una fila no se crean páginas: usa su contenido.');
      if (padre.tipo === 'caja') throw new ErrorPeticion('Dentro de una caja fuerte no se crean páginas: quedarían sin cifrar.');
    }
    const fila = nuevaPagina({ ...datos, usuario }, baseFila, personas);
    // Las nuevas van al final de su sitio.
    const filtro = fila.base_id ? `base_id=${eq(fila.base_id)}` : fila.padre_id ? `padre_id=${eq(fila.padre_id)}&base_id=is.null` : 'padre_id=is.null';
    const [ultima] = await rest(`${TABLA}?${filtro}&select=orden&order=orden.desc&limit=1`);
    fila.orden = (ultima?.orden ?? 0) + 1;
    const [creada] = await rest(TABLA, { method: 'POST', body: fila, prefer: 'return=representation' });
    return json({ pagina: creada }, 201);
  },

  async PATCH(request, { usuario }) {
    const { id, version, cambios } = await leerJson(request);
    if (!esId(id)) throw new ErrorPeticion('Página no válida.');
    const pagina = await leer(id);
    const baseFila = pagina.base_id ? await leer(pagina.base_id) : null;
    const limpios = cambiosPermitidos(cambios, pagina, { personas: personasDelPanel(), baseFila });
    if ('padre_id' in limpios && limpios.padre_id) {
      const destino = await leer(limpios.padre_id);
      if (destino.base_id) throw new ErrorPeticion('Una página no se puede mover dentro de una fila.');
      if (destino.tipo === 'caja') throw new ErrorPeticion('Una página no se puede meter en una caja fuerte: quedaría sin cifrar.');
      const arbol = await rest(`${TABLA}?base_id=is.null&select=id,padre_id`);
      if (creaCiclo(id, limpios.padre_id, new Map(arbol.map((p) => [p.id, p.padre_id])))) {
        throw new ErrorPeticion('No se puede mover una página dentro de una de sus subpáginas.');
      }
    }
    const necesitaVersion = Object.keys(limpios).some((k) => !SIN_VERSION.has(k));
    if (necesitaVersion && !Number.isInteger(version)) throw new ErrorPeticion('Falta la versión de la página.');
    const filtro = necesitaVersion ? `id=${eq(id)}&version=${eq(version)}` : `id=${eq(id)}`;
    const [guardada] = await rest(`${TABLA}?${filtro}`, { method: 'PATCH', body: { ...limpios, editada_por: usuario }, prefer: 'return=representation' });
    if (!guardada) {
      const actual = await leer(id);
      return json({ error: `Esta página ha cambiado mientras la editabas (último cambio: ${actual.editada_por || 'otra persona'}). Se ha cargado la versión guardada.`, pagina: actual }, 409);
    }
    return json({ pagina: guardada });
  },

  // Borrar del todo: solo lo que ya está en la papelera.
  async DELETE(request) {
    const id = new URL(request.url).searchParams.get('id');
    if (!esId(id)) throw new ErrorPeticion('Página no válida.');
    const pagina = await leer(id);
    if (!pagina.archivada) throw new ErrorPeticion('Primero mueve la página a la papelera.', 409);
    await rest(`${TABLA}?id=${eq(id)}&archivada=is.true`, { method: 'DELETE' });
    return json({ borrada: id });
  },
});
