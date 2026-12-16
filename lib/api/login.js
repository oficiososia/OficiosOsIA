// Inicio de sesión del panel con Supabase Auth: Miguel y Pablo son usuarios de Authentication
// del proyecto de Supabase. Si el correo y la contraseña valen, se firma la cookie del panel.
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
    const correo = String(datos.correo || datos.usuario || '').trim().toLowerCase();
    const contrasena = String(datos.contrasena || '');
    if (!correo || !contrasena) return json({ error: 'Escribe tu correo y tu contraseña.' }, 400);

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
        return json({ error: 'Correo o contraseña incorrectos.' }, 401);
      }
      console.error('Supabase Auth', respuesta.status, cuerpo);
      return json({ error: `Supabase respondió ${respuesta.status} al iniciar sesión.` }, 502);
    }
    const usuario = nombreDe(cuerpo.user);
    if (!usuario) return json({ error: 'Supabase no ha devuelto el usuario.' }, 502);
    return json({ usuario }, 200, { 'Set-Cookie': cookieSesion(await firmar(usuario, secreto)) });
  },
};
