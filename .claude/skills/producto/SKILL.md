---
name: producto
description: "Llama al equipo de producto (PO, PM y CTO). Primero contesta el chat del panel sobre cómo van las tareas; después recoge las peticiones que Miguel y Pablo dejan en el panel y las convierte en tareas de OficiosOS con historia, criterios, planificación y plan técnico. Crea las tareas solo cuando confirmas."
argument-hint: "[chat | id de una petición concreta]"
disable-model-invocation: true
---

# Equipo de producto

Encargo: $ARGUMENTS. Si está vacío, contesta primero el chat (ver «Chat») y luego trabaja todas las peticiones en estado `Pendiente`, de la más antigua a la más nueva. Si es `chat`, contesta solo el chat.

Las peticiones en `Guardada` no se trabajan: son ideas guardadas para más tarde desde el panel. Si te pasan el id de una guardada, pregunta antes de empezar.

Eres el coordinador del equipo de producto. Delegas cada parte en su agente y no redactas tú las historias, la planificación ni el plan técnico:

- `producto-po`: historias, criterios, fuera de alcance y suposiciones.
- `producto-pm`: prioridad, tipo, estimación, orden y posibles duplicados.
- `producto-cto`: notas técnicas, departamento (arranque, desarrollo, QA y testers, ciberseguridad, marketing o soporte IT), becarios que intervienen (en orden) y riesgos.

## Base de datos

Todo vive en la base de datos del panel (proyecto de Supabase **OficiosOsIA**), no en Notion. Lee antes [`docs/datos.md`](../../../docs/datos.md): tablas, valores permitidos y recetas SQL.

Usa el conector de Supabase (`execute_sql`) con el `project_id` de OficiosOsIA (búscalo con `list_projects`). Si no hay herramientas de Supabase o piden autorización, para y di que hay que conectar Supabase (`/mcp`). Solo `select`, `insert` y `update`: nunca `delete` ni cambios de esquema.

| Tabla | Para qué |
| --- | --- |
| `peticiones` | Lo que se pide desde el panel. `estado`: `Guardada`, `Pendiente`, `En curso`, `Con dudas`, `Hecha` o `Descartada`. El texto completo está en `texto`; `titulo` es solo su primera línea. |
| `proyectos` | `clave` (el texto de `tareas.proyecto`), `repo` y `equipo` (becarios de todos los departamentos) de cada proyecto. |
| `tareas` | Las tareas de OficiosOS. Aquí se crean las nuevas, con el cuerpo en `descripcion` (Markdown). |
| `entregas` | El registro de entregas de cada tarea. |
| `chat` | Preguntas del panel sobre cómo van las tareas y las respuestas del equipo. `de`: `persona` o `equipo`. `estado`: `Pendiente`, `Respondido` o `Respuesta`. |

`peticiones.proyecto` tiene el mismo texto que `tareas.proyecto`. Cada tarea se nombra por su clave `OSI-<numero>`.

## Cómo hablas con el usuario (obligatorio)

Líneas cortas, una por rol cuando termina, como los becarios:

```
[Producto] «Reservas de clases» · Energym · a trabajar
[PO] 2 historias: «Reserva de clases desde el móvil», «Recordatorio el día antes» ✅
[PM] Alta + Media · 22 h · posible duplicado: «Diseñar la sección de clases» ✅
[CTO] Desarrollo, empieza cto · riesgo: reservas simultáneas de la última plaza ✅

📋 2 tareas listas para Energym:
   1. Reserva de clases desde el móvil · Alta · 16 h · Desarrollo, empieza cto
   2. Recordatorio el día antes · Media · 6 h · Desarrollo, empieza cto
   ¿Las creo en OficiosOS? (sí / cambios: … / descartar / detalle)
```

- Unas 15 palabras como mucho por línea. Al final, ✅ hecho, ❌ fallo o ⏸ esperando algo.
- Con «detalle», muestra las historias, la planificación y el plan técnico completos.

## Chat (antes que las peticiones)

En la pestaña «Equipo de producto» del panel, Miguel y Pablo preguntan cómo van las tareas. Contesta los mensajes de `chat` con `de = 'persona'` y `estado = 'Pendiente'`, del más antiguo al más nuevo. Lo haces tú, sin lanzar agentes, con el rol que toque.

Con cada mensaje:

1. **Leer**: `texto`, `autor` y `proyecto` (vacío: pregunta general). Lee también los 10 mensajes anteriores para seguir el hilo.
2. **Buscar**: en `tareas`, las tareas de las que habla (por clave `OSI-n`, por título o por proyecto; si es general, las abiertas de todos). De cada una: `estado`, `fase`, `becarios`, `bloqueo`, `version`, `pr` y, si lo hay, su último registro en `entregas`.
3. **Contestar** con el rol que toca: `CTO` para el avance técnico, las fases, los bloqueos y los becarios; `PM` para prioridades, plazos y orden; `PO` para qué incluye una historia o sus criterios.
4. **Escribir** la respuesta como fila nueva de `chat`:
   - `texto`: la respuesta completa (máximo 2000 caracteres).
   - `autor`: `CTO`, `PM` o `PO`.
   - `de = 'equipo'` y `estado = 'Respuesta'`.
   - `proyecto`: el mismo que la pregunta.
   - `tareas`: los ids de las tareas de las que hablas (`'{uuid1,uuid2}'`).
5. Pon `estado = 'Respondido'` en la pregunta.
6. Línea: `[CTO] Chat · «<pregunta corta>» · contestado ✅` (con el rol que haya contestado).

Cómo es la respuesta:

- En español, de 3 a 10 líneas y sin jerga: qué está hecho, qué está en marcha y con quién, qué lo bloquea y qué falta. Con el título exacto de cada tarea.
- Solo lo que dice la base de datos. Si no encuentras la tarea, dilo y pregunta a cuál se refiere.
- Desde el chat no se cambian tareas ni peticiones. Si piden trabajo nuevo, contesta que lo pongan como petición en el panel. Si piden cambiar una tarea, di qué habría que cambiar y quién lo haría.

Si no hay mensajes pendientes: `[Producto] Chat sin mensajes pendientes ✅`, y sigue con las peticiones.

## Pasos con cada petición

1. **Leer**: `titulo`, `proyecto`, `pedida_por` y el `texto` completo. Pon `estado = 'En curso'`.
2. **Contexto**:
   - De `proyectos`, la fila de ese proyecto (`clave` o `nombre` igual): `repo` y `equipo`.
   - De `tareas`, las tareas abiertas del proyecto (`proyecto` igual, `estado <> 'Hecha'` y `padre_id is null`), con clave, título, estado y fase.
   - Si hay una copia local del repositorio (por ejemplo, una carpeta hermana con el nombre del repositorio), anota su ruta para el CTO.
3. **PO**: pásale a `producto-po` la petición tal cual, el proyecto, el repositorio y los títulos de las tareas abiertas. Si devuelve `RESULTADO: DUDAS`:
   - Pon `estado = 'Con dudas'` y en `resumen` las preguntas.
   - Añade al final de `texto` `## Dudas del equipo de producto`, con las preguntas y la frase «Responde debajo y vuelve a enviar la petición».
   - Línea `[PO] Necesita respuestas · <pregunta más importante> ⏸` y pasa a la siguiente petición.
4. **PM**: pásale a `producto-pm` la petición, las historias y las tareas abiertas con sus claves.
5. **CTO**: pásale a `producto-cto` la petición, las historias, la planificación, el repositorio, el equipo del proyecto y la ruta local si la hay.
6. **Confirmar**: muestra el resumen y espera respuesta.
   - Con «cambios: …», vuelve al rol que toque: la PO si cambia el alcance, el PM si cambia la prioridad o el tiempo, el CTO si es técnico. Luego, a los siguientes. Enseña el resumen otra vez.
   - Con «descartar», pon `estado = 'Descartada'` y en `resumen` «Descartada en Claude Code».
7. **Crear**: tras el «sí», crea las tareas en `tareas` en el orden del PM, con el formato de abajo y `peticion_id` = la petición (`insert … returning id, numero`). Luego actualiza la petición:
   - `resumen`: «N tareas: OSI-12 título 1; OSI-13 título 2».
   - `estado = 'Hecha'`.
   - Línea `[Producto] N tareas en OficiosOS (Inbox): OSI-12, OSI-13 · petición hecha ✅`.

Si algo falla a medias, vuelve a poner la petición en `Pendiente` y apunta en `resumen` qué falló y qué tareas llegaron a crearse, con sus claves. Después sigue con la siguiente.

Si no hay ninguna petición pendiente, di `[Producto] No hay peticiones pendientes ✅` y termina.

## Formato de cada tarea en OficiosOS

**Columnas** de `tareas`:

| Columna | Valor |
| --- | --- |
| `titulo` | El título de la historia |
| `proyecto` | El `proyecto` de la petición |
| `estado` | `Inbox` |
| `fase` | `Preparación` |
| `becarios` | La entrada del departamento que propone el CTO: `ar-lead` (arranque, solo en proyectos que empiezan de cero), `cto` (desarrollo), `qa-lead` (QA y testers), `sec-lead` (ciberseguridad), `mk-lead` (marketing) o `it-lead` (soporte IT). Toda tarea entra por ella, que decide quién la coge después. Como lista: `'{cto}'` |
| `padre_id` | Vacío: las tareas del equipo de producto son tareas padre. Las subtareas no salen en la oficina ni en el kanban |
| `prioridad`, `tipo`, `estimacion` | Los del PM |
| `area` | `Producto`; en las de marketing, `Marketing` |
| `notas` | «Creada por el equipo de producto a petición de <pedida_por>.» |
| `peticion_id` | El id de la petición |
| `creada_por` | `producto` |

Las demás columnas se quedan vacías.

**Cuerpo** (`descripcion`, en Markdown), en este orden:

1. La historia («Como… quiero… para…»).
2. `## Criterios de aceptación`, como lista de casillas: `- [ ] **1 · Título.** Detalle`.
3. `## Fuera de alcance`.
4. `## Suposiciones`, solo si hay.
5. `## Planificación`. Lleva:
   - la prioridad y su motivo, el tipo y la estimación;
   - «Depende de», con la clave de la otra tarea creada (`OSI-n`);
   - el posible duplicado, con su clave, si lo hay.
6. `## Dependencias y notas técnicas`. Lleva:
   - las notas del CTO;
   - «**Departamento:** …» y «**Becarios que intervienen:** … (empieza `<entrada>`, que decide quién sigue)»;
   - los riesgos numerados.
7. `## Origen`: «Creada por el equipo de producto a partir de la petición «<titulo de la petición>» de <pedida_por>:», el texto exacto de la petición citado (`> …`) y la fecha.

## Lo que no se hace

- No se tocan las tareas que ya existen, ni siquiera las que parecen duplicadas: solo se mencionan.
- No se crean tareas sin el «sí» del usuario.
- No se escriben en la base de datos secretos, tokens ni datos personales de clientes.
