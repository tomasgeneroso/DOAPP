# Especificación 009 — Toda la plata que sale de la plataforma pasa por el saldo y un retiro

- **Estado**: en clarificación (ver `clarify.md`)
- **Fecha**: 2026-12-24
- **Confirmada por**: <pendiente>

## Problema

Hoy la plata sale de DOAPP hacia los usuarios por **cinco caminos distintos**, cada uno con sus propias reglas de fecha, y dos de ellos permiten adelantarse a la fecha de liquidación.

| # | Camino | Quién lo dispara | ¿Respeta la fecha de liquidación? | Evidencia |
|---|---|---|---|---|
| 1 | **Pago al trabajador de un trabajo de un solo lugar**: «Confirmar para pago» → «Pagos a trabajadores» → «Marcar como pagado» (transferencia hecha a mano por el equipo) | Una persona del equipo | **No siempre**: «Adelantar igual» permite pagar dentro del plazo de reclamo con un motivo de 15 caracteres | `server/routes/admin/pendingPayments.ts:949` (`mark-paid`), `:1090`–`:1099` (`forzar` + `justificacion`, «Adelantar igual») |
| 2 | Pago al trabajador de un trabajo de **varios lugares**: se acredita en su saldo y lo retira | Automático al terminar + retiro | Sí: el retiro mira la liberación y el reclamo | `server/jobs/autoConfirmContracts.ts:135` y `server/routes/contracts.ts:1477` (`alSaldo: variosLugares`); `server/routes/admin/withdrawals.ts:270` (`saldoRetirable`) |
| 3 | Devolución de un pago de **Mercado Pago** al medio con que se pagó | Una persona del equipo o una cancelación | No aplica la fecha de la plataforma: sale por la pasarela | `mercadoPagoService.refundPayment` en 3 lugares: `server/routes/admin/payments.ts:342`, `server/services/disputeResolution.ts:247`, `server/services/jobCancellation.ts:240` |
| 4 | Reembolso de una **transferencia** al banco del cliente (el equipo transfiere y sube el comprobante) | Una persona del equipo | No: sale en el momento | `server/services/reembolsoPorTransferencia.ts:30` (`'saldo' \| 'banco'`), `:209` |
| 5 | Saldo a favor del cliente → **retiro** | El usuario pide el retiro | Sí | `server/routes/balance.ts:82` y `:478` (`saldoRetirable`) |

Hallazgos que se desprenden de esa tabla:

- **H1 — Se puede pagar antes de la fecha de liquidación.** El camino 1 lo permite con «Adelantar igual» (`pendingPayments.ts:1090`). Además, hasta el 24/12 (T18u) se podía «Confirmar para pago» un contrato que ni siquiera había empezado: lo vio el dueño en staging con el pago 5be32644.
- **H2 — El mismo hecho, «el trabajo terminó», deja la plata en dos lugares distintos** según la cantidad de lugares del trabajo. Con uno, queda un asiento `pending` que no suma al saldo y espera a que el equipo transfiera. Con varios, se acredita en el saldo (`alSaldo: variosLugares`, 2 lugares). El trabajador ve su cobro en pantallas distintas según el caso.
- **H3 — El estado de pago del contrato lo cambian cuatro lugares distintos**: `paymentStatus = 'pending_payout'` se escribe en `autoConfirmContracts.ts:118`, `contracts.ts:1366` y `:1400`, y `admin/payments.ts:2453` y `:2625`. Algunos los mueve el reloj y otros un botón del panel.
- **H4 — «Gestión de pagos» mezcla las dos direcciones de la plata.** En la misma pantalla se verifica lo que el cliente pagó a la plataforma y se confirma lo que la plataforma le paga al trabajador. Fue la confusión que llevó a confirmar para pago el 5be32644.

## Por qué importa

- **Plata que sale antes de tiempo no vuelve.** Si se le paga al trabajador dentro del plazo de reclamo y el cliente reclama con razón, la plataforma pone la diferencia de su bolsillo.
- **Cinco caminos son cinco lugares donde equivocarse**, y cinco controles de fecha que hay que mantener iguales. Esta semana ya hubo tres errores de este tipo (25b, 18 y la confirmación anticipada).
- **El trabajador y el cliente no saben cuándo cobran**, porque la respuesta depende de un camino que no ven.
- **Para salir a producción, el dueño necesita una sola regla que pueda explicar y auditar:** «la plata se acredita en tu saldo; cuando llega la fecha de liquidación, la podés retirar».

## Alcance

**Entra:**
- **Todo cobro de un trabajador por un contrato terminado se acredita en su saldo**, sea de uno o de varios lugares, con su fecha de liquidación.
- **Toda devolución a un cliente se acredita en su saldo**, con la fecha en que esa plata está disponible para la plataforma. Incluye las cancelaciones, los reclamos resueltos a su favor, los reembolsos por transferencia y los pagos de Mercado Pago.
- **La única salida de plata hacia un usuario es un retiro** que él mismo pide. Se aprueba solo si la plata pedida ya pasó su fecha de liquidación y no tiene un reclamo abierto.
- **Se elimina toda forma de adelantarse a la fecha de liquidación**: «Adelantar igual», `forzar`, `forzarSinPago` y cualquier equivalente, para cualquier rol, incluido el dueño.
- **«Gestión de pagos» queda solo para la plata que entra:** verificar los pagos de clientes y dejarlos en garantía. **«Retiros» queda para la plata que sale.** Desaparecen «Confirmar para pago», «Pagos a trabajadores» y «Marcar como pagado» como pasos del pago al trabajador.
- **El contrato y su plata avanzan solos con el tiempo y los hitos.** El contrato empieza en su fecha de inicio. Termina cuando las dos partes lo confirman o por la confirmación automática. Al terminar, el cobro se acredita al saldo. Al vencer el plazo de reclamo (y la liberación de Mercado Pago), ese cobro pasa a retirable. Ningún botón del panel adelanta esos pasos.
- **Los contratos terminados que hoy esperan en «Pagos a trabajadores»**, en staging y en producción, pasan al saldo de su trabajador con su fecha de liquidación, una sola vez y sin duplicar.
- **La aplicación del celular se adapta a todo lo anterior** (saldo «a liquidar» y disponible, retiro con comisión y neto, fechas, términos nuevos), y el servidor no le ofrece ningún camino viejo.
- **Retiro a Binance**, con la misma dinámica que el retiro a una cuenta. Su comisión depende de la red elegida y se detalla antes de confirmar.
- **Un contrato terminado no se modifica más**: ni las partes ni el equipo cambian su contenido. Solo el sistema anota hechos (el cobro, un reclamo).
- **Fechas y plazos de lo que sigue** en la línea de tiempo del pago, en el detalle del pago, en los avisos (en la app, push y correo) y en los mensajes del contrato: cuándo empieza, cuándo termina, desde cuándo se puede retirar y cuándo se libera, si un reclamo lo frena.

**No entra:**
- **Cómo paga el cliente** (Mercado Pago, transferencia, Binance, saldo): no cambia. Esta especificación trata solo la plata que sale.
- **Las reglas de cuánto se devuelve en una cancelación o un reclamo** (términos 9.1 a 9.3, comisión no reembolsable): no cambian. Cambia solo **por dónde** sale lo que se devuelve.
- **Los pagos ya hechos al trabajador** (contratos con `paymentStatus = 'paid'`) **y las devoluciones de Mercado Pago ya ejecutadas:** quedan como están. Esto no reescribe la historia.
- **Los retiros con dinero real en producción, las cuentas bancarias de la plataforma y la facturación:** son el punto 10/11 de la lista de salida y quedan para la salida a producción, como decidió el dueño.

## Resultado esperado

| # | Criterio | Cómo se verifica |
|---|---|---|
| 1 | Al terminar un contrato de **un** lugar, el cobro del trabajador queda acreditado en su saldo, con una fecha de liquidación igual al fin más los días de reclamo, o la liberación de Mercado Pago si es posterior. | Prueba de integración: se termina un contrato de un lugar y se mira su movimiento de saldo y la fecha. |
| 2 | Al terminar un contrato de **varios** lugares, pasa exactamente lo mismo que en el criterio 1, por el mismo camino. | La misma prueba con varios lugares; los dos movimientos tienen la misma forma. |
| 3 | Un retiro que incluye plata cuya fecha de liquidación no llegó se rechaza **para cualquier rol, incluido el dueño**, y no existe ningún parámetro que lo fuerce. | Prueba de integración con cada rol y con los parámetros viejos (`forzar`, `forzarSinPago`, `justificacion`): siempre se rechaza y el saldo no cambia. |
| 4 | Un retiro de plata cuyo contrato tiene un reclamo abierto se rechaza hasta que el reclamo se resuelve. | Prueba de integración. |
| 5 | No queda ninguna ruta ni botón que le pague a un usuario fuera de un retiro. | Búsqueda en el servidor: `mark-paid`, `confirm-for-payout` y los reembolsos con destino «banco» no existen o responden que el camino ya no se usa; sigue en verde una prueba que recorre las rutas del panel. |
| 6 | Toda devolución a un cliente, incluida la de un pago de Mercado Pago, queda en su saldo con la fecha en que puede retirarla, y **no** se llama a la devolución de Mercado Pago. | Pruebas de integración de una cancelación, un reclamo a favor del cliente y un reembolso de un pago por transferencia y otro de Mercado Pago; la devolución de la pasarela, simulada, no se llama. |
| 7 | El panel mueve el contrato **solo** al autorizar el pago (verificar el comprobante o aprobar el pago); con Mercado Pago, ni eso: es automático. Después, solo lo cambian el reloj y las partes (inicio, confirmación, confirmación automática, reclamo, cancelación). | Prueba: un pago de Mercado Pago confirmado deja el contrato listo sin intervención; después de verificar una transferencia, el contrato sigue sin empezar hasta su fecha; corriendo el reloj, empieza y termina solo. |
| 12 | El plazo para reclamar y la fecha de liquidación se cuentan desde la **fecha de fin del trabajo** que se cargó en el formulario (`endDate`), la misma para los dos. Con el contrato terminado, esa fecha ya no cambia. | Prueba: después de terminar, ninguna escritura del sistema mueve ni el reclamo ni la liquidación; los dos plazos coinciden con la fecha de fin más 7 días. |
| 14 | Ninguna ruta del servidor permite cambiar el contenido de un contrato terminado. | Prueba que intenta cada ruta de edición sobre un contrato terminado: todas se rechazan. |
| 15 | La app del celular muestra el saldo «a liquidar» con fecha, el disponible, y pide el retiro con comisión y neto; no ofrece «pedir el cobro» ni reembolso al banco. | Pruebas de la app y revisión en un emulador o en Expo. |
| 13 | Un retiro muestra, antes de confirmarlo, el monto, la comisión de la transferencia y lo que llega neto. De Mercado Pago a Mercado Pago, la comisión es 0. A Binance, la de la red elegida. | Prueba de integración y revisión en el navegador. |
| 8 | Los contratos que hoy esperan en «Pagos a trabajadores» los marca como pagados el dueño **antes** de que se corten las salidas viejas; después del corte no queda ninguno esperando. | Listado antes del corte y conteo en cero después, en staging y en producción. |
| 9 | La línea de tiempo del pago, el detalle del pago, cada aviso de cobro y de devolución y el mensaje de cierre del contrato dicen la fecha desde la que se puede retirar (y que un reclamo la frena). | Pruebas que leen el texto de cada aviso y la respuesta del detalle; revisión en el navegador. |
| 10 | «Gestión de pagos» muestra solo pagos que entran a la plataforma; «Retiros» muestra todo lo que sale. | Prueba en el navegador de las dos pantallas. |
| 11 | La suma de los saldos de los usuarios más lo pagado en retiros coincide con lo acreditado en el libro, antes y después del cambio. | Auditoría de saldos del panel (sin descuadres) antes y después, en staging. |

## Restricciones

- **Producción tiene usuarios reales.** No se cambia ningún dato de producción sin el OK explícito del dueño, y antes se hace una copia de seguridad.
- **Ningún movimiento de plata se duplica ni se pierde.** Todo cambio de saldo queda en el libro, con su origen (contrato, pago, reclamo), y se puede repetir sin efecto (idempotente).
- **Lo que está en curso pasa al flujo nuevo** (C7: los reembolsos en curso son ficticios). Un reclamo abierto sigue congelando la plata hasta que se resuelve.
- **Los términos cambian** (C8): no se activa el flujo nuevo en producción sin la versión nueva publicada y aceptada.
- **Las fechas de liquidación usan la regla que ya existe** (fin + días de reclamo, o la liberación de Mercado Pago, la que sea posterior), para que todas las pantallas digan lo mismo.
- **Toda migración trae su vuelta atrás** (constitución, artículo VI).
- **La versión del celular ya publicada no se rompe** mientras se publica la nueva: el servidor responde a sus pedidos viejos con un mensaje claro, no con un error mudo.

## Preguntas abiertas

1. **Costo del retiro.** ¿Quién paga el costo de transferir un retiro? Hoy, cuando un cliente quiere su devolución de Mercado Pago en el banco, paga el costo de la pasarela, porque DOAPP tampoco lo recupera (nota en `server/services/quotePayment.ts`, «trabajadorNoDisponible», opción `saldo`). Con todo pasando por el retiro: ¿el retiro es gratis, tiene un costo fijo o depende de dónde vino la plata?
2. **Devoluciones de Mercado Pago, ¿desde cuándo se pueden retirar?** La plata de un pago de Mercado Pago puede no estar liberada todavía en la cuenta de la plataforma. ¿La devolución se acredita como **pendiente** hasta la liberación (como hoy con `acreditarSaldoPendiente`), o queda disponible en el momento?
3. **¿El cobro aparece en el saldo desde que termina el trabajo,** marcado «a liquidar» y sin poder retirarse, **o recién en la fecha de liquidación?** Lo primero le muestra al trabajador lo que va a cobrar; lo segundo evita confundir el saldo con lo retirable.
4. **Un reclamo resuelto a favor del cliente después de acreditar el cobro:** ¿se descuenta del saldo «a liquidar» del trabajador (no retirable todavía), y si ya no alcanza, qué pasa?
5. **Retiro mínimo y frecuencia:** ¿hay un monto mínimo para retirar o un límite de retiros por semana? Si no se decide, se mantiene lo que hay hoy.
6. **¿Quién aprueba un retiro?** ¿Lo sigue aprobando y transfiriendo una persona del equipo, con el tope diario que ya existe, o algunos se aprueban solos?
7. **Las devoluciones por transferencia que hoy están «al banco» y sin comprobante:** ¿se terminan por el camino actual (lo que propone esta especificación) o se pasan también al saldo?

## Hallazgos fuera del alcance (artículo VIII)

- 2026-12-26 · **El moderador resuelve reclamos pero la base no le muestra el pago** (`server/db/rls.cjs`: `payments` es del equipo «soporte»: owner, super_admin, admin y support). Con el moderador, `resolverDisputa` no encuentra el pago y una devolución responde «no queda nada por devolver en este pago»: la disputa sigue abierta y no se mueve plata, pero el motivo engaña. Ya pasaba antes de 009. Decidir si el moderador devuelve plata (y entonces ver el pago) o si las devoluciones quedan para los roles que lo ven (y entonces la ruta tiene que decirlo).
- 2026-12-26 · ~~El permiso «Confirm a refund was made outside the app» (`dispute:confirm_manual_refund`) sigue en Roles y ya no habilita nada desde T15. Sacarlo toca la lista de permisos y las pruebas de delegación que lo usan de ejemplo (`seguridadNoviembre24`, `topeDiarioDelEquipo`): bloque G.~~ Hecho en T25b (2026-12-28).
- 2026-12-26 · `server/routes/admin/disputes.ts` importa `Op` de sequelize sin usarlo (ya estaba antes de T15).
- 2026-12-27 · ~~`shared/errores/catalogoDeProblemas.ts` conserva textos de la devolución por Mercado Pago («No pudimos devolver el dinero a tu medio de pago…», «Te devolvimos el dinero a tu medio de pago…»). Desde el bloque E ningún camino los emite; quedan para la limpieza del bloque G.~~ Hecho en T25b (2026-12-28).
- 2026-12-26 · ~~Dos textos del panel siguen hablando de «pagarle» al trabajador: la estadística «Terminados: falta pagar al trabajador» (`shared/admin/estadisticasDeTrabajos.ts`) y el resumen de la publicación (`faltaPagarleAlTrabajador`, `shared/admin/resumenDePublicacion.ts`). Desde T11 lo que cuentan es «cobro que no entró al saldo»: el texto va con el bloque G.~~ Hecho en T25b (2026-12-28).
- 2026-12-25 · Navegador B1 (`B-pagar-por-transferencia.spec.ts:61`) espera el monto sin formato («16172.14») en la fila del pago, y la pantalla muestra «$16.172,14». Falla igual con el código de antes de T10: no es de 009.
- 2026-12-28 · El correo de la selección automática al trabajador y al cliente (`server/jobs/autoSelectWorker.ts`) pega el título del trabajo (`job.title`) y el nombre en el HTML sin escapar, lo mismo que la auditoría del 2026-11-24 corrigió en `email.ts` con `escaparTextoDeLosCorreos`. Arma el HTML a mano y llama a `sendEmail`, que no escapa. Va con la seguridad, fuera de 009.
- 2026-12-25 · ~~El aviso «Pago en Escrow» al trabajador usa `plazosDeLaGarantia.proximo`, que habla del trabajador en tercera persona («se acredita en el saldo del trabajador»). Para quien trabaja debería decir «tu saldo»: va con el bloque G (fechas y avisos).~~ Hecho en T24b (2026-12-28).
- 2026-12-25 · Quedan del camino viejo, para T11: la ruta `GET /api/admin/pending-payments/explicar/:texto` (ya sin pantalla que la use), `explicarPagoAlTrabajador`, y la cuenta `workerPayoutsPending` de `hubs.ts` (su tarjeta del hub ya no se muestra).
- 2026-12-25 · `tests/wafBloqueosDiagnosticables.test.ts` («un bloqueo responde con código y referencia») falló una vez en la suite de unitarias y pasó en las tres corridas siguientes: es una prueba intermitente. No es de 009; queda para revisarla aparte.
- 2026-12-24 · Las rutas del panel que escriben contratos (`admin/contracts.ts`, `admin/payments.ts`, `admin/pendingPayments.ts`): las dos de `admin/contracts.ts` que podían cambiar un contrato terminado quedaron con el guardián de T4; las de pagos se van en el bloque C.
