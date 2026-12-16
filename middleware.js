// Routing Middleware de Vercel: todo el sitio exige sesión salvo las rutas públicas.
// La portada (/) es la web comercial y es pública; el panel está en /admin.
// /entrenos y /legal siguen públicas porque son la «Website URL» y la política de privacidad
// que revisan intervals.icu y Garmin. Las funciones de /api comprueban la sesión por su cuenta.
import { next } from '@vercel/functions';
import { leerSesion } from './lib/sesion.js';

export const config = {
  matcher: ['/((?!$|index(?:\\.html)?$|web\\.(?:css|js)$|api/|login|entrenos|legal|logo/|clientes-web/|styles\\.css|favicon\\.ico|robots\\.txt).*)'],
};

const PUBLICAS = new Set(['/', '/index', '/index.html', '/web.css', '/web.js']);

export default async function middleware(request) {
  // Por si el matcher no las excluye: la web comercial nunca pide sesión.
  if (PUBLICAS.has(new URL(request.url).pathname)) return next();
  if (await leerSesion(request)) {
    return next({ headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
  }
  const url = new URL(request.url);
  const login = new URL('/login', url);
  if (url.pathname !== '/') login.searchParams.set('volver', url.pathname + url.search);
  return Response.redirect(login, 302);
}
