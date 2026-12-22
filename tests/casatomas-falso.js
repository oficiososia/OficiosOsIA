// Base de Casa Tomás de mentira para las pruebas (y para ver el apartado en el navegador): la API
// de Supabase (para sacar la clave secreta con el token sbp_) y lo justo de PostgREST.
export const REF = 'casatomascasatomas12';
export const TOKEN = `sbp_${'c'.repeat(40)}`;
export const CLAVE = 'sb_secret_casatomas0123456789abcdefghij';
export const CRED = { SUPABASE_URL: `https://${REF}.supabase.co`, SUPABASE_ACCESS_TOKEN: TOKEN };
export const P1 = '11111111-1111-4111-8111-111111111111';
export const B1 = '22222222-2222-4222-8222-222222222222';
export const C1 = '33333333-3333-4333-8333-333333333333';
export const E1 = '44444444-4444-4444-8444-444444444444';
export const E2 = '55555555-5555-4555-8555-555555555555';
export const L1 = '66666666-6666-4666-8666-666666666666';
export const ahora = new Date().toISOString();

// PostgREST de mentira: eq/gte/in, or=(…ilike…), select, insertar, actualizar y borrar.
function cumple(fila, columna, condicion) {
  const i = condicion.indexOf('.');
  const op = condicion.slice(0, i);
  const valor = decodeURIComponent(condicion.slice(i + 1));
  const v = fila[columna];
  if (op === 'eq') return String(v ?? '') === valor;
  if (op === 'gte') return String(v ?? '') >= valor;
  if (op === 'in') return valor.replace(/^\(|\)$/g, '').split(',').includes(String(v));
  if (op === 'ilike') return String(v ?? '').toLowerCase().includes(valor.replace(/\*/g, '').toLowerCase());
  throw new Error(`Filtro no simulado: ${columna}=${condicion}`);
}

export function baseCasaTomas(tablas = {}) {
  const llamadas = [];
  const datos = {
    pedidos_ecommerce: [
      { id: P1, numero_pedido: 'CT-001', nombre_completo: 'Ana Pérez', email: 'ana@ejemplo.es', total: 42.5, estado: 'pendiente', pagado: false, tipo_venta: 'online', created_at: ahora },
      { id: '77777777-7777-4777-8777-777777777777', numero_pedido: 'CT-002', nombre_completo: 'Luis', total: 10, estado: 'cancelado', pagado: true, tipo_venta: 'presencial', created_at: ahora },
    ],
    lineas_pedido: [{ id: 'l1', pedido_id: P1, nombre_producto: 'Rioja', producto_tipo: 'bebida', cantidad: 2, precio_unitario: 21.25, total_linea: 42.5, created_at: ahora }],
    vista_productos_vendidos: [{ nombre_producto: 'Rioja', producto_tipo: 'bebida', unidades_vendidas: 2, total_ingresos: 42.5 }],
    vista_stock_consolidado: [{ id: B1, nombre: 'Rioja', tipo: 'bebida', stock: 3, activado: true }, { id: C1, nombre: 'Jamón', tipo: 'comida', stock: 20, activado: true }],
    BebidasVENTA: [{ id: B1, nombre: 'Rioja', categoria: 'Vinos Tintos', precio_eur: 21.25, stock: 3, activado: true }],
    ComidaVENTA: [{ id: C1, nombre: 'Jamón', categoria: 'Jamón', precio_eur: 90, stock: 20, activado: true }],
    movimientos_stock: [],
    phone_system_config: [{ restaurant_id: 'default', restaurant_name: 'Casa Tomás', mode: 'human', schedule_enabled: false, schedule: [], bot_responses: { transfer_call: 'Te paso' } }],
    call_logs: [
      { id: L1, started_at: ahora, call_type: 'bot', duration_seconds: 120, success_evaluation: 'Pass', cost_total_eur: 0.3, sentiment: 'positive', ended_reason: 'customer-ended-call', structured_data: { intent: 'reservar', reserva_creada: 'true' } },
      { id: '88888888-8888-4888-8888-888888888888', started_at: ahora, call_type: 'human', duration_seconds: 60, success_evaluation: 'Fail', cost_total_eur: 0.1, structured_data: { intent: 'info', transferido_a_humano: true, motivo_fallo: 'sin hueco' } },
    ],
    notificaciones_dashboard: [{ id: 'n1', tipo: 'llamada', titulo: 'Llamada perdida', created_at: ahora }],
    espacios_reserva: [
      { id: E1, nombre: 'Salón', capacidad_maxima: 40, activa: true, caracteristicas: { marca: 'casa_tomas' } },
      { id: E2, nombre: 'Terraza Touza', capacidad_maxima: 30, activa: true, caracteristicas: { marca: 'touza' } },
      { id: '99999999-9999-4999-8999-999999999999', nombre: 'Reservado', capacidad_maxima: 12, activa: true, caracteristicas: { privada: true } },
    ],
    mesas: [{ espacio_id: E1, capacidad: 4, activa: true, is_merged: false }, { espacio_id: E1, capacidad: 8, activa: true, is_merged: true }],
    planos_espacio: [{ espacio_id: E1 }],
    configBotWeb: [{ id: 'b-es', idioma: 'es', tono: 'Cercano', mensaje_bienvenida: 'Hola', updated_at: ahora }],
    chat_web_config: [{ id: true, activo: true, max_req_dia: 500, presupuesto_dia_usd: 2 }],
    chat_web_uso_diario: [{ dia: ahora.slice(0, 10), peticiones: 12, conversaciones: 3, rechazadas: 1, coste_usd: 0.05 }],
    ...tablas,
  };
  globalThis.fetch = async (url, opciones = {}) => {
    const u = new URL(url);
    const metodo = opciones.method || 'GET';
    const cuerpo = opciones.body ? JSON.parse(opciones.body) : null;
    llamadas.push({ host: u.host, tabla: u.pathname.replace('/rest/v1/', ''), metodo, cuerpo, ruta: u.pathname + u.search });
    if (u.host === 'api.supabase.com') {
      if (opciones.headers.Authorization !== `Bearer ${TOKEN}`) return Response.json({ message: 'Unauthorized' }, { status: 401 });
      return Response.json([{ type: 'secret', name: 'default', api_key: CLAVE }]);
    }
    if (opciones.headers.apikey !== CLAVE) return Response.json({ message: 'Invalid API key' }, { status: 401 });
    const tabla = u.pathname.replace('/rest/v1/', '');
    if (!(tabla in datos)) return Response.json({ message: `relation "public.${tabla}" does not exist` }, { status: 404 });
    const filtros = [...u.searchParams.entries()].filter(([k]) => !['select', 'order', 'limit'].includes(k));
    const pasa = (f) => filtros.every(([k, v]) => (k === 'or'
      ? decodeURIComponent(v).replace(/^\(|\)$/g, '').split(',').some((p) => { const i = p.indexOf('.'); return cumple(f, p.slice(0, i), p.slice(i + 1)); })
      : cumple(f, k, v)));
    if (metodo === 'POST') {
      const nueva = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...cuerpo };
      datos[tabla].push(nueva);
      return Response.json([nueva], { status: 201 });
    }
    const elegidas = datos[tabla].filter(pasa);
    if (metodo === 'PATCH') { elegidas.forEach((f) => Object.assign(f, cuerpo)); return Response.json(elegidas); }
    if (metodo === 'DELETE') { datos[tabla] = datos[tabla].filter((f) => !pasa(f)); return new Response(null, { status: 204 }); }
    return Response.json(elegidas);
  };
  return { datos, llamadas };
}

