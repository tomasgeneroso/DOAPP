# Cierre de 009 — Salidas por saldo y retiro

Fecha: 2026-12-29. Rama `claude/lucid-knuth-sl3zk8`, mezclada en `staging` en ``62835a8` (el código verificado; este documento entra después, sin código)`.

**Estado: cerrada.** El dueño confirmó el cierre el 2026-12-29. Lo que queda en «Lo que no se pudo verificar» y en la sección 7 de `specs/LISTA-DE-SALIDA.md` se hace antes de la salida a producción.

## Verificación de cierre (salidas reales)

| Qué | Antes de 009 | Después (2026-12-29) | Comando |
|---|---|---|---|
| Integración completa | 2635/2635 (al empezar el bloque F) | 2659/2660 en la corrida del cierre (la que falló: `contratosEstados`, «empezar antes», corrida a las 21:42 de Argentina; ver T29a). Con T29a el archivo da 31/31 y el CI de staging corre la suite entera de nuevo | `tandas.sh` (todas las suites, `--runInBand`, en tandas) |
| Unitarias | 2834 | 2881 pasan, 1 omitida | `NODE_OPTIONS=--experimental-vm-modules npx jest --selectProjects esm` |
| Modelos | 203/203 | 203/203 | `jest --selectProjects models --runInBand` contra `doapp_test` |
| Pruebas de la app del celular | 518 (antes de T28) | 526/526 | `cd mobile && npx jest` |
| Tipos (web, servidor, app) | sin errores | sin errores en los tres | `tsc --noEmit -p tsconfig.json`, `-p tsconfig.server.json`, `cd mobile && tsc --noEmit` |
| Lint | 0 errores, 20 avisos | 0 errores, 20 avisos | `npx eslint server shared tests` |
| Auditor | 0 altos, 1 medio (`SEC-02`: `dniPhotoFront`, `dniPhotoBack` y `selfieUrl` del modelo `User` en claro), corrido sobre el código anterior a 009 (`db68861^`) | 0 altos, 1 medio: el mismo `SEC-02`, que ya estaba (no lo trae 009) | `node specs/tools/audit-model-security.mjs --ci` (el CI frena solo con un hallazgo alto) |
| Navegador completo (escritorio y celular) | 159/162 antes de T27b (2 pruebas viejas y 1 de configuración) | **162/162** (31,6 min; 2026-12-29, sobre `62835a8`) | `e2e-casos.sh` con todos los casos |
| CI y despliegue de staging | verde en T27c | verde: las 4 partes de la integración, las migraciones desde cero, el despliegue y la prueba de humo (corrida 52420797861, con T29a). La corrida anterior (52417837209, con T28) se frenó en la parte 3 por la prueba de T29a y no desplegó | GitHub Actions sobre `origin/staging` |
| Búsqueda: nada le paga a un usuario fuera de un retiro (criterio 5) | `mark-paid`, `confirm-for-payout`, `back-to-escrow`, `request-payout` y `refundPayment` en uso | las 9 rutas del panel responden 410 `CAMINO_REEMPLAZADO`; `request-payout` ya no existe (404); `refundPayment(` solo se define en `server/services/mercadopago.ts:360` y no se llama | `grep` y `tests/caminosViejos009.test.ts` (lee el código sin comentarios) |
| Auditoría de saldos en staging (criterio 11) | **no corrida desde esta sesión** | **no corrida desde esta sesión** | Ver «Lo que no se pudo verificar» |

`pending_payout` se sigue escribiendo, a propósito (T11): es la marca de «cobro sin acreditar» de un contrato recién terminado. La cierra `acreditarElCobroAlTerminar` en el mismo pedido, y el reintento de `server/services/cobroAlTerminar.ts` cierra las que queden. Ya no hay una persona que la «pague».

## Antes y después, por criterio de la especificación

| # | Criterio | Antes | Después | Prueba |
|---|---|---|---|---|
| 1 | Un lugar: el cobro queda en el saldo con la fecha de liquidación | el cobro de un lugar se pedía y lo pagaba el equipo a mano | entra al saldo con `disponibleDesde` (fin + días de reclamo, o la liberación de Mercado Pago si es después) | `cobroAlSaldo` (T6) |
| 2 | Varios lugares: el mismo camino | cada lugar iba a «Pagos a trabajadores» | el mismo asiento y la misma fecha que el de un lugar | `cobroAlSaldo` (tres lugares), `cerrarEsperasDeVariosLugares009` |
| 3 | Retiro antes de la fecha: rechazado para todos los roles, sin forzar | el dueño podía adelantar | rechazado con cada rol y con `forzar` | `cobroAlSaldo`, `retiroAprobadoPorSupport009`, `retiroDisponibleYTope` |
| 4 | Retiro con un reclamo abierto: rechazado | no se miraba | frena el saldo (R13/R14: solo estafa, mal trabajo o problema de contrato confirmado por el equipo) | `conductaLimpia009`, `retirosPorContrato` |
| 5 | Ninguna ruta paga fuera de un retiro | `mark-paid`, `confirm-for-payout`, `request-payout`, devolución al banco | 410 o inexistentes | `rutasViejas009`, `tests/caminosViejos009.test.ts` |
| 6 | Toda devolución va al saldo con su fecha; no se llama a Mercado Pago | `refundPayment` en cancelaciones, reclamos y panel | al saldo, con la fecha de P1; la pasarela simulada no se llama | `cancelacionesAlSaldo009`, `reclamosAlSaldo009`, `devolucionDelPanelAlSaldo009`, `reembolsoTransferenciaAlSaldo009` |
| 7 | El panel solo autoriza el pago; el resto lo mueve el reloj | el panel podía cambiar estados y pagar | verificar o aprobar; Mercado Pago es automático | `rutasViejas009`, `cobrosSinAcreditar009`, `gestion-de-pagos-009` (navegador) |
| 8 | Los que esperaban se marcan antes del corte; después, cero | — | en staging T8 y T8b dieron 0 (el dueño los había cerrado) | `listarPagosEnEspera009`, `cerrarEsperasDeVariosLugares009`; **en producción falta correrlo** (abajo) |
| 9 | Línea de tiempo, detalle y avisos dicen «se puede retirar desde» | «se transfiere a partir de …», «pedí el cobro» | cada aviso y pantalla dice la fecha y que un reclamo la frena | `avisosConFecha009`, `saldoALiquidar`, navegador `detalle-del-pago` |
| 10 | «Gestión de pagos» solo lo que entra; «Retiros» todo lo que sale | «Pagos a trabajadores» dentro de Gestión de pagos | historial en Retiros, sin «Confirmar para Pago» | navegador `gestion-de-pagos-009` (T10, T10b) |
| 11 | Saldos + retiros = libro, antes y después | — | la auditoría corre sin descuadres en cada suite de integración que mueve plata | `auditoriaSinCobro`, `equipoParcialSaldo`, `reclamosAlSaldo009` y otras; **staging: falta** (abajo) |
| 12 | Reclamo y liquidación desde `endDate`; terminado, la fecha no cambia | el reclamo contaba desde la confirmación | `endDate` + 7 días; el reloj y las rutas no la mueven | `plazoDeReclamoDesdeElFin`, `finPactadoAntesDeContratar`, `contratoTerminadoCerrado` |
| 13 | Retiro con monto, comisión y neto antes de confirmar | sin comisión a la vista | Mercado Pago 0, otra cuenta 1,2 %, Binance la de la red, con el neto | `retiroConComision009`, `retiroABinance009`, unitarias de `comisionDelRetiro`, navegador del retiro (T23) |
| 14 | Ninguna ruta edita un contrato terminado | 19 rutas de las partes y `change-status` | todas rechazan con `CONTRATO_TERMINADO` | `contratoTerminadoCerrado` 22/22 |
| 15 | La app del celular: «a liquidar», disponible, retiro con comisión y neto; sin «pedir el cobro» ni reembolso al banco | `requestPayout`, «Pedir el cobro», «Devolver al medio de pago», `{amount, cbu}` que el servidor ignoraba | T28a a T28d | pruebas de la app 526/526 (`retiroDelSaldo`, `api`); **no se vio en un aparato** |

Términos (R5): versión `2026-12-28` publicada en la web y la app (T26), y aceptación obligatoria al entrar, 428 `TERMINOS_NUEVOS` (T27, T28b): `terminosNuevos009`, navegador `aceptar-terminos-009` y `terminos-009`.

## Lo que no se pudo verificar desde esta sesión

- **Auditoría de saldos en staging (criterio 11).** Esta sesión ya no tiene las cuentas de prueba ni la clave del panel (vivían solo en variables de entorno de la sesión anterior). La corre el dueño desde el panel: Administración → Auditoría de saldos (`GET /api/admin/hubs/auditoria-saldos`). Tiene que dar cero diferencias.
- **T1 en staging**: `server/scripts/medirPlazos009.ts` no se corrió contra la base de staging.
- **La app del celular en un aparato** (criterio 15): el entorno no tiene Expo ni emulador. Están las pruebas y los tipos; falta abrirla.
- **Binance real**: las comisiones se consultan con la clave de la cuenta de DOAPP, que el dueño todavía no cargó. Sin clave, el retiro a Binance responde 503 y no inventa una comisión.

## Hallazgos fuera del alcance (artículo VIII)

- Las cuentas creadas con Facebook o Twitter reciben `termsVersion` por omisión sin ver los términos (T27).
- `/banned` probablemente tiene el mismo problema de la guía flotante encima del botón que tuvo `/aceptar-terminos` (T27).
- `shared/pagos/aFavorPendiente.ts:30` todavía describe `POST /api/balance/request-payout` en un comentario; la ruta ya no existe (T7).
