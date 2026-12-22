// Construye los paquetes de «Clientes › Informes»: el código de informes del Super Admin de cada
// cliente (registro, fuentes, modelos, diapositivas y PDF), tal cual, empaquetado para el panel.
//
//   node scripts/informes.mjs casatomas=../admin-casatomas cristaleriabv=../admin-cristaleriabv
//
// Cada ruta es una copia del repositorio del admin del cliente con `npm ci` hecho (el paquete usa
// su esbuild y sus dependencias). Sale a site/panel/informes/<cliente>/ y se sube al repositorio:
// Vercel no construye nada. Hay que volver a lanzarlo cuando cambien los informes del cliente.
import { createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const comun = path.join(raiz, 'informes', 'comun');
const CLIENTES = ['casatomas', 'cristaleriabv'];

// Módulos del admin del cliente que en el panel se cambian por los del panel.
function sustituciones(src) {
  return [
    [/^@\/integrations\/supabase\/client$/, path.join(comun, 'supabase.ts')],
    [/^@\/components\/ui\/button$/, path.join(comun, 'ui.tsx')],
    [/^@\/components\/facturas\/shared\/VisorPdf$/, path.join(comun, 'ui.tsx')],
    [/^react-router-dom$/, path.join(comun, 'router.tsx')],
    [/^@\/hooks\/(useAuth|useSuperAdmin)$/, path.join(comun, 'sesion.tsx')],
  ];
}
const POR_SESION = /[\\/]hooks[\\/](useAuth|useSuperAdmin)\.tsx$/;
const POR_RUTA = [/[\\/]components[\\/]informes[\\/]MarcoInforme\.tsx$/, /[\\/]DiapositivaEscalada\.tsx$/];

const EXTENSIONES = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.tsx', '/index.js'];
function rutaExacta(base) {
  for (const ext of EXTENSIONES) {
    const p = base + ext;
    if (!existsSync(p) || !statSync(p).isFile()) continue;
    if (readdirSync(path.dirname(p)).includes(path.basename(p))) return p;
  }
  return null;
}

function plugin(src) {
  const cambios = sustituciones(src);
  return {
    name: 'informes-panel',
    setup(build) {
      // Los estilos del admin del cliente no entran en el panel (las diapositivas llevan los suyos en línea).
      build.onResolve({ filter: /\.css$/ }, (args) => ({ path: args.path, namespace: 'sin-css' }));
      build.onLoad({ filter: /.*/, namespace: 'sin-css' }, () => ({ contents: '', loader: 'js' }));
      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.pluginData?.yaResuelto) return undefined;
        const desdeRouter = args.importer.endsWith(`${path.sep}router.tsx`);
        for (const [patron, destino] of cambios) if (patron.test(args.path) && !desdeRouter) return { path: destino };
        let ruta = args.path;
        if (ruta.startsWith('@/')) ruta = path.join(src, ruta.slice(2));
        else if (!ruta.startsWith('.')) return undefined;
        else ruta = path.resolve(args.resolveDir, ruta);
        // Ruta exacta (con mayúsculas y minúsculas): el admin tiene precioCompraVino.ts y PrecioCompraVino.tsx.
        const exacta = rutaExacta(ruta);
        if (exacta) {
          if (POR_SESION.test(exacta)) return { path: path.join(comun, 'sesion.tsx') };
          if (POR_RUTA.some((p) => p.test(exacta))) return { path: path.join(comun, 'ui.tsx') };
          return { path: exacta };
        }
        const r = await build.resolve(ruta, { kind: args.kind, resolveDir: args.resolveDir, importer: args.importer, pluginData: { yaResuelto: true } });
        if (r.errors.length) return { errors: r.errors };
        if (POR_RUTA.some((p) => p.test(r.path))) return { path: path.join(comun, 'ui.tsx') };
        return r;
      });
    },
  };
}

async function construir(cliente, repo) {
  const src = path.join(repo, 'src');
  if (!existsSync(path.join(src, 'lib', 'informes', 'registro.ts'))) throw new Error(`${repo} no parece el admin de ${cliente}.`);
  const require = createRequire(path.join(repo, 'package.json'));
  const esbuild = require('esbuild');
  const salida = path.join(raiz, 'site', 'panel', 'informes', cliente);
  rmSync(salida, { recursive: true, force: true });
  const commit = execFileSync('git', ['-C', repo, 'rev-parse', '--short', 'HEAD']).toString().trim();
  const r = await esbuild.build({
    entryPoints: { informes: path.join(comun, 'entrada.tsx') },
    outdir: salida,
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'browser',
    target: ['es2020'],
    minify: true,
    sourcemap: false,
    legalComments: 'none',
    jsx: 'automatic',
    nodePaths: [path.join(repo, 'node_modules')],
    tsconfig: path.join(repo, 'tsconfig.app.json'),
    loader: { '.woff2': 'file', '.png': 'file', '.svg': 'file', '.jpg': 'file', '.webp': 'file' },
    assetNames: '[name]-[hash]',
    chunkNames: 'trozo-[hash]',
    publicPath: `/panel/informes/${cliente}`,
    define: {
      'import.meta.env.VITE_SUPABASE_URL': '"https://panel.oficiososia"',
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': '"panel-oficiososia"',
      'import.meta.env.VITE_SUPABASE_ANON_KEY': '"panel-oficiososia"',
      'import.meta.env.MODE': '"production"',
      'import.meta.env.PROD': 'true',
      'import.meta.env.DEV': 'false',
      'import.meta.env': '{}',
      'process.env.NODE_ENV': '"production"',
    },
    plugins: [plugin(src), {
      // «fuente.woff2?url» de Vite: la dirección del fichero.
      name: 'url-vite',
      setup(build) {
        build.onResolve({ filter: /\?url$/ }, async (args) => {
          const limpio = args.path.replace(/\?url$/, '');
          if (limpio.startsWith('.') || limpio.startsWith('/')) return { path: path.resolve(args.resolveDir, limpio), namespace: 'url-vite' };
          return { path: createRequire(path.join(args.resolveDir, 'x.js')).resolve(limpio), namespace: 'url-vite' };
        });
        build.onLoad({ filter: /.*/, namespace: 'url-vite' }, (args) => ({ contents: readFileSync(args.path), loader: 'file' }));
      },
    }],
    metafile: true,
    logLevel: 'warning',
  });
  if (process.env.METAFILE) writeFileSync(process.env.METAFILE, JSON.stringify(r.metafile));
  writeFileSync(path.join(salida, 'VERSION'), `${cliente} · admin ${commit} · ${new Date().toISOString().slice(0, 10)}\n`);
  const kb = Object.values(r.metafile.outputs).reduce((s, o) => s + o.bytes, 0) / 1024;
  console.log(`${cliente}: admin ${commit}, ${Object.keys(r.metafile.outputs).length} ficheros, ${Math.round(kb)} KB`);
  return r;
}

const pedidos = process.argv.slice(2).map((a) => a.split('='));
if (!pedidos.length || pedidos.some(([c, r]) => !CLIENTES.includes(c) || !r)) {
  console.error(`Uso: node scripts/informes.mjs ${CLIENTES.map((c) => `${c}=<ruta del admin>`).join(' ')}`);
  process.exit(1);
}
for (const [cliente, repo] of pedidos) await construir(cliente, path.resolve(repo));
