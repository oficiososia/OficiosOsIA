// Conexión de los informes de un cliente con su base de datos, a través del panel.
// El navegador no tiene la clave secreta del cliente: cada petición de supabase-js (tablas, RPC y
// /auth/v1/user) se manda a /api/clientes {accion: 'proxy'} con las credenciales del .env, y es el
// servidor (lib/informes-proxy.js) quien la hace con la clave secreta del cliente.
export interface Conexion {
  /** Las credenciales del cliente sacadas del .env (las mismas que manda el resto de Clientes). */
  credenciales: Record<string, string>;
  /** URL de su Supabase (https://xxxx.supabase.co). */
  url: string;
}

let actual: Conexion | null = null;

export function configurarConexion(c: Conexion): void {
  actual = c;
}

export function conexionActual(): Conexion {
  if (!actual) throw new Error("Falta cargar el .env con las credenciales del cliente.");
  return actual;
}

const CABECERAS = ["accept", "prefer", "range", "range-unit", "accept-profile", "content-profile", "content-type"];

/** fetch de supabase-js: la petición sale por el panel. */
export async function fetchPorElPanel(entrada: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const { credenciales } = conexionActual();
  const peticion = entrada instanceof Request ? entrada : null;
  const url = new URL(peticion ? peticion.url : String(entrada));
  const metodo = (init.method || peticion?.method || "GET").toUpperCase();
  const h = new Headers(init.headers || peticion?.headers || undefined);
  const cabeceras: Record<string, string> = {};
  for (const k of CABECERAS) {
    const v = h.get(k);
    if (v) cabeceras[k] = v;
  }
  let cuerpo: string | null = null;
  if (init.body != null) cuerpo = typeof init.body === "string" ? init.body : await new Response(init.body as BodyInit).text();
  else if (peticion && metodo !== "GET" && metodo !== "HEAD") cuerpo = await peticion.text();
  const respuesta = await fetch("/api/clientes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    signal: init.signal ?? undefined,
    body: JSON.stringify({
      accion: "proxy",
      credenciales,
      metodo,
      ruta: url.pathname.replace(/^\/+/, ""),
      consulta: url.search.replace(/^\?/, ""),
      cabeceras,
      cuerpo,
    }),
  });
  const texto = await respuesta.text();
  let r: { estado?: number; cabeceras?: Record<string, string>; cuerpo?: string; error?: string } = {};
  try {
    r = JSON.parse(texto);
  } catch {
    r = { error: texto || respuesta.statusText };
  }
  if (!respuesta.ok || r.estado == null) {
    // Errores del panel (sesión caducada, credenciales que faltan…): como un error de PostgREST.
    const mensaje = r.error || `El panel respondió ${respuesta.status}`;
    return new Response(JSON.stringify({ message: mensaje, code: "PANEL", details: null, hint: null }), {
      status: respuesta.status >= 400 ? respuesta.status : 502,
      headers: { "content-type": "application/json" },
    });
  }
  const sinCuerpo = metodo === "HEAD" || r.estado === 204 || r.estado === 304;
  return new Response(sinCuerpo ? null : (r.cuerpo ?? ""), { status: r.estado, headers: r.cabeceras || {} });
}
