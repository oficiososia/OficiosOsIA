// Vista «APIs»: el gasto del mes en la API de Claude de cada cuenta configurada en Vercel.
// Las claves de administrador se quedan en el servidor; aquí solo salen importes.
import { json, rutaPanel } from '../http.js';
import { cuentasConfiguradas, gastoCuenta } from '../gasto-claude.js';

export default rutaPanel({
  async GET(request) {
    const forzar = new URL(request.url).searchParams.get('recargar') === '1';
    const cuentas = cuentasConfiguradas();
    const avisos = cuentas.length
      ? []
      : ['Aún no hay ninguna cuenta de Claude conectada. En Vercel, añade CLAUDE_ADMIN_1_NOMBRE, CLAUDE_ADMIN_1_CLAVE (clave de administrador, sk-ant-admin…) y, si quieres, CLAUDE_ADMIN_1_LIMITE (dólares al mes); lo mismo con _2_ para la segunda cuenta.'];
    const ahora = new Date();
    return json({ avisos, cuentas: await Promise.all(cuentas.map((c) => gastoCuenta(c, { ahora, forzar }))) });
  },
});
