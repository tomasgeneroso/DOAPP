# Tareas 009 — Toda la plata que sale de la plataforma pasa por el saldo y un retiro

Cada tarea es independiente, tiene su verificación y se puede revertir sola (un commit por tarea: `git revert <sha>`).

Comandos de verificación de uso común:
- **Unitarias**: `NODE_OPTIONS="--experimental-vm-modules" npx jest --selectProjects esm`
- **Integración**: `set -a; . ./.env.test; set +a; DB_NAME=doapp_test NODE_OPTIONS="--experimental-vm-modules --max-old-space-size=4096" npx jest --selectProjects integration --runInBand <archivos>`
- **Tipos**: `npx tsc --noEmit -p tsconfig.json && npx tsc --noEmit -p tsconfig.server.json`
- **Auditor**: `node specs/tools/audit-model-security.mjs --ci`

## Bloque A — Una sola fecha de fin y el contrato terminado cerrado

- [x] **T1 — Medir en staging los plazos de hoy** · informativa · `specs/009-…/medicion-staging.md` (solo lectura de la base)
  - Por cada contrato terminado de staging, comparar:
    - el plazo de reclamo de hoy (`updatedAt` + 7);
    - la liquidación de hoy (`pagableDesde`);
    - `endDate` + 7.
  - Contar cuántos tienen `actualEndDate` o `proposedEndTime` distinto de `endDate`, y cuántos esperan en «Pagos a trabajadores».
  - **Verificación**: el archivo trae las consultas SELECT usadas y los conteos. No hay ningún UPDATE ni DELETE.
  - **Riesgo de romper**: ninguno, porque solo lee.
- [x] **T2 — Regla única «fin del contrato» en `shared/`** · alta · `shared/pagos/finDelContrato.ts` (nuevo), `shared/pagos/plazosDeLaGarantia.ts`, `tests/finDelContrato.test.ts`
  - `finDelContrato(c) = c.endDate`. De ella salen:
    - `vencePlazoDeReclamo(c) = fin + DIAS_PARA_DISPUTAR`;
    - `liquidaDesde(c, liberaMp) = max(fin + días de reclamo, liberación de Mercado Pago)`.
  - `plazosDeLaGarantia` pasa a usarla.
  - **Verificación**: unitarias nuevas, entre ellas «modificar `updatedAt` o `actualEndDate` no cambia nada». La suite unitaria entera en verde.
  - **Riesgo de romper**: si una pantalla esperaba la fecha vieja, puede mostrar otra. Mitigación: `tests/plazosDeLaGarantia.test.ts` sigue en verde y se ajusta solo donde la fecha cambia a propósito.
- [x] **T2b — Sin fecha de fin pactada no se contrata** (Q1.b, 007 C3) · alta · `shared/jobs/fechaDeFinFlexible.ts` (`faltaPactarElFin`), `server/services/contratacion.ts`, `server/jobs/autoSelectWorker.ts`
  - `contratar()`, la puerta única, rechaza 409 `FIN_SIN_PACTAR` si la publicación es flexible y no tiene fecha de fin.
  - La selección automática lo saltea sin marcarlo como falla, y el barrido la cancela a las 24 h del inicio, como ya hacía.
  - **Verificación**:
    - `tests/integration/finPactadoAntesDeContratar.test.ts`: antes 2 de 3 fallaban; después 3/3;
    - más las suites que contratan o tocan el fin flexible.
  - **Riesgo de romper**: una pantalla que esperaba poder elegir trabajador sin fecha. Mitigación: el mensaje del servidor explica qué hacer.
- [x] **T3 — El servidor cuenta los plazos desde `endDate`** · alta · `server/routes/disputes.ts:131-145`, `server/services/liberacionDeSaldo.ts:95-110` (`pagableDesde`), `server/services/chatDelEquipo.ts`, `server/jobs/autoConfirmContracts.ts`
  - Todos los cálculos usan T2. La confirmación automática sigue siendo `endDate` + 24 h.
  - **Verificación**: integración nueva `tests/integration/finUnicoDelContrato.test.ts`:
    - se termina un contrato, se toca su `updatedAt` y su `actualEndDate`;
    - el reclamo se acepta hasta `endDate` + 7 y se rechaza después;
    - la liquidación da la misma fecha.
  - Además, siguen en verde `garantiaHastaTerminar`, `cambioDePresupuesto`, las disputas y `autoConfirm`.
  - **Riesgo de romper**: un contrato con `endDate` muy anterior a su cierre real queda con menos plazo. Mitigación: T1 lo mide antes y, si aparece alguno, se para y se consulta.
- [x] **T4 — Un contrato terminado no se edita** · alta · `server/routes/contracts.ts` (`daily-log` :332, fotos de entrega :463/:568/:640, `request-extension` :2204, `approve-extension` :2366, `claim-tasks` :2996, `respond-task-claim` :3147, y las demás rutas de edición), un guardián compartido `server/services/contratoCerrado.ts`
  - Si `status` es `completed`, devuelven **409** `CONTRATO_TERMINADO`.
  - Quedan permitidas solo las acciones que no editan el contenido: abrir un reclamo, calificar y leer.
  - **Verificación**: integración `tests/integration/contratoTerminadoCerrado.test.ts`, que recorre cada ruta de edición sobre un contrato terminado y espera 409, y en la que el reclamo sigue andando.
  - **Riesgo de romper**: una acción legítima después del fin (por ejemplo, subir fotos de entrega tarde). Mitigación: la lista de permitidas queda escrita en el guardián y se revisa con el dueño si algo legítimo queda afuera.
- [x] **T5 — Las horas reales no se salen de lo pactado** (R9) · media · `server/routes/contracts.ts:1255-1290` (`/confirm`)
  - `proposedStartTime` y `proposedEndTime` tienen que caer entre `startDate` y `endDate`, más un margen del mismo día.
  - **Verificación**: integración: proponer un fin dos días después de `endDate` devuelve 400, y dentro del rango anda.
  - **Riesgo de romper**: un trabajo que de verdad se extendió. Mitigación: para eso existe la extensión, que se pide antes del fin.

## Bloque B — El cobro de un lugar va al saldo como el de varios

- [x] **T6 — Un solo camino de acreditación al terminar** · alta · `server/jobs/autoConfirmContracts.ts:118-135`, `server/routes/contracts.ts:1366-1477`, `server/services/quotePayment.ts:334` (`anotarElCobroDelContrato`)
  - Siempre `alSaldo: true`, con `disponibleDesde = liquidaDesde(...)` y el asiento marcado «a liquidar».
  - Al acreditarse, el contrato y su pago pasan a terminado (sin `pending_payout`).
  - **Verificación**: integración `tests/integration/cobroAlSaldo.test.ts` con un contrato de un lugar y otro de varios:
    - asiento «completed» por la parte, con la misma forma y la misma fecha;
    - terminar dos veces no duplica (`ya_estaba`).
  - **Riesgo de romper**: `saldoRetirable` puede contar el asiento como disponible. Mitigación: esta misma prueba pide un retiro antes de la fecha y espera el rechazo.
- [x] **T7 — El saldo muestra «a liquidar» y «disponible»** · media · `server/routes/balance.ts:63-130`, `client/pages/Balance*.tsx` (la pantalla de saldo)
  - Se saca `cobroDelTrabajo*` y el pedido de cobro.
  - Queda `aLiquidar: [{monto, contrato, liquidaEl}]`, junto a `disponibleParaRetirar`.
  - **Verificación**: integración de `GET /api/balance` y navegador: la pantalla de saldo muestra «Se liquida el …».
  - **Riesgo de romper**: la app del celular lee los campos viejos. Mitigación: se dejan los nombres viejos en cero hasta T26.

## Bloque D — Los que esperan hoy (antes del corte)

- [ ] **T8 — Listado de los contratos que esperan** · alta · `server/scripts/listarPagosEnEspera009.ts` (nuevo, solo lectura)
  - Lista los contratos con `pending_payout`, con su pago en `confirmed_for_payout` o con el asiento «pending» del cobro, para que el dueño los marque pagados con «Marcar como pagado» (R7).
  - **Verificación**:
    - en la base de pruebas, el script da exactamente los casos armados;
    - en staging se corre y se le pasa la lista al dueño.
  - **Riesgo de romper**: ninguno, porque solo lee.
  - **Bloquea a C**: no se pasa a T9 hasta que el dueño confirme que los marcó y el script dé cero en staging.

## Bloque C — Se cortan las salidas viejas (después de D)

- [ ] **T8b — Cerrar las esperas de los trabajos de varios lugares** · alta · `server/scripts/cerrarEsperasDeVariosLugares009.ts` (nuevo)
  - Surgió al correr T8 en staging (2026-12-25): los 5 que esperan son de varios lugares. Con la regla vieja su cobro entraba al saldo al terminar, pero el contrato quedaba en `pending_payout`; «Pagos a trabajadores» no los muestra (pagarlos ahí sería pagarlos dos veces), así que el dueño no los puede marcar como decía R7.
  - Sin `--aplicar` solo lee. Con `--aplicar`: `ya_cobro` (un crédito por el monto debido) → contrato y pago a `completed`, sin mover plata; `acreditar` (ningún crédito) → se acredita por `acreditarElCobroAlTerminar`; `revisar` (varios créditos o monto distinto) → no se toca. Cada cambio queda en la auditoría de dinero.
  - **Verificación**: integración `tests/integration/cerrarEsperasDeVariosLugares009.test.ts`; en staging, primero sin `--aplicar` y el dueño mira la salida; después con `--aplicar`; T8 tiene que dar cero.
  - **En producción** se corre igual, al corte, y siempre primero sin `--aplicar`.
  - **Resultado en staging (2026-12-25)**: T8b dio 0 y T8 dio 0. El dueño ya había cerrado los 5 a mano (con un comando anterior y desde el panel); en staging la plata es ficticia. **En producción, un contrato de varios lugares en `pending_payout` no se marca como pagado ni se le transfiere al trabajador: el cobro ya entró a su saldo, y sería pagarle dos veces.** Se cierra solo con T8b, primero sin `--aplicar`.
- [x] **T9 — Rutas viejas responden 410** · alta · `server/routes/admin/pendingPayments.ts` (`/`, `/export/csv`, `/completed/list`, `/upload-proof`, `/:contractId`, `/request-banking-info`, `/mark-paid`, `/fix-status`), `server/routes/admin/payments.ts:2541` (`confirm-for-payout`) y `:2662` (`back-to-escrow`, salvo el arreglo de la cotización sin contrato, que pasa a una ruta propia), `server/routes/balance.ts:140` (`request-payout`)
  - Responden 410 `CAMINO_REEMPLAZADO` con el mensaje «Los cobros se acreditan en el saldo y se retiran desde Retiros».
  - La lista de pagos ya hechos (`/completed/list`) queda como historial **de solo lectura**.
  - **Verificación**: integración `tests/integration/rutasViejas009.test.ts`: cada ruta, con cada rol y con `forzar` o `forzarSinPago`, devuelve 410 y no cambia la base.
  - **Riesgo de romper**: otra pantalla del panel que use esas rutas. Mitigación: T10 saca los botones en el mismo bloque, y el navegador del panel se corre al cerrar el bloque.
- [x] **T10 — Panel: Gestión de pagos solo con la plata que entra** · alta · `client/pages/admin/PendingPayments.tsx` (sale de la navegación), `client/components/payments/PaymentProcessTimeline.tsx` (sin «Confirmar para pago» ni «Volver a garantía»), el menú del panel
  - La línea de tiempo termina en «Acreditado en el saldo — se liquida el …».
  - **Verificación**: navegador, con las pruebas de pagos del panel ajustadas: no existen los `data-testid` `volver-a-garantia` ni «Confirmar para Pago», y aparece `plazos-proximo` con la fecha de liquidación.
  - **Riesgo de romper**: las pruebas viejas del navegador que tocan esos botones. Mitigación: se reescriben en esta tarea, porque el cambio es a propósito.
- [x] **T11 — Servicios del camino viejo sin escrituras** · alta · `server/services/cobroAlTerminar.ts`, `server/jobs/autoConfirmContracts.ts`, `server/routes/admin/payments.ts` (verify-escrow), `server/services/pendientesDeAdmin.ts`, `server/routes/admin/hubs.ts`, `server/routes/admin/pendingPayments.ts` (`explicar`), `client/pages/admin/FinancialHub.tsx`
  - **Replanteo (2026-12-26, al empezarla):** desde T6, `pending_payout` ya no es «espera que el equipo le pague a mano»: es la marca que dejan los dos cierres hasta que `acreditarElCobroAlTerminar` acredita el cobro y la cambia a `completed`. Si la acreditación falla, la marca queda, y era la lista de «Pagos a trabajadores» (borrada en T10) la que la mostraba. Borrar la escritura dejaría un cobro sin acreditar sin rastro. Entonces:
  - Los cierres siguen escribiendo `pending_payout` como **«cobro sin acreditar todavía»** (se documenta en el modelo).
  - verify-escrow ya no escribe `pending_payout` sobre un contrato con las dos confirmaciones (lo pisaba aunque el cobro ya estuviera acreditado): llama a `acreditarElCobroAlTerminar`, que no acredita dos veces.
  - Nuevo `reintentarCobrosSinAcreditar` (en `cobroAlTerminar.ts`), que corre en la vuelta de `autoConfirmContracts`: los contratos terminados con la marca hace más de 10 minutos se vuelven a acreditar.
  - El pendiente «Pagos a trabajadores por transferir» se reemplaza por **«Cobros que no entraron al saldo»** (los que el reintento tampoco pudo acreditar), con link a Contratos filtrado por esa marca. `workerPayoutsPending` de `hubs.ts` sale (su tarjeta ya no está).
  - Sale la ruta `explicar` (sin pantalla). `pagosAlTrabajador.ts` queda solo con lecturas, para el listado del corte en producción (T8, R7).
  - **Verificación**: `grep -rn "pending_payout\|confirmed_for_payout" server --include=*.ts` solo devuelve lecturas, el modelo y la marca de los dos cierres. Integración nueva `cobrosSinAcreditar009` (falla antes, pasa después): un cobro cuya acreditación falló se acredita en el reintento, una sola vez; verify-escrow de un contrato ya acreditado no lo vuelve a marcar; el pendiente cuenta solo los que siguen sin acreditar. Tipos y la integración completa en verde.
  - **Riesgo de romper**: estadísticas que contaban esos estados. Mitigación: siguen leyendo lo histórico.
- [x] **T12 — Guardias en CI contra los caminos viejos** (R6) · alta · `tests/caminosViejos009.test.ts` (unitaria que lee el código), `tests/integration/rutasViejas009.test.ts`
  - Falla si aparece alguno de estos casos:
    - una llamada a `refundPayment(` fuera de `server/services/mercadopago.ts`, salvo los tres lugares que el bloque E todavía tiene que pasar al saldo (`jobCancellation.ts` → T14, `disputeResolution.ts` → T15, `routes/admin/payments.ts` → T16). La lista solo se achica: **cada tarea del bloque E saca su lugar de `PENDIENTES_DEL_BLOQUE_E`** (si un lugar ya no llama y sigue en la lista, también falla);
    - una escritura de `pending_payout` fuera de los dos cierres (`contracts.ts` ×2, `autoConfirmContracts.ts` ×1: la marca de T11), o cualquier escritura de `confirmed_for_payout`;
    - una ruta vieja que no responda con `caminoReemplazado` (en `pendingPayments.ts` solo queda viva `/completed/list`; en `payments.ts`, `confirm-for-payout` y `back-to-escrow`).
  - **Verificación**: se mete a propósito una llamada prohibida y la prueba falla; se saca y pasa. Las dos pruebas corren en el CI de staging.
  - **Riesgo de romper**: falsos positivos en comentarios. Mitigación: la búsqueda ignora los comentarios.

## Bloque E — Todas las devoluciones al saldo

- [x] **T13 — Fecha de una devolución** (C2 y P1) · alta · `shared/pagos/finDelContrato.ts`, `server/services/liberacionDeSaldo.ts`
  - `devolucionDisponibleDesde(contrato|publicación, pago) = max(endDate pactada + días de reclamo, liberación de Mercado Pago)`.
  - Un pago que no es de Mercado Pago no tiene liberación pendiente, pero sí el plazo de reclamo.
  - **Verificación**: unitarias con Mercado Pago, transferencia y saldo, con y sin contrato.
  - **Riesgo de romper**: nada todavía, porque nadie la usa hasta T14.
- [x] **T14 — Cancelaciones al saldo** · alta · `server/services/jobCancellation.ts:225-260`
  - La salida `devolucion` acredita `acreditarSaldoPendiente` con la fecha de T13 y no llama a `refundPayment`.
  - Los montos de los términos 9.1 a 9.3 no cambian.
  - **Verificación**: integración de cancelación con Mercado Pago simulado: `refundPayment` no se llama, el saldo pendiente tiene el monto de hoy y la fecha de T13. Las suites de cancelación siguen en verde con los montos de siempre.
  - **Riesgo de romper**: el texto de la pantalla que ofrecía «devolver a tu medio de pago». Mitigación: T18 lo cambia.
- [x] **T14b — Bajas de precio con la fecha de T13** · media · `server/services/cambioDePresupuesto.ts:205` (las esperas de una baja de precio salen de `disponibleDesdeDeUnaDevolucion` de cada pago, solo la liberación de Mercado Pago)
  - Agregada al cerrar T14 (lección 18): la decisión del dueño del 2026-12-26 («el dinero está disponible para cualquier tipo de uso cuando el plazo se cumpla») vale para toda plata que vuelve al cliente. T14 ya la aplicó a lo que pasa por `liberacionDeLaPublicacion` y `liberacionDelPagoDelContrato` (cancelaciones, trabajador que no puede, sobrante de varios lugares, oferta menor); la baja de precio de `cambioDePresupuesto` calcula su fecha aparte.
  - **Verificación**: integración: una baja de precio de un trabajo que termina dentro de N días queda a favor pendiente hasta el fin + días de reclamo.
- [x] **T15 — Reclamos al saldo, y el cobro del trabajador según la resolución** · alta · `server/services/disputeResolution.ts:156-290`
  - Lo que vuelve al cliente va a su saldo con la fecha de T13 (como T14), sin `refundPayment` y sin «devolución hecha por fuera» (`devolucionManual`: el pedido se rechaza y la casilla sale del panel).
  - **Replanteo (2026-12-26, hallazgo al empezar la tarea).** Desde T6 el cobro del trabajador entra a su saldo al terminar; un reclamo lo congela, pero al resolverse con devolución nada se lo descontaba: el cliente recuperaba la plata y el trabajador, pasada su fecha, retiraba su cobro entero (probado: $10.000 devueltos al cliente, $9.000 retirables para el trabajador). Decisiones del dueño:
    - **devolución total**: se anula el cobro del trabajador (asiento de reversión con el motivo); la comisión no se devuelve (7.5);
    - **devolución parcial**: lo devuelto se descuenta del cobro del trabajador; la comisión no cambia;
    - el cobro se toca **solo con la resolución de un admin**: `resolverDisputa` se llama únicamente desde las rutas del panel (resolver, y ejecutar un acuerdo entre las partes). Una guardia lo exige.
  - Además: si el reclamo se abrió antes de terminar (el cobro todavía no estaba), la resolución a favor del trabajador, o el resto de una parcial, se le acredita con la fecha de siempre (`acreditarElCobroAlTerminar`); hoy quedaba `released` sin acreditar.
  - **Verificación**: integración de disputas, total, parcial y a favor del trabajador, con el cobro ya acreditado y sin acreditar: sin `refundPayment`; el cliente con el pendiente con fecha; el trabajador sin el cobro (total), con el cobro menos lo devuelto (parcial) o con el cobro entero (a favor); la auditoría de saldos sin hallazgos. Guardia: `resolverDisputa(` solo en `routes/admin/disputes.ts` y `services/reclamoDirecto.ts`, y `ejecutarAcuerdo(` solo en `routes/admin/disputes.ts`.
  - **Riesgo de romper**: las disputas con una devolución ya hecha. Mitigación: la idempotencia existente («ya devuelto») se mantiene, y la reversión del cobro no se hace dos veces.
- [x] **T16 — Devolución desde el panel al saldo** · alta · `server/routes/admin/payments.ts:126-470`
  - La devolución de un pago de Mercado Pago desde el panel acredita al saldo con la fecha de T13.
  - **Replanteo (2026-12-27, al empezar):** la liquidación frena un pendiente si su pago de origen quedó `refunded` o con `refundedAmount` (es la guarda contra un reembolso o un contracargo de Mercado Pago antes de liberar). La convención es la de T14: lo que vuelve al saldo se anota en el libro con `pagoOrigenId`/`pagoId` (lo cuenta `acreditadoAlSaldoPorElPago`) y **el pago no se marca `refunded` ni se le suma `refundedAmount`**; un pago que se cierra reteniendo un resto (las opciones de cancelación) queda con `metadata.cerradoAlSaldo`. No sirve tomar «`refunded` con `refundedAmount` 0» como cierre por saldo: la conciliación de Mercado Pago (`handleRefundedPayment`) marca `refunded` sin el monto. Con esto, **T15 se alinea a la misma convención** (hoy marca el pago `refunded`, le suma `refundedAmount` y anota el pago como `pagoDelReclamo`: un contracargo después del reclamo no frenaría el pendiente).
  - El comprobante deja de ser obligatorio: era la captura del reembolso en Mercado Pago (regla del dueño, 2026-11-20), y ese reembolso ya no existe. Se puede seguir adjuntando un respaldo.
  - Revisado (lección 21): la ruta no puede devolver un pago cuyo cobro ya entró al saldo del trabajador, porque `bloqueoPorAlgoEnMarcha` exige el contrato cancelado o rechazado.
  - **Verificación**: integración de la devolución del panel y de la doble devolución corregida (T18i de 008), que siguen en verde sin la pasarela; el pendiente se liquida en su fecha y se frena si después llega un reembolso de Mercado Pago (también el de un reclamo).
  - **Riesgo de romper**: el arreglo de la doble devolución (008 T18i). Mitigación: su prueba se corre en esta tarea.
  - **Resultado (2026-12-27):** `tests/integration/devolucionDelPanelAlSaldo009.test.ts` (5 casos: al saldo sin Mercado Pago y con la fecha de T13, sin comprobante obligatorio; no se devuelve dos veces; el pendiente se liquida y se frena si Mercado Pago devuelve el pago; el cierre reteniendo un resto; T15 alineado). Línea de base: 5 fallas, cada una por lo que mide. `devolverPorMercadoPago` (T18i de 008) medido sobre el libro: una sola devolución, apretado dos veces acredita una vez, y si la acreditación falla no se anota nada y se reintenta; 15/15. `comoSeDevuelvePorMercadoPago` cuenta como anotada la devolución cuyo id está en las devoluciones del pago (con `refundedAmount` sin cambiar, la ventana decía que se podía devolver otra vez; la plata no salía dos veces, la ruta contestaba 409). `PENDIENTES_DEL_BLOQUE_E` quedó vacía: ningún lugar le pide un reembolso a Mercado Pago. La ventana dice que va al saldo y el respaldo es opcional; «Devueltos» incluye los pagos cerrados al saldo. Integración en tandas: 2608/2619 con 11 fallas esperadas en 4 archivos (llamada a Mercado Pago, `refunded`, comprobante obligatorio), corregidas; las 9 suites de devoluciones y reclamos después del último cambio, 118/118; unitarias 2852; modelos 203/203; tipos y lint sin errores.
- [x] **T17 — Reembolso de una transferencia solo al saldo** · media · `server/services/reembolsoPorTransferencia.ts` (sacar el destino `'banco'`), su ruta y su pantalla del panel
  - Los reembolsos «al banco» en curso (ficticios, C7) pasan al saldo.
  - **Verificación**: integración: el destino `banco` da 410; un reembolso queda en el saldo; listado antes y después en staging.
  - **Riesgo de romper**: la pantalla del comprobante de reembolso. Mitigación: se saca en esta tarea.
  - **Resultado (2026-12-27):** el destino `banco` da 410 `REEMBOLSO_AL_BANCO_REEMPLAZADO` en las dos rutas (reembolso del equipo y aprobación de un pedido, que sigue pendiente); sin destino, va al saldo. Lo devuelto queda pendiente hasta la fecha de toda devolución al saldo (`devolucionDisponibleDesde`, decisión del dueño del 2026-12-26; antes quedaba «disponible ya») y sigue la convención de T16 (lleva el pago y el pago queda `cerradoAlSaldo`, no `refunded`: si no, la liquidación frenaba el pendiente para siempre). La pantalla del panel perdió la opción «A su banco» y la subida del comprobante; el circuito de «Circuitos» también. Integración nueva `reembolsoTransferenciaAlSaldo009` (3 casos; línea de base: 3 fallas, cada una por lo que mide); `reembolsoPorTransferencia` ajustada (2 casos: `cerradoAlSaldo` y el resto al saldo), 23/23. Caso nuevo en `caminosViejos009` (la pantalla no manda «banco» y el servicio no suma `refundedAmount`; con la versión anterior fallaría: 6 «banco» en la pantalla y 1 suma). Integración en tandas 2622/2622; unitarias 2852; modelos 203/203; tipos y lint sin errores. **Sin verificar:** el listado de pedidos pendientes en staging antes y después (esta sesión no tiene las credenciales del panel); el cambio no toca datos: un pedido pendiente se aprueba igual, ahora solo al saldo.
- [x] **T18 — Textos de devolución** · media · las pantallas de cancelar y reclamar (web): «vuelve a tu saldo, podés retirarlo desde el …»
  - **Verificación**: navegador del flujo de cancelación y una búsqueda sin «medio de pago» en esas pantallas.
  - **Riesgo de romper**: solo texto.
  - **Resultado (2026-12-27):** la ventana de cancelar ya no ofrece «Devolvérmelo al medio con que pagué» (el servidor lo ignoraba desde T14): un solo recuadro dice que lo que corresponde vuelve al saldo y se usa o se retira pasados los días de reclamo desde el fin (o la liberación de Mercado Pago, si es después). El resultado perdió «Devolución en camino» / «Devuelto a tu medio de pago» y dice «Lo podés usar o retirar desde el …». La ruta de cancelación fija `salida = 'saldo'` y sacó el texto «vas a poder elegir… medio con que pagaste» del pedido en revisión y del aviso al equipo. Los mensajes del servidor (`mensajeDeCancelacion`, `fraseDelAFavor`, el sobrante del presupuesto, el aviso de la liquidación, la cancelación del panel y la de contratos) dejaron de decir «cuando Mercado Pago libera el pago original» y muestran la fecha en hora argentina. El aviso de un reclamo resuelto ahora dice adónde fue la plata: al cliente, «Te devolvimos $X a tu saldo… desde el …»; al trabajador, que su cobro se anuló o cuánto se le descontó (antes solo repetía la resolución). Verificación: caso nuevo en `caminosViejos009` con las frases prohibidas en 10 archivos (con la versión anterior, entre 1 y 4 por archivo); navegador real `tests/e2e-real/casos/cancelar-al-saldo.spec.ts` en escritorio y celular: publica y paga, cancela, la ventana no tiene opciones ni «medio de pago», el resultado dice «desde el 11/1/2027» (fin 4/1 + 7) y el libro tiene la devolución pendiente sin reembolso en Mercado Pago. Integración en tandas 2622/2622; unitarias 2853; tipos y lint sin errores. Las pantallas de reclamo no hablaban de la devolución: no hubo texto que cambiar ahí. Fuera de esta tarea: el resumen de cancelación de la app (`mobile/utils/resumenDeCancelacion.ts`, todavía con «Devuelto a tu medio de pago») va con T28; los términos (7.9, 7.12) con su tarea; `shared/errores/catalogoDeProblemas.ts` tiene textos de la devolución por Mercado Pago que ya no se emiten (anotado en la spec).

## Bloque F — El retiro, única salida

- [x] **T19 — Comisión del retiro en `shared/`** · alta · `shared/pagos/comisionDelRetiro.ts` (nuevo)
  - Reglas: cuenta de Mercado Pago → 0; Binance → la comisión de la red que se le pase; otra cuenta bancaria → 1,2 % fijo (`COMISION_RETIRO_A_BANCO = 0.012`, P2 del 2026-12-26).
  - Devuelve `{monto, comision, neto}`.
  - **Verificación**: unitarias de los tres casos y los bordes (redondeo, monto chico).
  - **Riesgo de romper**: ninguno hasta T20.
  - **Resultado (2026-12-28):** `comisionDelRetiro(monto, {medio})` devuelve `{monto, comision, neto}` contado en centavos (el neto es exactamente monto − comisión): Mercado Pago $0, otro banco o billetera 1,2 % redondeado al centavo, Binance la comisión de red que se le pase (ya en pesos). Si la comisión es igual o mayor que el monto tira `RetiroQueNoCubreLaComision` (código `RETIRO_NO_CUBRE_LA_COMISION`), nunca un neto de cero; montos o comisiones inválidos tiran `RangeError`. `medioDelDestino({bankName})` reconoce Mercado Pago por el nombre de la lista de bancos (sin importar mayúsculas ni espacios); todo lo demás, Lemon y Ualá incluidos, es «banco». Verificación: `tests/comisionDelRetiro009.test.ts`, 9 casos (antes: el módulo no existía); unitarias 201 suites en verde; tipos y lint sin errores. Nadie lo usa todavía: lo conecta T20.
- [x] **T20 — Retiro con comisión, sin mínimo y sin atajos** · alta · `server/routes/balance.ts:406-560` (`/withdraw`), `shared/pricing/minimums.ts:129`, `server/routes/admin/withdrawals.ts`
  - Al pedir el retiro se guarda la comisión y el neto.
  - Se saca `MINIMUM_WITHDRAWAL_ARS` (C5).
  - No hay parámetro que adelante nada.
  - **Verificación**: integración:
    - retiro antes de la fecha, o con un reclamo abierto, rechazado con cada rol;
    - un retiro de $500 se acepta;
    - el asiento guarda la comisión y el neto.
  - **Riesgo de romper**: la retención de comisión de 9.1 que ya descontaba el retiro (`balance.ts` :516-560). Mitigación: la prueba suma los dos descuentos y se verifica contra los términos.
  - **Resultado (2026-12-28):** `/withdraw` calcula la comisión con `comisionDelRetiro` (T19) sobre lo que de verdad se transfiere, o sea después de la retención de 9.1, que DOAPP no manda y por eso no tiene costo de transferencia. Si hay comisión, retención o saldo vinculado, contesta el 409 `requiereConfirmacion` de siempre, con `detalle.{retencion, comisionTransferencia, tasaTransferencia, medioDelRetiro, recibirias}` y el texto «La transferencia a X tiene una comisión de transferencia de $Y… Recibirías $Z». El retiro guarda `amount` = neto, `saldoDebitado` = bruto, y `comisionTransferencia`, `tasaTransferencia` y `medioDelRetiro`. El control del modelo ahora es transferido + retención + comisión = debitado. El asiento al completar guarda `transferido`, `neto`, `retencion` y `comisionTransferencia` por separado (antes la retención era «toda la diferencia»; un retiro viejo sin comisión anotada sigue igual). Mínimo: salió de la ruta y también de la validación del modelo (`min: 1000`, que la prueba encontró), de la web, de la app y de los textos `processingMin`/`withdrawMin`/`amountMin` y la pregunta frecuente. Sin saldo disponible: «No tenés saldo disponible para retirar», con la fecha de la próxima liberación. No había parámetros de atajo; la prueba fija que `forzar`, `forzarSinPago`, `adelantar`, `ignorarEspera` o una fecha en el pedido no cambian nada. Verificación: `tests/integration/retiroConComision009.test.ts`, 5 casos (antes: 4 fallaban, y pasaba el del reclamo, que queda como protección): $500 a Mercado Pago sin comisión; $10.000 a Banco Nación → 409 con $120, confirmado neto $9.880 y asiento con los dos; retención $300 + comisión $116,40 + neto $9.583,60 = $10.000; antes de la fecha, 400 con cada atajo; con un reclamo abierto después del pedido, ni admin, ni owner, ni super_admin aprueban, procesan ni completan, y el saldo queda intacto. Dos pruebas viejas cobraban en un banco que no es Mercado Pago y se ajustaron al neto (5000 → 4940; 4500 → 4446 con comisión 54). Integración en tandas 2627/2627; unitarias 201 suites; modelos 203/203; tipos y lint sin errores. Pendiente: los términos todavía dicen que la transferencia no tiene costo (7.9 y 9.2): va con la tarea de los términos (C8). La pantalla completa de monto, comisión y neto es T23; por ahora la web muestra el texto del servidor en su ventana de confirmación (título «Tu retiro tiene un costo») y el recuadro del retiro en curso suma la comisión. La app (T28) todavía no manda la confirmación: un retiro a otro banco desde la app recibe el 409 y no lo puede confirmar hasta T28.
- [x] **T21 — Support aprueba retiros, con marca** (C6) · media · `server/routes/admin/withdrawals.ts:84-662` (`requireRole` suma `support`)
  - Nadie aprueba su propio retiro.
  - Queda quién y cuándo aprobó, procesó y completó.
  - **Verificación**: integración: support aprueba uno ajeno y no el propio, y la marca queda en el retiro y en el registro de auditoría.
  - **Riesgo de romper**: el tope diario por persona. Mitigación: su prueba se corre.
  - **Ampliación (2026-12-28, al implementar):** `requireRole` no alcanza: la seguridad por filas de la base deja leer y escribir `withdrawal_requests` solo a owner, super_admin y admin (`app_es_admin()` en `server/db/rls.cjs`), así que support recibe 404. Se suma: en `rls.cjs`, que `withdrawal_requests` lo lean y actualicen también los de soporte (insertar y borrar siguen igual), y una migración que vuelve a aplicar la tanda «dinero» (idempotente, como `20261017100000-rls-tablas-de-dinero.cjs`). Lo que la aprobación vuelve a comprobar del respaldo (asientos, contratos, reclamos) se lee como sistema, sin abrirle a support los asientos de nadie. Support aprueba y rechaza; procesar y completar mueven plata y siguen siendo de admin, super_admin y owner (su tope diario es $0, C6 «se mantiene el tope diario del equipo»). Verificación extra: la prueba de RLS del proyecto y que support siga sin poder leer `balance_transactions` ajenos.
  - **Resultado (2026-12-28):** support entra a la lista, a las estadísticas, a aprobar y a rechazar retiros. Procesar y completar siguen siendo de admin, super_admin y owner (su tope es $0 y el rol lo frena con 403). Nadie aprueba, procesa, completa ni rechaza su propio retiro: 403 `RETIRO_PROPIO`, «lo tiene que aprobar y transferir otra persona del equipo». Cada paso deja `metadata.marcas.{aprobado|procesado|completado|rechazado} = {por, rol, el}`, escrita en la base de una vez y sin pisar las anteriores (antes `processedBy` se sobrescribía y de un retiro completado no se sabía quién lo había aprobado). La auditoría ya guardaba quién y con qué rol (`performedBy`, `adminRole`); la de aprobar suma la marca. Base: en `rls.cjs`, `withdrawal_requests` con `equipo: 'soporte'` (lee) y `soporteActualiza` (actualiza); insertar y borrar no cambian, y los asientos siguen cerrados para support. Migración `20261228100000-soporte-aprueba-retiros.cjs` (vuelve a aplicar la tanda «dinero»; su `down` devuelve la política anterior). La comprobación del respaldo ya leía como sistema: support ve lo mismo que admin y un reclamo abierto lo frena igual. Web: «Retiros» aparece en el menú de support (Finanzas). Verificación: `tests/integration/retiroAprobadoPorSupport009.test.ts`, 5 casos (antes: los 4 de entonces fallaban; se sumó el del reclamo): support ve y aprueba un retiro ajeno con marca y auditoría; no procesa ni completa, admin sí, y quedan las tres marcas; rechaza con marca; no actúa sobre su propio retiro, y admin tampoco sobre el suyo; con un reclamo abierto no aprueba. `rls.test.ts` cambió por decisión C6 («soporte NO ve los retiros» pasa a «los ve y los actualiza, no los borra, el libro sigue cerrado»). `tests/integration/migracionSoporteRetiros009.test.ts`: up dos veces, down y vuelta a aplicar. El tope diario: sus pruebas (`retiroDisponibleYTope`, `controlesDeDinero`) corrieron en la integración completa. Integración en tandas 2635/2635; unitarias, modelos 203/203, tipos y lint sin errores. Para T23: en el panel, ocultarle a support «Procesar» y «Completar» (hoy le darían 403) y mostrar las marcas.
- [ ] **T22 — Retiro a Binance con la comisión consultada en el momento** (R4) · alta · `shared/pagos/destinoDeRetiro.ts` (destino Binance: red y dirección), `server/services/binanceComisiones.ts` (nuevo), `server/routes/balance.ts`
  - La comisión por red se pide a Binance al cotizar el retiro y se pasa a pesos con la cotización del momento. Las dos se muestran.
  - Si Binance no responde, se rechaza con «No pudimos consultar la comisión de Binance; probá en unos minutos».
  - La clave de la cuenta de Binance va como secreto en el entorno, nunca en el código.
  - **Verificación**:
    - integración con Binance simulado: comisión, neto, rechazo si no responde y validación de la dirección por red;
    - la consulta real contra Binance se prueba en staging cuando el dueño cargue la clave, y si no está cargada se dice.
  - **Riesgo de romper**: la API de Binance cambia o pide permisos. Mitigación: todo pasa por un único servicio con su prueba, y si falla nunca se inventa una comisión.
- [ ] **T23 — Pantalla de retiro con monto, comisión y neto** · media · la pantalla de saldo y retiro de la web, `client/pages/admin/AdminWithdrawalManager.tsx`
  - **Verificación**: navegador: cuenta de Mercado Pago con comisión $0, otra cuenta con la tasa y Binance con la red, y el panel muestra la marca de quién aprobó.
  - **Riesgo de romper**: el formulario del destino. Mitigación: su prueba del navegador existente.

## Bloque G — Fechas y avisos

- [ ] **T24 — Avisos con fecha** · media · `server/jobs/autoConfirmContracts.ts:150-200`, `server/services/cicloDelContrato.ts`, la aceptación del contrato (`server/services/contratacion.ts`), las devoluciones de T14 a T17, un job nuevo «ya podés retirar» en `server/jobs/` y `server/services/reclamoDirecto.ts`
  - Avisos (en la app, push y correo): contrato aceptado (empieza y termina el …), empezó, terminó («se liquida el …»), liquidado («ya podés retirar $X»), congelado por un reclamo y devolución («vuelve a tu saldo, disponible desde el …»).
  - El aviso «liquidado» se manda una sola vez por asiento.
  - **Verificación**: integración `tests/integration/avisosConFecha009.test.ts`, que lee el texto de cada aviso y busca la fecha; el job corrido dos veces manda un solo aviso.
  - **Riesgo de romper**: el volumen de correos. Mitigación: uno por hito, sin repetir.
- [ ] **T25 — Detalle y línea de tiempo con «se puede retirar desde»** · media · `shared/pagos/plazosDeLaGarantia.ts`, `client/components/payments/detalle/PlazosDeLaGarantia.tsx`, `server/services/detalleDelPago.ts`
  - **Verificación**: unitarias de `plazosDeLaGarantia` y navegador del detalle del pago.
  - **Riesgo de romper**: solo la presentación.

## Bloque H — Términos con versión, aceptados al entrar

- [ ] **T26 — Texto nuevo de los términos** · alta (legal) · `shared/legal/terms.es.ts` (7.6, 7.9, 7.10, 7.12, 9.1–9.3 y 10.7), su versión en inglés si existe, `shared/legal/version.ts` (nuevo: `VERSION_DE_LOS_TERMINOS`)
  - **Verificación**: el dueño revisa el texto antes del commit, y las pruebas de los términos (las que comparan con `POLITICAS`) en verde.
  - **Riesgo de romper**: lo legal. Mitigación: se redacta después de B a F, así que describe lo que ya está implementado.
- [ ] **T27 — Aceptar la versión nueva al entrar** (R5) · alta · migración `users.termsVersion` (admite nulos, con `down`), `server/middleware/` (si la versión no es la vigente, 428 `TERMINOS_NUEVOS`, salvo en las rutas de leer y aceptar los términos, cerrar sesión y salud), `client/` (pantalla de aceptación bloqueante)
  - **Verificación**:
    - integración: un usuario sin la versión recibe 428 en cualquier ruta; acepta y sigue; la migración sube y baja;
    - navegador: entrar con una cuenta vieja muestra la pantalla.
  - **Riesgo de romper**: bloquear todo, incluidos los procesos automáticos y el panel. Mitigación: el middleware aplica solo a las sesiones de usuarios, nunca a los jobs, y la prueba cubre el panel.

## Bloque J — App del celular

- [ ] **T28 — App: saldo, retiro y términos** · alta · `mobile/app/balance.tsx`, `mobile/services/balance.ts`, `mobile/app/admin/withdrawals.tsx`, `mobile/app/contracts/[id].tsx`, `mobile/app/(tabs)/profile.tsx`, `mobile/app/dashboard.tsx`, `mobile/app/proposals/*`
  - La app muestra «a liquidar» con fecha y el disponible, el retiro con comisión y neto (incluido Binance), y la pantalla de términos nuevos al recibir 428.
  - Agregado al cerrar T20 (lección 18): `mobile/app/balance.tsx` no maneja el 409 `requiereConfirmacion` del retiro: desde T20 un retiro a una cuenta que no es de Mercado Pago lo recibe siempre (comisión 1,2 %). Mostrar monto, comisión y neto y reenviar con `aceptaCostoPasarela: true`. El mínimo de $1.000 ya se sacó de la app en T20.
  - Agregado al cerrar T18 (lección 18): `mobile/utils/resumenDeCancelacion.ts` todavía tiene la rama «Devolución en camino / Devuelto a tu medio de pago» y la app manda `salida: 'devolucion'` (el servidor lo trata como saldo). Sacarla y ajustar `tests/pantallasDeDinero.test.ts`.
  - Se sacan «pedir el cobro» y el reembolso al banco.
  - **Verificación**: `cd mobile && npx tsc --noEmit` y sus pruebas, más una búsqueda sin `request-payout` en `mobile/`.
  - Revisión en Expo, si el entorno lo permite; si no, se dice explícitamente que no se vio en un aparato.
  - **Riesgo de romper**: la versión publicada en las tiendas. Mitigación: el servidor le responde 410 o 428 con un mensaje legible (T9 y T27).

## Bloque I — Cierre

- [ ] **T29 — Verificación de cierre** · `specs/009-…/cierre.md`, `LISTA-DE-SALIDA.md`
  - Se corre:
    - la suite de integración completa, las unitarias, los tipos, el lint (0 errores) y el auditor;
    - el navegador completo en escritorio y celular;
    - el CI y el despliegue de staging;
    - la auditoría de saldos sin descuadres antes y después.
  - Tabla de antes y después por criterio (1 a 15).
  - En `LISTA-DE-SALIDA.md`:
    - en producción, listar los que esperan (T8) para que el dueño los marque antes de desplegar el corte;
    - copia de seguridad;
    - términos publicados.
  - **Verificación**: la tabla con las salidas reales de cada comando.
  - **Riesgo de romper**: ninguno, porque es una verificación.

## Orden de ejecución

- **A** (T1 → T2 → T3 → T4 → T5): todo lo demás calcula fechas desde acá.
- **B** (T6 → T7): el camino nuevo existe antes de cortar el viejo.
- **D** (T8): **el dueño marca los pagados**, y el listado tiene que dar cero en staging.
- **C** (T9 → T10 → T11 → T12): se corta el camino viejo.
- **E** (T13 → T14 → T15 → T16 → T17 → T18).
- **F** (T19 → T20 → T21 → T22 → T23).
- **G** (T24 → T25).
- **H** (T26 → T27).
- **J** (T28).
- **I** (T29).

**Mezclas con staging:**
- al terminar A;
- al terminar B junto con D (con la lista para el dueño);
- al terminar C, solo después de que el dueño confirme los pagados;
- al terminar cada bloque de E a J.

## Estado

| Tarea | Estado | Verificada |
|---|---|---|
| T1 | script hecho (`server/scripts/medirPlazos009.ts`); **falta correrlo en staging** (esta sesión no tiene acceso a esa base) | `tests/integration/medirPlazos009.test.ts` 2/2: cuenta cada caso armado y no escribe |
| T2 | hecha | unitarias 2834 → 2840 (+5 de `finDelContrato`, +1 de `plazosDeLaGarantia`); integración `garantiaHastaTerminar` y `detalleDelPago` 14/14; tipos y lint sin errores |
| T2b | hecha | `finPactadoAntesDeContratar` 0/2 → 3/3; 49 suites que contratan o tocan fin flexible: 639/639; tipos y lint sin errores |
| T2-corrección | hecha | R10: la liquidación vuelve a la regla vieja en `plazosDeLaGarantia`; `finDelContrato` queda solo con el reclamo. Unitarias 2836 (2834 + 2); integración de plazos en verde |
| T3 | hecha (R11) | `plazoDeReclamoDesdeElFin` 2/4 → 4/4; 48 suites de reclamos, liquidación, saldo, retiros y garantía: 548/548 (se corrigió la fecha de fin imposible de 3 armados de prueba: terminados con el fin dentro de 14 días); unitarias 2837; tipos y lint sin errores; corrección posterior: 3 armados más sin `endDate` que el CI de staging encontró (`cobroDelTrabajador`, `pagosPorTrabajador`, `pedidosDelCincoDeDiciembreServidor`), 19/19 — lección 13 |
| T4 | hecha | `contratoTerminadoCerrado` 0/19 → 22/22 (19 rutas de las partes y `change-status` del panel; sin el guardián, la del panel falla); 16 suites de contratos 205/205 y 6 del panel 69/69 (3 pruebas pasan a esperar el código único `CONTRATO_TERMINADO`, que ni la web ni la app leen); tipos y lint sin errores |
| T5 | hecha | unitarias +3 (`horasReales`, 2840); `horasRealesDentroDeLoPactado` 2/2 (sin la regla, 1 falla); 20 suites de contratos 236/236; tipos y lint sin errores |
| T6 | hecha | `cobroAlSaldo` 0/4 → 4/4 (uno y tres lugares, por los dos cierres; asiento `completed` con `disponibleDesde` = la regla vieja de `pagableDesde` más el piso del reclamo, porque `liquidaDesde` se quitó por R10; retiro antes de la fecha → 400 sin crear nada; dos corridas no duplican). Suite entera en tandas: 2669 pruebas, 3 cambiaron a propósito en `confirmarContratoUnaSolaVez` (un lugar ya no queda «pendiente»; el contrato y el pago `confirmed_for_payout` pasan a `completed`; uno `refunded` no se toca), 18/18. Tipos y lint sin errores; corrección en T7: no había corrido las unitarias y 3 controles estáticos (inventario de reglas, quién escribe contratos, fecha del cobro) apuntaban al lugar viejo; se actualizaron a `cobroAlTerminar.ts` — lección 15 |
| T7 | hecha | `saldoALiquidar` 1/3 → 3/3 (`aLiquidar` con contrato y fecha; nombres viejos en 0; `POST /request-payout` ya no existe, el 404 es de Express); unitarias +2 (`textoDelCobro` «A liquidar · Se liquida el …», el aviso previo ya no dice «pedís el cobro»), 2842; navegador I18 (nuevo): con el código anterior no hay «a liquidar», después pasa, y la captura muestra «se liquida el 31/12/2026», la tarjeta «A liquidar · Faltan 7 días» y ningún «Pedir el cobro»; 5 archivos de navegador de saldo y retiros 19/19; integración entera en tandas 2667/2667 (se borró `cobroDelTrabajador.test.ts`, que probaba el pedido que se saca); tipos de web, servidor y celular y lint sin errores. Queda para T26: el tipo compartido todavía tiene `cobro_del_trabajo`, `liberado` y `pedidoEl`, que lee la app del celular |
| T8 | script hecho (`server/scripts/listarPagosEnEspera009.ts`, solo lee: registra los modelos sin `initDatabase`, que escribe al arrancar); **falta que el dueño lo corra en staging y marque los que salgan** | `listarPagosEnEspera009` (no existía) → 2/2: da exactamente los 3 casos armados (pending_payout, pago confirmado para pagar, cobro pendiente) y no el ya pagado, cada uno con si está en «Pagos a trabajadores» y por qué; no escribe nada. Corrido solo sobre la base de prueba: imprime los 3. Unitarias 2842; tipos y lint sin errores. Hallazgo: un contrato puede esperar y NO estar en la lista del panel (no se puede marcar desde ahí); si aparece en staging, se decide con el dueño antes de C |
| T8b | hecho: en staging T8b y T8 dan 0 (el dueño los había cerrado antes) | `cerrarEsperasDeVariosLugares009` (no existía) → 3/3: sin `--aplicar` no escribe nada; con `--aplicar` cierra los dos que ya cobraron (uno con el crédito anotado solo en la metadata, como antes de `related_contract_id`) sin mover el saldo, acredita al que nunca cobró, no toca el de dos créditos ni el de un lugar; una segunda corrida no hace nada. Unitarias 2842 (una del firewall, `wafBloqueosDiagnosticables`, falló una vez y pasó en tres corridas seguidas: intermitente, anotada aparte); tipos y lint sin errores |
| T9 | hecho en la rama (T8 ya da 0 en staging); va a staging junto con T10, para que el panel no quede con botones que dan 410 | `rutasViejas009` 0/3 → 3/3: las 9 rutas (7 de `pending-payments`, `confirm-for-payout`, `back-to-escrow`), con owner, super_admin y admin, y con `forzar`/`forzarSinPago`, dan 410 `CAMINO_REEMPLAZADO` y la base queda igual; el historial (`/completed/list`) responde 200. El arreglo de la cotización sin contrato pasó a `POST /api/admin/payments/:id/concretar-cotizacion` (`garantiaHastaTerminar`). Se borraron 3 archivos de prueba y 58 casos de otros 6 que probaban esas rutas, y 5 controles estáticos; la regla `cerrar-el-contrato-no-da-por-pagado-al-trabajador` y el comentario de `contracts.ts` decían lo de antes de T6 (corregidos). Unitarias 2839 (198 suites); integración en tandas 2614/2614 (2672 − 61 + 3); tipos y lint sin errores |
| T10 | hecho | Navegador `gestion-de-pagos-009` (nuevo): con el código anterior falla («Confirmar para Pago» presente), con el nuevo pasa: sin «Confirmar para Pago», sin `volver-a-garantia`, la pestaña de trabajadores es «Pagados a trabajadores (historial)» (solo lectura, sin «Exportar Excel»), y la línea de tiempo termina en «Acreditado en el saldo» con `plazos-proximo` «Acreditado en el saldo del trabajador — se liquida el 3/1/2027». Salieron la lista de pendientes, el detalle con «Marcar como pagado», pedir datos bancarios, «arreglar estado», el cuadro «¿por qué no está?» (`PorQueNoEstaEnPagos`, borrado), la sub-pestaña «Confirmado para Pago» y la tarjeta del hub financiero. Se arreglaron dos cosas que T9 había dejado rotas en el panel: «Crear el contrato» de la cotización sin contrato (va a `concretar-cotizacion`) y el adjunto de «Rechazar pago» (va a `/api/admin/payments/upload-proof`). La regla compartida `plazosDeLaGarantia` dice «al terminar, el cobro se acredita en el saldo del trabajador y se liquida el …» (+2 unitarias); el aviso «Pago en Escrow» la usa (`garantiaHastaTerminar` ajustada). Navegador del panel: 22 pasan; B1 falla igual con el código anterior (anotado en la spec). Unitarias 2840 (198 suites); integración en tandas 2614/2614; tipos y lint sin errores |
| T10b | hecho (pedido del dueño, 2026-12-26: «historial pago a trabajadores debe ir en retiros») | El historial de lo pagado a mano antes de 009 pasó de «Gestión de pagos» a «Retiros» (`HistorialDePagosATrabajadores`, sección plegable de solo lectura); Gestión de pagos queda con «Pagos a la App» y «Devoluciones». Navegador `gestion-de-pagos-009`: en Retiros aparece el contrato pagado a mano y no el que cobró por su saldo, sin botones; en Gestión de pagos no hay pestaña de trabajadores. 6 archivos de navegador del panel: 13 pasan, B1 falla igual que antes (ya anotado). Unitarias 2840 (198 suites); tipos y lint sin errores. La integración no se repitió: el cambio es solo de `client/` |
| T11 | hecho (replanteada al empezar, ver la tarea) | Integración nueva `cobrosSinAcreditar009` (4 casos): con el código anterior fallan los 4 (no existía el reintento, el pendiente no estaba, y verify-escrow volvía a poner `pending_payout` sobre un contrato ya acreditado y no acreditaba el que faltaba); con el nuevo pasan. `pending_payout` queda solo como la marca de los dos cierres («cobro sin acreditar»), la saca `acreditarElCobroAlTerminar`, la reintenta `reintentarCobrosSinAcreditar` en cada vuelta de `autoConfirmContracts` y, si sigue, aparece en los pendientes como «Cobros de trabajadores que no entraron al saldo», con link a Contratos filtrado (opción nueva del filtro). Salió el pendiente «Pagos a trabajadores por transferir», `workerPayoutsPending` del hub, y la ruta `explicar` responde 410 (agregada a `rutasViejas009`; su caso de `pedidosDelCincoDeDiciembreServidor` se sacó; el servicio queda para el listado del corte, T8). El `grep` de la verificación solo devuelve lecturas y la marca de los dos cierres. Unitarias 2840 (198 suites); integración en tandas 2617/2617 (= 2614 + 4 − 1); tipos y lint sin errores |
| T12 | hecho | `tests/caminosViejos009.test.ts` (4 casos, lee el código del servidor sin comentarios con el analizador de TypeScript). Verificación a propósito: con una escritura de `pending_payout` y un `refundPayment(` en `estadisticasDeTrabajos.ts` y una ruta nueva sin `caminoReemplazado` en `pendingPayments.ts` fallan los 3 casos y nombran el archivo y la ruta; con un `update({ status: 'confirmed_for_payout' })` y un `UPDATE … SET status = 'confirmed_for_payout'` falla el suyo; sacados, pasan 4/4. Es un paso propio que frena el despliegue en `ci-cd.yml` y `staging.yml` (las unitarias de staging son solo informe); la paridad lo exige en los dos (17/17). `rutasViejas009` ya corre en la integración del CI. Unitarias 2844 pasadas (199 suites); lint sin errores. Integración no repetida: T12 no toca `server/` |
| T13 | hecho | `devolucionDisponibleDesde` en `liberacionDeSaldo.ts` (usa `vencePlazoDeReclamo` de `finDelContrato.ts`). Unitaria nueva `devolucionDisponibleDesde009` (7 casos): sin la función la suite no carga; con ella pasa. Cubre Mercado Pago (manda el reclamo o la liberación, la que sea posterior), transferencia y saldo (solo el plazo de reclamo), sin contrato (fin del trabajo publicado), sin fecha de fin, trabajo terminado (= la fecha del cobro del trabajador, C2) y el contrato aplazado que manda sobre el trabajo. Nadie la usa todavía (T14). Unitarias 2851 (200 suites); tipos y lint sin errores |
| T14 | hecho (decisión del dueño, 2026-12-26: «el dinero está disponible para cualquier tipo de uso cuando el plazo se cumpla») | Integración nueva `cancelacionesAlSaldo009` (4 casos): con el código anterior fallan los 4 (se llamaba a `refundPayment`, la transferencia volvía al saldo en el momento, la compensación del trabajador y la cancelación de un contrato tomaban solo la liberación de Mercado Pago); con el nuevo pasan. La cancelación de una publicación siempre vuelve al saldo, con el mismo monto que la salida «saldo» (`salida: 'devolucion'` se trata como saldo), y no llama a Mercado Pago. La fecha es la de T13 para todo uso (a favor pendiente hasta entonces), y sale de `liberacionDeLaPublicacion` / `liberacionDelPagoDelContrato`, que ahora usan `devolucionDisponibleDesde`: por eso también la toman la cancelación de un contrato, el trabajador que no puede, el sobrante de varios lugares y la oferta menor. Se sacaron 7 casos de la devolución por Mercado Pago (`cancelacionConControles`); se ajustaron a la fecha nueva `equipoParcialSaldo`, `devolucionesPendientes`, `topeDiarioDelEquipo`, `reglasDeDineroDe008` y `saldoAFavorAvisado`, y el control estático de `liberacionDeSaldo`. La guardia de T12 ya no permite `refundPayment(` en `jobCancellation.ts`. Unitarias 2850 (200 suites; `wafBloqueosDiagnosticables` falló una vez y sola pasa 4/4: la intermitente anotada); integración en tandas 2614/2614 (= 2617 + 4 − 7); tipos y lint sin errores |
| T14b | hecho | Caso nuevo en `cancelacionesAlSaldo009` (una baja de precio de un trabajo que termina en 6 días, con el pago ya liberado por Mercado Pago): con el código anterior la diferencia entraba al saldo en el momento (`pendiente: false`); con el nuevo queda a favor pendiente hasta el fin + días de reclamo. `comprobarElDineroDelTrabajo` usa `devolucionDisponibleDesde` con el contrato más tardío del trabajo. Se ajustaron a la regla nueva 6 casos (`cambioDePresupuesto` ×5 y `rlsFlujoHttp`); el de «no se retira pero sí se usa en la app» pasó a probar una sola fecha para los dos usos (decisión del dueño del 2026-12-26). Unitarias 2851 (200 suites); integración en tandas 2615/2615; tipos y lint sin errores |
| T15 | hecho (replanteada: decisiones del dueño del 2026-12-26) | Integración nueva `reclamosAlSaldo009` (7 casos): con el código anterior fallan los 6 de la tarea, cada uno por lo que mide (se llamaba a `refundPayment`; el trabajador conservaba su cobro entero en la devolución total y en la parcial; sin el cobro acreditado, ni la resolución a su favor ni el resto de una parcial le entraban; `devolucionManual` cerraba la disputa sin mover plata; dos resoluciones a la vez). El 7.º (un moderador resuelve a favor del trabajador con el cobro ya acreditado) pasa también sin la lectura como sistema, porque `anotarElCobroDelContrato` ya evita la doble acreditación; queda por la premisa (el moderador no ve el libro). `resolverDisputa`: lo devuelto va al saldo del cliente con la fecha de T13 (el asiento lleva `pagoDelReclamo`, no `pagoId`, para que la liquidación no lo bloquee por el reembolso del mismo pago); el cobro del trabajador se anula (total) o se le descuenta lo devuelto (parcial), con un asiento que no se repite por reclamo; sin el cobro, se le acredita lo que le queda. Ya no hay devolución «hecha por fuera»: el pedido se rechaza con `DEVOLUCION_AL_SALDO`, la casilla salió del panel y el panel explica adónde va la plata. Guardia nueva en `caminosViejos009`: `resolverDisputa(` solo desde `routes/admin/disputes.ts` y `reclamoDirecto.ts`, y `ejecutarAcuerdo(` solo desde la ruta (probada con una llamada metida a propósito). Se ajustaron `disputasDinero` (23 → 15 casos: los de Mercado Pago y de la devolución por fuera pasaron a la regla nueva), `dispute-flow`, `routes/admin-disputes` y `topeDiarioDelEquipo`. Hallazgos en la spec: el moderador no ve los pagos; el permiso viejo sigue en Roles; un `Op` sin uso. Unitarias 2852 (200 suites); integración en tandas 2613/2614 con la falla de `routes/admin-disputes` (la misma consecuencia esperada: `completed` en vez de `released`), corregida y pasando 21/21; modelos 203/203; tipos y lint sin errores. Lecciones 21 y 22 |
| T16–T29 | pendiente | — |
