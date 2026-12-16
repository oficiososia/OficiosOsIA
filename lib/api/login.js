// Inicio de sesión del panel con Supabase Auth: Miguel y Pablo son usuarios de Authentication
// del proyecto de Supabase. Se entra con el nombre (o el correo). Si la contraseña vale, se firma la cookie del panel.
import { json } from '../http.js';
import { cookieSesion, firmar, secretoSesion } from '../sesion.js';
import { cabeceras } from '../supabase.js';

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// Nombre con el que el panel firma (comentarios, tareas, conexiones cifradas): el «nombre» de los
// metadatos del usuario en Supabase; si no tiene, la parte del correo antes de la @, con mayúscula.
export function nombreDe(usuario = {}) {
  const meta = usuario.user_metadata || {};
  const nombre = String(meta.nombre || meta.name || meta.full_name || '').trim();
  if (nombre) return nombre;
  const local = String(usuario.email || '').split('@')[0];
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : '';
}

// Busca en Supabase Auth el correo del usuario cuyo nombre (user_metadata.nombre, o la parte del
// correo antes de la @) coincide con lo escrito, sin distinguir mayúsculas ni acentos.
const normal = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

export async function correoDeNombre(url, clave, nombre) {
  const buscado = normal(nombre);
  for (let pagina = 1; pagina <= 10; pagina++) {
    const r = await fetch(`${url}/auth/v1/admin/users?page=${pagina}&per_page=100`, { headers: cabeceras(clave) });
    if (!r.ok) throw new Error(`Supabase respondió ${r.status}`);
    const { users = [] } = await r.json();
    const encontrado = users.find((u) => normal(nombreDe(u)) === buscado);
    if (encontrado) return String(encontrado.email || '').toLowerCase();
    if (users.length < 100) return '';
  }
  return '';
}

export default {
  async fetch(request) {
    if (request.method !== 'POST') return json({ error: 'Método no permitido.' }, 405, { Allow: 'POST' });
    const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
    const clave = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
    const secreto = secretoSesion();
    if (!url || !clave || !secreto) {
      return json({ error: 'El panel aún no está configurado: faltan SUPABASE_URL y SUPABASE_SECRET_KEY en Vercel.' }, 503);
    }
    const datos = await request.json().catch(() => ({}));
    const escrito = String(datos.usuario || datos.correo || '').trim();
    const contrasena = String(datos.contrasena || '');
    if (!escrito || !contrasena) return json({ error: 'Escribe tu usuario y tu contraseña.' }, 400);
    // Se entra con el nombre («Pablo», «Miguel»); también vale el correo.
    let correo = escrito.toLowerCase();
    if (!correo.includes('@')) {
      try {
        correo = await correoDeNombre(url, clave, escrito);
      } catch (error) {
        console.error('Supabase Auth admin', error);
        return json({ error: 'No se ha podido hablar con Supabase. Inténtalo de nuevo.' }, 502);
      }
      if (!correo) {
        await esperar(600);
        return json({ error: 'Usuario o contraseña incorrectos.' }, 401);
      }
    }

    let respuesta;
    try {
      respuesta = await fetch(`${url}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: cabeceras(clave),
        body: JSON.stringify({ email: correo, password: contrasena }),
      });
    } catch {
      return json({ error: 'No se ha podido hablar con Supabase. Inténtalo de nuevo.' }, 502);
    }
    const cuerpo = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
      if (respuesta.status === 400 || respuesta.status === 401 || respuesta.status === 422) {
        // Frena los intentos a ciegas sin necesidad de guardar estado.
        await esperar(600);
        return json({ error: 'Usuario o contraseña incorrectos.' }, 401);
      }
      console.error('Supabase Auth', respuesta.status, cuerpo);
      return json({ error: `Supabase respondió ${respuesta.status} al iniciar sesión.` }, 502);
    }
    const usuario = nombreDe(cuerpo.user);
    if (!usuario) return json({ error: 'Supabase no ha devuelto el usuario.' }, 502);
    return json({ usuario }, 200, { 'Set-Cookie': cookieSesion(await firmar(usuario, secreto)) });
  },
};
