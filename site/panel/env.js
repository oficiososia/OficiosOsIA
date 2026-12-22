// Lee el .env del superadmin de clientes (en el navegador, sin mandarlo a ningún sitio). Cada línea
// es PREFIJO__CLAVE=valor; el prefijo agrupa los datos de un cliente.
export const CLAVES_CONEXION = ['NOMBRE', 'SUPABASE_URL', 'SUPABASE_ACCESS_TOKEN', 'SUPABASE_SECRET_KEY', 'GITHUB_REPO', 'GITHUB_TOKEN', 'VERCEL_PROJECT', 'VERCEL_TEAM', 'VERCEL_TOKEN'];
// Datos del cliente que no son secretos (su web, su admin y su oficina en el panel): no viajan al servidor.
export const CLAVES_DATOS = { WEB: 'web', ADMIN_URL: 'adminUrl', OFICINA: 'oficina' };

function valor(crudo) {
  const t = crudo.trim();
  const comillas = t[0];
  if ((comillas === '"' || comillas === "'") && t.length > 1) {
    const fin = t.indexOf(comillas, 1);
    const dentro = fin === -1 ? t.slice(1) : t.slice(1, fin);
    return comillas === '"' ? dentro.replace(/\\n/g, '\n').replace(/\\"/g, '"') : dentro;
  }
  // Sin comillas, « #…» es un comentario.
  return t.replace(/\s+#.*$/, '');
}

// Devuelve { clientes: [{ prefijo, nombre, credenciales, variables, datos }], ignoradas: [claves sin prefijo] }.
export function leerEnv(texto) {
  const clientes = new Map();
  const ignoradas = [];
  for (const linea of String(texto || '').split(/\r?\n/)) {
    const m = linea.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/);
    if (!m) continue;
    const [, clave, crudo] = m;
    const corte = clave.indexOf('__');
    if (corte < 1 || corte === clave.length - 2) {
      ignoradas.push(clave);
      continue;
    }
    const prefijo = clave.slice(0, corte).toUpperCase();
    const resto = clave.slice(corte + 2).toUpperCase();
    if (!clientes.has(prefijo)) clientes.set(prefijo, { prefijo, nombre: prefijo, credenciales: {}, variables: {}, datos: {} });
    const c = clientes.get(prefijo);
    const v = valor(crudo);
    if (resto === 'NOMBRE') c.nombre = v || prefijo;
    else if (CLAVES_CONEXION.includes(resto)) c.credenciales[resto] = v;
    else if (CLAVES_DATOS[resto]) c.datos[CLAVES_DATOS[resto]] = v;
    else c.variables[clave.slice(corte + 2)] = v;
  }
  return { clientes: [...clientes.values()], ignoradas };
}
