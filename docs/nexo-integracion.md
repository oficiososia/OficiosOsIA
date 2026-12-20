# Integración de Nexo en el panel (plan)

Estado: **propuesta, sin implementar**. Redactado el 19-dic-2026 a partir de los repos
`oficiososia/entrenos-online` (commit `28c4e31`) y `oficiososia/entrenos-atleta` (commit `b098d74`).
Los datos de esas apps salen de su código y sus docs; lo deducido va marcado.

## 1. Qué es Nexo

Son dos apps Next.js 16 sobre **una sola base de Supabase** (proyecto `nlxoxzvtykvjuzbwkubs`):

| Repo | Qué es | Despliegue |
|---|---|---|
| `entrenos-online` | App del entrenador (SaaS de triatlón por invitación): biblioteca, periodización, fichas de atleta, copiloto IA, grupos, «Preparar carrera», altas y RGPD. Es la **dueña del esquema**: 347 migraciones, que se aplican a mano en el SQL Editor (`docs/entregables/aplicar-en-supabase/`). | Vercel `dub1`, 6 crons, CI `arbol.yml` y `salud.yml` (diaria) |
| `entrenos-atleta` | App del atleta. En el código, **«Nexo» es el nombre de esta app** (`QUITAR-SUGERENCIAS.md`, tabla `nexo_sugerencias`). Hoy, semana, chat, actividades, carga, «Preparar carrera», «Dónde entrenar», PWA y push. Sus 23 migraciones son históricas: las nuevas van a `entrenos-online`. | Vercel `dub1`, sin crons ni CI |

Las dos comparten unos 250 ficheros «espejo» (`// ESPEJO de …`), vigilados por `npm run espejo:check`, que solo existe en el repo del atleta y no corre en CI.

Ninguna de las dos tiene endpoint de salud ni de administración. La app prohíbe la clave `service_role` en su código de ejecución (test `lib/supabase/no-service-role-in-runtime.test.ts`). Para las RPC sin sesión usa un patrón propio: funciones `SECURITY DEFINER` que exigen un secreto (`*_DB_SECRET`).

## 2. Encaje con lo que ya tiene el panel

> **Actualización 20-dic:** las ramas `claude/project-thread-*` del 17 y 18 de diciembre (sin fusionar todavía) cambian el modelo de Clientes. Las credenciales de cada cliente se leen del `.env`, como en el Superadmin (commits `916674b`, `6bf3a2c` y `9b5c254`), y desaparece la tabla `clientes`. Con ese modelo, Nexo entra como un cliente más del `.env` (prefijo `NEXO__`) y la opción A de la sección 3 deja de guardar la clave en una tabla. La opción B (RPC con `PANEL_DB_SECRET`) encaja igual: el secreto va en el `.env` de ese cliente.

| Apartado del panel | ¿Sirve tal cual para Nexo? | Motivo |
|---|---|---|
| **Clientes** (`lib/clientes.js`) | **No** | Lee la plantilla de admin común (`audit_log`, `user_roles`, `super_admins`, `peticiones`, `trafico_web_*`, `fallos_internos`…), y ninguna de esas tablas existe en Nexo (verificado). |
| **Superadmin** (`lib/superadmin.js`) | **Sí** | Es genérico (Supabase, GitHub y Vercel con las credenciales del `.env`). Nexo cuenta como dos clientes del `.env`: uno por repo y proyecto de Vercel, con el mismo Supabase. |
| **APIs** (`lib/gasto-claude.js`) | Parcial | Lee la Console de Anthropic. Nexo gasta sobre todo en OpenAI y apunta cada llamada en su tabla `ai_usage` (`cost_usd`, `model`, `task`…), y esa tabla no la ve. |
| **Oficina / Conexiones** | **Sí** | Basta con crear la oficina con su repo y configurar la tarea programada en la nube de cada persona. |
| `/entrenos` y `/legal` | Ya integrado | Son la «Website URL» y la política de privacidad que piden intervals.icu y Garmin. |

## 3. Cómo leer los datos de Nexo (decisión clave)

Nexo guarda **datos de salud** de atletas: lesiones, fisiología y consentimientos `salud` e `ia_salud`. Una clave secreta de su Supabase en el panel lo puede leer todo y se salta la RLS.

- **Opción A, clave secreta en la tabla `clientes`.** Es rápida y no toca Nexo. A cambio, el panel queda con acceso total a datos de salud, en contra de la regla de la propia app de no usar `service_role` en ejecución. Solo la aceptaría para una prueba.
- **Opción B (recomendada): RPC de solo agregados con secreto.** Sigue el patrón que ya usa Nexo. En `entrenos-online` se añade una migración con funciones `panel_*` `SECURITY DEFINER` que comprueban `PANEL_DB_SECRET` y devuelven solo recuentos y sumas, nunca filas de atletas. El panel las llama con la clave publicable y el secreto. Si el secreto se filtra, lo que queda expuesto son agregados, no datos de salud.

Funciones propuestas (opción B), todas de solo lectura:

| Función | Devuelve |
|---|---|
| `panel_resumen(secreto)` | Entrenadores (`profiles.role`), atletas activos sin los de prueba (`athletes.is_active`, `is_test`), altas pendientes, conexiones de intervals.icu y suscripciones push |
| `panel_gasto_ia(secreto, desde, hasta)` | `ai_usage` agregada por día, modelo y tarea (`cost_usd`, tokens, llamadas) |
| `panel_sugerencias(secreto, limite)` | `nexo_sugerencias` sin `athlete_id`, solo si la tabla sigue (es TEMPORAL, ver `QUITAR-SUGERENCIAS.md`) |
| `panel_visitas_preparar(secreto, dias)` | `private.preparar_visitas` (totales por día y origen), que hoy no sale por REST |
| `panel_auditoria(secreto, dias)` | `coach_id_sync_audit_log` |

## 4. Fases

**Fase 0. Preparar** (manual, sin código)
1. Decidir los puntos abiertos (sección 6).
2. Comprobar el acceso: `PENDIENTES.md` de `entrenos-online` dice que los repos están en `oficiososia` como colaborador sin admin y que el proyecto de Supabase salió de la organización de Miguel. Hay que confirmar quién puede crear tokens de Supabase y Vercel e instalar la app de Claude en los dos repos.

**Fase 1. Lo que no toca Nexo** (solo el panel; esfuerzo S)
1. Crear la oficina **Nexo** con el repo `oficiososia/entrenos-online`, que es el dueño del esquema, y su tema en `site/panel/temas.js`.
2. Superadmin: documentar en el README el bloque del `.env` para los dos clientes, `NEXO_ENTRENADOR__*` y `NEXO_ATLETA__*` (prefijo y doble guion bajo, como el resto) (mismo `SUPABASE_URL`, `GITHUB_REPO` y `VERCEL_PROJECT` distintos). Con eso ya se ven sus despliegues, sus PR y sus variables de Vercel, y el panel avisa de las que faltan (por ejemplo `ANTHROPIC_API_KEY` y `OPENAI_API_KEY` en entrenos-atleta, según su `docs/PENDIENTES.md`).
3. Superadmin: añadir el estado de los workflows de GitHub Actions. Así se ve el resultado de `salud.yml` y `arbol.yml` de `entrenos-online` (esfuerzo S/M, con el token de GitHub que ya se usa).

**Fase 2. RPC del panel en Nexo** (PR en `entrenos-online`; esfuerzo M)
1. Migración `AAAAMMDDHHMMSS_panel_agregados.sql` con las funciones de la sección 3, `revoke` a `public` y `grant execute` a `anon`. Va con su copia en `docs/entregables/aplicar-en-supabase/` y su test, como el resto de migraciones de Nexo.
2. Variable `PANEL_DB_SECRET` (32 caracteres o más), solo en la base (`private.webhook_secrets` o el mecanismo que usen los `*_DB_SECRET` actuales; hay que mirar cómo lo guardan) y en el Vercel del panel.
3. La migración la aplica Miguel o Pablo a mano. Los becarios no aplican migraciones en producción.

**Fase 3. Vista Nexo en el panel** (esfuerzo M)
1. `lib/nexo.js`: un cliente pequeño que llama a `/rest/v1/rpc/panel_*` con `NEXO_SUPABASE_URL`, `NEXO_SUPABASE_PUBLICA` y `PANEL_DB_SECRET`, todas en Vercel. Con tests y un Supabase falso, como `tests/clientes.test.js`.
2. `lib/api/nexo.js`, registrado en `api/[ruta].js` (sigue siendo una sola función de Vercel).
3. Frontend: una tarjeta de Nexo en **Clientes** con un resumen, gasto de IA, sugerencias, visitas a «Preparar carrera» y auditoría. Alternativa: dentro de «Control de gasto», que hoy está en «Próximamente».
4. El gasto de IA de Nexo aparece también en **APIs** como «Nexo (OpenAI + Claude)», al lado de las cuentas de Anthropic.

**Fase 4. Trabajo de los becarios en Nexo** (opcional)
- Conexiones: la tarea programada de cada persona para la oficina Nexo, con su entorno en la nube. La red tiene que llegar a `api.vercel.com`, `*.supabase.co` y `api.openai.com` si se ejecutan las evaluaciones.
- Mover `espejo:check` a CI (en `entrenos-atleta`, con el repo hermano clonado) para que las copias no se desvíen.

## 5. Riesgos

- **RGPD:** el panel nunca debe guardar ni mostrar datos de un atleta concreto. Solo agregados (opción B).
- **Esquema a mano:** las tablas núcleo (`profiles`, `ai_usage`, `workouts`…) no tienen migración de creación. Las columnas de `ai_usage` salen de `docs/bd/DATABASE_SCHEMA.md`, y antes de escribir las RPC hay que comprobarlas en la base real.
- **`nexo_sugerencias` es temporal:** si se quita, `panel_sugerencias` debe desaparecer en la misma migración.
- **Permisos de GitHub:** si `oficiososia` no es admin de los repos, puede que no pueda instalar la app de Claude ni crear secretos de Actions.

## 6. Decisiones abiertas

1. ¿«Nexo» en el panel son las dos apps o solo la del atleta? Este plan asume las dos, que es el producto entero.
2. ¿Una oficina (Nexo, con `entrenos-online`) o dos, una por repo? En el panel, cada oficina admite un solo repo.
3. ¿Opción A (clave secreta, rápida) u opción B (RPC con secreto, recomendada)?
4. ¿Dónde va la vista: dentro de Clientes o en «Control de gasto»?
