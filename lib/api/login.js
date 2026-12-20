// Inicio de sesión del panel con Supabase Auth: Miguel y Pablo son usuarios de Authentication
// del proyecto de Supabase. Se entra con el nombre (o el correo). Si la contraseña vale y el nombre no
// lo comparte nadie más, se firma la cookie del panel.
import { json } from '../http.js';
import { cookieSesion, firmar, secretoSesion } from '../sesion.js';
import { cabeceras } from '../supabase.js';

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// Nombre con el que el panel firma (comentarios, tareas, conexiones cifradas). Es la identidad de la
// sesión, así que se busca primero en app_metadata.nombre, que solo puede cambiar un administrador de
// Supabase; después en user_metadata (que cada usuario puede editar por su cuenta con la API de Auth)
// y, si no hay, la parte del correo antes de la @, con mayúscula.
export function nombreDe(usuario = {}) {
  const app = usuario.app_metadata || {};
  const meta = usuario.user_metadata || {};
  const nombre = String(app.nombre || meta.nombre || meta.name || meta.full_name || '').trim();
  if (nombre) return nombre;
  const local = String(usuario.email || '').split('@')[0];
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : '';
}

// Sin distinguir mayúsculas ni acentos.
const normal = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

// Todos los usuarios de Supabase Auth (como mucho 1.000, de 100 en 100).
export async function listarUsuarios(url, clave) {
  const todos = [];
  for (let pagina = 1; pagina <= 10; pagina++) {
    const r = await fetch(`${url}/auth/v1/admin/users?page=${pagina}&per_page=100`, { headers: cabeceras(clave) });
    if (!r.ok) throw new Error(`Supabase respondió ${r.status}`);
    const { users = [] } = await r.json();
    todos.push(...users);
    if (users.length < 100) break;
  }
  return todos;
}

// El correo del usuario cuyo nombre coincide con lo escrito, o '' si no hay ninguno.
export function correoEnLista(usuarios, nombre) {
  const buscado = normal(nombre);
  const encontrado = usuarios.find((u) => normal(nombreDe(u)) === buscado);
  return encontrado ? String(encontrado.email || '').toLowerCase() : '';
}

// Lo mismo preguntando a Supabase Auth. Lo usan otras partes del panel (por ejemplo, para volver
// a pedir la contraseña antes de una acción delicada), así que conserva su firma de siempre.
export async function correoDeNombre(url, clave, nombre) {
  return correoEnLista(await listarUsuarios(url, clave), nombre);
}

// ¿Hay otro usuario que acabe con el mismo nombre? Si lo hay, la sesión no sabría quién es quién
// (por ejemplo, alguien que se pone «Miguel» en sus metadatos para entrar como Miguel).
export function nombreRepetido(usuarios, usuario) {
  const nombre = normal(nombreDe(usuario));
  const correo = String(usuario.email || '').toLowerCase();
  return usuarios.some((u) => (usuario.id && u.id ? u.id !== usuario.id : String(u.email || '').toLowerCase() !== correo)
    && normal(nombreDe(u)) === nombre);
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
    let usuarios;
    try {
      usuarios = await listarUsuarios(url, clave);
    } catch (error) {
      console.error('Supabase Auth admin', error);
      return json({ error: 'No se ha podido hablar con Supabase. Inténtalo de nuevo.' }, 502);
    }
    // Se entra con el nombre («Pablo», «Miguel»); también vale el correo.
    const correo = escrito.includes('@') ? escrito.toLowerCase() : correoEnLista(usuarios, escrito);
    if (!correo) {
      await esperar(600);
      return json({ error: 'Usuario o contraseña incorrectos.' }, 401);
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
    if (nombreRepetido(usuarios, cuerpo.user)) {
      console.error('Login negado: nombre repetido en Supabase Auth', usuario);
      return json({ error: `Hay más de un usuario de Supabase con el nombre «${usuario}». Ponle a cada uno su nombre en app_metadata.nombre para poder entrar.` }, 409);
    }
    return json({ usuario }, 200, { 'Set-Cookie': cookieSesion(await firmar(usuario, secreto)) });
  },
};
