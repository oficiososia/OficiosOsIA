# Clientes › Control de gasto

Sustituye, en el panel de OficiosOsIA, a tres pantallas del Super Admin de cada cliente: **Servicios** (Estado, Servicios, Costes y Modelos), la antigua **Costes** y el **Gestor Gasto** (recibos). Se abre en `/admin#clientes/<PREFIJO>/gasto` y usa las credenciales del cliente del `.env` (igual que el resto de Clientes): no hace falta ninguna credencial nueva.

## Pestañas

- **Resumen del mes.** Cuánto cuesta el mes elegido, servicio a servicio, y la comparación con el anterior. De dónde sale cada importe (el mismo cálculo que `src/lib/informeServicios.ts` de los admins):
  1. Lo metido a mano para ese mes (`servicios_costes_mes`) manda. Se mete con «Meter coste» y se quita con «Quitar (volver a la estimación)».
  2. Si no, la estimación: la cuota del plan (precio de hoy) + lo gastado por uso según la última lectura de ese mes (`servicios_uso.coste_variable`).
  3. «Falta meterlo» si el servicio de pago no tiene precio, o si es por uso y ese mes no tiene lectura.
  Arriba: total, metido a mano, faltan por meter y, en el mes en curso, la IA del mes con su previsión (`ia_coste_mes`). Abajo, el tipo de cambio (euros por dólar, `servicios_config`) y «Descargar CSV».
- **Servicios.** Cada servicio con su plan, su precio y su consumo frente al límite del plan (última lectura, `servicios_uso_ultimas`): verde, ámbar (70 %) o rojo (90 %). «Editar» cambia plan, ciclo, precios, moneda, renovación, notas, «lo usamos» y «por confirmar». «Actualizar consumo» (todos) y «Leer» (uno) piden a la función `servicios-uso` del cliente que vuelva a leer Vercel, Supabase, GitHub, Resend, Stripe, OpenAI…
- **IA.** Gasto de la IA por función y por modelo en un rango de días (`ia_coste_por_funcion`, `ia_coste_por_modelo`), con avisos de las funciones que llevan una semana sin apuntar su gasto y de los modelos sin tarifa.
- **Recibos.** Los recibos a este cliente, en las mismas tablas que usaba su Gestor Gasto (`oficiososia_facturacion_config`, `oficiososia_facturas`, `oficiososia_borradores`) y con la misma forma de documento. «＋ Pago mensual» prepara la cuota fija (la del último recibo) y los gastos del mes de «Resumen del mes» (lo que cuesta 0 € no entra); cada línea se cambia, se descuenta o se quita. «Guardar borrador», «Emitir recibo» (número `R-AAAA-NNN`, no se repite) e «Imprimir» (Imprimir → Guardar como PDF). Son recibos: sin datos fiscales, IVA ni retención.

## «Actualizar consumo» y el admin de cada cliente

La función `servicios-uso` de cada admin solo aceptaba a un super admin con sesión. Para que el panel pueda pedir una lectura nueva, acepta también la clave de servicio del proyecto (la service role, que ya da acceso total a su base, o una `sb_secret_` comprobada en Auth admin). Ese cambio está en la rama `claude/project-thread-unk24r` de `admin-casatomas` y de `admin-cristaleriabv`; hasta que se suba, el panel enseña las últimas lecturas guardadas y avisa de que la función aún no acepta al panel.
