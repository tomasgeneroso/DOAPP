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

## Preguntas que quedan

- **P1 — Fecha de una devolución de Mercado Pago que no viene de un trabajo terminado** (una cancelación antes de empezar o un rechazo de la publicación): con C2, ¿se usa la fecha que habría tenido el trabajo (su fin pactado más 7 días) o la liberación de Mercado Pago (10 días)? Recomendación: **la que sea posterior de las dos**, porque es la que protege del contracargo.
- **P2 — Comisión de la transferencia del retiro:** ¿cuánto es para una cuenta bancaria (CBU o CVU) y para Binance? C1 fija el 0 % para Mercado Pago a Mercado Pago. Hace falta el porcentaje o el monto fijo de los demás, o la regla que lo calcula.
- **P3 — Texto legal (C8):** ¿lo redacto yo y lo revisás, o lo redacta tu abogado? Y ¿cómo aceptan la versión nueva los usuarios actuales: al entrar, antes de su próximo retiro o antes de su próximo pago?
