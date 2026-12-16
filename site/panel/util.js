// Utilidades del panel compartidas por la oficina y el equipo de producto.

export async function api(ruta, { method = 'GET', body } = {}) {
  const respuesta = await fetch(ruta, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) {
    const error = new Error(datos.error || `El servidor respondió ${respuesta.status}.`);
    error.datos = datos;
    throw error;
  }
  return datos;
}

const ENTIDADES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapar = (texto) => String(texto ?? '').replace(/[&<>"']/g, (c) => ENTIDADES[c]);

// Solo enlaces http(s): los datos vienen de la base de datos y del navegador.
export const enlace = (url) => (typeof url === 'string' && /^https?:\/\//i.test(url) ? escapar(url) : null);

// Enlace a la ficha de una tarea dentro del panel.
export const enlaceTarea = (t, texto = t.titulo) => `<a href="#tareas/${escapar(t.id)}">${escapar(texto)}</a>`;

export const hora = () => new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

// Igual que en lib/oficina.js: sin tildes, sin mayúsculas y sin espacios de más.
export const normalizar = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
