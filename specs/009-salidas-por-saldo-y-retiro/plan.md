# Plan 009 — Toda la plata que sale de la plataforma pasa por el saldo y un retiro

- **Estado**: confirmado por el dueño 2026-12-24
- **Depende de**: clarificaciones C1–C8 y P1–P3 respondidas (`clarify.md`). Hay dos supuestos que el dueño confirma al aprobar este plan (ver «Supuestos»).

## Lo que encontré al planificar

Estos datos cambian el plan respecto de lo que decía la especificación:

- **No existe una fecha de fin del contrato.** El modelo no tiene `completedAt` (solo un campo con ese nombre dentro de las entregas, `server/models/sql/Contract.model.ts:70`). Cada plazo usa otra cosa:
  - el reclamo usa `updatedAt` (`server/routes/disputes.ts:135`);
  - la liquidación usa `clientConfirmedAt`, después `updatedAt` (`server/services/liberacionDeSaldo.ts:102`);
  - el borrado del chat del equipo usa su propio cierre (`server/services/chatDelEquipo.ts:18`).
- **Los retiros solo los aprueban admin, super_admin y owner** (`server/routes/admin/withdrawals.ts:194`, `:287`, `:348`, `:591`). Support no puede (C6 pide que pueda).
- **Hay un mínimo de retiro de $1.000** (`shared/pricing/minimums.ts:129`, usado en `server/routes/balance.ts`). C5 dice que lo único que manda son los plazos de liquidación.
- **Los términos no tienen versión.** El usuario guarda solo `termsAccepted` (sí o no) y `termsAcceptedAt` (`server/models/sql/User.model.ts:471`–`474`). Sin una versión no hay forma de saber quién aceptó los términos nuevos (C8).
- **Los destinos de retiro son hoy una cuenta por CBU o CVU (con alias) y Lemon** (`shared/pagos/destinoDeRetiro.ts:8`). **No existe el retiro a Binance**: se agrega (R4). «Mercado Pago a Mercado Pago» se reconoce porque la cuenta de destino es de Mercado Pago (`MERCADO_PAGO`, `shared/constants/bancos.ts:19`).
- **El trabajador de un solo lugar hoy «pide el cobro»** (`POST /api/balance/request-payout`, `server/routes/balance.ts:140`), y eso solo deja una marca para que el equipo le transfiera. Con 009 ese pedido pasa a ser un retiro común.

## Enfoque

**Se usa el camino que ya funciona para los trabajos de varios lugares y se lo hace el único.** Ese camino existe y está probado:

- al terminar, el cobro se acredita en el saldo con su fecha (`anotarElCobroDelContrato` con `alSaldo: true`);
- el retiro solo deja sacar lo que pasó su fecha y no tiene reclamo (`saldoRetirable`, `shared/pagos/retiroPorContrato.ts`);
- las devoluciones a favor ya existen como «a favor pendiente» con fecha (`acreditarSaldoPendiente` y `liquidarSaldoPendiente`).

El trabajo es mandar por ahí todo lo demás y **cortar los otros cuatro caminos** en el servidor, no solo esconder sus botones.

En concreto:

1. **Una sola fecha de fin por contrato:** la **fecha de fin del trabajo** que se cargó en el formulario (`endDate`). No se crea ninguna columna nueva. El plazo para reclamar, la liquidación, la confirmación automática y el borrado del chat se cuentan todos desde ella. Con el contrato terminado ya no se puede cambiar (R3). Hoy el contrato tiene además otros dos campos de fin, `actualEndDate` y `proposedEndTime` (`server/models/sql/Contract.model.ts:265` y `:510`); el bloque A mide en staging si alguna vez difieren de `endDate` y, si no aportan nada, deja de usarlos para los plazos.
2. **Todo cobro de un trabajador va al saldo**, de uno o de varios lugares. Se acredita al terminar, marcado «a liquidar» con su fecha (C3). Pasa a disponible solo en esa fecha, y un reclamo abierto lo congela hasta que se resuelve. El pago del contrato queda «terminado» del lado de la plataforma: su plata ya está asignada al saldo del trabajador.
3. **Toda devolución a un cliente va al saldo** como «a favor pendiente».
   - **Su fecha es la que sea posterior** entre el fin pactado del trabajo más los días de reclamo y la liberación de Mercado Pago (C2 y P1).
   - **Se deja de llamar a la devolución de Mercado Pago** en los tres lugares donde se usa: cancelación, reclamo y devolución desde el panel.
   - **El reembolso de una transferencia ya no tiene destino «banco»**: solo saldo.
4. **El retiro es la única salida**:
   - **comisión:** la calcula el servidor al pedirlo: 0 % si la cuenta de destino es de Mercado Pago; a Binance, la comisión de la red elegida, que el servidor consulta **a Binance en el momento** (dato oficial y al día, R4). Si Binance no responde, el retiro a Binance no se ofrece en ese momento (no se adivina una comisión); y 1,2 % fijo a cualquier otra cuenta bancaria (C1 y P2). La pantalla muestra el monto, la comisión y lo que llega neto antes de confirmar;
   - **sin mínimo** (C5);
   - **quién lo aprueba:** admin, owner, super_admin y support, nunca el propio interesado, con la marca de quién y cuándo (C6). El tope diario del equipo se mantiene;
   - **sin atajos:** no existe ningún parámetro que adelante la fecha.
5. **Se cortan las salidas viejas en el servidor**:
   - «Confirmar para pago», «Volver a garantía», «Pagos a trabajadores», «Marcar como pagado» y «Adelantar igual» (con `forzar` y `forzarSinPago`);
   - el destino «banco» del reembolso;
   - el «pedir el cobro» del trabajador.

   Sus rutas responden **410** con un mensaje que explica el camino nuevo, así la app del celular publicada no recibe un error mudo. En el panel desaparecen sus pantallas y botones. «Gestión de pagos» queda solo con la plata que entra, y «Retiros» con la que sale.
6. **Fechas en todos lados**:
   - `plazosDeLaGarantia` (T18v) suma «se puede retirar desde» y lo usan la línea de tiempo, el detalle del pago, el saldo y los avisos;
   - avisos nuevos con fecha: al contratar, al empezar, al terminar («se liquida el X»), al quedar disponible («ya podés retirar») y al congelarse por un reclamo.
7. **Términos con versión**:
   - se redacta la versión nueva de 7.6, 7.9, 7.10, 7.12, 9.1–9.3 y 10.7, que revisa el dueño (P3);
   - cada usuario guarda la versión que aceptó;
   - el que no aceptó la vigente la acepta **al entrar** (R5): hasta aceptarla no puede seguir usando la plataforma.
8. **Contrato terminado, cerrado** (R3): todas las rutas que editan un contrato rechazan uno terminado.
9. **App del celular** (R2): saldo «a liquidar» y disponible con fechas, retiro con comisión y neto (incluido Binance), aceptación de términos al entrar, y sin las pantallas viejas.
10. **Ninguna ruta vieja queda viva** (R6): una prueba en CI recorre la lista de rutas del servidor y falla si aparece una de las viejas que no responda 410; otra busca en el código toda llamada a la devolución de Mercado Pago y toda escritura de los estados de pago al trabajador, y falla si aparece una fuera del lugar permitido. Así no puede volver ninguna sin que CI se ponga en rojo.

### Alternativas descartadas

- **Dejar los dos caminos con un interruptor** (encender el flujo nuevo en staging y el viejo en producción hasta que estén los términos). Se descarta porque es exactamente el problema que resuelve esta especificación: dos caminos con reglas distintas. Producción todavía no se promueve (falta el cierre de 008), así que el flujo nuevo, los términos nuevos y el traspaso salen **juntos** en la misma salida a producción. El orden queda en `LISTA-DE-SALIDA.md`.
- **Esconder los botones viejos y dejar las rutas.** Se descarta: lo que pasó con 5be32644 fue justamente un botón que el servidor no frenaba (lección 10 de `/implement`). Las rutas se cortan en el servidor.
- **Crear una columna nueva con la fecha de fin real.** Era mi primera propuesta y se descarta: la fecha de fin ya existe en el formulario, y con el contrato cerrado al terminar no se mueve. Una segunda fecha volvería a crear dos plazos.
- **Acreditar el cobro recién en la fecha de liquidación**, en vez de mostrarlo «a liquidar» desde el fin. Se descarta por C3: el dueño quiere que el trabajador vea desde el fin cuándo cobra.

## Orden de trabajo

| Bloque | Qué | Depende de | Por qué en este lugar |
|---|---|---|---|
| **A** | Fecha de fin única (`endDate`) para todos los plazos, y el contrato terminado ya no se edita (R3). Primero **se mide en staging** cuántos contratos tienen hoy el reclamo y la liquidación separados (I1) y si `actualEndDate` o `proposedEndTime` difieren de `endDate`. | — | Todo lo demás calcula fechas desde acá. |
| **B** | El cobro de un lugar va al saldo como el de varios. El pago del contrato pasa a «terminado» al acreditarse. | A | Es el camino nuevo. Tiene que existir antes de cortar el viejo, para que ningún contrato que termine se quede sin camino. |
| **C** | Se cortan las salidas viejas en el servidor (410) y se sacan del panel. | B, D | Va después de D: así no queda ningún contrato esperando cuando desaparece el camino viejo. |
| **D** | **Antes del corte**, se listan los contratos que esperan en «Pagos a trabajadores» y el dueño los marca como pagados (R7), con el camino que todavía existe. | B | Al marcarlos pagados no pueden cobrarse dos veces: ni por el camino viejo ni por el nuevo. No hace falta un traspaso. |
| **E** | Devoluciones al saldo: cancelación, reclamo, devolución del panel y reembolso de transferencia; se deja de llamar a la devolución de Mercado Pago. | A | Usa la fecha de A para P1. Va después de D para no mezclar dos cambios de dinero en la misma verificación. |
| **F** | Retiro: comisión y neto, Binance con comisión por red, sin mínimo, support aprueba, sin atajos. | B, E | Recién acá toda la plata que sale está en el saldo, y el retiro es su única puerta. |
| **G** | Fechas y avisos en la línea de tiempo, el detalle, el saldo y las notificaciones. | A, B, E, F | Muestra lo que los bloques anteriores ya garantizan. |
| **H** | Términos con versión: texto nuevo y aceptación al entrar. | F | El texto describe las reglas ya implementadas (y verificadas). El dueño revisa el texto antes del commit. |
| **J** | App del celular adaptada a A–H. | A–H | Consume lo que el servidor ya garantiza; se publica junto con el servidor. |
| **I** | Verificación de cierre (abajo) y entrada en `LISTA-DE-SALIDA.md`: en producción, listar los contratos que esperan para que el dueño los marque antes de desplegar el corte. | todo | — |

Cada bloque es un commit por tarea, con su verificación antes y después. **Staging se mezcla al terminar C+D juntos**, no entre los dos, para que staging no quede con contratos sin camino.

## Riesgos

| Riesgo | Probabilidad | Impacto | Mitigación |
|---|---|---|---|
| Un contrato recibe su cobro dos veces | Baja | **Alto** | Los que esperan hoy los marca pagados el dueño antes del corte (D). Los futuros solo tienen el camino del saldo, y la función que acredita se niega a acreditar dos veces el mismo contrato. |
| Algún contrato tiene `actualEndDate` o `proposedEndTime` distinto de `endDate`, y al pasar a `endDate` un plazo se acorta | Baja | Medio | Se mide en A antes de cambiar. Si aparecen, se listan para el dueño antes de seguir. |
| Una ruta vieja queda viva por otro lado (otra ruta del panel, un job programado) | Media | Alto | Las dos pruebas del punto 10 del enfoque corren en CI en cada commit: una recorre todas las rutas registradas y la otra busca en el código las llamadas y escrituras prohibidas. Si vuelve alguna, CI queda en rojo y no se despliega. |
| La app del celular publicada usa «pedir el cobro» o el reembolso a banco y se rompe | Media | Medio | Responden 410 con mensaje legible. La pantalla nueva del celular va en su propia especificación. |
| La comisión del retiro se calcula distinto en la pantalla y en el servidor | Media | Medio | Una sola función en `shared/` para las dos. La pantalla muestra lo que devuelve el servidor al pedir el retiro. |
| Un contracargo de Mercado Pago llega después de acreditar la devolución en el saldo | Baja | Medio | La devolución queda «a favor pendiente» hasta la fecha de C2. El contracargo antes de esa fecha cancela lo pendiente (ya lo dicen los términos 7.12 y existe en el código). |
| El texto legal nuevo no acompaña lo implementado | Media | Alto (legal) | H va al final y describe lo verificado. El dueño revisa el texto. Producción no se activa sin la versión publicada. |
| El 1,2 % fijo no es la comisión real de una transferencia bancaria | Media | Bajo/medio | Es la decisión P2 del dueño: 1,2 % fijo por ahora, en una constante de `shared/`. Queda nombrada en el texto legal y en la pantalla como «comisión de transferencia»; si Mercado Pago informa otro costo, se cambia la constante. |

## Datos existentes

- **Contratos terminados (A):** no hay migración: `endDate` ya existe y está cargada desde el formulario.
- **Contratos terminados esperando el pago (D):** `paymentStatus` en `pending_payout`, su pago en `confirmed_for_payout`, o el asiento «pending» del cobro de un lugar. Se listan y **el dueño los marca como pagados** antes del corte (R7). No se escribe ningún asiento de saldo por ellos.
- **Pagos de contrato en `confirmed_for_payout` o `held_escrow` con el contrato terminado (D):** pasan a terminado, con la fecha de liberación de la garantía.
- **Pagos de contrato sin contrato** (como 5be32644): no se traspasan. Se listan para que el dueño decida con «Crear el contrato» (T18v) o con una devolución al saldo.
- **Reembolsos al banco en curso (E):** son ficticios (C7). Se terminan por el flujo nuevo: su monto pendiente va al saldo del cliente, y se listan en modo de prueba antes de escribir.
- **Usuarios (H):** se agrega la versión aceptada, que admite nulos. Todos los actuales quedan sin la versión nueva y la aceptan al entrar. El `down` borra la columna.
- **Mientras el despliegue está a medias:** cada bloque deja el sistema consistente. La excepción es el intervalo entre C y D, y por eso los dos se mezclan a staging juntos.

## Verificación

**Antes (línea de base), corrido y guardado:**
- La suite de integración completa y las unitarias, en verde.
- En staging:
  - cuántos contratos tienen hoy el plazo de reclamo y la liquidación separados (I1);
  - cuántos esperan en «Pagos a trabajadores»;
  - cuántos reembolsos al banco están en curso;
  - la auditoría de saldos, sin descuadres.
- Una prueba que demuestra cada camino viejo funcionando (mark-paid, adelantar, refund de Mercado Pago, reembolso al banco). Tiene que fallar después.

**Después, por criterio de la especificación:**

| Criterio | Cómo |
|---|---|
| 1, 2 | Integración: terminar un contrato de uno y de varios lugares, con un asiento de la misma forma y la misma fecha. |
| 3, 4 | Integración: un retiro antes de la fecha, o con un reclamo abierto, se rechaza con cada rol y con los parámetros viejos. |
| 5 | Integración: las rutas viejas responden 410. Búsqueda: no queda ninguna escritura de `pending_payout` ni ninguna llamada a `refundPayment` fuera de la función de la pasarela. |
| 6 | Integración: cancelación, reclamo y devolución del panel con la pasarela simulada, que no se llama; el saldo pendiente queda con la fecha de P1. |
| 7 | Integración: Mercado Pago deja el contrato listo sin intervención y una transferencia solo con la verificación; el reloj lo empieza y lo termina. |
| 8 | Listado de los que esperan antes del corte; conteo en cero después. |
| 9, 10 | Navegador: la línea de tiempo, el detalle, el saldo y las pantallas de Gestión de pagos y Retiros. Pruebas que leen el texto de cada aviso. |
| 11 | Auditoría de saldos sin descuadres antes y después, en staging. |
| 12 | Integración: después de terminar, el reclamo y la liquidación quedan en `endDate` + 7 días y ninguna escritura del sistema los mueve. |
| 13 | Integración y navegador: retiro a una cuenta de Mercado Pago (comisión 0), a otra cuenta (tasa configurada) y a Binance (comisión de la red), con el neto mostrado. |
| 14 | Integración: cada ruta de edición rechaza un contrato terminado. |
| 15 | Pruebas de la app y revisión en Expo. |

**Cierre:**
- la suite de integración completa;
- unitarias, tipos, lint y auditor;
- el navegador completo en escritorio y celular;
- el despliegue a staging en verde;
- la tabla de antes y después para el dueño.

## A resolver en las tareas (no cambian el enfoque)

1. **Binance:** qué consulta oficial de Binance da la comisión de retiro por red. Probablemente pide una clave de la cuenta de DOAPP en Binance, que se guarda como secreto y nunca en el código. Binance cobra la comisión en la moneda que se retira (por ejemplo USDT), así que se pasa a pesos con la cotización del momento, y esa cotización se muestra.
