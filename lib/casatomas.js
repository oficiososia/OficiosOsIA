// Módulos propios de Casa Tomás gestionados desde OficiosOsIA: Ecommerce (pedidos, productos, stock
// y ventas), Asistente telefónico (modo bot/persona, horario, textos del bot y llamadas), Espacios
// (las salas del restaurante y su aforo) y Bot web (textos por idioma y protección del chat).
// Antes vivían en el Super Admin del panel de Casa Tomás; ahora se leen y escriben aquí, en su base
// de datos, con la clave secreta que se saca de su .env (ver `abrirCliente` en lib/clientes.js).
// Cada función recibe `db` (rest/contar de su Supabase) y devuelve JSON listo para el navegador.
import { ErrorPeticion } from './http.js';
import { eq } from './supabase.js';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v, que = 'el registro') => {
  if (typeof v !== 'string' || !ID.test(v)) throw new ErrorPeticion(`Falta ${que}.`);
  return v;
};
const texto = (v, max = 2000) => {
  const t = String(v ?? '').trim();
  if (t.length > max) throw new ErrorPeticion(`Un texto pasa de ${max} caracteres.`);
  return t;
};
const textoONull = (v, max) => texto(v, max) || null;
const numero = (v, { min = 0, max = 1e7, entero = false, que = 'El número' } = {}) => {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n < min || n > max || (entero && !Number.isInteger(n))) {
    throw new ErrorPeticion(`${que} tiene que estar entre ${min} y ${max}${entero ? ' (sin decimales)' : ''}.`);
  }
  return n;
};
const suma = (filas, campo) => filas.reduce((s, f) => s + (Number(f[campo]) || 0), 0);
const redondear = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

// ═══════════════════════ Ecommerce ═══════════════════════

export const ESTADOS_PEDIDO = ['pendiente', 'confirmado', 'preparando', 'enviado', 'entregado', 'cancelado', 'devuelto'];
const NO_CUENTAN = new Set(['cancelado', 'devuelto']);
// Las dos tablas del catálogo de venta (vinos y licores; embutidos y quesos).
const TABLA_PRODUCTO = { bebida: 'BebidasVENTA', comida: 'ComidaVENTA' };
const tablaDe = (tipo) => {
  if (!Object.hasOwn(TABLA_PRODUCTO, tipo)) throw new ErrorPeticion('El tipo de producto es «bebida» o «comida».');
  return TABLA_PRODUCTO[tipo];
};
const STOCK_BAJO = 5;

// Lunes como primer día de la semana, como en el panel de Casa Tomás.
function inicios(ahora) {
  const hoy = new Date(ahora);
  hoy.setHours(0, 0, 0, 0);
  const semana = new Date(hoy);
  semana.setDate(hoy.getDate() - ((hoy.getDay() + 6) % 7));
  const mes = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
  return { hoy, semana, mes };
}

export async function ecommerceResumen(db, { ahora = new Date() } = {}) {
  const desde = new Date(ahora.getTime() - 92 * 86400000).toISOString();
  const [pedidos, masVendidos, stock] = await Promise.all([
    db.rest(`pedidos_ecommerce?select=id,total,estado,created_at,tipo_venta&created_at=gte.${desde}&order=created_at.desc&limit=5000`),
    db.rest('vista_productos_vendidos?select=*&order=unidades_vendidas.desc.nullslast&limit=10'),
    db.rest('vista_stock_consolidado?select=*&order=stock.asc.nullsfirst'),
  ]);
  const activos = pedidos.filter((p) => !NO_CUENTAN.has(p.estado || ''));
  const { hoy, semana, mes } = inicios(ahora);
  const tramo = (desdeFecha) => {
    const filas = activos.filter((p) => new Date(p.created_at) >= desdeFecha);
    return { ventas: redondear(suma(filas, 'total')), pedidos: filas.length };
  };
  const delMes = activos.filter((p) => new Date(p.created_at) >= mes);
  // Ventas por día de los últimos 30 días (con los días sin ventas a 0).
  const porDia = new Map();
  for (let i = 29; i >= 0; i -= 1) {
    const d = new Date(hoy.getTime() - i * 86400000);
    porDia.set(d.toLocaleDateString('sv-SE'), { fecha: d.toLocaleDateString('sv-SE'), ventas: 0, pedidos: 0 });
  }
  for (const p of activos) {
    const dia = porDia.get(new Date(p.created_at).toLocaleDateString('sv-SE'));
    if (dia) { dia.ventas = redondear(dia.ventas + (Number(p.total) || 0)); dia.pedidos += 1; }
  }
  return {
    hoy: tramo(hoy),
    semana: tramo(semana),
    mes: tramo(mes),
    ticketMedio: delMes.length ? redondear(suma(delMes, 'total') / delMes.length) : 0,
    pendientes: pedidos.filter((p) => p.estado === 'pendiente').length,
    porDia: [...porDia.values()],
    masVendidos: masVendidos.map((p) => ({ nombre: p.nombre_producto, tipo: p.producto_tipo, unidades: Number(p.unidades_vendidas) || 0, ingresos: redondear(Number(p.total_ingresos) || 0) })),
    stockBajo: stock.filter((s) => s.activado !== false && (Number(s.stock) || 0) <= STOCK_BAJO)
      .map((s) => ({ id: s.id, tipo: s.tipo, nombre: s.nombre, stock: Number(s.stock) || 0 })),
  };
}

const COLUMNAS_PEDIDO = 'id,numero_pedido,numero_ticket,nombre_completo,email,telefono,total,estado,pagado,metodo_pago,tipo_venta,created_at';

export async function pedidos(db, { estado = '', tipo = '', buscar = '' } = {}) {
  const filtros = [];
  if (estado) {
    if (!ESTADOS_PEDIDO.includes(estado)) throw new ErrorPeticion('Estado de pedido desconocido.');
    filtros.push(`estado=${eq(estado)}`);
  }
  if (tipo) {
    if (!['online', 'presencial'].includes(tipo)) throw new ErrorPeticion('El tipo de venta es «online» o «presencial».');
    filtros.push(`tipo_venta=${eq(tipo)}`);
  }
  const q = texto(buscar, 80).replace(/[(),*]/g, ' ').trim();
  if (q) {
    const patron = encodeURIComponent(`*${q}*`);
    filtros.push(`or=(numero_pedido.ilike.${patron},nombre_completo.ilike.${patron},email.ilike.${patron},numero_ticket.ilike.${patron})`);
  }
  const filas = await db.rest(`pedidos_ecommerce?select=${COLUMNAS_PEDIDO}${filtros.map((f) => `&${f}`).join('')}&order=created_at.desc&limit=300`);
  return filas.map((p) => ({ ...p, total: Number(p.total) || 0 }));
}

export async function pedido(db, { pedidoId } = {}) {
  const pid = id(pedidoId, 'el pedido');
  const [[fila], lineas] = await Promise.all([
    db.rest(`pedidos_ecommerce?select=*&id=${eq(pid)}`),
    db.rest(`lineas_pedido?select=id,nombre_producto,producto_tipo,cantidad,precio_unitario,total_linea&pedido_id=${eq(pid)}&order=created_at.asc`),
  ]);
  if (!fila) throw new ErrorPeticion('Ese pedido ya no existe.', 404);
  return { ...fila, lineas };
}

export async function cambiarEstadoPedido(db, { pedidoId, estado } = {}) {
  const pid = id(pedidoId, 'el pedido');
  if (!ESTADOS_PEDIDO.includes(estado)) throw new ErrorPeticion('Estado de pedido desconocido.');
  const cambios = { estado };
  if (estado === 'enviado') cambios.fecha_envio = new Date().toISOString();
  if (estado === 'entregado') cambios.fecha_entrega = new Date().toISOString();
  const [fila] = await db.rest(`pedidos_ecommerce?id=${eq(pid)}&select=${COLUMNAS_PEDIDO}`, { method: 'PATCH', body: cambios, prefer: 'return=representation' });
  if (!fila) throw new ErrorPeticion('Ese pedido ya no existe.', 404);
  return fila;
}

export async function guardarSeguimientoPedido(db, { pedidoId, notasInternas, transportista, numeroSeguimiento, pagado } = {}) {
  const pid = id(pedidoId, 'el pedido');
  const cambios = {
    notas_internas: textoONull(notasInternas, 4000),
    transportista: textoONull(transportista, 120),
    numero_seguimiento: textoONull(numeroSeguimiento, 120),
  };
  if (typeof pagado === 'boolean') {
    cambios.pagado = pagado;
    if (pagado) cambios.fecha_pago = new Date().toISOString();
  }
  const [fila] = await db.rest(`pedidos_ecommerce?id=${eq(pid)}&select=id`, { method: 'PATCH', body: cambios, prefer: 'return=representation' });
  if (!fila) throw new ErrorPeticion('Ese pedido ya no existe.', 404);
  return pedido(db, { pedidoId: pid });
}

const COLUMNAS_PRODUCTO = {
  bebida: 'id,nombre,categoria,descripcion,precio_eur,precio_coste,stock,activado,featured,imagen_url,orden,denominacion_origen,ubicacion_region,ubicacion_pais',
  comida: 'id,nombre,categoria,descripcion,precio_eur,precio_coste,stock,activado,featured,imagen_url,orden,origen,peso',
};

export async function productos(db, { tipo = 'bebida' } = {}) {
  const tabla = tablaDe(tipo);
  const filas = await db.rest(`${tabla}?select=${COLUMNAS_PRODUCTO[tipo]}&order=categoria.asc.nullslast,orden.asc.nullslast,nombre.asc`);
  return filas.map((p) => ({ ...p, tipo }));
}

export function validarProducto(tipo, c = {}) {
  tablaDe(tipo);
  const nombre = texto(c.nombre, 200);
  if (!nombre) throw new ErrorPeticion('Pon el nombre del producto.');
  const fila = {
    nombre,
    categoria: textoONull(c.categoria, 120),
    descripcion: textoONull(c.descripcion, 4000),
    precio_eur: numero(c.precio_eur, { max: 100000, que: 'El precio' }),
    precio_coste: numero(c.precio_coste, { max: 100000, que: 'El coste' }),
    activado: c.activado !== false,
    featured: c.featured === true,
    imagen_url: textoONull(c.imagen_url, 1000),
    orden: numero(c.orden, { max: 100000, entero: true, que: 'El orden' }),
  };
  if (fila.imagen_url && !/^https:\/\//i.test(fila.imagen_url)) throw new ErrorPeticion('La imagen tiene que ser una dirección https://.');
  if (tipo === 'bebida') {
    fila.denominacion_origen = textoONull(c.denominacion_origen, 200);
    fila.ubicacion_region = textoONull(c.ubicacion_region, 200);
    fila.ubicacion_pais = textoONull(c.ubicacion_pais, 200);
  } else {
    fila.origen = textoONull(c.origen, 200);
    fila.peso = textoONull(c.peso, 60);
  }
  return fila;
}

export async function guardarProducto(db, { tipo, productoId, producto } = {}) {
  const tabla = tablaDe(tipo);
  const fila = validarProducto(tipo, producto);
  if (productoId) {
    const [editado] = await db.rest(`${tabla}?id=${eq(id(productoId, 'el producto'))}&select=${COLUMNAS_PRODUCTO[tipo]}`, { method: 'PATCH', body: fila, prefer: 'return=representation' });
    if (!editado) throw new ErrorPeticion('Ese producto ya no existe.', 404);
    return { ...editado, tipo };
  }
  // El stock de un producto nuevo empieza en 0: se sube con una entrada (queda en el historial).
  const [creado] = await db.rest(`${tabla}?select=${COLUMNAS_PRODUCTO[tipo]}`, { method: 'POST', body: { ...fila, stock: 0 }, prefer: 'return=representation' });
  return { ...creado, tipo };
}

export async function borrarProducto(db, { tipo, productoId } = {}) {
  const tabla = tablaDe(tipo);
  await db.rest(`${tabla}?id=${eq(id(productoId, 'el producto'))}`, { method: 'DELETE' });
  return true;
}

export const TIPOS_MOVIMIENTO = ['entrada', 'salida', 'ajuste', 'devolucion'];

// Igual que en el panel de Casa Tomás: se cambia el stock del producto y se apunta el movimiento.
export async function moverStock(db, { tipo, productoId, movimiento, cantidad, motivo } = {}, usuario = '') {
  const tabla = tablaDe(tipo);
  const pid = id(productoId, 'el producto');
  if (!TIPOS_MOVIMIENTO.includes(movimiento)) throw new ErrorPeticion('Movimiento desconocido.');
  const n = numero(cantidad, { min: movimiento === 'ajuste' ? 0 : 1, max: 100000, entero: true, que: 'La cantidad' });
  if (n == null) throw new ErrorPeticion('Pon la cantidad.');
  const [producto] = await db.rest(`${tabla}?select=id,nombre,stock&id=${eq(pid)}`);
  if (!producto) throw new ErrorPeticion('Ese producto ya no existe.', 404);
  const anterior = Number(producto.stock) || 0;
  const nuevo = movimiento === 'ajuste' ? n
    : movimiento === 'salida' ? Math.max(0, anterior - n)
      : anterior + n;
  await db.rest(`${tabla}?id=${eq(pid)}`, { method: 'PATCH', body: { stock: nuevo } });
  const porDefecto = { entrada: 'Entrada de mercancía', salida: 'Salida de mercancía', ajuste: 'Ajuste manual de inventario', devolucion: 'Devolución' };
  await db.rest('movimientos_stock', {
    method: 'POST',
    body: {
      producto_id: pid,
      producto_tipo: tipo,
      tipo_movimiento: movimiento,
      cantidad: n,
      stock_anterior: anterior,
      stock_nuevo: nuevo,
      motivo: textoONull(motivo, 500) || porDefecto[movimiento],
      referencia: usuario ? `OficiosOsIA · ${String(usuario).slice(0, 60)}` : 'OficiosOsIA',
    },
  });
  return { productoId: pid, nombre: producto.nombre, anterior, nuevo };
}

export async function movimientosStock(db) {
  const [movimientos, stock] = await Promise.all([
    db.rest('movimientos_stock?select=id,producto_id,producto_tipo,tipo_movimiento,cantidad,stock_anterior,stock_nuevo,motivo,referencia,created_at&order=created_at.desc&limit=150'),
    db.rest('vista_stock_consolidado?select=id,nombre'),
  ]);
  const nombres = new Map(stock.map((s) => [s.id, s.nombre]));
  return movimientos.map((m) => ({ ...m, nombre: nombres.get(m.producto_id) || '(producto borrado)' }));
}

// ═══════════════════════ Asistente telefónico ═══════════════════════

const RESTAURANTE = 'restaurant_id=eq.default';
export const MODOS = ['bot', 'human'];
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

async function configTelefono(db) {
  const [config] = await db.rest(`phone_system_config?select=*&${RESTAURANTE}`);
  if (!config) throw new ErrorPeticion('Casa Tomás no tiene configurado el asistente telefónico (falta su fila en phone_system_config).', 404);
  return config;
}

// Métricas del periodo, como el panel de Casa Tomás (get_call_logs_analytics), hechas aquí.
export function metricasLlamadas(llamadas) {
  const total = llamadas.length;
  const si = (v) => ['true', 't', '1'].includes(String(v ?? '').toLowerCase());
  const pct = (n) => (total ? redondear((100 * n) / total, 1) : 0);
  const contar = (clave) => {
    const m = new Map();
    for (const l of llamadas) { const k = clave(l) || 'sin dato'; m.set(k, (m.get(k) || 0) + 1); }
    return [...m.entries()].map(([nombre, n]) => ({ nombre, n })).sort((a, b) => b.n - a.n);
  };
  const porDia = new Map();
  for (const l of llamadas) {
    const dia = String(l.started_at || l.created_at || '').slice(0, 10);
    if (dia) porDia.set(dia, (porDia.get(dia) || 0) + 1);
  }
  return {
    total,
    duracionMedia: total ? Math.round(suma(llamadas, 'duration_seconds') / total) : 0,
    costeEur: redondear(suma(llamadas, 'cost_total_eur')),
    exito: pct(llamadas.filter((l) => l.success_evaluation === 'Pass').length),
    reservas: pct(llamadas.filter((l) => si(l.structured_data?.reserva_creada)).length),
    transferidas: pct(llamadas.filter((l) => si(l.structured_data?.transferido_a_humano)).length),
    porIntencion: contar((l) => l.structured_data?.intent),
    porMotivoFallo: contar((l) => l.structured_data?.motivo_fallo).filter((m) => m.nombre !== 'sin dato'),
    porSentimiento: contar((l) => l.sentiment),
    porFinal: contar((l) => l.ended_reason),
    porDia: [...porDia.entries()].sort().map(([fecha, n]) => ({ fecha, n })),
  };
}

const COLUMNAS_LLAMADA = 'id,started_at,created_at,caller_number,call_type,duration_seconds,ended_reason,sentiment,success_evaluation,summary,cost_total_eur,structured_data';

export async function asistente(db, { dias = 7, tipo = '' } = {}) {
  const d = numero(dias, { min: 1, max: 365, entero: true, que: 'El periodo' }) || 7;
  if (tipo && !MODOS.includes(tipo)) throw new ErrorPeticion('El tipo de llamada es «bot» o «human».');
  const desde = new Date(Date.now() - d * 86400000).toISOString();
  const [config, llamadas, alertas] = await Promise.all([
    configTelefono(db),
    db.rest(`call_logs?select=${COLUMNAS_LLAMADA}&started_at=gte.${desde}${tipo ? `&call_type=${eq(tipo)}` : ''}&order=started_at.desc&limit=2000`),
    db.rest('notificaciones_dashboard?select=id,titulo,mensaje,leida,created_at&tipo=eq.llamada&order=created_at.desc&limit=30').catch(() => []),
  ]);
  return {
    config: {
      modo: config.mode,
      nombre: config.restaurant_name,
      telefono: config.phone_number,
      desvio: config.forward_phone,
      direccion: config.address,
      horarioApertura: config.opening_hours,
      maxComensales: config.max_party_size,
      saludo: config.bot_greeting,
      horarioActivo: Boolean(config.schedule_enabled),
      horario: Array.isArray(config.schedule) ? config.schedule : [],
      respuestas: config.bot_responses && typeof config.bot_responses === 'object' ? config.bot_responses : {},
      actualizada: config.updated_at,
    },
    dias: d,
    metricas: metricasLlamadas(llamadas),
    llamadas: llamadas.slice(0, 200).map(({ structured_data: datos, ...l }) => ({
      ...l,
      reserva: ['true', 't', '1'].includes(String(datos?.reserva_creada ?? '').toLowerCase()),
    })),
    alertas,
  };
}

export async function llamada(db, { llamadaId } = {}) {
  const [fila] = await db.rest(`call_logs?select=*&id=${eq(id(llamadaId, 'la llamada'))}`);
  if (!fila) throw new ErrorPeticion('Esa llamada ya no existe.', 404);
  return fila;
}

const guardarTelefono = async (db, cambios) => {
  const [fila] = await db.rest(`phone_system_config?${RESTAURANTE}&select=restaurant_id`, { method: 'PATCH', body: cambios, prefer: 'return=representation' });
  if (!fila) throw new ErrorPeticion('Casa Tomás no tiene configurado el asistente telefónico.', 404);
  return true;
};

export async function cambiarModo(db, { modo } = {}) {
  if (!MODOS.includes(modo)) throw new ErrorPeticion('El modo es «bot» o «human».');
  await guardarTelefono(db, { mode: modo });
  return modo;
}

// Horario: un día por fila (0 = domingo) con sus franjas { start, end, mode }.
export function validarHorario(horario) {
  if (!Array.isArray(horario) || horario.length !== 7) throw new ErrorPeticion('El horario tiene que traer los 7 días.');
  return horario.map((dia, i) => {
    const franjas = Array.isArray(dia?.ranges) ? dia.ranges : [];
    if (franjas.length > 8) throw new ErrorPeticion('Como mucho 8 franjas por día.');
    return {
      day: i,
      ranges: franjas.map((f, j) => {
        if (!HORA.test(f?.start) || !HORA.test(f?.end)) throw new ErrorPeticion('Las horas van como 09:30.');
        if (f.start >= f.end) throw new ErrorPeticion('Cada franja tiene que acabar después de empezar.');
        if (!MODOS.includes(f.mode)) throw new ErrorPeticion('Cada franja la atiende el bot o una persona.');
        return { id: typeof f.id === 'string' && /^[\w-]{1,20}$/.test(f.id) ? f.id : `f${i}${j}`, start: f.start, end: f.end, mode: f.mode };
      }),
    };
  });
}

export async function guardarHorario(db, { activo, horario } = {}) {
  await guardarTelefono(db, { schedule_enabled: activo === true, schedule: validarHorario(horario) });
  return true;
}

export async function guardarRespuestas(db, { respuestas } = {}) {
  if (!respuestas || typeof respuestas !== 'object' || Array.isArray(respuestas)) throw new ErrorPeticion('Faltan los textos del bot.');
  const limpias = {};
  for (const [clave, valor] of Object.entries(respuestas)) {
    if (!/^[a-z_]{1,60}$/.test(clave)) throw new ErrorPeticion('Clave de texto desconocida.');
    const t = texto(valor, 1000);
    if (t) limpias[clave] = t;
  }
  await guardarTelefono(db, { bot_responses: limpias });
  return true;
}

export async function guardarDatosTelefono(db, c = {}) {
  const nombre = texto(c.nombre, 120);
  if (!nombre) throw new ErrorPeticion('Pon el nombre del restaurante.');
  await guardarTelefono(db, {
    restaurant_name: nombre,
    forward_phone: textoONull(c.desvio, 30),
    address: textoONull(c.direccion, 300),
    opening_hours: textoONull(c.horarioApertura, 500),
    max_party_size: numero(c.maxComensales, { min: 1, max: 200, entero: true, que: 'El máximo de comensales' }),
    bot_greeting: textoONull(c.saludo, 1000),
  });
  return true;
}

// ═══════════════════════ Espacios ═══════════════════════

// Solo las salas de Casa Tomás: las de Touza siguen en la base pero no admiten reservas.
const MARCA = 'casa_tomas';
const marcaDe = (e) => {
  const m = e?.caracteristicas && typeof e.caracteristicas === 'object' ? e.caracteristicas.marca : null;
  return typeof m === 'string' && m.trim() ? m.trim() : MARCA;
};
const esPrivada = (e) => e?.caracteristicas?.privada === true;

export async function espacios(db) {
  const [salas, mesas] = await Promise.all([
    db.rest('espacios_reserva?select=id,nombre,descripcion,capacidad_maxima,activa,caracteristicas,created_at&order=nombre.asc'),
    db.rest('mesas?select=espacio_id,capacidad,activa,is_merged'),
  ]);
  const lista = salas.filter((s) => marcaDe(s) === MARCA).map((s) => {
    const suyas = mesas.filter((m) => m.espacio_id === s.id && m.activa !== false && !m.is_merged);
    return {
      id: s.id,
      nombre: s.nombre,
      descripcion: s.descripcion,
      capacidad: Number(s.capacidad_maxima) || 0,
      activa: s.activa !== false,
      privada: esPrivada(s),
      mesas: suyas.length,
      plazasMesas: suma(suyas, 'capacidad'),
    };
  });
  // El aforo por turno es la suma de las salas activas, sin las privadas (van fuera de aforo).
  return { espacios: lista, aforo: suma(lista.filter((s) => s.activa && !s.privada), 'capacidad') };
}

export async function guardarEspacio(db, { espacioId, espacio = {} } = {}) {
  const nombre = texto(espacio.nombre, 120);
  if (!nombre) throw new ErrorPeticion('Pon el nombre del espacio.');
  const capacidad = numero(espacio.capacidad, { min: 1, max: 500, entero: true, que: 'La capacidad' });
  if (capacidad == null) throw new ErrorPeticion('Pon la capacidad del espacio.');
  const fila = { nombre, descripcion: textoONull(espacio.descripcion, 1000), capacidad_maxima: capacidad, activa: espacio.activa !== false };
  if (espacioId) {
    const eid = id(espacioId, 'el espacio');
    const [actual] = await db.rest(`espacios_reserva?select=caracteristicas&id=${eq(eid)}`);
    if (!actual) throw new ErrorPeticion('Ese espacio ya no existe.', 404);
    // Se conserva lo que ya tuviera (sala privada, plano…) y se marca como de Casa Tomás.
    fila.caracteristicas = { ...(actual.caracteristicas || {}), marca: MARCA };
    await db.rest(`espacios_reserva?id=${eq(eid)}`, { method: 'PATCH', body: fila });
    return eid;
  }
  const [creado] = await db.rest('espacios_reserva?select=id', { method: 'POST', body: { ...fila, caracteristicas: { marca: MARCA } }, prefer: 'return=representation' });
  return creado.id;
}

// Como en el panel de Casa Tomás: primero sus mesas y su plano, después la sala.
export async function borrarEspacio(db, { espacioId } = {}) {
  const eid = id(espacioId, 'el espacio');
  await db.rest(`mesas?espacio_id=${eq(eid)}`, { method: 'DELETE' });
  await db.rest(`planos_espacio?espacio_id=${eq(eid)}`, { method: 'DELETE' }).catch((error) => {
    if (!/does not exist|Could not find/i.test(error.message)) throw error;
  });
  await db.rest(`espacios_reserva?id=${eq(eid)}`, { method: 'DELETE' });
  return true;
}

// ═══════════════════════ Bot web ═══════════════════════

export const IDIOMAS_BOT = ['es', 'en', 'fr'];
const CAMPOS_BOT = ['tono', 'mensaje_bienvenida', 'platos_recomendados', 'vinos_recomendados', 'instrucciones_extra', 'frases_personalizadas'];
// Límites de la protección del chat: [mínimo, máximo, entero].
const LIMITES_PROTECCION = {
  max_req_dia: [0, 100000, true],
  max_req_ip_hora: [0, 10000, true],
  max_req_sesion_hora: [0, 10000, true],
  max_turnos: [1, 500, true],
  max_chars: [50, 20000, true],
  max_output_tokens: [50, 8000, true],
  duracion_max_min: [1, 1440, true],
  presupuesto_dia_usd: [0, 1000, false],
  alerta_pct: [1, 100, true],
};

export async function botWeb(db) {
  const desde = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const [filas, [proteccion = null] = [], uso] = await Promise.all([
    db.rest('configBotWeb?select=*'),
    db.rest('chat_web_config?select=*').catch(() => [null]),
    db.rest(`chat_web_uso_diario?select=*&dia=gte.${desde}&order=dia.desc`).catch(() => []),
  ]);
  const textos = Object.fromEntries(IDIOMAS_BOT.map((idioma) => {
    const fila = filas.find((f) => f.idioma === idioma);
    return [idioma, fila ? { ...Object.fromEntries(CAMPOS_BOT.map((c) => [c, fila[c] || ''])), actualizada: fila.updated_at } : null];
  }));
  return {
    textos,
    proteccion,
    uso: uso.map((u) => ({ ...u, coste_usd: redondear(Number(u.coste_usd) || 0, 4) })),
    uso30: {
      peticiones: suma(uso, 'peticiones'),
      conversaciones: suma(uso, 'conversaciones'),
      rechazadas: suma(uso, 'rechazadas'),
      costeUsd: redondear(suma(uso, 'coste_usd'), 2),
    },
  };
}

export async function guardarTextosBot(db, { idioma, textos = {} } = {}) {
  if (!IDIOMAS_BOT.includes(idioma)) throw new ErrorPeticion('Idioma desconocido.');
  const fila = Object.fromEntries(CAMPOS_BOT.map((c) => [c, texto(textos[c], c === 'instrucciones_extra' ? 8000 : 4000)]));
  const editadas = await db.rest(`configBotWeb?idioma=${eq(idioma)}&select=id`, { method: 'PATCH', body: fila, prefer: 'return=representation' });
  if (!editadas.length) await db.rest('configBotWeb', { method: 'POST', body: { ...fila, idioma } });
  return true;
}

export async function guardarProteccionBot(db, { proteccion = {} } = {}) {
  const cambios = {};
  if (typeof proteccion.activo === 'boolean') cambios.activo = proteccion.activo;
  for (const [campo, [min, max, entero]] of Object.entries(LIMITES_PROTECCION)) {
    // Un campo vacío se deja como estaba.
    if (proteccion[campo] === undefined || String(proteccion[campo]).trim() === '') continue;
    const n = numero(proteccion[campo], { min, max, entero, que: campo });
    cambios[campo] = n;
  }
  if (proteccion.telefono !== undefined) cambios.telefono = texto(proteccion.telefono, 30);
  if (proteccion.url_reservas !== undefined) {
    const url = textoONull(proteccion.url_reservas, 500);
    if (url && !/^https:\/\//i.test(url)) throw new ErrorPeticion('La página de reservas tiene que ser https://.');
    cambios.url_reservas = url;
  }
  if (!Object.keys(cambios).length) throw new ErrorPeticion('No hay nada que guardar.');
  const [fila] = await db.rest('chat_web_config?id=eq.true&select=*', { method: 'PATCH', body: cambios, prefer: 'return=representation' });
  if (!fila) throw new ErrorPeticion('Casa Tomás no tiene la protección del chat (falta su fila en chat_web_config).', 404);
  return fila;
}
