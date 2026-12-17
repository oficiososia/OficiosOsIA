// Superadmin centralizado: desde Ajustes, el panel controla el Supabase, el GitHub y el Vercel de
// cada cliente aunque estén en cuentas ajenas. Las credenciales NO se guardan en ningún sitio:
// viven en un .env del portátil de Pablo, el navegador lo lee y manda en cada petición solo las
// del cliente con el que se trabaja. Este fichero las valida y las usa contra direcciones fijas
// (api.supabase.com, api.github.com, api.vercel.com), así que un token no puede acabar en otro sitio.
import { ErrorPeticion } from './http.js';

// Los tres tokens con los que el panel se conecta. El resto de secretos son variables libres.
export const TOKENS = {
  SUPABASE_ACCESS_TOKEN: {
    servicio: 'supabase',
    formato: /^sbp_[A-Za-z0-9_]{20,200}$/,
    ayuda: 'El token de Supabase es un «Personal Access Token» de su cuenta (empieza por sbp_).',
  },
  GITHUB_TOKEN: {
    servicio: 'github',
    formato: /^(github_pat_[A-Za-z0-9_]{20,300}|gh[pousr]_[A-Za-z0-9]{20,300})$/,
    ayuda: 'El token de GitHub empieza por github_pat_ (fine-grained) o ghp_.',
  },
  VERCEL_TOKEN: {
    servicio: 'vercel',
    formato: /^[A-Za-z0-9_-]{20,200}$/,
    ayuda: 'El token de Vercel se crea en vercel.com/account/settings/tokens.',
  },
};
// Clave secreta de su Supabase: opcional. Si no está, se saca sola con SUPABASE_ACCESS_TOKEN.
const CLAVE_SECRETA = /^(sb_secret_[\w-]{20,200}|eyJ[\w-]+\.[\w-]+\.[\w-]+)$/;
const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const VERCEL_ID = /^[A-Za-z0-9._-]{1,100}$/;
const URL_SUPABASE = /^https:\/\/([a-z0-9]{20})\.supabase\.co$/;

// Lo que manda el navegador por cliente (las claves del .env sin el prefijo del cliente).
// Cada dato es opcional: el servicio que no tenga lo suyo sale como «falta …».
export function validarCredenciales(c = {}) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw new ErrorPeticion('Faltan las credenciales del cliente (carga tu .env).');
  const texto = (k) => (typeof c[k] === 'string' ? c[k].trim() : '');
  const cliente = { supabase_url: null, github_repo: null, vercel_proyecto: null, vercel_equipo: null };
  const supabaseUrl = texto('SUPABASE_URL').replace(/\/+$/, '').toLowerCase();
  if (supabaseUrl) {
    if (!URL_SUPABASE.test(supabaseUrl)) throw new ErrorPeticion('SUPABASE_URL tiene que ser como https://xxxx.supabase.co.');
    cliente.supabase_url = supabaseUrl;
  }
  const repo = texto('GITHUB_REPO').replace(/^https:\/\/github\.com\//i, '').replace(/\.git$|\/+$/g, '');
  if (repo) {
    if (!REPO.test(repo)) throw new ErrorPeticion('GITHUB_REPO tiene que ser cuenta/repo, por ejemplo pablocandela15-droid/admin-cristaleriabv.');
    cliente.github_repo = repo;
  }
  for (const [clave, campo, ayuda] of [['VERCEL_PROJECT', 'vercel_proyecto', 'su nombre o su id (prj_…)'], ['VERCEL_TEAM', 'vercel_equipo', 'su slug o su id (team_…)']]) {
    const v = texto(clave);
    if (!v) continue;
    if (!VERCEL_ID.test(v)) throw new ErrorPeticion(`${clave} tiene que ser ${ayuda}.`);
    if (clave === 'VERCEL_TEAM' && v.startsWith('prj_')) throw new ErrorPeticion('VERCEL_TEAM lleva el id de un proyecto (prj_…). Pon el Team ID (team_…, en Team Settings → General) o deja la línea vacía si es una cuenta personal.');
    cliente[campo] = v;
  }
  const tokens = {};
  for (const [nombre, t] of Object.entries(TOKENS)) {
    const v = texto(nombre);
    if (!v) continue;
    if (!t.formato.test(v)) throw new ErrorPeticion(t.ayuda);
    tokens[nombre] = v;
  }
  const secreta = texto('SUPABASE_SECRET_KEY');
  if (secreta) {
    if (!CLAVE_SECRETA.test(secreta)) throw new ErrorPeticion('SUPABASE_SECRET_KEY tiene que ser la clave secreta (sb_secret_…) o la service_role (eyJ…). Si no la tienes, quita la línea: con SUPABASE_ACCESS_TOKEN se saca sola.');
    if (secreta.startsWith('eyJ') && !/"role"\s*:\s*"service_role"/.test(Buffer.from(secreta.split('.')[1], 'base64url').toString())) {
      throw new ErrorPeticion('SUPABASE_SECRET_KEY es la clave pública (anon). Hace falta la secreta o la service_role; o quita la línea y se saca sola con SUPABASE_ACCESS_TOKEN.');
    }
    tokens.SUPABASE_SECRET_KEY = secreta;
  }
  return { cliente, tokens };
}

// ── Llamadas a las APIs de cada servicio ──

export class ErrorServicio extends Error {
  constructor(servicio, estado, mensaje) {
    super(mensaje);
    this.servicio = servicio;
    this.estado = estado;
  }
}

const NOMBRES = { supabase: 'Supabase', github: 'GitHub', vercel: 'Vercel' };

async function llamar(servicio, url, token, { method = 'GET', body, cabeceras = {} } = {}) {
  let respuesta;
  try {
    respuesta = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'oficiososia-panel', ...cabeceras },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new ErrorServicio(servicio, 0, `No se llega a ${NOMBRES[servicio]} (${error.name === 'TimeoutError' ? 'tarda demasiado' : error.message}).`);
  }
  const texto = await respuesta.text();
  let datos = null;
  try { datos = texto ? JSON.parse(texto) : null; } catch { datos = texto; }
  if (!respuesta.ok) {
    const detalle = datos?.error?.message || datos?.message || datos?.error || respuesta.statusText;
    const motivo = respuesta.status === 401 ? 'el token no vale o ha caducado'
      : respuesta.status === 403 ? `el token no tiene permiso (${detalle})`
        : respuesta.status === 404 ? 'no encuentra el proyecto o el token no llega a él'
          : String(detalle || respuesta.status);
    throw new ErrorServicio(servicio, respuesta.status, `${NOMBRES[servicio]}: ${motivo}.`);
  }
  return datos;
}

const refSupabase = (cliente) => cliente.supabase_url.match(URL_SUPABASE)[1];
const vercelQuery = (equipo) => (!equipo ? '' : equipo.startsWith('team_') ? `teamId=${encodeURIComponent(equipo)}` : `slug=${encodeURIComponent(equipo)}`);
const conQuery = (url, query) => (query ? `${url}${url.includes('?') ? '&' : '?'}${query}` : url);

function servicioDe(servicio, cliente, tokens) {
  const token = tokens[Object.keys(TOKENS).find((k) => TOKENS[k].servicio === servicio)];
  if (servicio === 'supabase') {
    if (!cliente.supabase_url) return { falta: 'Falta SUPABASE_URL.' };
    if (!token) return { falta: 'Falta SUPABASE_ACCESS_TOKEN.' };
    const base = `https://api.supabase.com/v1/projects/${refSupabase(cliente)}`;
    return { llamar: (ruta, opciones) => llamar('supabase', `${base}${ruta}`, token, opciones) };
  }
  if (servicio === 'github') {
    if (!cliente.github_repo) return { falta: 'Falta GITHUB_REPO.' };
    if (!token) return { falta: 'Falta GITHUB_TOKEN.' };
    const base = `https://api.github.com/repos/${cliente.github_repo}`;
    return { llamar: (ruta, opciones = {}) => llamar('github', `${base}${ruta}`, token, { ...opciones, cabeceras: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } }) };
  }
  if (servicio === 'vercel') {
    if (!cliente.vercel_proyecto) return { falta: 'Falta VERCEL_PROJECT.' };
    if (!token) return { falta: 'Falta VERCEL_TOKEN.' };
    const query = vercelQuery(cliente.vercel_equipo);
    return {
      proyecto: encodeURIComponent(cliente.vercel_proyecto),
      llamar: (ruta, opciones) => llamar('vercel', conQuery(`https://api.vercel.com${ruta}`, query), token, opciones),
    };
  }
  throw new ErrorPeticion('Servicio desconocido.');
}

// Abre un servicio de un cliente para usarlo; si falta algo, error claro.
export function abrirServicio(credenciales, servicio) {
  const { cliente, tokens } = validarCredenciales(credenciales);
  const s = servicioDe(servicio, cliente, tokens);
  if (s.falta) throw new ErrorPeticion(`${s.falta} Añádelo a tu .env y vuelve a cargarlo.`, 409);
  return { cliente, ...s };
}

// ── Estado (solo lectura) ──

const ESTADOS = {
  async supabase(s) {
    const p = await s.llamar('');
    return { nombre: p.name, region: p.region, estado: p.status, sano: p.status === 'ACTIVE_HEALTHY' };
  },
  async github(s) {
    const repo = await s.llamar('');
    const [prs, commit] = await Promise.all([
      s.llamar('/pulls?state=open&per_page=100'),
      s.llamar(`/commits/${encodeURIComponent(repo.default_branch)}`),
    ]);
    return {
      rama: repo.default_branch,
      privado: repo.private,
      prsAbiertos: prs.length,
      prs: prs.slice(0, 20).map((p) => ({ numero: p.number, titulo: p.title, autor: p.user?.login, url: p.html_url, borrador: p.draft, creado: p.created_at })),
      ultimoCommit: { sha: commit.sha?.slice(0, 7), mensaje: String(commit.commit?.message || '').split('\n')[0], fecha: commit.commit?.author?.date, url: commit.html_url },
    };
  },
  async vercel(s) {
    const proyecto = await s.llamar(`/v9/projects/${s.proyecto}`);
    const { deployments = [] } = await s.llamar(`/v6/deployments?projectId=${encodeURIComponent(proyecto.id)}&target=production&limit=1`);
    const d = deployments[0];
    return {
      id: proyecto.id,
      nombre: proyecto.name,
      despliegue: d ? { id: d.uid, url: d.url ? `https://${d.url}` : null, estado: d.state || d.readyState, fecha: d.created ? new Date(d.created).toISOString() : null, commit: d.meta?.githubCommitMessage?.split('\n')[0] || null } : null,
    };
  },
};

export async function probarServicio(servicio, cliente, tokens) {
  const s = servicioDe(servicio, cliente, tokens);
  if (s.falta) return { ok: false, sinConfig: true, error: s.falta };
  try {
    return { ok: true, ...(await ESTADOS[servicio](s)) };
  } catch (error) {
    if (error instanceof ErrorServicio) return { ok: false, error: error.message };
    throw error;
  }
}

export async function estado(credenciales) {
  const { cliente, tokens } = validarCredenciales(credenciales);
  const [supabase, github, vercel] = await Promise.all(['supabase', 'github', 'vercel'].map((s) => probarServicio(s, cliente, tokens)));
  return { supabase, github, vercel };
}

// ── Acciones ──

const ENTORNOS = ['production', 'preview', 'development'];

export async function variablesVercel(credenciales) {
  const s = abrirServicio(credenciales, 'vercel');
  const { envs = [] } = await s.llamar(`/v10/projects/${s.proyecto}/env`);
  // Los valores no salen del servidor: solo nombre, entornos y fecha.
  return envs
    .map((e) => ({ id: e.id, nombre: e.key, entornos: e.target || [], tipo: e.type, editada: e.updatedAt ? new Date(e.updatedAt).toISOString() : null }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
}

export async function guardarVariableVercel(credenciales, { nombre, valor, entornos } = {}) {
  const n = String(nombre ?? '').trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,255}$/.test(n)) throw new ErrorPeticion('El nombre de la variable solo lleva letras, números y _.');
  const v = String(valor ?? '');
  if (!v || v.length > 64000) throw new ErrorPeticion('Pon el valor de la variable.');
  const target = (Array.isArray(entornos) && entornos.length ? entornos : ['production', 'preview']).filter((e) => ENTORNOS.includes(e));
  if (!target.length) throw new ErrorPeticion('Elige al menos un entorno.');
  const s = abrirServicio(credenciales, 'vercel');
  await s.llamar(`/v10/projects/${s.proyecto}/env?upsert=true`, { method: 'POST', body: { key: n, value: v, type: 'encrypted', target } });
  return { nombre: n, entornos: target };
}

export async function borrarVariableVercel(credenciales, { variableId } = {}) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(variableId ?? ''))) throw new ErrorPeticion('Falta la variable.');
  const s = abrirServicio(credenciales, 'vercel');
  await s.llamar(`/v9/projects/${s.proyecto}/env/${encodeURIComponent(variableId)}`, { method: 'DELETE' });
  return true;
}

// Vuelve a desplegar en producción el último despliegue (para que coja variables nuevas).
export async function redesplegar(credenciales) {
  const s = abrirServicio(credenciales, 'vercel');
  const proyecto = await s.llamar(`/v9/projects/${s.proyecto}`);
  const { deployments = [] } = await s.llamar(`/v6/deployments?projectId=${encodeURIComponent(proyecto.id)}&target=production&limit=1`);
  if (!deployments[0]) throw new ErrorPeticion('Ese proyecto aún no tiene ningún despliegue en producción.');
  const nuevo = await s.llamar('/v13/deployments', { method: 'POST', body: { name: proyecto.name, deploymentId: deployments[0].uid, target: 'production' } });
  return { id: nuevo.id, url: nuevo.url ? `https://${nuevo.url}` : null, estado: nuevo.readyState || nuevo.status || 'QUEUED' };
}

const MAX_SQL = 100_000;
export async function lanzarSql(credenciales, { sql } = {}) {
  const consulta = String(sql ?? '').trim();
  if (!consulta || consulta.length > MAX_SQL) throw new ErrorPeticion('Pega el SQL que quieres lanzar.');
  const s = abrirServicio(credenciales, 'supabase');
  const filas = await s.llamar('/database/query', { method: 'POST', body: { query: consulta } });
  const lista = Array.isArray(filas) ? filas : [];
  return { filas: lista.slice(0, 200), total: lista.length };
}

export async function fusionarPr(credenciales, { numero, metodo = 'squash' } = {}) {
  const n = Number(numero);
  if (!Number.isInteger(n) || n < 1) throw new ErrorPeticion('Falta el número del PR.');
  if (!['squash', 'merge', 'rebase'].includes(metodo)) throw new ErrorPeticion('Forma de fusionar no válida.');
  const s = abrirServicio(credenciales, 'github');
  const r = await s.llamar(`/pulls/${n}/merge`, { method: 'PUT', body: { merge_method: metodo } });
  return { fusionado: Boolean(r?.merged), sha: r?.sha?.slice(0, 7) || null, mensaje: r?.message || '' };
}

// ── Clave secreta del Supabase de un cliente ──
// Clientes y Paneles leen su base de datos con su clave secreta. No se guarda en ningún sitio: o
// viene en el .env (SUPABASE_SECRET_KEY) o se pide a la API de Supabase con su token sbp_. Se
// recuerda unos minutos en la memoria de la función para no pedirla en cada clic.
const MINUTOS_CLAVE = 5;
const clavesRecientes = new Map();

async function huella(texto) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return Buffer.from(bytes).toString('base64url');
}

// De la lista de claves del proyecto: para la base, la secreta nueva (sb_secret_…) y si no hay, la
// service_role; aparte, la service_role (JWT) para las Edge Functions que solo aceptan un JWT.
export function elegirClaveSecreta(claves) {
  const lista = Array.isArray(claves) ? claves : [];
  const secreta = lista.find((k) => k?.type === 'secret' && typeof k.api_key === 'string' && k.api_key.startsWith('sb_secret_'))?.api_key || null;
  const jwt = lista.find((k) => k?.name === 'service_role' && typeof k.api_key === 'string' && k.api_key.startsWith('eyJ'))?.api_key || null;
  return { clave: secreta || jwt, claveJwt: jwt };
}

// { cliente, clave, claveJwt }: `clave` para PostgREST y Auth; `claveJwt` (o null) para sus funciones.
export async function claveSupabase(credenciales, { ahora = Date.now() } = {}) {
  const { cliente, tokens } = validarCredenciales(credenciales);
  if (!cliente.supabase_url) throw new ErrorPeticion('Falta SUPABASE_URL de este cliente en tu .env.', 409);
  const secreta = tokens.SUPABASE_SECRET_KEY;
  if (secreta && (secreta.startsWith('eyJ') || !tokens.SUPABASE_ACCESS_TOKEN)) {
    return { cliente, clave: secreta, claveJwt: secreta.startsWith('eyJ') ? secreta : null };
  }
  const token = tokens.SUPABASE_ACCESS_TOKEN;
  if (!token) throw new ErrorPeticion('Falta SUPABASE_ACCESS_TOKEN (el token sbp_ de su cuenta de Supabase) de este cliente en tu .env.', 409);
  const id = `${refSupabase(cliente)}:${await huella(token)}`;
  let guardada = clavesRecientes.get(id);
  if (!guardada || guardada.hasta <= ahora) {
    const s = servicioDe('supabase', cliente, tokens);
    const claves = elegirClaveSecreta(await s.llamar('/api-keys?reveal=true'));
    if (!claves.clave) throw new ErrorServicio('supabase', 404, 'Supabase: ese proyecto no tiene clave secreta. Crea una en Project Settings → API Keys → Secret keys.');
    guardada = { ...claves, hasta: ahora + MINUTOS_CLAVE * 60_000 };
    clavesRecientes.set(id, guardada);
  }
  // Si el .env trae su clave secreta, esa manda para la base; el token sbp_ aporta la service_role.
  return { cliente, clave: secreta || guardada.clave, claveJwt: guardada.claveJwt };
}

export const olvidarClavesRecientes = () => clavesRecientes.clear();
