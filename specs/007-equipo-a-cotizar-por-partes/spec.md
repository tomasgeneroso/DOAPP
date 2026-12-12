# Especificación 007 — Equipo a cotizar por partes, con fecha de fin por tarea

- **Estado**: en clarificación (C1 respondida: B; faltan C2–C5)
- **Fecha**: 2026-12-12
- **Confirmada por**: _(pendiente)_
- **Origen**: decisión D-QA-04 del informe QA 006 (dueño, 2026-12-12)
- **Por qué hay spec**: cambia el modelo de datos (tareas y contratos) y el dinero (qué se cobra y se paga por cada parte). Constitución: el dueño confirma antes de implementar.

## Lo que dijo el dueño

> trabajoA realizado por trabajadorA tiene su cotización, luego trabajoB lo mismo. Esto sirve para, por ejemplo: tengo que hacer el baño completo, necesito un plomero y un albañil, cada uno con su propio trabajo y presupuesto. En este caso, el final del trabajo sería en varias partes: el trabajo del plomero tendría un inicio y final diferente o igual al del albañil. Poder añadir una fecha de fin a cada tarea; de esta manera se tendría más control y evidencias en caso de disputa.

## Problema

Hoy un equipo a cotizar es **una sola bolsa**:
- Al aceptar y pagar la primera cotización, `server/services/quotePayment.ts` pasa el trabajo a precio fijo, con el precio de esa cotización.
- Los lugares que siguen quedan en `price / maxWorkers`, una regla que nadie definió (QA-006-04).
- Las tareas (`JobTask`) tienen un solo día (`dueDate`), que sirve de guía, y no tienen ni inicio ni fin.
- Las fechas del contrato son las del trabajo: no hay forma de que el plomero termine antes que el albañil.

## Por qué importa

- Un baño completo, una reforma o una mudanza necesitan oficios distintos, cada uno con su precio y sus días.
- Si se mete todo en una bolsa con reparto en partes iguales, se le paga mal a alguien o se pide una cuenta que el cliente no puede hacer.
- Sin fin por tarea, en una disputa no hay contra qué comparar si algo se entregó a tiempo.

## Alcance

**Entra:**
- Cada parte (un lugar del equipo, con sus tareas) tiene su cotización, su trabajador, su contrato, su inicio y su fin.
- Cada tarea tiene una fecha de fin. El inicio es opcional y, si no se carga, es el de su parte.
- Cada parte cierra por separado. El trabajo entero termina cuando terminan todas.
- En una disputa, la evidencia por tarea (fotos, fecha de fin pactada, fecha en que se marcó hecha) queda a la vista del admin.

**No entra (hasta que se confirme):**
- Cambiar las reglas fiscales de la cotización (M04).
- Recalcular contratos ya cerrados.
- Equipos de precio fijo: siguen como hoy, con la regla del 100 % del 2026-12-10.

## Resultado esperado

| # | Criterio | Cómo se verifica |
|---|---|---|
| 1 | Una publicación «baño completo» con dos partes (plomería y albañilería) recibe cotizaciones por parte, y cada una se acepta y se paga por separado. | Prueba de integración: dos cotizaciones, dos pagos, dos contratos con su monto. |
| 2 | Aceptar la cotización de una parte no cambia el precio ni el estado de la otra. | Prueba: la parte B sigue «a cotizar» después de pagar la A. |
| 3 | Cada tarea tiene una fecha de fin dentro de las fechas de su parte. | Validación del servidor (400) y prueba. |
| 4 | Cada contrato tiene el inicio y el fin de su parte. Terminar la A no cierra la B. | Prueba de integración. |
| 5 | En una disputa sobre una parte, el admin ve las tareas con su fin pactado, cuándo se marcaron hechas y su evidencia. | Prueba de la ruta del expediente. |
| 6 | Los trabajos y contratos de antes siguen como estaban. | Migración aditiva con `down`, y pruebas de los casos actuales en verde. |

## Restricciones

- Migraciones aditivas y con `down`. No se sobrescriben datos históricos.
- Una sola fuente para los estados (`shared/admin/resumenDePublicacion.ts`) y para el dinero (`shared/pricing/processingCost.ts`, `services/contratacion.ts`).
- Cada pago es único: no se puede cobrar dos veces una misma parte.

## Preguntas abiertas

Ver `clarify.md`.
