# Clarificación 008 — Precio base con cotizaciones

Cada pregunta tiene opciones y una recomendación con su motivo. Respondé
con el número; si ninguna sirve, escribí la tuya.

**Ya respondido por el dueño (2026-12-16)**: se saca «a cotizar»; toda publicación tiene precio base y se paga antes de publicarse; queda la opción
de aceptar o no cotizaciones; se agregan a la búsqueda los filtros «acepta cotización» y «acepta contraoferta». Comisión sobre el precio final, con
comisión extra sobre un aumento y sin devolución en una baja; «pago al terminar» se saca; comprobante con tarjeta opcional para el cliente y
obligatorio para el administrador, con transferencia obligatorio para los dos (ver `REVISAR-ANTES-DE-PRODUCCION.md`, R1).

---

## C1. ¿Qué diferencia hay entre «acepta cotización» y «acepta contraoferta»?

**Contexto**: pediste dos filtros, así que son dos cosas distintas. En el código hay dos maneras de ofrecer otro precio:
- **Contraoferta**: postularse con otro monto que el publicado. La publicación ya guarda «permitir contraofertas» (sí por defecto); hoy solo se ve al
  editar, no al crear.
- **Cotización formal**: un documento con ítems, impuestos, validez y PDF (11 rutas, 3 pantallas). Puede postular a la vez, y al aceptarse su
  total pasa a ser el precio del contrato.

**Hallazgo**: hoy una cotización formal **ignora** «permitir contraofertas». En una publicación que dice «no» a las contraofertas igual se puede
mandar una cotización formal por otro monto, porque la ruta de cotizaciones no mira esa opción (0 apariciones). Esto se arregla con cualquiera de
las opciones de abajo.

| # | Opción | Implica |
|---|---|---|
| A | **Dos opciones separadas**: «acepta contraofertas» (otro monto, sin documento) y «acepta cotizaciones» (documento con detalle y PDF). Cada una con su filtro. | Una columna nueva para «acepta cotizaciones» y una pregunta más al publicar. La cotización formal queda, y se respeta la opción. Sirve para trabajos que el trabajador necesita detallar (materiales, etapas). |
| B | **Una sola opción**: «acepta otro precio», que vale para las dos maneras. Los dos filtros pasan a ser uno. | Más simple: una sola pregunta y un solo filtro. No distingue a quien quiere ver el detalle de quien solo quiere un monto. |
| C | **Una sola manera**: se elimina la cotización formal y queda solo la contraoferta. | Se borran 11 rutas, 3 pantallas y el PDF. Se pierde el detalle de materiales y etapas que hoy existe. |

**Recomendación**: A, porque coincide con los dos filtros que pediste, conserva lo que ya funciona (el detalle y el PDF) y cierra el hallazgo:
cada manera respeta su propia opción. En los dos casos, al aceptarse, lo único que cuenta para el dinero es el monto total, como decidiste en R1.

**Respuesta**: _(pendiente)_

---

## C2. ¿Con qué valor arrancan esas opciones al publicar?

**Contexto**: hoy «permitir contraofertas» arranca en **sí**. Una oferta distinta no le genera riesgo al cliente: si es mayor, se paga solo si la
acepta; si es menor, la diferencia le queda a favor. Lo que sí cambia es cuántas ofertas recibe y cuántos trabajos aparecen en cada filtro.

| # | Opción | Implica |
|---|---|---|
| A | **Sí** en las dos (como hoy). | Más ofertas y más trabajos en los filtros. Quien no quiere ofertas lo destilda. |
| B | **No** en las dos. | Precio cerrado por defecto: menos ofertas, y los filtros arrancan casi vacíos. |
| C | Sin valor: el cliente elige sí o no para poder publicar. | Nadie queda con una opción que no eligió, pero suma dos preguntas obligatorias al formulario. |

**Recomendación**: A, porque es el comportamiento de hoy, no le trae riesgo de dinero al cliente y mantiene los filtros útiles desde el primer día.

**Respuesta**: _(pendiente)_

---

## C3. ¿Qué pasa con las publicaciones «a cotizar» que ya existen?

**Contexto**: una publicación a cotizar sale con precio 0 y sin pagar. Las que ya aceptaron y pagaron una cotización pasaron solas a precio fijo,
así que no se tocan. Las que siguen abiertas sin precio no encajan en la regla nueva. No pude contarlas desde acá; con menos de 15 usuarios reales
en producción, serían pocas o ninguna. Se cuentan antes de cambiar nada.

| # | Opción | Implica |
|---|---|---|
| A | Se dejan seguir hasta que cierren o venzan. | Hay que conservar todo el código de «a cotizar» (60 lugares en 20 archivos) hasta que no quede ninguna. Es el doble trabajo que R1 quería sacar. |
| B | **Pasan a «sin publicar: falta el precio»**, con aviso a quien publicó: pone el precio, paga y vuelve al muro. Las cotizaciones que ya recibió quedan visibles para guiar el precio. | Se puede borrar el código viejo. Quien publicó tiene que volver a entrar y pagar. |
| C | Se cancelan con aviso. | Lo más simple, pero quien publicó pierde la publicación y las cotizaciones que recibió. |

**Recomendación**: B, porque permite sacar el código viejo de una vez sin borrar el trabajo de nadie, y con tan pocos usuarios el aviso se puede
seguir uno por uno.

**Respuesta**: _(pendiente)_

---

## C4. ¿Cómo se saca «pago al terminar»?

**Contexto**: es un módulo apagado por defecto. Tiene su propio tipo de pago, un vencimiento automático que corre cada hora, la sección 19 de los
términos y una puerta en reclamos. Aparece en 40 archivos y 5 de prueba. Si se apaga, hoy una publicación que lo pide sale con protección, en
silencio.

| # | Opción | Implica |
|---|---|---|
| A | **Se borra todo** (módulo, pagos de ese tipo, vencimiento, sección 19), después de comprobar en producción que no hay órdenes ni contratos de ese tipo. Si hay, primero se terminan. Una app vieja que lo pide publica con protección, como hoy. | El código queda más chico y nadie lo puede volver a encender por error. Si algún día se quiere de vuelta, hay que rehacerlo. |
| B | Se deja apagado y se esconde del panel. | Casi sin trabajo, pero el código sigue ahí, con sus pruebas y su riesgo de encenderse. |
| C | Como A, pero el pedido de una app vieja se **rechaza** con un mensaje. | Más explícito, pero rompe la publicación desde una app que todavía no se actualizó. |

**Recomendación**: A, porque es lo que decidiste (sacarlo) y el chequeo previo protege cualquier orden que haya quedado. Publicar con protección no
le cobra nada distinto al cliente y no rompe la app vieja.

**Respuesta**: _(pendiente)_

---

## C5. Con tarjeta, ¿qué cuenta como comprobante obligatorio para el administrador?

**Contexto**: con tarjeta, Mercado Pago confirma el cobro, y el sistema ya guarda el número de operación y que pasó todos los controles (monto
exacto, moneda, sin cuotas, sin cupón). Hoy el administrador aprueba la publicación sin ver nada de eso. Además, la aprobación de publicaciones se
puede apagar (prueba A15): entonces la publicación se publica sola apenas se confirma el pago, y nadie aprueba.

| # | Opción | Implica |
|---|---|---|
| A | **El comprobante lo arma el sistema** con los datos de Mercado Pago (número de operación, monto, fecha, controles pasados), y el administrador tiene que abrirlo para poder aprobar. El que suba el cliente se suma, opcional. Con la aprobación apagada, se publica igual: el comprobante ya está guardado. | Siempre hay comprobante, sin trabajo manual, y es más confiable que una captura. «Obligatorio para el administrador» queda como tener que mirarlo antes de aprobar. |
| B | El administrador **sube un archivo** (una captura del panel de Mercado Pago) antes de aprobar. Con la aprobación apagada, la publicación espera hasta que alguien lo suba. | Un paso manual por cada publicación, y apagar la aprobación deja de servir para publicar al instante. |
| C | Vale el del cliente si lo subió; si no, el administrador sube uno. | El trabajo manual queda solo para cuando el cliente no subió nada, pero hay dos caminos distintos. |

**Recomendación**: A, porque siempre hay un comprobante verificable, no suma trabajo manual y no rompe la opción de publicar sin aprobación.

**Respuesta**: _(pendiente)_

---

## C6. ¿Una publicación de equipo puede recibir cotizaciones y contraofertas?

**Contexto**: «a cotizar» era para un solo trabajador (D-QA-04). Sin esa modalidad, la regla se cae. Hoy un equipo de precio fijo ya admite
contraofertas **por lugar**: cada oferta se compara con el precio de un lugar (precio total ÷ lugares). La regresión 006 probó en staging el caso
«equipo completo contratado por menos»: la diferencia fue a favor del cliente. La spec 007 (proyecto con partes) se apoya en esta respuesta.

| # | Opción | Implica |
|---|---|---|
| A | **Sí, por lugar**: cada trabajador ofrece por su lugar; lo de más se paga y lo de menos queda a favor, como hoy. | Ya funciona y está probado. 007 puede usarlo tal cual. |
| B | No: un equipo es siempre de precio cerrado por lugar. | Más simple de explicar, pero desarma algo que ya funciona y obliga a 007 a usar una publicación por persona. |

**Recomendación**: A, porque ya funciona, está probado en staging y no obliga a separar equipos en publicaciones sueltas.

**Respuesta**: _(pendiente)_

---

## C7. El sobrante de una oferta menor: ¿solo saldo a favor, o el cliente elige?

**Contexto**: decidiste que el sobrante queda como saldo a favor. Los términos vigentes dicen otra cosa en el punto 7.9: «el Cliente elige entre
dos vías: (a) saldo a favor… o (b) devolución al medio de pago». Además, hoy el saldo se libera en **dos plazos distintos**:
- Oferta menor al contratar: «cuando la pasarela libera el pago», hasta 10 días después del pago. Es lo que dice el punto 7.12 de los términos.
- Baja de presupuesto después de contratar: recién cuando **el trabajo termina** y la pasarela liberó el pago. Es más tarde que lo que dicen los
  términos.

| # | Opción | Implica |
|---|---|---|
| A | **Saldo a favor siempre, liberado según el punto 7.12** (hasta 10 días después del pago, en los dos casos). El saldo se puede retirar al banco cuando ya está liberado, como hoy. Se reescribe el 7.9 para decir esto. | Una sola regla, que coincide con los términos. La baja de presupuesto se libera antes que hoy. Cambiar los términos exige avisar a los usuarios. |
| B | El cliente elige saldo o devolución a la tarjeta, como dice el 7.9. | Los términos no cambian, pero hay que construir la devolución parcial a la tarjeta, que cuesta una operación en la pasarela y puede fallar según el medio de pago. |
| C | Saldo siempre, pero la baja de presupuesto sigue esperando a que termine el trabajo (dos plazos). Se reescriben el 7.9 y el 7.12 para decir los dos. | Mantiene el código de hoy, pero son dos reglas para explicar. |

**Recomendación**: A, porque es lo que decidiste (saldo a favor), cumple el plazo que ya prometen los términos y deja una sola regla. El
cambio en el 7.9 se avisa a los usuarios como cualquier cambio de términos.

**Respuesta**: _(pendiente)_

---

## Decisiones tomadas

| # | Decisión | Fecha |
|---|---|---|
| D1 | Se saca «a cotizar»: toda publicación tiene precio base y se paga antes de publicarse (dueño). | 2026-12-16 |
| D2 | Comisión sobre el precio final; un aumento paga comisión sobre la diferencia; una baja no devuelve comisión y el sobrante queda a favor (dueño). Ya funciona así en el código; se fija con pruebas. | 2026-12-16 |
| D3 | Filtros de búsqueda «acepta cotización» y «acepta contraoferta» (dueño). Cada filtro muestra solo las publicaciones que tienen esa opción en sí; sin tildar, se ven todas. | 2026-12-16 |
| D4 | Binance sigue las reglas de la transferencia: comprobante obligatorio para el cliente y para el administrador, como hoy. | 2026-12-16 |
| D5 | Los términos pierden la sección 19 («pago al terminar») y el punto 6.6 («publicaciones a cotizar»). El 6.4 se reescribe sin la modalidad. La versión de los términos sube y se avisa a los usuarios. | 2026-12-16 |
| D6 | Contratos, pagos y saldos ya hechos no se recalculan. | 2026-12-16 |
| D7 | La app móvil (crear y editar) cambia igual que la web. Una versión vieja que mande «a cotizar» recibe un rechazo claro («poné un precio»), porque una publicación sin precio no puede existir. | 2026-12-16 |
