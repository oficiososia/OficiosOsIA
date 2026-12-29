// Catálogo de «Producto → Módulos»: todo lo que ya tenemos hecho, en una sola lista y sin decir de qué
// cliente sale. Lo que existe en varios paneles va una vez, con las funcionalidades de todos juntas.
// Solo entra lo que ya existe; las ideas para vender más adelante no van aquí.
//
// De dónde sale (revisado el 29/12/2026, leyendo el código, no probándolo en vivo):
//   · restcasatomascrevillent/admin-casatomas y web-casatomas        src/lib/modulosPanel.ts, modulosSuperAdmin.ts y docs/
//   · pablocandela15-droid/admin-cristaleriabv y cristaleriabv       src/lib/modulosPanel.ts y docs/ (rama main)
//   · Nexo: site/entrenos.html y docs/nexo-integracion.md (rama claude/nifty-davinci-l1o5gz); su código no se ha podido leer
//
// Al añadir un módulo a un panel, añádelo también aquí. `estado: 'pruebas'` = aún no está en producción.
// `nota` = lo que hay que saber antes de ofrecerlo (qué hay que conectar o qué no hace).

export const AREAS = [
  { id: 'atencion', nombre: 'Reservas y clientes' },
  { id: 'ventas', nombre: 'Ventas y presupuestos' },
  { id: 'compras', nombre: 'Compras y contabilidad' },
  { id: 'web', nombre: 'Web' },
  { id: 'marketing', nombre: 'Marketing' },
  { id: 'entrenamiento', nombre: 'Entrenamiento deportivo' },
  { id: 'gestion', nombre: 'Gestión del panel' },
];

export const MODULOS = [
  // ── Reservas y clientes ──
  {
    id: 'reservas', area: 'atencion', nombre: 'Reservas',
    descripcion: 'El libro de reservas completo, desde la web hasta la mesa.',
    funciones: [
      'Reserva desde la web, con menú del día o carta',
      'Vista de hoy, libro, lista y calendario de ocupación',
      'Plano de salas y mesas, con asignación de mesa',
      'Turnos, aforo y cierres de comida o cena',
      'Control de llegadas y sentar a clientes sin reserva',
      'Aceptar, cambiar, cancelar y buscar en cualquier día',
      'Lectura con IA de reservas escritas a mano',
      'Lista de clientes bloqueados',
      'Correos automáticos de confirmación y recordatorio',
    ],
  },
  {
    id: 'reservas-whatsapp', area: 'atencion', nombre: 'Reservas por WhatsApp', estado: 'pruebas',
    descripcion: 'Los avisos de la reserva llegan por WhatsApp, con botones para contestar.',
    funciones: [
      'El cliente elige correo o WhatsApp al reservar',
      'Confirmar o cancelar con un botón del mensaje',
      'Botones de cómo llegar, ver la carta y gestionar la reserva',
      'Si el WhatsApp no se puede enviar, sale el correo',
    ],
    nota: 'Según su documentación, solo funciona en la demo. Para usarlo hay que verificar el negocio y su número en Meta.',
  },
  {
    id: 'mensajes', area: 'atencion', nombre: 'Mensajes con clientes',
    descripcion: 'Las respuestas a los correos de reserva se leen y se contestan en el panel.',
    funciones: [
      'Conversación completa dentro de cada reserva',
      'Contestar en el mismo hilo de correo',
      'Bandeja con los mensajes sin leer y sin asignar',
      'Aviso al momento cuando escribe un cliente',
    ],
    nota: 'Necesita un dominio de correo preparado para recibir.',
  },
  {
    id: 'telefono', area: 'atencion', nombre: 'Asistente telefónico con IA',
    descripcion: 'Una voz con IA que atiende las llamadas y gestiona reservas.',
    funciones: [
      'Consultar disponibilidad y crear reservas',
      'Buscar, cambiar y cancelar una reserva',
      'Pasar la llamada a una persona',
      'Horario y textos que dice, editables',
      'Simulador de llamadas para probarlo',
      'Métricas: motivos, resultado y tono de cada llamada',
    ],
  },
  {
    id: 'chat-web', area: 'atencion', nombre: 'Chat de la web con IA',
    descripcion: 'Un asistente en la web que contesta con los datos del negocio.',
    funciones: [
      'Contesta en el idioma del cliente',
      'Base de conocimiento propia y respuestas editables',
      'Enseña fotos del catálogo y lleva al presupuesto',
      'Recuerda lo hablado en la conversación',
      'Vista previa, conversaciones y protección contra abusos',
      'Da el WhatsApp del negocio si no sabe contestar',
    ],
  },
  {
    id: 'visitas', area: 'atencion', nombre: 'Visitas técnicas',
    descripcion: 'El cliente reserva la visita en la web y la ruta del día se ordena sola.',
    funciones: [
      'Reserva en la web por franjas, según duración y desplazamiento',
      'Agenda por semana, mes y lista, y mapa con la ruta',
      'Google Calendar al día',
      'Ruta más corta de cada día',
      'Propuesta de cambio de hora que el cliente acepta o rechaza',
      'Límite de kilómetros, antelación y días bloqueados',
    ],
    nota: 'Sin la API de WhatsApp, los cambios de hora se envían a mano con un clic.',
  },
  {
    id: 'espacios', area: 'atencion', nombre: 'Salas y espacios',
    descripcion: 'Las salas del local, su aforo y su plano.',
    funciones: ['Alta de salas con su capacidad', 'Aforo por turno', 'Editor para dibujar el plano y colocar las mesas'],
  },

  // ── Ventas y presupuestos ──
  {
    id: 'calculadora', area: 'ventas', nombre: 'Calculadora y presupuestos web',
    descripcion: 'El cliente calcula su precio en la web y la solicitud llega al panel.',
    funciones: [
      'Calculadora por pasos, con precio en directo y desglose',
      'Tarifas, opciones y textos editables',
      'Solicitud de presupuesto desde la web',
      'Presupuesto con líneas, descuento e IVA',
      'PDF con la marca, y envío por WhatsApp o correo',
      'Estados, de solicitud a aceptado, y caducidad',
      'Pasar el presupuesto a proyecto',
    ],
  },
  {
    id: 'simulador', area: 'ventas', nombre: 'Simulador con foto',
    descripcion: 'El cliente sube una foto y ve en ella cómo quedaría el producto.',
    funciones: [
      'Montaje con IA sobre la foto real del cliente',
      'Productos, acabados y colores del catálogo',
      'Comparación del antes y el después',
      'Prueba desde el panel',
      'Límite de imágenes por día y de gasto al mes',
    ],
    nota: 'Hecho para mamparas de baño. Arranca apagado y se enciende en sus ajustes.',
  },
  {
    id: 'facturacion', area: 'ventas', nombre: 'Facturación',
    descripcion: 'Clientes, artículos, presupuestos, albaranes, facturas y cobros.',
    funciones: [
      'Fichas de clientes y artículos, con familias y tarifa',
      'Presupuestos, albaranes y facturas, con su PDF',
      'Numeración por series y facturas rectificativas',
      'Cobros y extracto por cliente o por factura',
      'Filtros por columna y totales de lo seleccionado',
      'Importación de los datos de Factusol',
    ],
    nota: 'Sin envío a Verifactu, remesas ni stock por almacén.',
  },
  {
    id: 'proyectos', area: 'ventas', nombre: 'Proyectos y obras',
    descripcion: 'Cada obra en un sitio, con lo que cuesta y lo que deja.',
    funciones: [
      'Tablero de proyectos futuros, en curso y hechos',
      'Presupuesto por partes, con descuento e IVA por parte',
      'Facturas de proveedor asignadas a cada obra',
      'Horas de trabajo y viajes',
      'Coste y beneficio, previsto y real',
      'Aviso si el material no llega al margen mínimo',
      'Chat con IA sobre facturas y catálogos de proveedores',
    ],
  },
  {
    id: 'cheques', area: 'ventas', nombre: 'Cheques regalo',
    descripcion: 'Venta de cheques regalo por internet y en el local.',
    funciones: [
      'Compra en la web con pago por Stripe',
      'Venta manual desde el panel',
      'Cheque en PDF con diseño y dedicatoria, enviado por correo',
      'Consulta y canje por código',
      'Factura para quien la pide',
      'Cobros, comisiones reales e informe de ventas',
    ],
  },
  {
    id: 'ecommerce', area: 'ventas', nombre: 'Ecommerce y TPV',
    descripcion: 'Productos, pedidos, stock y venta en el mostrador.',
    funciones: [
      'Catálogo de productos con categoría y precio',
      'Pedidos y su estado',
      'Stock con avisos e historial de movimientos',
      'TPV con carrito, forma de pago y ticket',
      'Ventas por día y productos más vendidos',
    ],
  },
  {
    id: 'escaparate', area: 'ventas', nombre: 'Tienda escaparate',
    descripcion: 'Productos a la vista en la web, para comprarlos en el local.',
    funciones: ['Elegir qué productos salen y a qué precio', 'Descuento general sobre el precio de carta', 'Texto de cómo comprar', 'Encender o apagar la tienda al momento'],
    nota: 'No cobra por internet.',
  },

  // ── Compras y contabilidad ──
  {
    id: 'facturas', area: 'compras', nombre: 'Facturas y albaranes con IA',
    descripcion: 'Una foto o un PDF, y la factura del proveedor se lee sola.',
    funciones: [
      'Lectura de proveedor, líneas, IVA y total, también de varias hojas',
      'Revisión automática y avisos de lo que no cuadra',
      'Detección de facturas repetidas',
      'Cotejo de albaranes con su factura',
      'Buscador por documentos, productos y proveedores',
      'Avisos de subida de precio e historial de cada producto',
      'Descuentos, regalos y rappels por proveedor',
      'Lectura y revisión de madrugada',
      'Original guardado en Google Drive',
    ],
  },
  {
    id: 'facturas-correo', area: 'compras', nombre: 'Facturas desde el correo y Drive',
    descripcion: 'Conecta el correo y las facturas entran solas.',
    funciones: [
      'Varios buzones de correo a la vez, leídos cada hora',
      'Coge los PDF de facturas y descarta las promociones',
      'Lectura con IA, igual que si se subieran a mano',
      'Importación de una carpeta entera de Google Drive',
      'Copia ordenada en Drive por proveedor y mes',
      'No repite las que ya habían llegado',
    ],
    nota: 'Vale para Gmail y otros correos con IMAP. Outlook y Hotmail no.',
  },
  {
    id: 'chat-compras', area: 'compras', nombre: 'Chat de compras con IA',
    descripcion: 'Preguntar con tus palabras qué has comprado, a quién y a qué precio.',
    funciones: [
      'Entiende nombres aproximados y erratas',
      'Totales y comparaciones por proveedor, producto y fechas',
      'Dictado por voz y archivos adjuntos',
      'Gráficas que se fijan en el tablero',
      'Historial de conversaciones',
    ],
  },
  {
    id: 'tarifas', area: 'compras', nombre: 'Tarifas de proveedores',
    descripcion: 'Compara las tarifas que te pasan con lo que pagas hoy.',
    funciones: [
      'Lectura de tarifas en PDF, Excel o foto',
      'Qué productos saldrían más baratos y el ahorro al año',
      'Comparación automática cada noche',
      'Notas y condiciones de cada proveedor',
    ],
  },
  {
    id: 'margenes', area: 'compras', nombre: 'Análisis y márgenes',
    descripcion: 'Cuánto se gasta y cuánto deja cada producto.',
    funciones: [
      'Tablero de gasto por periodo, proveedor, familia y local',
      'Margen de cada producto según lo que cuesta comprarlo',
      'Precio de venta sugerido cuando sube el coste',
      'De cada cifra a las facturas que la forman',
    ],
  },
  {
    id: 'contabilidad', area: 'compras', nombre: 'Contabilidad',
    descripcion: 'La contabilidad de la empresa, unida a sus facturas.',
    funciones: [
      'Plan de cuentas, diario y mayor',
      'Libros de IVA y cifras por trimestre',
      'Sumas y saldos, pérdidas y ganancias, y balance de situación',
      'Asientos desde las facturas, con cuentas propuestas por IA',
      'Punteo de apuntes y aviso de asientos descuadrados',
      'Informes en PDF y Excel',
      'Importación de los datos de ContaSOL',
    ],
    nota: 'No presenta modelos a Hacienda ni hace el cierre automático del ejercicio.',
  },
  {
    id: 'candado', area: 'compras', nombre: 'Candado de seguridad',
    descripcion: 'Una segunda contraseña para la facturación y la contabilidad.',
    funciones: ['Contraseña extra en cada inicio de sesión', 'Cierre automático por inactividad', 'Bloqueo tras cinco fallos seguidos', 'Registro de accesos'],
  },

  // ── Web ──
  {
    id: 'web', area: 'web', nombre: 'Página web a medida',
    descripcion: 'La web del negocio, rápida y adaptada al móvil.',
    funciones: [
      'Varios idiomas, con sugerencia según el navegador',
      'Preparada para Google y para asistentes de IA',
      'Contacto por WhatsApp, teléfono y formulario',
      'Galería de trabajos, servicios y zonas',
      'Consentimiento de cookies y textos legales',
      'Decoración de temporada, como la de Navidad',
    ],
  },
  {
    id: 'gestor-web', area: 'web', nombre: 'Gestor web',
    descripcion: 'Cambiar la web desde el panel, sin tocar código.',
    funciones: [
      'Textos, imágenes, horario y datos del negocio',
      'Fotos por tipo de trabajo',
      'Servicios y preguntas frecuentes',
      'Novedades con cartel y fechas',
      'Traducción automática de los contenidos',
      'Vista previa en el móvil',
    ],
  },
  {
    id: 'carta', area: 'web', nombre: 'Carta digital',
    descripcion: 'Platos, bebidas y vinos en la web, al día desde el panel.',
    funciones: [
      'Platos, bebidas, vinos y cócteles, con foto o vídeo',
      'Menú del día y tapas',
      'Alérgenos y filtros por dieta',
      'Alta de vinos con una foto de la etiqueta',
      'Fondo de las fotos con IA',
      'Buscador, mapa de vinos y votación del vino favorito',
      'Subida de precios de golpe, con vuelta atrás',
      'Carta para imprimir en PDF',
    ],
  },
  {
    id: 'trafico', area: 'web', nombre: 'Tráfico web',
    descripcion: 'Cuánta gente entra en la web y qué hace.',
    funciones: [
      'Visitas, visitantes y tendencia, con los días raros marcados',
      'Páginas más vistas, procedencia y dispositivos',
      'Pasos hasta la reserva, el presupuesto o el contacto',
      'Clics en WhatsApp y teléfono',
      'Informe mensual en PDF',
    ],
  },
  {
    id: 'logs', area: 'web', nombre: 'Errores y actividad de la web',
    descripcion: 'Los fallos de la web se detectan y se convierten en tareas.',
    funciones: [
      'Recorrido de las visitas, sin guardar datos personales',
      'Errores agrupados en incidencias',
      'Explicación en sencillo con IA',
      'Ticket automático en Linear, sin repetidos',
    ],
  },

  // ── Marketing ──
  {
    id: 'rrss', area: 'marketing', nombre: 'Redes sociales',
    descripcion: 'Crear, programar y medir lo que se publica en Instagram y Facebook.',
    funciones: [
      'Fotos, carruseles, reels e historias',
      'Programación con calendario',
      'Textos y hashtags con IA, con el estilo de la marca',
      'Ideas para la semana y campañas completas con IA',
      'Plantillas de marca y editor de fotos y vídeos con IA',
      'Historia automática, como la de las tapas del día',
      'Encargos a la agencia, con entregas y aprobación',
      'Métricas, lo que mejor funciona e informe mensual',
    ],
    nota: 'Cada negocio tiene que conectar su cuenta de Meta. No todos los paneles tienen todas las funciones.',
  },
  {
    id: 'newsletter', area: 'marketing', nombre: 'Newsletter',
    descripcion: 'Correos a los clientes que se han apuntado.',
    funciones: [
      'Alta desde la web con doble confirmación',
      'Creador por bloques, con plantillas e IA',
      'Envío de prueba y envío a los suscriptores',
      'Estadísticas e historial de envíos',
      'Baja automática y borrado de datos (RGPD)',
    ],
  },
  {
    id: 'resenas', area: 'marketing', nombre: 'Reseñas de Google',
    descripcion: 'Las reseñas en el panel, con la respuesta ya escrita.',
    funciones: [
      'Sincronización dos veces al día',
      'Respuesta propuesta por la IA, con el tono del negocio',
      'Publicación tras aprobarla, o automática por estrellas',
      'Elegir qué reseñas salen en la web',
    ],
    nota: 'Para publicar desde el panel hay que conectar la ficha de Google del negocio. Sin conectarla, se copia y se pega.',
  },

  // ── Entrenamiento deportivo ──
  {
    id: 'planificacion', area: 'entrenamiento', nombre: 'Planificación de entrenos',
    descripcion: 'La aplicación con la que el entrenador prepara la temporada de cada atleta.',
    funciones: [
      'Temporada organizada hacia las carreras objetivo',
      'Biblioteca propia de sesiones',
      'Sesiones de natación, ciclismo, carrera y fuerza',
      'Asignación a un atleta o a un grupo',
      'Ficha de cada atleta con sus zonas',
      'Comparación de lo planificado con lo hecho, y carga',
    ],
  },
  {
    id: 'app-atleta', area: 'entrenamiento', nombre: 'App del atleta',
    descripcion: 'El plan del entrenador, en el móvil del atleta.',
    funciones: [
      'Entrenos de hoy y de la semana, con sus zonas',
      'Contar cómo ha ido cada sesión',
      'Chat con el entrenador',
      'Actividades y carga de entrenamiento',
      'Dónde entrenar',
      'Se instala en el móvil y manda notificaciones',
    ],
  },
  {
    id: 'preparar-carrera', area: 'entrenamiento', nombre: 'Preparar carrera',
    descripcion: 'La preparación de una carrera, para el entrenador y para el atleta.',
    funciones: ['Disponible en la aplicación del entrenador', 'Disponible en la app del atleta'],
  },
  {
    id: 'copiloto', area: 'entrenamiento', nombre: 'Copiloto de IA para entrenadores',
    descripcion: 'Ayuda a preparar y explicar las sesiones. Decide siempre el entrenador.',
    funciones: ['Preparar sesiones', 'Explicar las sesiones al atleta', 'Control de lo que gasta la IA'],
  },
  {
    id: 'conexiones-deporte', area: 'entrenamiento', nombre: 'Conexión con relojes y plataformas',
    descripcion: 'El plan llega al reloj y lo entrenado vuelve solo.',
    funciones: [
      'intervals.icu: envía el plan y recoge las actividades',
      'Strava: lee las actividades del atleta',
      'El atleta autoriza cada conexión y la quita cuando quiere',
    ],
  },
  {
    id: 'altas-atletas', area: 'entrenamiento', nombre: 'Altas y privacidad de atletas',
    descripcion: 'La entrada de atletas y el permiso para usar sus datos.',
    funciones: ['Acceso por invitación', 'Consentimiento para datos de salud y para el uso de IA', 'Borrado de datos a petición del atleta'],
  },

  // ── Gestión del panel ──
  {
    id: 'dashboard', area: 'gestion', nombre: 'Dashboard',
    descripcion: 'El resumen del día nada más entrar.',
    funciones: ['Reservas, visitas, solicitudes y proyectos de hoy', 'Gasto y márgenes', 'Avisos pendientes'],
  },
  {
    id: 'usuarios', area: 'gestion', nombre: 'Usuarios y permisos',
    descripcion: 'Quién entra en el panel y qué puede hacer.',
    funciones: ['Alta de usuarios y tipos de usuario', 'Permiso de ver o editar en cada sección', 'Cambio de contraseña y bloqueo de accesos', 'Datos de la cuenta de cada uno'],
  },
  {
    id: 'control-modulos', area: 'gestion', nombre: 'Control de módulos',
    descripcion: 'Encender y apagar cada módulo del panel.',
    funciones: ['Qué módulos ve el equipo', 'Qué módulos salen en el menú del administrador'],
  },
  {
    id: 'auditoria', area: 'gestion', nombre: 'Auditoría',
    descripcion: 'Quién ha cambiado qué, y cuándo.',
    funciones: ['Registro de cambios y de accesos', 'Deshacer un cambio', 'Calendario mensual de control', 'Copia semanal del registro en Google Drive'],
  },
  {
    id: 'avisos', area: 'gestion', nombre: 'Avisos y Telegram',
    descripcion: 'Lo importante llega al momento.',
    funciones: ['Campana con historial en el panel', 'Telegram con un chat por tema', 'Resumen diario y semanal', 'Silencio por la noche'],
  },
  {
    id: 'informes', area: 'gestion', nombre: 'Informes',
    descripcion: 'Todos los informes del negocio en un sitio.',
    funciones: ['Costes, auditoría, tráfico web, redes y ventas', 'Informes en PDF', 'Preparación automática cada mes'],
  },
  {
    id: 'tickets', area: 'gestion', nombre: 'Peticiones y tickets',
    descripcion: 'El equipo pide mejoras o avisa de errores desde el panel.',
    funciones: ['Reportar errores, pedir mejoras y preguntar dudas', 'Análisis de cada petición con IA', 'Seguimiento de cómo va', 'Envío a Linear'],
  },
  {
    id: 'costes', area: 'gestion', nombre: 'Gastos y servicios',
    descripcion: 'Lo que cuesta cada servicio contratado, IA incluida.',
    funciones: ['Servicios contratados y su consumo', 'Gasto de IA por función y elección de modelo', 'Recibo mensual con desglose', 'Control de cobros y gastos conectado a Excel'],
  },
  {
    id: 'ayuda', area: 'gestion', nombre: 'Centro de ayuda',
    descripcion: 'Aprender a usar el panel sin llamar a nadie.',
    funciones: ['Guías paso a paso y preguntas frecuentes', 'Recorridos guiados sobre la pantalla real', 'Vídeos de ayuda'],
  },
  {
    id: 'copias', area: 'gestion', nombre: 'Copias de seguridad',
    descripcion: 'La base de datos se copia sola cada noche.',
    funciones: ['Copia nocturna cifrada', 'Se guardan 14 días', 'Pasos para restaurarla'],
    nota: 'No incluye los ficheros, como fotos y PDF.',
  },
];
