# Base de datos del panel (sustituye a Notion y Linear)

Todo lo que antes vivía en Notion (tareas de OficiosOS, proyectos, becarios, peticiones, chat, conexiones y registro de entregas) y lo que se llevaba en Linear vive ahora en la base de datos Postgres del panel, en el proyecto de Supabase **OficiosOsIA**. El panel la lee y escribe con su clave secreta; los agentes (equipo de producto y becarios) la usan con el **conector de Supabase** de Claude.

## Cómo conectarse (agentes)

1. Herramientas: las del conector de Supabase (`execute_sql`, `list_projects`). Si no hay, para y di que hay que conectar Supabase (`/mcp` o el conector de Claude).
2. `project_id`: el del proyecto **OficiosOsIA**. Búscalo una vez con `list_projects` (por nombre) y reutilízalo.
3. Todo se hace con `execute_sql`. Lee con `select`; escribe con `insert … returning id, numero` y `update … returning id`. Nunca `delete`, `drop`, `truncate` ni `alter`: el esquema solo se cambia con el SQL de `sql/` del repositorio del panel.
4. Escapa los textos como literales de Postgres: comillas simples duplicadas (`'L''Hospitalet'`) o, para textos largos en Markdown, *dollar quoting* (`$md$ … $md$`).
5. Nunca escribas secretos, tokens ni datos personales de clientes.

## Enlaces

- Una tarea se identifica por su clave `OSI-<numero>` y se abre en el panel en `<URL del panel>/#tareas/<id>`.
- Una página del espacio se abre en `<URL del panel>/#espacio/<id>`.

## Tablas

### `tareas` (antes la base «OficiosOS» de Notion)

| Columna | Tipo | Notas |
| --- | --- | --- |
| `id` | uuid | Las migradas de Notion conservan su id. |
| `numero` | bigint | Automático. La clave es `OSI-<numero>`. |
| `titulo` | text | Máx. 300 caracteres. |
| `proyecto` | text | El mismo texto que `proyectos.clave`. |
| `estado` | text | `Inbox`, `Por hacer`, `En progreso`, `En espera` o `Hecha`. |
| `fase` | text | `Preparación`, `Cimientos`, `Desarrollo y unitarias`, `Auditoría`, `Producción`, `Intervención`, `Pruebas`, `Despliegue DEMO`, `QA DEMO`, `PR y revisión`, `Despliegue PROD`, `QA PROD` o `Cerrada`. |
| `becarios` | text[] | Quién la tiene **ahora**: `'{cto}'`, `'{frontend,backend-datos}'`. Vacío `'{}'` = nadie. |
| `prioridad` | text | `Alta`, `Media` o `Baja`. |
| `tipo` | text | `Profunda`, `Rápida` o `Administrativa`. |
| `area` | text | `Producto`, `Negocio`, `Marketing`, `Ventas`, `Administración` o `Personal`. |
| `encargado` | text | Persona responsable (Pablo, Miguel…). |
| `estimacion`, `horas` | numeric | Horas estimadas y reales. |
| `fecha_limite` | date | |
| `bloqueo` | text | Motivo cuando `estado = 'En espera'`. |
| `pr` | text | URL del PR. |
| `version` | text | SHA corto del commit candidato o publicado. |
| `notas`, `idea` | text | Notas cortas. |
| `descripcion` | text | **El cuerpo de la tarea en Markdown**: historia, criterios, plan técnico, reparto… |
| `padre_id` | uuid | Con padre = subtarea. Las subtareas no salen en el kanban ni en la oficina. |
| `peticion_id` | uuid | Petición de la que sale. |
| `creada_por`, `creada_en`, `editada_en` | | `editada_en` se pone sola. |

### `tarea_comentarios`

`id`, `tarea_id`, `autor` (persona o id del becario), `texto` (Markdown), `creado_en`.

### `entregas` (antes «Registro de entregas»)

`tarea_id`, `titulo`, `tipo` (`Validación`, `Despliegue`, `Revisión`, `Defecto`, `Bloqueo` o `Cierre`), `fase`, `resultado` (`Superado`, `Fallido` o `Bloqueado`), `severidad` (`Bloqueante`, `Alta`, `Media` o `Baja`), `becario`, `version`, `pr`, `ci` (URL de la ejecución), `evidencias` (Markdown), `creada_en`.

### `proyectos`

`id`, `nombre`, `clave` (texto de `tareas.proyecto`), `equipo` (text[] con los ids de los becarios), `repo` (URL de GitHub), `orden`, `logo`, `color`.

### `becarios`

`id` (el id del agente: `cto`, `frontend`, `qa-lead`…), `nombre`, `papel`, `pausado`, `instrucciones` (reglas extra que el becario sigue en todas sus tareas), `modelo`, `esfuerzo` y el avatar.

### `peticiones`

`id`, `titulo` (primera línea), `texto` (la petición completa), `proyecto`, `estado` (`Guardada`, `Pendiente`, `En curso`, `Con dudas`, `Hecha` o `Descartada`), `pedida_por`, `resumen`, `creada_en`. Las tareas creadas a partir de una petición llevan `tareas.peticion_id`.

### `chat`

`id`, `texto`, `autor` (persona, o `CTO`/`PM`/`PO`), `de` (`persona` o `equipo`), `estado` (`Pendiente`, `Respondido` o `Respuesta`), `proyecto`, `tareas` (uuid[] de las tareas de las que se habla), `creado_en`.

### `conexiones`

Las tareas programadas de cada persona en cada proyecto, con el token **cifrado**. Los agentes no la leen.

### `espacio_paginas` y `espacio_comentarios`

El espacio tipo Notion del panel (páginas, wikis y bases propias). Las páginas tienen `contenido` en bloques JSON: para documentación que deban leer los agentes, mejor en la `descripcion` de la tarea o en el repositorio.

## Recetas

Leer una tarea por clave o por id:

```sql
select id, numero, titulo, proyecto, estado, fase, becarios, prioridad, bloqueo, pr, version, descripcion
from tareas where numero = 123;            -- OSI-123
-- o: where id = '2ad3221d-8eb7-80e9-8cb3-d3e45b98ab27'
```

Tareas abiertas de un proyecto (solo tareas padre):

```sql
select numero, titulo, estado, fase, becarios, prioridad
from tareas
where proyecto = 'Energym' and estado <> 'Hecha' and padre_id is null
order by editada_en desc;
```

Crear una tarea (con su cuerpo en Markdown) y obtener su clave:

```sql
insert into tareas (titulo, proyecto, estado, fase, becarios, prioridad, tipo, area, estimacion, notas, descripcion, peticion_id, creada_por)
values ('Reserva de clases desde el móvil', 'Energym', 'Inbox', 'Preparación', '{cto}', 'Alta', 'Profunda', 'Producto', 16,
        'Creada por el equipo de producto a petición de Pablo.',
        $md$Como socio quiero…

## Criterios de aceptación
- [ ] **1 · …** …$md$,
        '<id de la petición>', 'producto')
returning id, numero;
```

Crear una subtarea:

```sql
insert into tareas (titulo, proyecto, padre_id, creada_por)
select 'Tests de reservas', proyecto, id, 'frontend' from tareas where numero = 123
returning id, numero;
```

Pasar la tarea al siguiente becario y de fase:

```sql
update tareas set becarios = '{frontend,backend-servicios}', fase = 'Desarrollo y unitarias', estado = 'En progreso'
where numero = 123 returning numero, fase, becarios;
```

Bloquearla y desbloquearla:

```sql
update tareas set estado = 'En espera', bloqueo = 'Falta la clave de Stripe de producción' where numero = 123;
update tareas set estado = 'En progreso', bloqueo = '' where numero = 123;
```

Añadir al cuerpo (sin pisar lo que hay):

```sql
update tareas set descripcion = descripcion || $md$

## Plan técnico
…$md$ where numero = 123;
```

Comentar:

```sql
insert into tarea_comentarios (tarea_id, autor, texto)
select id, 'cto', 'PR listo para revisión: https://github.com/…/pull/12' from tareas where numero = 123;
```

Registrar una entrega:

```sql
insert into entregas (tarea_id, titulo, tipo, fase, resultado, becario, version, pr, ci, evidencias)
select id, 'QA en DEMO', 'Validación', 'QA DEMO', 'Superado', 'qa-funcional', 'a1b2c3d', 'https://github.com/…/pull/12', 'https://github.com/…/actions/runs/1', $md$- Móvil y escritorio OK$md$
from tareas where numero = 123;
```

Cerrar:

```sql
update tareas set estado = 'Hecha', fase = 'Cerrada', becarios = '{}' where numero = 123;
```

Leer las instrucciones extra de un becario y si está pausado:

```sql
select pausado, instrucciones from becarios where id = 'frontend';
```

Equipo y repositorio de un proyecto:

```sql
select nombre, clave, repo, equipo from proyectos where clave = 'Energym' or nombre = 'Energym';
```
