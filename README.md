# Panel de OficiosOsIA

Panel interno de Miguel y Pablo. La barra lateral agrupa los apartados, y los subapartados cuelgan de su apartado: **Dashboard** (`/admin`, accesos a todo), **Oficina** (con **Becarios**), **Producto** (con **Módulos**), **Tareas**, **Wiki** (el espacio), **APIs** (con **Swagger**, la documentación de la API del panel), **Clientes** (con control de gasto, informes, logs, auditoría, tráfico web, reseñas, redes sociales, facturas, la bandeja de **Tickets** de todos los clientes y los módulos de **Casa Tomás**), **Paneles** (con los usuarios y el control del panel de cada cliente), **MockUp** y **Configuración** (con **Nube**, las conexiones). Módulos y MockUp aún salen como «próximamente». En el móvil la barra va abajo y los subapartados en una tira encima de la vista.

- **Control paneles** (`/admin#paneles/<cliente>/control`). Lo mismo que el «Control del Panel» del Super Admin de cada cliente, hecho desde OficiosOsIA: un interruptor por módulo de su Admin Panel para decir si lo ve su equipo y, en Casa Tomás, otro para decir si sale en el menú del super admin (también los módulos del propio Super Admin). Dashboard, Ayuda, Avisos, Mi cuenta y Control del Panel no se pueden apagar, igual que en su admin. Se guarda al momento en la tabla `admin_feature_toggles` de su Supabase (clave del módulo para el equipo y `superadmin:<clave>` para el menú), con las mismas reglas que su admin: sin fila está encendido, y RRSS y Subir albaranes valen lo que Newsletter y Facturas mientras no tengan fila propia. Su admin lo ve al recargar. Los catálogos de módulos de cada admin están copiados en `lib/modulos-paneles.js`: si en un admin se añade un módulo, hay que añadirlo ahí (hasta entonces sale en «Otros interruptores guardados» si ya tiene fila). No hace falta SQL.


- **La oficina** (`/admin#oficina`). Cada proyecto es una sala, a pantalla completa, y se cambia de una a otra con pestañas. Cada sala se divide en **habitaciones**, una por departamento: **Producto** (siempre, con la PO, el PM y el CTO de `/producto` y las peticiones de ese proyecto) y los que trabajen en él: **Arranque** (cuando el proyecto empieza de cero: Jefatura de arranque, análisis y alcance, plataforma y DevOps, sistema de diseño, frontend base, backend base, calidad desde el día 1 y documentación y traspaso), **Desarrollo** (cto, diseño UX/UI, frontend, backend-datos, backend-servicios, IA y automatizaciones, qa-funcional, qa-tecnico y delivery), **QA y testers** (Jefatura de QA, reconocimiento, rompedor, API y permisos y verificador, que intentan romper la app y demuestran cada fallo con una prueba; y población simulada, enjambre de usuarios y analista de la simulación, que la prueban con usuarios inventados a partir del negocio), **Ciberseguridad** (Responsable de seguridad, seguridad de aplicaciones, nube y datos, pentesting, dependencias y secretos, y cumplimiento y privacidad), **Marketing** (Dirección de marketing, SEO técnico, contenidos, redes sociales, SEO local y analítica) y **Soporte IT** (Jefatura de soporte IT, soporte a usuarios, infraestructura, sistemas, comunicaciones y conectividad). Cada becario se sienta en su mesa con su avatar pixel-art. Lo que hace cada uno sale de las tareas de Notion: la tarea que tiene ahora (propiedad «Becario»), su fase y su estado. Si está En progreso aparece trabajando y si está En espera sale con una alerta. Si no tiene nada en marcha, duerme en su mesa (ojos cerrados y zetas); el montón de papeles azul indica cuántas tareas tiene pendientes. Las habitaciones y las mesas se reparten solas para que la sala quepa sin scroll; si no caben con un tamaño legible (en el móvil, por ejemplo), se apilan y el suelo se desplaza. Cada oficina tiene el aspecto de su proyecto: color, suelo, objetos del sector y el logo o un cartel con el nombre en la pared (`site/panel/temas.js`). Desde cada sala se eligen los departamentos y quién de cada uno trabaja en ese proyecto («Equipo») y qué tareas por hacer pasan a qué departamento («Asignar tareas»). La asignación sigue siempre el flujo del departamento entero: la tarea la recibe su **entrada** (`ar-lead`, `cto`, `qa-lead`, `sec-lead`, `mk-lead` o `it-lead`) en Preparación (columnas «Becario» y «Fase» de Notion; las de Inbox pasan a «Por hacer») y es ella quien decide qué becario la coge después. Desde el panel no se elige becario, y las tareas que ya tienen uno no se tocan. Con «Lanzarlas ya en la nube», además, cada tarea se hace en la nube con tu suscripción de Claude hasta abrir el PR (ver «Lanzar tareas en la nube»); una tarea que ya está en un departamento se lanza con «☁ Lanzar» desde su mesa o desde «Asignar tareas».
- **El equipo de producto** (`/admin#producto`). Tiene tres subpestañas para no hacer scroll: **Nueva petición**, **Peticiones** (con cuántas siguen en marcha) y **Chat** (con cuántos mensajes esperan respuesta). Se puede enlazar cada una (`/admin#producto/pedir`, `/admin#producto/peticiones`, `/admin#producto/chat`) y el panel recuerda la última que usaste. Escribes en texto plano lo que necesitas para un proyecto y la petición se guarda en la base de datos del panel. Después, en Claude Code y con tu suscripción, `/producto` la pasa por tres agentes. La **PO** escribe las historias de usuario con sus criterios de aceptación. El **PM** las prioriza, las estima, las ordena y avisa si alguna ya existe en Notion. El **CTO** añade el plan técnico y qué becarios intervienen. Tú confirmas y se crean en «Oficios OS», en Inbox, fase Preparación y con becario `cto`: toda tarea entra al equipo por el CTO, que decide quién la coge después. El panel muestra cada petición con su estado (Guardada, Pendiente, En curso, Con dudas, Hecha o Descartada). Con «Guardar para más tarde» la petición queda en `Guardada` y `/producto` no la toca hasta que se pulsa «Enviar al equipo» en la lista. En **Chat** hablas con el equipo: preguntas cómo van las tareas (en general o de un proyecto) y el mensaje se guarda en la base «Chat» de Notion. Al ejecutar `/producto`, el equipo contesta primero el chat mirando las tareas en Notion (estado, fase, becario, bloqueo) y la respuesta sale en el mismo hilo, con enlaces a las tareas. No es al momento: contesta cuando ejecutas `/producto` (o `/producto chat` para contestar solo el chat).
- **Tareas** (`/admin#tareas`). El kanban de las tareas de OficiosOS. «＋ Nueva tarea» crea una en Inbox y cada tarjeta abre su ficha (`/admin#tareas/<id>`), donde se edita todo: título, estado, prioridad, proyecto, fase, becarios, fechas, horas, PR, la descripción en Markdown, las subtareas, los comentarios y el registro de entregas. Cada tarea tiene su clave `OSI-<número>`. Tiene una columna por fase del flujo de los becarios (Preparación, Cimientos, Desarrollo y unitarias, Auditoría, Producción, Intervención, Pruebas, Despliegue DEMO, QA DEMO, PR y revisión, Despliegue PROD, QA PROD), más «Sin empezar» delante y «Cerrada» al final, con las del último mes. Arranque va de Preparación a Cimientos y a PR y revisión; Desarrollo pasa por todas menos Cimientos, Auditoría, Producción, Intervención y Pruebas; QA y testers va de Preparación a Pruebas y a PR y revisión; Ciberseguridad va de Preparación a Auditoría y a PR y revisión, Marketing de Preparación a Producción y a PR y revisión, y Soporte IT de Preparación a Intervención y a PR y revisión. Se filtra por proyecto, por departamento (y entonces salen solo sus fases) y por becario. Las tarjetas con PR lo enlazan. En Notion está la misma vista: «Flujo de becarios». Solo salen las **tareas padre**: las subtareas (las que tienen «Tarea padre» en Notion, como las que abren los becarios a partir de las incidencias de una historia) no salen ni en el kanban ni en la oficina, y la tarjeta del padre dice cuántas tiene. Una tarea padre puede tenerla **uno o varios becarios a la vez** (por ejemplo, datos y frontend en paralelo, o los dos QA): sale en la mesa de cada uno y con todos sus avatares en la tarjeta.
- **Becarios** (`/admin#becarios`). Una ficha por becario, agrupadas por departamento. Desde «Configurar» se cambian su nombre y su papel, cómo trabaja (modelo de IA y esfuerzo, con los atajos Rápido = Haiku y esfuerzo bajo, Equilibrado = Sonnet y medio, A fondo = Opus y alto, o como venga en el plugin), su avatar (peinado, accesorios y colores, con vista previa), sus instrucciones y si está pausado. Debajo hay una tabla becario × oficina para elegir en qué oficinas trabaja cada uno; es lo mismo que el botón «Equipo» de cada sala. Las fichas se guardan en la base de datos del panel y las oficinas en «Proyectos». Lo que se cambie en Notion aparece solo: la pestaña se recarga cada minuto, como el resto del panel, salvo mientras hay una ficha abierta o cambios sin guardar en la tabla. Un becario pausado no tiene mesa en las oficinas, salvo donde aún tenga tareas abiertas. Si la entrada de un departamento (Jefatura de arranque, CTO, Jefatura de QA, Responsable de seguridad, Dirección de marketing o Jefatura de soporte IT) está pausada, no se le pueden pasar tareas de ese departamento a ninguna oficina, porque todas entran por ella (el panel lo avisa y la API responde 409). El modelo, el esfuerzo, las instrucciones y la pausa los tiene que aplicar el propio plugin: ver «Modelo, esfuerzo, instrucciones y pausa en el plugin». El modo rápido de Claude Code (`/fast`) no se puede elegir por becario: va por sesión, solo con Opus, y se paga aparte con créditos de uso. Tiene tres subpestañas: **Fichas** (las fichas de un departamento cada vez, o todas), **Equipos por oficina** (una casilla por departamento en cada oficina: al marcarla entran todos sus becarios y al desmarcarla salen; Producto está siempre) y **Becario a becario** (la tabla becario × oficina, también filtrada por departamento). Las dos tablas comparten los cambios sin guardar y el botón «Guardar oficinas». Se pueden enlazar (`/admin#becarios/fichas`, `/admin#becarios/equipos`, `/admin#becarios/detalle`).

- **Conexiones** (`/admin#conexiones`). La tarea programada de Claude Code de quien está en el panel, una por proyecto: la URL de su disparador por API y su token. Cada persona ve y usa solo las suyas, así que lo que lanza Pablo va con la suscripción de Pablo y lo de Miguel con la de Miguel. El token se guarda cifrado y no vuelve al navegador. Ver «Lanzar tareas en la nube».

- **Casa Tomás** (`/admin#casatomas`, en Clientes). Los módulos propios de Casa Tomás que antes estaban en el Super Admin de su panel, hechos directamente sobre su base de datos con las credenciales de tu .env (`CASATOMAS__SUPABASE_URL` y `CASATOMAS__SUPABASE_ACCESS_TOKEN`): **Ecommerce** (resumen de ventas, pedidos con su estado, seguimiento y notas, productos de la tienda —vinos y comida— con precio, visibilidad y foto, y stock con entradas, salidas, ajustes y su historial), **Asistente telefónico** (quién atiende ahora, bot o persona; métricas y alertas de las llamadas, el detalle de cada una, los datos que usa el bot, el horario automático y los textos del bot), **Espacios** (las salas, su capacidad, si admiten reservas y el aforo por turno; el plano de mesas se sigue dibujando en el panel de Casa Tomás) y **Bot web** (los textos del chat en español, inglés y francés, sus límites y lo que gasta). Se enlaza cada parte: `#casatomas/ecommerce/pedidos`, `#casatomas/asistente/configuracion`, `#casatomas/espacios`, `#casatomas/bot/proteccion`…

- **Espacio** (`/admin#espacio`). El Notion y el Linear propios del panel, para tenerlo todo en un sitio (wikis, documentos y bases propias). A la izquierda, el árbol de páginas (se arrastran para meter una dentro de otra), la búsqueda y la papelera; a la derecha, la página abierta. Hay tres cosas: **páginas** con editor de bloques (texto, títulos, listas, tareas, citas, avisos, código, separadores y subpáginas; «/» abre el menú de bloques, los atajos de Markdown como `# `, `- `, `[] ` o ` ``` ` cambian el tipo, al seleccionar texto sale la barra de formato y cada bloque se arrastra por su asa), **bases de datos** con propiedades (texto, número, selección, selección múltiple, estado, fecha, persona, casilla y enlace) y vistas de tabla, kanban y lista con filtros y orden, e **issues** al estilo de Linear: una base con prefijo que numera sola (OSI-1, OSI-2…), con estado, prioridad, asignado, proyecto, etiquetas, ciclo, estimación, fecha límite y PR, y las vistas «Tablero», «Mis issues» (filtro `@yo` = quien mira) y «Todas». En una base, la tecla `C` crea una fila. Cada fila se abre como página, con sus propiedades, su contenido y comentarios. Todo se guarda solo; si dos personas editan la misma página a la vez, la segunda recibe un aviso y se carga lo guardado en vez de pisarlo. Lo borrado va a la papelera, desde donde se restaura o se borra para siempre. Los datos están en Supabase (tablas `espacio_paginas` y `espacio_comentarios`, `sql/espacio.sql`), no en Notion.

- **Auditoría de clientes** (`/admin#clientes/<PREFIJO>/auditoria`). Lo que se ha hecho en el admin de cada cliente, como en su Super Admin: cuándo, quién, qué y dónde, con filtros (fechas, cambios/accesos/deshechos/todo, tabla, persona y texto) y de 50 en 50. Cada movimiento se abre y enseña los campos que cambiaron (antes en rojo, después en verde). **Deshacer** va en dos pasos: primero se ve qué va a pasar (sin tocar nada) y después se confirma escribiendo otra vez la contraseña del panel. Lo deshace la propia función del cliente (`revertir_cambio_auditoria`), que no pisa nada si después alguien volvió a cambiar el dato ni borra registros relacionados, y lo apunta en su auditoría a nombre de su super admin con tu mismo correo (si no hay ninguno, el primero que tenga). No hace falta SQL ni credenciales nuevas: usa las del cliente en el .env (`lib/auditoria.js`, `site/panel/auditoria.js`).

- **Clientes y Paneles** (`/admin#clientes`, `/admin#paneles`). La gestión común de los admins de cada cliente (informes, logs, auditoría, tráfico, tickets, usuarios…), leída al momento de su base de datos. **El panel no guarda clientes ni claves**: la lista y las credenciales salen del `.env` de clientes del portátil de Pablo (el mismo de Ajustes → Superadmin de clientes, formato `CLIENTE__CLAVE=valor`). Se carga con «Cargar .env» en cualquiera de las tres vistas, vive solo en la memoria de la pestaña y al recargar se vuelve a cargar. Cada cliente se identifica por su prefijo (`#clientes/CASATOMAS/informe`). Cada petición lleva solo las credenciales de ese cliente; el servidor saca la clave secreta de su Supabase con su token `sbp_` (o usa `CLIENTE__SUPABASE_SECRET_KEY` si está) y no la devuelve nunca. Opcionales: `CLIENTE__NOMBRE`, `CLIENTE__OFICINA` (nombre de su oficina en el panel), `CLIENTE__WEB` y `CLIENTE__ADMIN_URL`.
- **Paneles › Usuarios** (`/admin#paneles/<CLIENTE>/usuarios`). Los usuarios del admin de cada cliente, gestionados igual que en la pantalla «Usuarios» de su Super Admin: alta (usuario sin @, que entra como `<usuario>@staff.local`, y contraseña de 10 caracteres o más, con «Generar»), **Acceso** con un tipo de usuario fijo (en Casa Tomás, «Reservas» y «Albaranes»), un rol preconfigurado o a mano, permisos por sección («Ver» y «Puede editar», con las reglas de cada admin: interruptores únicos como «Puede subir», secciones que solo valen con «Editar» y secciones que necesitan «Ver» en otra), el rol (Admin, Manager o Staff) que sale de los permisos, «Al iniciar sesión, abrir», cambiar contraseña, bloquear y desbloquear (cierra sus sesiones), dar y quitar super admin, borrar y los **roles preconfigurados** (crear, cambiar y borrar). Mismas reglas que sus funciones `admin-*`: a un super admin no se le bloquea, ni se le cambia la contraseña, ni se le borra, y siempre queda uno. Cada cambio queda en su auditoría a nombre de uno de sus super admins (el que se llama como quien está en el panel; si no, el más antiguo) y con origen `oficiososia-panel`. Cómo es la pantalla de cada admin está en `lib/perfiles-paneles.js`; `node scripts/comprobar-perfiles.mjs casatomas=<repo> cristaleriabv=<repo>` avisa si su código cambia. No hace falta SQL ni credenciales nuevas.

- **Reseñas** (`/admin#clientes/<PREFIJO>/resenas`). Las reseñas de Google de un cliente (hoy Casa Tomás) y su contestador, como en su antiguo Super Admin › Reseñas Google: valoración, «Sincronizar ahora», la lista por responder / aprobadas / respondidas, la respuesta que propone la IA (con «Otra propuesta» y una indicación), «Aprobar y publicar en Google», «Copiar y abrir en Google», «Ya la he respondido», ocultar o mostrar en su web, los ajustes del contestador, la conexión con Google Business Profile y el Place ID. Lo que es leer o guardar datos va directo a su base (`lib/resenas.js`); lo que necesita la IA o Google lo hace su Edge Function `resenas-contestador`, que acepta al panel con la clave de servicio de su Supabase (desde la versión que lo permite en su repositorio).

- **Redes sociales y Facturas de cada cliente** (`/admin#clientes/<PREFIJO>/rrss` y `…/facturas`, hoy solo Cristalería BV). Con el token `sbp_` del .env, el panel lee de su Supabase la conexión con Instagram y Facebook (cuenta, página, caducidad, sin tokens), las publicaciones (programadas y con error, seguidores, uso de la IA), las facturas de proveedores (sin revisar, con avisos, líneas sin clasificar) y las lecturas con IA (paradas, fallidas, repetidas y coste de 30 días). En «Puesta a punto» se ve qué secretos de sus Edge Functions están (solo el nombre, nunca el valor), qué funciones están desplegadas y cómo van sus tareas programadas. Botones: «Subir del .env» (los secretos de RRSS y Facturas que pongas en tu .env con el prefijo del cliente, p. ej. `CRISTALERIABV__META_APP_SECRET=…`), «Arreglar tareas programadas» (pone `project_url` y el mismo secreto en su Vault y en `OCR_TRABAJOS_SECRET`) y lanzar a mano el programador de RRSS, las métricas, el mantenimiento, el rescate de lecturas paradas y la clasificación de productos. Código: `lib/modulos-cliente.js` (por `/api/superadmin`, acciones `modulos*`) y `site/panel/modulos-cliente.js`. Conectar Facebook lo sigue haciendo quien administra la página, desde el admin del cliente, porque Meta lo exige.
- **Swagger** (`/admin#swagger`, o aparte en `/api-docs`). La documentación de todas las rutas de `/api` con Swagger UI: qué hace cada una, sus métodos, qué recibe, qué devuelve y sus errores. La especificación es `site/openapi.json` (OpenAPI 3.1, se descarga desde la vista). «Try it out» prueba contra producción con tu sesión, así que los POST, PUT, PATCH y DELETE cambian datos de verdad. Las dos piden sesión. `tests/openapi.test.js` falla si se añade una ruta o un método y no se documenta: al tocar `lib/api/`, hay que actualizar `site/openapi.json`.

La portada (`/`) es la **web comercial** de OficiosOsIA, pública y sin login (`site/index.html`, `site/web.css`, `site/web.js`): servicios, método, precios, clientes, equipo y contacto. El panel está en `/admin` y pide iniciar sesión con el nombre («Pablo», «Miguel») y la contraseña de su usuario de Supabase Auth.

Siguen públicas, sin login, `/entrenos` y `/legal`: son la «Website URL» y la política de privacidad que revisan intervals.icu y Garmin.

## Cómo está hecho

Es un sitio estático en Vercel, sin paso de build, con funciones en `api/`:

| Ruta | Qué hace |
|---|---|
| `middleware.js` | Exige sesión en todo salvo la web comercial (`/`, `web.css`, `web.js`), `/login`, `/entrenos`, `/legal`, `/logo/` y `styles.css`. |
| `lib/api/login.js`, `lib/api/logout.js` | El login comprueba correo y contraseña contra Supabase Auth y crea la cookie de sesión (`panel_sesion`, firmada con HMAC, 7 días); el logout la borra. |
| `api/oficina.js` | Lee las tareas abiertas, los proyectos y las fichas de los becarios, y monta las salas (`lib/oficina.js`). |
| `api/equipos.js` | Guarda el equipo de becarios de un proyecto. |
| `api/proyectos.js` | Crea y edita proyectos (oficinas): nombre, clave de sus tareas, repositorio, color, logo y orden. |
| `api/tareas.js` | La ficha de una tarea: leerla, crearla, editarla campo a campo, subtareas y comentarios. |
| `api/migrar.js` | Copia única de Notion a la base de datos (`lib/migrar.js`). Solo funciona mientras `NOTION_TOKEN` siga en Vercel. |
| `api/asignar.js` | Pasa tareas por hacer a un departamento: las recibe su entrada (`ar-lead`, `cto`, `qa-lead`, `sec-lead`, `mk-lead` o `it-lead`) en Preparación (solo tareas sin becario). Con `lanzar: true`, además las lanza en la nube (`lib/lanzar.js`). |
| `api/lanzar.js` | Lanza en la nube una tarea que ya está en un departamento, con la tarea programada de Claude Code de quien está en el panel. |
| `api/conexiones.js` | Lee, guarda (cifradas, `lib/cifrado.js`) y quita las conexiones de quien está en el panel, en la tabla `conexiones`. |
| `api/peticiones.js` | Lista las peticiones al equipo de producto, guarda las nuevas y envía al equipo las guardadas. |
| `api/becarios.js` | Lee las fichas de los becarios y las oficinas de cada uno, y guarda una ficha (crea la fila si falta). |
| `api/chat.js` | Lee los últimos mensajes del chat con el equipo de producto y guarda los nuevos (autor = usuario de la sesión, estado `Pendiente`). |
| `api/tablero.js` | Devuelve las tareas para el kanban, repartidas por fase (`lib/tablero.js`). |
| `api/casatomas.js` | Los módulos de Casa Tomás (`lib/casatomas.js`): ecommerce, asistente telefónico, espacios y bot web, sobre su base con las credenciales del .env (POST `{accion, credenciales, …}`). |
| `api/espacio.js` | El espacio: árbol, búsqueda, papelera, abrir, crear, guardar (con control de versión) y borrar páginas, bases y filas en Supabase (`lib/espacio.js` limpia y valida; `lib/supabase.js` habla con la API REST). |
| `api/clientes.js` | Clientes y Paneles: cada `POST {accion, credenciales}` abre la base del cliente con las credenciales de su `.env` (`lib/clientes.js`, clave secreta con `claveSupabase` de `lib/superadmin.js`). Las acciones `usuarios.*` son Paneles › Usuarios (`lib/paneles-usuarios.js`). `GET` solo da las oficinas. |
| `lib/gasto-clientes.js` | Clientes › **Control de gasto** de cada cliente (lo que antes era «Servicios», «Costes» y «Gestor Gasto» de su Super Admin), en cuatro pestañas (`site/panel/gasto.js`): **Resumen del mes** (coste por servicio: lo metido a mano manda; si no, cuota del plan + consumo leído; comparado con el mes anterior, CSV y tipo de cambio), **Servicios** (plan, precio y consumo frente al límite; se editan y se vuelve a leer el consumo con la función `servicios-uso` de su admin), **IA** (gasto por función y por modelo) y **Recibos** (pago mensual = cuota + gastos del mes, o licencia; borradores, emitir, imprimir/PDF). Lee y escribe en las mismas tablas que usaba su admin. Ver [`docs/control-gasto.md`](docs/control-gasto.md). |
| `api/superadmin.js` | Ajustes → Superadmin de clientes: Supabase, GitHub y Vercel de cada cliente con las credenciales del `.env` (`lib/superadmin.js`). |
| `api/comentarios.js` | Añade y borra comentarios de las páginas y filas del espacio (cada uno borra solo los suyos). |

Todos los datos están en Postgres (Supabase), con `lib/datos.js` (tareas, proyectos, becarios, peticiones, chat y conexiones) y `lib/espacio.js` (el espacio); `lib/supabase.js` habla con la API REST. El esquema está en `sql/` y lo que tienen que saber los agentes, en [`docs/datos.md`](docs/datos.md).

Todas las rutas de `/api` pasan por una sola función, `api/[ruta].js`, que reparte a `lib/api/<ruta>.js` (el plan gratuito de Vercel admite 12 funciones por despliegue). En la tabla, `api/x.js` es `lib/api/x.js`.

El frontend está en `site/`: `index.html` (la web comercial), `admin.html` y `site/panel/` (el panel), y `login.html`. Los avatares son propios (`site/panel/sprites.js`) y no usan sprites de terceros.

Los departamentos y sus becarios por defecto están en `lib/becarios.js` (`DEPARTAMENTOS` y `BECARIOS`). Los agentes de todos los departamentos, y el skill `encargo` que trabaja en la nube, están en el marketplace de plugins [oficiososia/becarios](https://github.com/oficiososia/becarios).

El equipo de producto está en `.claude/`. Hay tres agentes: `producto-po`, `producto-pm` y `producto-cto`. Los coordina el skill `/producto`, que lleva el formato de las tareas.

## Informes de cada cliente (Clientes › Informes)

En **Clientes › Informes** salen todos los informes que tiene hoy el Super Admin de cada cliente, con su vista previa en diapositivas, «Descargar PDF» y, los de tabla, «Descargar CSV»: los 11 de Casa Tomás (tráfico web, lo que hacen los clientes en la web, redes sociales, gasto por proveedor y por familia, vinos de facturas y carta, votación del vino favorito, costes, recibo mensual de Gestor Gasto, auditoría y cheques regalo) y los 2 de Cristalería BV (costes y auditoría). Arriba se elige el mes (o las fechas) y se queda al cambiar de informe; en el móvil los informes se eligen en un desplegable.

No es una copia: es el **mismo código de informes de su admin** (registro, fuentes, modelos, diapositivas y PDF), empaquetado en `site/panel/informes/<cliente>/` con `scripts/informes.mjs`, así que las cifras y los PDF son idénticos a los de su Super Admin. Solo cambian la maqueta (`informes/comun/`) y por dónde salen las lecturas: cada consulta que haría su `supabase` va a `/api/clientes` (`accion: 'proxy'`, `lib/informes.js`) con las credenciales del .env, y el servidor la hace con su clave secreta. Solo se lee (tablas con GET y funciones); las funciones que exigen ser su super admin (auditoría, acciones web, cheques) se repiten como su super admin con la API de Supabase y su token `sbp_`, en una sola consulta y sin cambiar nada de su base. No hace falta ningún SQL ni credencial nueva: basta con `SUPABASE_URL` y `SUPABASE_ACCESS_TOKEN` de cada cliente en el .env. Un cliente sin paquete sigue viendo el resumen del mes de antes.

Cuando cambien los informes en el admin de un cliente, se vuelve a empaquetar con una copia de su repositorio (con `npm ci` hecho) y se sube lo que sale:

```bash
node scripts/informes.mjs casatomas=../admin-casatomas cristaleriabv=../admin-cristaleriabv
```

`site/panel/informes/<cliente>/VERSION` dice de qué commit de su admin es cada paquete.

## Variables de entorno en Vercel

Se configuran en Vercel → proyecto → Settings → Environment Variables, para **Production** y **Preview**. Ninguna va en el repositorio, porque es público.

| Variable | Obligatoria | Valor |
|---|---|---|
| `SESION_SECRETO` | No | Texto aleatorio largo para firmar las sesiones (`openssl rand -base64 32`). Si no está, se firma con `SUPABASE_SECRET_KEY`. Si cambia, se cierran todas las sesiones. |
| `SUPABASE_URL` | Sí | La URL del proyecto de Supabase del panel (`https://<ref>.supabase.co`), en Supabase → Project Settings → API. |
| `SUPABASE_SECRET_KEY` | Sí | Una clave secreta del proyecto (`sb_secret_…`, Project Settings → API Keys). También vale la antigua `service_role`. Nunca llega al navegador. |
| `CONEXIONES_SECRETO` | Para lanzar en la nube | Texto aleatorio largo (32 caracteres o más) con el que se cifran los tokens de las conexiones. Se genera con `openssl rand -base64 32`. Si cambia, hay que volver a pegar los tokens en «Conexiones». |
| `NOTION_TOKEN` | Solo para la copia desde Notion | El token de la conexión interna de Notion. Mientras está, sale el botón «Traer de Notion» en Tareas. Después de copiar, se quita. |

Las tablas se crean pegando `sql/espacio.sql` y después `sql/panel.sql` en el SQL Editor del proyecto (se pueden repetir sin romper nada). Tienen la RLS activada y sin políticas, así que con la clave pública no se lee nada: solo entran las funciones del panel (y los agentes, con el conector de Supabase de la cuenta).

Sin `CONEXIONES_SECRETO` todo funciona menos guardar conexiones y lanzar en la nube. El panel no usa nunca la API de pago de Claude: el equipo de producto trabaja en Claude Code con tu suscripción, y lo que se lanza en la nube corre en tu tarea programada de Claude Code, también con tu suscripción.

## Copiar todo desde Notion (una vez)

El panel ya no usa Notion ni Linear: todo vive en su base de datos. Para traer lo que había en Notion:

1. Crea las tablas (`sql/espacio.sql` y `sql/panel.sql`) y pon `SUPABASE_URL` y `SUPABASE_SECRET_KEY` en Vercel.
2. Deja `NOTION_TOKEN` (la conexión interna «Panel OficiosOsIA», con acceso a OficiosOS, a Registro de entrega y a la página Panel OficiosOsIA).
3. En **Tareas → Traer de Notion → Copiar ahora**. Copia, por este orden, proyectos, fichas de los becarios, peticiones (con su texto), tareas (con todas sus columnas, su tarea padre y su petición), registro de entregas, chat, conexiones y, por lotes, la descripción de cada tarea (el cuerpo de su página, en Markdown).
4. Comprueba la oficina, el kanban y alguna ficha. Si algo falla a medias, vuelve a pulsar: todo se guarda con el id de Notion y se actualiza sin duplicarse (las descripciones que ya hayas editado en el panel no se pisan).
5. Quita `NOTION_TOKEN` de Vercel. El botón desaparece.

Las tareas conservan su id de Notion y reciben su clave `OSI-<número>` por orden de creación. Los proyectos también conservan su id, así que los tokens cifrados de «Conexiones» siguen sirviendo. Los comentarios de las páginas de Notion no se copian.

## Lanzar tareas en la nube

Al asignar una tarea (o con «☁ Lanzar»), el panel llama al **disparador por API de tu tarea programada de Claude Code** para ese proyecto. La sesión se abre en la nube de Anthropic, en tu cuenta de claude.ai y **con tu suscripción** (no con la API de pago). Clona el repositorio del proyecto, lee la tarea en la base de datos del panel, la trabaja con el departamento que toca y termina con un **PR** que revisas y fusionas tú. La tarea pasa a «PR y revisión», en «En espera» y con el enlace en «PR». Los fallos que encuentren Ciberseguridad o Soporte IT y no se arreglen en el PR salen como subtareas. No fusiona, no despliega a producción, no aplica migraciones en producción y no publica en redes.

Cómo se configura, cada persona y en cada proyecto (los pasos también están en la pestaña «Conexiones» y en el [README de oficiososia/becarios](https://github.com/oficiososia/becarios)):

1. **GitHub.** En [claude.ai/code](https://claude.ai/code), que tu cuenta llegue al repositorio del proyecto, aunque sea de otra cuenta de GitHub: con la app de Claude instalada en ese repositorio o con `/web-setup` (si eres colaborador).
2. **Entorno en la nube**, uno por proyecto. Así cada proyecto lleva los tokens de su propia cuenta de Vercel y Supabase:
   - Acceso a red «Custom»: la lista por defecto más `api.vercel.com`, `*.vercel.app`, `api.supabase.com` y `*.supabase.co`.
   - Secretos de red (tipo Bearer): tu token de Vercel para `api.vercel.com` y tu token personal de Supabase para `api.supabase.com`. La sesión los usa sin verlos.
   - Variables de entorno: `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID`, `SUPABASE_PROJECT_REF` y las variables públicas que necesite la app para compilar y probar.
   - Script de configuración (opcional): `plugins/oficina/rutina/setup.sh` de oficiososia/becarios.
3. **Tarea programada** en [claude.ai/code/routines](https://claude.ai/code/routines): el repositorio del proyecto, ese entorno, el modelo que quieras, el conector de Supabase con acceso al proyecto del panel (quita los que no hagan falta) y, como instrucciones, el [prompt de la oficina](https://github.com/oficiososia/becarios/blob/HEAD/plugins/oficina/rutina/prompt.md).
4. **Disparador por API.** Añádeselo, genera el token (solo se ve una vez) y pega la URL y el token en la pestaña «Conexiones», en ese proyecto.

Lo que viaja en cada lanzamiento es el encargo `ENCARGO OFICIOSOSIA v1` (`lib/nube.js`): la tarea, el repositorio, el departamento, su entrada, los becarios del equipo sin pausar, quién lanza y una nota opcional. La sesión solo actúa si el encargo empieza así y el repositorio es el suyo.

Límites de Claude: 30 lanzamientos por hora en cada tarea programada y 100 por cuenta. Cada sesión gasta la suscripción como una sesión normal de Claude Code. Las tareas programadas están en *research preview*: Anthropic puede cambiar el disparador; si lo hace, se toca `lib/nube.js`.

Seguridad: el panel solo dispara contra `https://api.anthropic.com/v1/claude_code/routines/trig_…/fire`. El token va cifrado con AES-256-GCM (`CONEXIONES_SECRETO`), atado a su persona y su proyecto, y solo se descifra en el servidor al lanzar. Un token de disparador solo sirve para lanzar esa tarea programada: no da acceso a la cuenta ni a sus datos.

## Modelo, esfuerzo, instrucciones y pausa en el plugin

El panel guarda las fichas en la tabla `becarios`, pero quien trabaja es el plugin `becarios`. Sus skills leen la ficha de cada becario antes de lanzarlo (`plugins/desarrollo/reference/datos.md` del plugin): si está pausado no lo lanzan, sus instrucciones van en su encargo y, si tienen valor, el modelo y el esfuerzo se pasan como `model` y `effort`.

## Tareas padre y subtareas

Una tarea con tarea padre (`padre_id`) es una subtarea: el panel no la enseña en la oficina, ni en el kanban, ni en «Asignar tareas»; se ve en la ficha de su tarea padre, donde también se crean. `becarios` dice quién tiene la tarea ahora (uno o varios).

## Equipo de producto en Claude Code

1. Abre Claude Code en tu copia de este repositorio (`git pull` para tener `.claude/`).
2. Comprueba que Claude Code tiene el conector de Supabase con acceso al proyecto del panel (`/mcp`). Las tablas y las recetas SQL que usa están en [`docs/datos.md`](docs/datos.md).
3. Escribe `/producto`. Primero contesta los mensajes del chat sin respuesta; luego coge las peticiones en `Pendiente`, de la más antigua a la más nueva. También acepta el id de una petición concreta (`/producto <id>`) o `chat` para contestar solo el chat (`/producto chat`).
4. Por cada petición, la PO, el PM y el CTO informan en una línea y te enseñan las tareas propuestas. Responde `sí`, `cambios: …`, `descartar` o `detalle`.

Si a la PO le falta algo, la petición queda en `Con dudas`, con las preguntas al final de su texto. Contesta y vuelve a enviarla.

Si tienes clonado el repositorio de un proyecto en una carpeta hermana (por ejemplo `../energym-demo`), el CTO lo mira para que el plan técnico sea realista.

## Trabajar en local

Requiere Node 20 o superior.

```bash
npm install
npm test
npm run dev
```

`npm run dev` levanta el panel en http://localhost:3000 imitando a Vercel (URLs limpias, middleware y funciones de `api/`). Lee las variables de un `.env.local`, que no se sube a Git:

```
SESION_SECRETO=un-texto-aleatorio-largo
SUPABASE_URL=https://<ref>.supabase.co
SUPABASE_SECRET_KEY=sb_secret_...
CONEXIONES_SECRETO=otro-texto-aleatorio-largo
```

## Seguridad

- Los usuarios del panel son los de Supabase → Authentication → Users. Las contraseñas viven solo en Supabase y nunca en el repositorio, que es público. Conviene que sean largas y que el registro de usuarios nuevos esté desactivado en Supabase.
- El panel escribe en su base de datos y puede lanzar sesiones con la suscripción de cada uno. Por eso todas las funciones de `api/` comprueban la sesión por su cuenta, además del middleware, y cada persona solo ve y usa sus conexiones.
- Los tokens de Vercel, Supabase y GitHub de los proyectos no pasan por el panel ni por su base de datos: viven en el entorno de la nube de cada persona en claude.ai.

## Marca

`project/` y `chats/` son la entrega original de Claude Design: manual de marca, logotipos y combinaciones de color y tipografía. El panel usa la combinación «Turno de noche» (Sora + IBM Plex Mono, ámbar `#ffb000` sobre `#18191b`).
