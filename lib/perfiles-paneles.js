// Cómo es la pantalla «Usuarios» del admin de cada cliente: sus secciones con «Ver» y «Puede
// editar», los tipos de usuario fijos y las pantallas que se pueden abrir al entrar. Es una copia de
// lo que hay en el código de cada admin, para gestionarlos desde Paneles › Usuarios igual que desde
// su Super Admin:
//   · Casa Tomás     → restcasatomascrevillent/admin-casatomas
//   · Cristalería BV → pablocandela15-droid/admin-cristaleriabv
// Ficheros de origen en cada repo: src/hooks/useUserRole.ts(x) (SECTIONS),
// src/components/usuarios/permisosSecciones.ts (ayudas, interruptor único, fuera del rol, necesita
// ver), src/components/usuarios/seccionesSoloEdicion.ts, src/components/usuarios/tiposUsuario.ts y
// src/lib/seccionInicio.ts, tal como están en su rama main (producción). Si cambian allí, hay que
// cambiarlos aquí: `node scripts/comprobar-perfiles.mjs casatomas=<repo> cristaleriabv=<repo>` dice
// qué no coincide.
//
// Campos de cada sección:
//   interruptor → un solo interruptor con esa etiqueta («Puede subir»); se guarda en can_view y
//                 can_edit queda siempre a false.
//   soloEdicion → «Ver» no sirve sin «Puede editar»: un solo interruptor que activa los dos.
//   necesitaVer → al activarla se activa también «Ver» en esa otra sección (y al quitar aquella, se quita esta).
//   fueraDelRol → no cuenta para decidir el rol (admin, manager o staff) a partir de los permisos.

const USUARIOS = {
  clave: 'usuarios',
  nombre: 'Usuarios',
  interruptor: 'Puede ver',
  fueraDelRol: true,
  ayuda: 'consultar en el admin panel la lista de usuarios y sus permisos. Crear, borrar, bloquear y cambiar permisos es solo del super admin.',
};

const CASATOMAS = {
  id: 'casatomas',
  nombre: 'Casa Tomás',
  secciones: [
    { clave: 'dashboard', nombre: 'Dashboard', fueraDelRol: true, ayuda: 'sin efecto aquí; las reservas del día dependen de «Reservas».' },
    { clave: 'reservas', nombre: 'Reservas', ayuda: 'crear y modificar reservas, aceptarlas o cancelarlas, marcar llegadas, dar mesa y mover de sala, cerrar días y la lista negra. Con solo «Ver» se consulta todo, sin ningún botón para cambiarlo.' },
    { clave: 'reservas_configuracion', nombre: 'Reservas · Configuración', soloEdicion: true, ayuda: 'entrar y cambiar las reglas, los turnos, las mesas y las plantillas de correo de las reservas. «Ver» aquí no sirve por sí solo: sin «Editar» no se ve la pestaña. Hace falta también «Ver» en Reservas.' },
    { clave: 'reservas_crear', nombre: 'Reservas · Crear', interruptor: 'Puede crear', necesitaVer: 'reservas', fueraDelRol: true, ayuda: '«Nueva reserva»: crear reservas (nacen verificadas o pendientes y el cliente las confirma por correo), sin modificarlas, cambiar su estado (ni «Ha llegado»), dar mesa, cancelar ni configurar. Necesita «Ver» en Reservas. Es el tipo de usuario «Reservas».' },
    { clave: 'gestor_carta', nombre: 'Gestor Web · Carta', ayuda: 'añadir, cambiar y borrar platos, vinos, bebidas y cócteles: ajustar y restaurar precios, ordenar, visibilidad, fotos (quitar el fondo y vídeos), «Añadir vino» y «Varias botellas» con IA, traducciones y la votación del vino favorito, y el «PDF Carta» (carta de platos y de vinos para imprimir). Con solo «Ver» se consulta la carta, sin el «PDF Carta».' },
    { clave: 'gestion_web', nombre: 'Gestor Web · Novedades, menús y tapas', ayuda: 'sin efecto: en Novedades, Menús diarios y Tapas basta con «Ver» para cambiarlo todo (decisión del dueño, 06/11/2026).' },
    { clave: 'marketing', nombre: 'Newsletter y RRSS', ayuda: 'en Instagram: crear y cambiar piezas, subir fotos, usar la IA, publicar, programar, pedir encargos y generar vídeos. En el newsletter: crear y enviar newsletters (también la prueba) y actualizar la lista de envío. Con solo «Ver» se consultan los suscriptores, el historial de envíos y las estadísticas.' },
    { clave: 'instagram_agencia', nombre: 'RRSS · Instagram · Agencia (Oficiosos)', fueraDelRol: true, ayuda: 'aceptar, entregar y comentar los encargos de Instagram como la agencia (Oficiosos). Con solo «Ver», los consulta.' },
    { clave: 'instagram_render', nombre: 'RRSS · Instagram · Render (equipo de vídeo)', fueraDelRol: true, ayuda: 'obligatorio para el usuario del equipo de vídeo: reclamar, generar y subir los vídeos de los reels. No le des Marketing.' },
    { clave: 'cheques', nombre: 'Cheques regalo', ayuda: 'compra manual, configuración del cheque, plantilla de factura y la pestaña Stripe (cobros, comisiones e «Informe de cheques regalo»). Con solo «Ver» se consultan y se canjean cheques regalo, sin ver Stripe.' },
    { clave: 'tienda', nombre: 'Tienda', ayuda: 'poner o quitar vinos de la tienda y la pestaña Ajustes (visible, descuento y textos). Con solo «Ver» se consulta la lista de vinos.' },
    { clave: 'facturas', nombre: 'Facturas', ayuda: 'modificar, verificar y borrar documentos, clasificar productos, cambiar los ajustes de Facturas y usar la IA; también subir (pestaña Cargar). Con solo «Ver» se consultan Análisis y Compras.' },
    { clave: 'facturas_subida', nombre: 'Facturas · Subida', interruptor: 'Puede subir', fueraDelRol: true, ayuda: 'pestaña Cargar: subir facturas y albaranes, decidir sobre los repetidos y corregir los datos leídos de lo que sube él mismo (no lo de otros). No necesita «Ver» en Facturas: sin él, solo ve Cargar.' },
    { clave: 'facturas_albaranes', nombre: 'Facturas · Solo fotos (albaranes)', interruptor: 'Puede subir fotos', fueraDelRol: true, ayuda: 'pantalla «Subir albaranes» (pensada para el móvil): hacer o elegir fotos de albaranes y facturas para que se lean solas, y ver si llegaron. No ve lo leído, ni importes, ni el resto de Facturas. Es el tipo de usuario «Albaranes».' },
    USUARIOS,
  ],
  tipos: [
    { id: 'reservas', nombre: 'Reservas', descripcion: 'Solo Reservas: ver y crear reservas (sin modificarlas, cambiar su estado ni configurar).', permisos: [{ section_key: 'reservas', can_view: true, can_edit: false }, { section_key: 'reservas_crear', can_view: true, can_edit: false }], inicio: 'reservas' },
    { id: 'albaranes', nombre: 'Albaranes', descripcion: 'Solo subir fotos de albaranes y facturas desde el móvil (sin ver importes ni nada más).', permisos: [{ section_key: 'facturas_albaranes', can_view: true, can_edit: false }], inicio: 'albaranes' },
  ],
  inicio: [
    { clave: 'dashboard', titulo: 'Dashboard', secciones: ['dashboard'] },
    { clave: 'reservas', titulo: 'Reservas', secciones: ['reservas'] },
    { clave: 'gestion_web', titulo: 'Gestor Web', secciones: ['gestor_carta', 'gestion_web'] },
    { clave: 'newsletter', titulo: 'Newsletter', secciones: ['marketing'] },
    { clave: 'rrss', titulo: 'RRSS', secciones: ['marketing', 'instagram_agencia'] },
    { clave: 'cheques', titulo: 'Cheques', secciones: ['cheques'] },
    { clave: 'tienda', titulo: 'Tienda', secciones: ['tienda'] },
    { clave: 'facturas', titulo: 'Facturas', secciones: ['facturas', 'facturas_subida'] },
    { clave: 'albaranes', titulo: 'Subir albaranes', secciones: ['facturas_albaranes'] },
    { clave: 'usuarios', titulo: 'Usuarios', secciones: ['usuarios'] },
    { clave: 'ayuda', titulo: 'Ayuda', secciones: [] },
  ],
};

// Facturas, Facturas · Subida, Tráfico web y RRSS no salen: en Cristalería son solo del super admin
// (SECCIONES_SOLO_SUPER_ADMIN de su useUserRole.tsx).
const CRISTALERIABV = {
  id: 'cristaleriabv',
  nombre: 'Cristalería BV',
  secciones: [
    { clave: 'dashboard', nombre: 'Dashboard', fueraDelRol: true, ayuda: 'sin efecto aquí: con «Ver» se entra en la portada del panel.' },
    { clave: 'proyectos', nombre: 'Proyectos', ayuda: 'crear y cambiar proyectos y clientes, el presupuesto al cliente, las horas, los viajes y las facturas asignadas, y los ajustes de precios (mano de obra, desplazamiento, mínimo ×2). Con solo «Ver» se consultan proyectos, clientes, costes y beneficio.' },
    { clave: 'ventas', nombre: 'FactuGlass', ayuda: 'crear y cambiar clientes, artículos, presupuestos, albaranes y facturas, emitir facturas, apuntar cobros, cambiar los ajustes (datos de la empresa, IVA, series y formas de pago) e importar de Factusol. Con solo «Ver» se consultan los documentos y se sacan sus PDF.' },
    { clave: 'contabilidad', nombre: 'ContaGlass', ayuda: 'crear, cambiar y borrar asientos y cuentas, traer las facturas y los cobros de FactuGlass, puntear apuntes, cambiar los ajustes del enlace, cerrar y abrir ejercicios e importar de ContaSOL. Con solo «Ver» se consultan el diario, el mayor, los balances y los libros de IVA.' },
    { clave: 'web_fotos', nombre: 'Web · Fotos', ayuda: 'subir, ordenar, ocultar y borrar las fotos de cada tipo de trabajo de la web, elegir las del inicio (★) y gestionar los otros books. Con solo «Ver» se consultan.' },
    { clave: 'web_tarifas', nombre: 'Web · Tarifas', ayuda: 'cambiar los precios de la calculadora de la web y sus opciones (añadir u ocultar formas, acabados, campos y categorías). Con solo «Ver» se consultan y se prueban.' },
    { clave: 'web_contenido', nombre: 'Web · Contenido', ayuda: 'cambiar los textos de la web (datos del negocio, servicios y preguntas frecuentes) y sus imágenes, y subir fotos sueltas para ellas. Con solo «Ver» se consultan.' },
    { clave: 'presupuestos', nombre: 'Presupuestos', ayuda: 'nada más que «Ver»: los presupuestos de la web no se cambian, y pasarlos a proyecto pide «Editar» en Proyectos. Con solo «Ver» se consultan en Web › Presupuestos.' },
    { clave: 'visitas', nombre: 'Visitas técnicas', ayuda: 'apuntar, cambiar de hora y cancelar visitas, optimizar la ruta de un día, enviar las propuestas de cambio por WhatsApp, conectar Google Calendar y cambiar las franjas y duraciones. Con solo «Ver» se consultan la agenda y las propuestas.' },
    { clave: 'newsletter', nombre: 'Newsletter', ayuda: 'crear y enviar newsletters (también la prueba y «Crear con IA»), guardar plantillas, añadir, importar, dar de baja y borrar suscriptores y cambiar los ajustes de envío. Con solo «Ver» se consultan los suscriptores, los envíos y las estadísticas, y se exportan.' },
    USUARIOS,
  ],
  tipos: [],
  inicio: [
    { clave: 'dashboard', titulo: 'Dashboard', secciones: ['dashboard'] },
    { clave: 'proyectos', titulo: 'Proyectos', secciones: ['proyectos'] },
    { clave: 'ventas', titulo: 'FactuGlass', secciones: ['ventas'] },
    { clave: 'contabilidad', titulo: 'ContaGlass', secciones: ['contabilidad'] },
    { clave: 'web', titulo: 'Web', secciones: ['web_fotos', 'web_tarifas', 'web_contenido', 'presupuestos'] },
    { clave: 'visitas', titulo: 'Visitas técnicas', secciones: ['visitas'] },
    { clave: 'newsletter', titulo: 'Newsletter', secciones: ['newsletter'] },
    { clave: 'usuarios', titulo: 'Usuarios', secciones: ['usuarios'] },
    { clave: 'ayuda', titulo: 'Ayuda', secciones: [] },
  ],
};

export const PERFILES = { casatomas: CASATOMAS, cristaleriabv: CRISTALERIABV };

const plano = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Qué admin es un cliente: por su nombre, su prefijo del .env o su repositorio.
export function perfilDe(cliente = {}) {
  const texto = plano([cliente.nombre, cliente.prefijo, cliente.github_repo, cliente.id].filter(Boolean).join(' '));
  if (/casa\s*tomas|casatomas/.test(texto)) return CASATOMAS;
  if (/cristaleria/.test(texto)) return CRISTALERIABV;
  return null;
}

// Un admin que el panel aún no conoce: sus secciones salen de lo que hay guardado en su base, con
// la clave como nombre y «Ver» y «Puede editar» en todas.
export function perfilGenerico(claves = []) {
  const unicas = [...new Set(claves.filter((c) => /^[a-z_]{1,64}$/.test(c)))].sort();
  if (!unicas.includes('dashboard')) unicas.unshift('dashboard');
  return {
    id: 'generico',
    nombre: '',
    generico: true,
    secciones: unicas.map((clave) => (clave === 'usuarios' ? USUARIOS : { clave, nombre: clave, fueraDelRol: clave === 'dashboard', ayuda: '' })),
    tipos: [],
    inicio: [],
  };
}
