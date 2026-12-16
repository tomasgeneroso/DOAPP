# Cosas para rever antes de salir a la versión real

Temas que el dueño quiere volver a pensar antes del lanzamiento. No son decisiones tomadas ni tareas: cuando uno se decide, pasa a su
especificación (`/specify`) y se marca acá con el número.

| # | Tema | Anotado | Estado |
|---|---|---|---|
| R1 | Modalidad «a cotizar» vs. precio base con cotizaciones | 2026-12-12 | Decidido (2026-12-16) → spec 008 |

---

## R1. ¿«A cotizar» sin precio, o un precio base que acepta cotizaciones?

**Lo que dijo el dueño (2026-12-12)**: ver si es bueno tener la opción «trabajo a cotizar», donde a partir de la cotización aceptada se le pone
un precio al trabajo, o si en cambio es más conveniente para la empresa que se publique un contrato por un monto X y se acepten o no cotizaciones,
siendo que si la cotización tiene un monto mayor, lógicamente se paga la diferencia.

**Cómo funciona hoy**: la publicación a cotizar sale con precio 0 y sin pago (`pricingMode 'quote'`). Al aceptar una cotización, el trabajo pasa a
precio fijo con ese importe y se cobra (`server/services/quotePayment.ts`). Es para un solo trabajador (D-QA-04, C1-B). El modo «pago al terminar»
obliga a cotizar.

**La alternativa**: se publica con un monto X (pagado al publicar, como un trabajo de precio fijo) y con contraofertas abiertas. Si se acepta una
cotización mayor, se paga la diferencia; ya existe un circuito parecido para el aumento de precio (`server/services/aumentoDePrecio.ts`,
`cambioDePresupuesto.ts`).

**Decisión del dueño (2026-12-16)**: «utilizar precio base con cotizaciones, es decir puede recibir otra cotización o contraoferta con tan solo
un cambio de monto. Si la cotización es menor, entonces el monto queda saldo a favor, siempre siguiendo la regla de que se liquida en los tiempos
acordados por los T&C.»

Es decir: se publica con un monto X (pagado al publicar); quien trabaja puede mandar una cotización o contraoferta que solo cambia el monto. Si se
acepta una mayor, se paga la diferencia; si se acepta una **menor**, la diferencia queda como **saldo a favor** de quien publicó y se libera en los
plazos de los T&C. Como toca plata, se implementa con su propia especificación (`/specify`), no directo. Quedan para el `clarify.md` de esa spec
las preguntas de abajo que esta decisión no responde: la comisión (sobre X o sobre el importe final), qué pasa con «pago al terminar», y si la
modalidad «a cotizar» sin precio se mantiene o se reemplaza.

**Respuestas del dueño a las preguntas de abajo (2026-12-16)**:
- **Comisión**: sobre el precio final. Si el precio sube, se cobra otra comisión sobre la diferencia. Si baja, la comisión ya cobrada **no se
  devuelve** y el sobrante del precio queda como saldo a favor.
- **«Pago al terminar»**: se saca.
- **Modalidades**: «a cotizar» deja de existir. Toda publicación tiene precio base y una opción «acepta cotizaciones: sí / no»; si dice sí,
  puede recibir cotizaciones.
- **Comprobantes** (relacionado): con tarjeta, subir comprobante es **opcional para el cliente y obligatorio para el administrador que aprueba la
  publicación**; con transferencia es obligatorio para el cliente y para el administrador.

Con esto R1 queda decidido y pasa a su especificación (spec 008).

**Preguntas para decidir** (no responder acá: van a un `clarify.md` cuando se abra la spec):
- ¿Qué conviene a la empresa: cobrar al publicar (hay plata en garantía desde el día uno, menos publicaciones abandonadas) o publicar gratis y
  cobrar al aceptar (más publicaciones, más fácil empezar)?
- Si la cotización aceptada es **menor** que X: ¿se devuelve la diferencia al saldo, al medio de pago, o no se permite cotizar por debajo?
- ¿La comisión se calcula sobre X, sobre el importe final, o sobre cada pago por separado? (regla fiscal: no se cambia sin aprobación)
- ¿Qué pasa con «pago al terminar», que hoy obliga a cotizar?
- ¿Se mantienen las dos modalidades o se reemplaza una? Las publicaciones y contratos que ya existen no se recalculan.
