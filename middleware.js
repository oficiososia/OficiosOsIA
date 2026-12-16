// Routing Middleware de Vercel. El panel ya no pide inicio de sesión (decisión de Pablo):
// la portada (/) es la web comercial y el botón «Admin» lleva directo al panel en /admin.
// Aquí solo se evita que buscadores y cachés guarden el panel, y /login manda al panel.
import { next } from '@vercel/functions';

export const config = {
  matcher: ['/((?!$|index(?:\\.html)?$|web\\.(?:css|js)$|api/|entrenos|legal|logo/|clientes-web/|styles\\.css|favicon\\.ico|robots\\.txt).*)'],
};

const PUBLICAS = new Set(['/', '/index', '/index.html', '/web.css', '/web.js']);

export default async function middleware(request) {
  const url = new URL(request.url);
  if (PUBLICAS.has(url.pathname)) return next();
  if (url.pathname === '/login' || url.pathname === '/login.html') {
    return Response.redirect(new URL(url.searchParams.get('volver')?.startsWith('/') ? url.searchParams.get('volver') : '/admin', url), 302);
  }
  return next({ headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
}
