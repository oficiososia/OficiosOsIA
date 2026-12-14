# Web comercial de OficiosOsIA

La web pública para vender los servicios de OficiosOsIA. Es independiente del panel interno
(`site/`, `api/`, `middleware.js`): HTML, CSS y JS estáticos, sin build ni dependencias, y sin login.

| Archivo | Qué es |
|---|---|
| `index.html` | La página: servicios, método, precios, clientes, equipo, preguntas y contacto. |
| `styles.css` | Estilos. Mismo sistema visual que el panel (Sora + IBM Plex Mono, ámbar), pero sin depender de él. |
| `app.js` | Menú del móvil y formulario de contacto (abre el correo con el mensaje listo para `oficiososia@gmail.com`). |
| `vercel.json` | Configuración del proyecto de Vercel de la web. |
| `logo/` | Icono y logotipo. |

## Publicarla

Es un proyecto de Vercel aparte, conectado al mismo repositorio:

1. Vercel → **Add New → Project** → importar `oficiososia/oficiososia`.
2. **Root Directory**: `web`. Framework: **Other**. Sin comando de build.
3. Deploy. Cada push a `main` que toque `web/` la vuelve a publicar.
4. Cuando haya dominio (por ejemplo `oficiososia.com`), añadirlo en **Settings → Domains** y poner
   en `index.html` la etiqueta `<link rel="canonical">` y `og:url` con ese dominio.

Para verla en local: `npx serve web` (o cualquier servidor estático) y abrir la URL que indique.

## Qué revisar antes de publicar

- Precio «desde 100 €/mes» de la cuota.
- Los clientes que salen en «Clientes» (Casa Tomás, Cristalería BV y Fisioterapia Jorge Planelles Ricarte) y la descripción de cada uno.
- El enlace a la política de privacidad apunta a `/legal` del panel; tiene datos por rellenar (`[Razón social]`, `[NIF]`).
