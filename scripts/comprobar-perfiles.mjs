// Comprueba que lib/perfiles-paneles.js sigue igual que la pantalla «Usuarios» de cada admin de
// cliente: mismas secciones (y en el mismo orden), mismos interruptores únicos, mismas secciones
// «solo edición», mismos tipos de usuario y mismas pantallas de inicio.
//   node scripts/comprobar-perfiles.mjs casatomas=../admin-casatomas cristaleriabv=../admin-cristaleriabv
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PERFILES } from '../lib/perfiles-paneles.js';

const leer = (repo, ...rutas) => {
  const ruta = rutas.map((r) => join(repo, r)).find(existsSync);
  if (!ruta) throw new Error(`No encuentro ${rutas.join(' ni ')} en ${repo}`);
  return readFileSync(ruta, 'utf8');
};
const claves = (texto, patron) => [...texto.matchAll(patron)].map((m) => m[1]);
const bloque = (texto, inicio, fin) => {
  const a = texto.indexOf(inicio);
  return a === -1 ? '' : texto.slice(a, texto.indexOf(fin, a));
};

let fallos = 0;
const igual = (que, cliente, a, b) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok) fallos++;
  console.log(`${ok ? '✓' : '✗'} ${cliente} · ${que}${ok ? '' : `\n    en su admin: ${JSON.stringify(a)}\n    en el panel: ${JSON.stringify(b)}`}`);
};

for (const arg of process.argv.slice(2)) {
  const [id, repo] = arg.split('=');
  const perfil = PERFILES[id];
  if (!perfil || !repo) throw new Error(`Uso: ${id}=<carpeta del repo>`);
  const rol = leer(repo, 'src/hooks/useUserRole.ts', 'src/hooks/useUserRole.tsx');
  const permisos = leer(repo, 'src/components/usuarios/permisosSecciones.ts');
  const soloEdicion = leer(repo, 'src/components/usuarios/seccionesSoloEdicion.ts');
  const tipos = leer(repo, 'src/components/usuarios/tiposUsuario.ts');
  const inicio = leer(repo, 'src/lib/seccionInicio.ts');
  // Las que son solo del super admin no se dan desde Usuarios.
  const soloSuper = claves(bloque(rol, 'export const SECCIONES_SOLO_SUPER_ADMIN', ']'), /"([a-z_]+)"/g);
  const secciones = claves(bloque(rol, 'export const SECTIONS', '] as const'), /\{\s*key:\s*"([a-z_]+)"/g).filter((c) => !soloSuper.includes(c));
  igual('secciones', id, secciones, perfil.secciones.map((s) => s.clave));
  igual('interruptor único', id, claves(bloque(permisos, 'SECCIONES_UN_INTERRUPTOR', '};'), /^\s*([a-z_]+):\s*\{\s*etiqueta/gm).sort(), perfil.secciones.filter((s) => s.interruptor).map((s) => s.clave).sort());
  igual('fuera del rol', id, claves(bloque(permisos, 'SECCIONES_FUERA_DEL_ROL = new Set', ');'), /"([a-z_]+)"/g).filter((c) => secciones.includes(c)).sort(), perfil.secciones.filter((s) => s.fueraDelRol).map((s) => s.clave).sort());
  igual('solo edición', id, claves(bloque(soloEdicion, 'SECCIONES_SOLO_EDICION', ';'), /"([a-z_]+)"/g).sort(), perfil.secciones.filter((s) => s.soloEdicion).map((s) => s.clave).sort());
  igual('tipos de usuario', id, claves(bloque(tipos, 'TIPOS_USUARIO', '];'), /id:\s*"([a-z_]+)"/g), perfil.tipos.map((t) => t.id));
  igual('pantallas de inicio', id, claves(bloque(inicio, 'OPCIONES_INICIO', '];'), /clave:\s*"([a-z_]+)"/g), perfil.inicio.map((o) => o.clave));
}
if (fallos) {
  console.log(`\n${fallos} diferencia(s): actualiza lib/perfiles-paneles.js.`);
  process.exit(1);
}
