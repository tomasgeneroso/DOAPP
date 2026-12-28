# Clarificación 009 — respuestas del dueño (2026-12-24)

## Corrección a la especificación

**El contrato avanza con el panel solo en un momento: cuando se autoriza el pago** (se verifica el comprobante o se aprueba el pago). Con Mercado Pago, incluso ese paso es automático. Después de eso, todo lo mueven el reloj y las partes. El criterio 7 de la especificación queda corregido en ese sentido.

## Decisiones

| # | Pregunta | Decisión del dueño | Consecuencia |
|---|---|---|---|
| C1 | Costo del retiro | **Se paga del saldo:** se transfiere el monto menos la comisión de la transferencia. **De Mercado Pago a Mercado Pago, 0 %.** | Al pedir el retiro, la pantalla muestra cuánto llega neto. ⚠️ Contradice los términos 7.9 y 9.2 («la transferencia… no tiene costo»): hay que cambiar el texto legal (ver C8). |
| C2 | Desde cuándo se retira una devolución de un pago de Mercado Pago | **Cuando llega el plazo de liberación que hubiera tenido el trabajo**, porque el cliente todavía puede reclamar desde su cuenta de Mercado Pago y convertirlo en un contracargo. Es una protección. | La fecha de una devolución de Mercado Pago es la misma que tendría el cobro del trabajador. ⚠️ Los términos 7.12 dicen «hasta 10 días después del pago»: hay que cambiarlo (C8). Falta definir qué fecha usa una devolución sin trabajo terminado (P1). |
| C3 | Cuándo aparece el cobro en el saldo | **Desde que termina el trabajo se muestra «se liquida el X»**; después de esa fecha, es saldo disponible para retirar. | El saldo muestra dos partes: «a liquidar» (con fecha) y «disponible». |
| C4 | Reclamo resuelto después de acreditar | **El reclamo tiene que resolverse antes de la liberación.** Hay que verificar que los plazos sean consistentes y que no se pueda avanzar de estado sin cumplirlos. | Un reclamo abierto congela la liberación hasta que se resuelve (ya figura en los términos 10.7). Se corrige la inconsistencia I1 de abajo. |
| C5 | Monto mínimo y frecuencia de retiro | **Lo único que manda son los tiempos de liquidación.** No hay mínimo ni límite de frecuencia. | Si existe hoy un mínimo o un límite, se saca. |
| C6 | Quién aprueba los retiros | **Admin, owner y support. Siempre queda la marca** de quién lo aprobó y cuándo. | Se mantiene que nadie aprueba un retiro propio, como en el resto del panel. Se mantiene el tope diario del equipo. |
| C7 | Reembolsos al banco que hoy están en curso | **Son ficticios.** Se terminan **por el flujo nuevo**. | La restricción «lo que está en curso se termina por su camino» se cambia: todo en curso pasa al flujo nuevo. |
| C8 | (Derivada de C1 y C2) | — | **Hay que cambiar los términos:** 7.9 (desaparece la «devolución al medio de pago» y la transferencia tiene costo), 7.12 (fecha de las devoluciones de Mercado Pago), 9.2 y 9.3 («no tiene costo»). Los usuarios actuales tienen que aceptar la versión nueva. |

## Inconsistencias de plazos encontradas (C4)

- **I1 — El plazo para reclamar y la liquidación se cuentan desde momentos distintos.**
  - El plazo para abrir una disputa se cuenta desde `updatedAt` del contrato (`server/routes/disputes.ts:135`: «updatedAt es la fecha en que pasó a completed»). `updatedAt` cambia con **cualquier** modificación posterior del contrato: el estado de pago, una nota, un cambio del equipo.
  - La fecha de liquidación se cuenta desde la confirmación (`clientConfirmedAt`, `server/services/liberacionDeSaldo.ts:102`).
  - Si el contrato se modifica después de terminar, los dos plazos se separan. Se podría liquidar mientras todavía se puede reclamar, o al revés.
  - **Es una hipótesis en cuanto a su efecto en staging:** la diferencia en el código está comprobada, pero no medí cuántos contratos de staging la tienen. Se mide en el plan.
- **I2 — El contrato no guarda cuándo terminó.** No existe la columna `completedAt` (hay que verlo en el modelo). Se usa `clientConfirmedAt`, que la confirmación automática completa si faltaba (`server/jobs/autoConfirmContracts.ts:113`). Hace falta **una sola** fecha de fin, de la que se cuenten el reclamo y la liquidación.
- **I3 — Los plazos que están bien encadenados:**
  - el trabajo termina en su fecha de fin;
  - si el cliente no confirma en 24 h, se confirma solo (T&C 7.6);
  - desde la confirmación hay 7 días para reclamar (T&C 10.7);
  - la liquidación es el máximo entre el fin más 7 días y la liberación de Mercado Pago, 10 días desde el pago por defecto o la fecha que informe Mercado Pago;
  - un reclamo abierto congela todo (T&C 10.7 y 10.11) y su resolución puede pasar el día 7: el reclamo directo dura 72 h y la disputa, 7 días por respuesta.

  Esta cadena queda como regla, y cada paso no avanza sin el anterior.

## Respuestas a las preguntas que quedaban (2026-12-24)

| # | Pregunta | Decisión |
|---|---|---|
| P1 | Fecha de una devolución de Mercado Pago que no viene de un trabajo terminado | **La recomendada:** la que sea posterior entre el fin pactado del trabajo más 7 días y la liberación de Mercado Pago. |
| P2 | Comisión del retiro a una cuenta bancaria | **1,2 % fijo, por ahora** (decisión del dueño, 2026-12-26: «pone tasa 1,2% fija, por ahora»). Reemplaza la decisión anterior (la tasa `PAYMENT_PROCESSING_FEE_RATE`): Mercado Pago no publica el costo de transferir a otro banco ni lo da por API antes de transferir; 1,2 % es la alícuota del impuesto a los débitos y créditos para personas y empresas. Vive en una constante de `shared/` para cambiarla en un solo lugar. De Mercado Pago a Mercado Pago, 0 % (C1). A Binance, la comisión de la red consultada a Binance (R4). Pendiente del dueño: averiguar con Mercado Pago el costo real y si habilitan la API de Payouts. |
| P3 | Texto legal | **Lo redacta Claude y lo revisa el dueño.** **Supuesto, a confirmar:** los usuarios actuales aceptan la versión nueva **antes de su próximo retiro o pago**, que es cuando les cambia algo. No se los bloquea al entrar. Ya existe la aceptación de una versión nueva de los términos (hay que verlo en el plan). |


## Tercera ronda (2026-12-24, al revisar el plan)

| # | Tema | Decisión del dueño |
|---|---|---|
| R1 | Cancelación tardía (9.3) | El 50 % del precio va al trabajador; el resto vuelve al cliente como saldo, **menos la comisión y los gastos de la plataforma**. Si cancela el trabajador, no cobra nada y el cliente decide qué hacer con lo que vuelve (también **menos comisión y gastos**). Coincide con los términos 9.3, que retienen la comisión y el costo de procesamiento; 009 no cambia esas cuentas. |
| R2 | App del celular | **Entra en 009:** se adapta a todos los cambios. |
| R3 | Contrato terminado | **No se modifica después de terminar.** Se agrega como regla (criterio 14). |
| R4 | Binance | **Se puede retirar a Binance** con la misma dinámica. La comisión es otra y depende de la red: **se consulta a Binance en el momento** (dato oficial y al día), y el usuario la ve, junto con el neto, antes de confirmar. |
| R5 | Aceptación de los términos nuevos | **Al entrar** (reemplaza el supuesto de P3). |
| R6 | Rutas viejas | Asegurar que no quede ninguna viva: lo controla una prueba en CI (ver plan). |
| R7 | Contratos que hoy esperan en «Pagos a trabajadores» | **El dueño los marca como pagados** antes del corte (reemplaza «pasarlos al saldo»). Así no se cobran dos veces. |
| R8 | Fecha de fin | **El plazo para reclamar se cuenta desde el fin del trabajo**, y la fecha de fin es **una sola: la del formulario**. No se crea una columna nueva. |
| R9 | `proposedEndTime` y `actualEndDate` | **Se mantienen** solo como registro de las horas trabajadas: no mueven plata ni plazos, y se valida que no se salgan de las fechas pactadas. |

## Hallazgo al implementar T3 (2026-12-24) — pregunta abierta

- **Q1 — Publicaciones con fecha de fin flexible y sin fecha.** Su contrato igual tiene `endDate`, porque la base no admite que falte, pero es una **estimación**: el inicio más la duración que estimó el trabajador, o 7 días (`server/routes/proposals.ts:1001`).
  - El ciclo del contrato ya la ignora (`server/services/cicloDelContrato.ts:202`): esos contratos terminan cuando las dos partes confirman.
  - Si los plazos salen de `endDate`, el reclamo y la liquidación de estos contratos se contarían desde una fecha inventada.
  - **Opciones:**
    - **(a)**, la recomendada: al terminar, ese contrato fija su `endDate` en el momento real del fin. Es la misma columna, se escribe una sola vez y después ya no cambia.
    - **(b)**: no se puede contratar una publicación flexible sin fecha de fin; la fecha se carga antes, como pide 007 C3 para las publicaciones abiertas.
  - T1 los cuenta (`flexiblesSinFin`).
- **Q2 — Trabajo que termina antes de la fecha pactada** (las dos partes confirman antes de `endDate`): con la regla de R8, los plazos siguen contando desde `endDate`, que es más tarde. Es lo más protector, aunque el trabajador cobra más tarde. ¿Se mantiene así?

**Respuestas (dueño, 2026-12-24):**
- **Q1 = (b).** «La fecha de fin debe ser puesta antes del inicio, esta regla la había mencionado antes. Tiene que ser pactada antes del inicio.» Es 007 C3. **El hueco:** la regla solo se aplicaba con la publicación abierta (`server/jobs/suspendFlexibleEndDateJobs.ts:116`, `status: 'open'`), y al elegir al trabajador el contrato nacía con una fecha estimada. Se corrige en T2b: `contratar()` rechaza 409 `FIN_SIN_PACTAR`.
- **Q2:** «perfecto»: los plazos cuentan desde `endDate` aunque el trabajo termine antes.
- **Plazos más cortos (T1 en staging):** en 7 de los 8 contratos terminados, el plazo de reclamo de hoy vence hasta 7,3 días después de `endDate` + 7, y la liquidación hasta 3,7 días después. Con R8 («el plazo de reclamo desde el fin del trabajo») se acortan a lo que dicen los términos 10.7.
- **El contrato de staging que es flexible y sin fecha** (1): se lista para el dueño, que decide si carga la fecha o lo cancela. No se toca solo.

- **R10 — Liquidación (dueño, 2026-12-24):** «El sistema viejo de plazos de liquidación está bien.» La liquidación sigue contándose como hasta ahora: desde la confirmación (o la última escritura, si falta) más 7 días, o desde la liberación de Mercado Pago si es posterior (`pagableDesde`). 009 no la cambia. T2 la había cambiado en la línea de tiempo y en el detalle del pago, y se volvió atrás (T2-corrección). **Pendiente del dueño:** si el plazo para reclamar pasa a contarse desde `endDate` o queda como está.
- **R11 — Reclamo y liquidación (dueño, 2026-12-24):** «Que se reclame hasta 10+7 pero se liquide en 13+7. Confirmo todo.»
  - El reclamo se cuenta desde `endDate`, que se actualiza si el contrato se aplaza.
  - La liquidación sigue con la regla vieja, con un piso: nunca antes de que venza el reclamo. El piso solo actúa si se confirmó antes del fin.

## Al revisar el borrador de los términos (2026-12-28)

- **T26 aprobado (dueño, 2026-12-28).** El borrador de los diez puntos queda aprobado. Con las dos decisiones siguientes, el 7.12 y el 10.7 se ajustan a ellas antes del commit.
- **R12 — Saldo liquidado (dueño, 2026-12-28):** «El saldo puedo retirarlo o puedo utilizarlo en la app, siempre y cuando ese saldo ya esté liquidado.» Para retirar no hace falta, además, que el trabajo o el contrato de origen haya terminado (la regla de noviembre de `shared/pagos/retiroPorContrato.ts`): alcanza con la fecha de liquidación. El reclamo abierto sobre el contrato de origen sigue congelando ese crédito (C4).
- **R13 — Conducta limpia (dueño, 2026-12-28):** «Si existe una disputa o ticket contra el usuario, este no puede retirar o utilizar su saldo. Para que pueda utilizar o retirar, un usuario debe tener conducta limpia.»
  - **Cómo se lee:**
    - frena **todo** el saldo de esa persona, para usar y para retirar, no solo el crédito del contrato en disputa;
    - «disputa contra el usuario» es un reclamo abierto (`negotiation`, `open`, `in_review`, `awaiting_info`) en el que esa persona es la reclamada (`against`);
    - «ticket contra el usuario» es un ticket sin cerrar (ni `resolved` ni `closed`) que la nombra como usuario relacionado (`relatedUser`) y que creó **otra persona**. Uno propio, como un pedido de ayuda que crea o que el equipo le abre a su nombre, no cuenta.
  - **Lo que no se frena:** lo que el sistema descuenta solo, como una comisión o una corrección, y un aumento cuyo saldo ya estaba reservado antes del reclamo.
  - **Riesgo que dejo anotado para que decidas, no lo cambio:** cualquier persona puede abrir un reporte sobre otra. Con esta regla, un reporte infundado congela el saldo de quien lo recibe hasta que el equipo lo cierre. Hay dos mitigaciones posibles, que no apliqué:
    1. que cuente solo un reporte que alguien del equipo ya tomó (`assigned`, `in_progress` o `waiting_user`);
    2. un tiempo máximo de revisión.
- **R14 — Qué frena (dueño, 2026-12-28, ajusta R13):** «El saldo también puede quedarse simplemente en saldo. Se frena por denuncias o casos abiertos relacionados a estafas, malos trabajos o problemas de contrato.»
  - Nadie está obligado a retirar: el saldo puede quedar en la cuenta sin plazo. Va al 7.9 o al 7.12 de los términos (T26).
  - Una **disputa** abierta en su contra frena siempre, porque toda disputa es un problema de contrato.
  - Un **reporte** frena solo si su motivo es **estafa**, **mal trabajo** o **problema con el contrato**. Hoy el reporte no guarda un motivo, así que hay que agregarlo (T25d). Los reportes viejos, sin motivo, no frenan: así no se congela el saldo de personas reales por reportes que nadie clasificó.
  - **Quién marca el motivo (dueño, 2026-12-28):** «Lo confirma el equipo». Quien reporta no lo elige. Frena desde que alguien del equipo lo confirma en el panel, y mientras el reporte siga abierto.

