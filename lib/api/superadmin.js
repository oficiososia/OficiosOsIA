// Ajustes → «Superadmin de clientes»: el panel actúa sobre el Supabase, el GitHub y el Vercel de
// un cliente con las credenciales que el navegador ha leído del .env del portátil. Nada se guarda:
// llegan en cada petición (POST, por HTTPS y con la sesión del panel) y se usan solo para esa llamada.
//   POST {accion: 'estado', credenciales}                         → salud de Supabase, repo y PRs, último despliegue.
//   POST {accion: 'variables', credenciales}                      → variables de Vercel (sin sus valores).
//   POST {accion: 'guardarVariable', credenciales, nombre, valor, entornos}
//   POST {accion: 'borrarVariable', credenciales, variableId}
//   POST {accion: 'redesplegar', credenciales}
//   POST {accion: 'sql', credenciales, sql}
//   POST {accion: 'fusionar', credenciales, numero}
import { ErrorPeticion, json, leerJson, rutaPanel } from '../http.js';
import {
  borrarVariableVercel, ErrorServicio, estado, fusionarPr, guardarVariableVercel, lanzarSql, redesplegar, variablesVercel,
} from '../superadmin.js';

const ACCIONES = {
  estado: (c) => estado(c.credenciales),
  variables: async (c) => ({ variables: await variablesVercel(c.credenciales) }),
  guardarVariable: async (c) => ({ variable: await guardarVariableVercel(c.credenciales, c) }),
  borrarVariable: async (c) => ({ borrada: await borrarVariableVercel(c.credenciales, c) }),
  redesplegar: async (c) => ({ despliegue: await redesplegar(c.credenciales) }),
  sql: (c) => lanzarSql(c.credenciales, c),
  fusionar: (c) => fusionarPr(c.credenciales, c),
};

export default rutaPanel({
  async POST(request) {
    const cuerpo = await leerJson(request);
    const accion = Object.hasOwn(ACCIONES, cuerpo?.accion) ? ACCIONES[cuerpo.accion] : null;
    if (!accion) throw new ErrorPeticion('Acción desconocida.');
    try {
      return json(await accion(cuerpo));
    } catch (error) {
      // Un fallo del servicio del cliente no es un fallo del panel: se enseña tal cual.
      if (error instanceof ErrorServicio) return json({ error: error.message, servicio: error.servicio }, 502);
      throw error;
    }
  },
});
