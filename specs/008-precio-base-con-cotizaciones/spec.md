# Especificación 008 — Precio base con cotizaciones (sin «a cotizar» ni «pago al terminar»)

- **Estado**: clarificada (2026-12-16)
- **Fecha**: 2026-12-16
- **Confirmada por**: <pendiente>
- **Origen**: R1 de `specs/REVISAR-ANTES-DE-PRODUCCION.md`, decidida por el dueño el 2026-12-16.

## Problema

Hoy conviven tres maneras de ponerle precio a un trabajo y dos maneras de cotizar, y el dueño decidió quedarse con una sola de cada una.

**1. Modalidad «a cotizar».** Una publicación puede salir sin precio y sin pagar (`price = 0`, modo `quote`); el precio aparece recién al aceptar
una cotización y pagarla. Comprobado en el código: la regla está descripta en `shared/jobs/modalidadDePrecio.ts` y el modo se consulta en
**60 lugares de 20 archivos** del servidor, la web y lo compartido, más la app móvil (`create-job`, `my-jobs`, `job/edit`). **12 archivos de
prueba** dependen de ella. El dueño decidió que **deja de existir**: toda publicación tiene precio base y se paga antes de publicarse.

**2. «Pago al terminar»** (sin retención de fondos). Es un módulo que se enciende desde el panel, apagado por defecto
(`moduloPagoAlTerminarActivo`, «apagado ante cualquier duda»). Crea órdenes de pago propias, con su vencimiento automático cada hora, y obliga
a que el trabajo sea a cotizar. Aparece en **40 archivos** (servidor, web, móvil, compartido) y en **5 archivos de prueba**. El dueño decidió
**sacarlo**. No se pudo comprobar desde acá si en producción está encendido ni si hay órdenes de ese tipo: **hipótesis** a confirmar con una
consulta antes de planificar.

**3. Dos circuitos para cotizar.**
- La **postulación con precio** (una postulación con otro monto que el publicado es una contraoferta). La publicación ya tiene la opción «permitir
  contraofertas» (sí por defecto). En la web se ofrece al crear y al editar; en el **celular no estaba en ninguna de las dos** pantallas. Se fuerza a
  «sí» cuando el trabajo es a cotizar. *(Corregido el 2026-12-16 en T4: antes decía «solo se ofrece al editar»; salió de una búsqueda cortada. Ver
  plan, «Anotado».)*
- La **cotización formal**: un documento con ítems, impuestos y PDF, con 11 rutas propias (crear, editar, aceptar, contraofertar, aceptar
  contraoferta, pagar, rechazar, PDF…) y 3 pantallas.

El dueño definió que una cotización o contraoferta es **la misma oferta con otro monto**, y que la publicación dice si **acepta cotizaciones:
sí / no**.

**4. Lo que ya existe y coincide con lo decidido** (comprobado leyendo el código; falta confirmarlo con pruebas que lo fijen):
- Aceptar una cotización **mayor** que lo pagado exige pagar la diferencia, y la comisión se calcula **sobre la diferencia** (`settleQuote`).
- Aceptar una **menor** deja la diferencia como **saldo a favor pendiente**, que se libera cuando la pasarela libera el pago original.
- Cambiar el precio después de contratar: una **suba** se paga con su comisión, y en una **baja** «la comisión ya cobrada y los gastos de
  transferencia no vuelven» y lo que queda a favor se retira cuando el trabajo termina y la pasarela liberó el pago.
- Los dos casos usan **plazos distintos** para liberar el saldo: «cuando la pasarela libera el pago original» y «cuando el trabajo termina y la
  pasarela liberó el pago». Ver la pregunta P7.

**5. Comprobantes de pago de la publicación.**
- Con **transferencia**: quien publicó sube el comprobante (sin comprobante la publicación queda en «falta pagar») y el administrador lo aprueba;
  al aprobarlo, la publicación se publica. Eso coincide con lo decidido: obligatorio para el cliente y para el administrador. Falta una prueba que
  lo fije: **hipótesis**.
- Con **tarjeta**: hoy no hay comprobante. El cliente no puede subir uno (la subida solo se ofrece para transferencia y Binance) y el
  administrador aprueba la publicación sin ninguno. El dueño decidió que sea **opcional para el cliente y obligatorio para el administrador que
  aprueba**.
- Hay un módulo para **apagar la aprobación** de publicaciones pagadas: así se publican solas apenas se confirma el pago (prueba de navegador A15).
  Choca con «obligatorio para el administrador que aprueba» cuando nadie aprueba. Ver P5.

## Por qué importa

- Dos modalidades de precio y dos circuitos de cotización duplican pantallas, reglas de dinero y pruebas. Cada arreglo hay que hacerlo dos veces, y
  ya hubo hallazgos por esa diferencia: QA-006-01 («$0» y «falta pagar» en un trabajo a cotizar) y QA-006-04 (equipo a cotizar sin reparto).
- «A cotizar» permite publicar sin pagar: no hay plata en garantía desde el principio y es más fácil abandonar la publicación.
- «Pago al terminar» saca la protección del dinero, que es la promesa central de DoApp.
- Una publicación pagada con tarjeta se aprueba hoy sin ningún comprobante a la vista: si algo sale mal, no queda registro de qué miró el
  administrador.

## Alcance

**Entra:**
- Que toda publicación nueva tenga precio base y se pague antes de publicarse, en la web, en la app móvil y en la API.
- La opción «acepta cotizaciones: sí / no», al crear y al editar.
- Que una cotización o contraoferta sea la misma oferta con otro monto.
- Las reglas de dinero de aceptar una oferta mayor o menor, y de cambiar el precio después, fijadas con pruebas. La mayor parte ya existe.
- Quitar «pago al terminar» como opción.
- Las reglas de comprobante para tarjeta y transferencia.
- Qué pasa con las publicaciones a cotizar y las órdenes de pago al terminar que ya existen.
- Los textos visibles (formularios, ayuda, términos y condiciones, correos) que hablan de «a cotizar» o de «pago al terminar».
- Filtro de búsqueda de publicaciones «acepta contraofertas» (dueño, 2026-12-16; uno solo, ver clarify C1).
- Filtros del cliente sobre sus postulados (opiniones, profesión) y sobre contraofertas y cotizaciones (precio, opiniones, profesión) (dueño, 2026-12-16).
- En publicaciones de equipo: el pago total, cómo se reparte, y al ofertar, cuánto es la parte del trabajador (dueño, 2026-12-16).
- Publicación automática con pago de Mercado Pago verificado (dueño, 2026-12-16, C5).

**No entra:**
- **El agrupador de proyectos y la fecha por tarea (spec 007)**: tienen su propia spec. Esta solo resuelve el choque de que 007 C1 se apoyaba en «a
  cotizar = un solo trabajador» (P6).
- **Cambiar el porcentaje de comisión o cómo se calcula** (comisión mínima, IVA, costo de procesamiento): es una regla fiscal y no se cambia sin
  aprobación aparte. Acá solo se aplica a la diferencia, como hoy.
- **Recalcular contratos, pagos o saldos ya hechos**: lo hecho queda como está. Así se decidió en R1 y es la regla de siempre con datos históricos.
- **Devolver dinero a la tarjeta**: el sobrante va al saldo, como hoy. Retirarlo al banco sigue el circuito de retiros actual.
- **Binance y otros medios de pago**: el dueño definió las reglas de comprobante para tarjeta y transferencia. Binance sigue como hoy salvo que se
  decida otra cosa (P8).

## Resultado esperado

| # | Criterio | Cómo se verifica |
|---|---|---|
| 1 | Crear una publicación sin precio base, o con precio 0, se rechaza en la API. | Prueba de integración: crear con modo «a cotizar» o con precio 0 → 400, sin publicación creada. |
| 2 | Ningún formulario (web ni móvil) ofrece «a cotizar» ni «pago al terminar». | Prueba de navegador del formulario de publicar + búsqueda de esos textos en las pantallas de creación y edición, web y móvil: 0 apariciones. |
| 3 | Toda publicación nueva queda sin publicar hasta que se paga. | Prueba de integración: crear → no aparece en el muro hasta confirmar el pago. |
| 4 | Al crear y al editar se elige «acepta cotizaciones: sí / no». | Prueba de navegador: el campo está en las dos pantallas y lo elegido queda guardado. |
| 5 | Con «no», una oferta por otro monto se rechaza, sea solo el monto o una cotización formal; con «sí», se aceptan las dos. | Prueba de integración: postularse con otro monto y mandar una cotización formal → las dos rechazadas con «no»; las dos aceptadas con «sí». |
| 6 | Una cotización o contraoferta cambia solo el monto respecto de la publicación. | Prueba de integración según lo que se decida en P1. |
| 7 | Aceptar una oferta mayor que lo pagado no crea el contrato hasta pagar la diferencia más la comisión sobre la diferencia. | Prueba de integración: precio 10.000, oferta 12.000 → se pide pagar 2.000 + comisión de 2.000; sin pagar no hay contrato. |
| 8 | Aceptar una oferta menor deja la diferencia como saldo a favor pendiente, sin devolver la comisión ya cobrada, y la libera en el plazo que se decida en P7. | Prueba de integración: precio 10.000, oferta 8.000 → 2.000 pendientes en el libro del cliente, comisión cobrada sin cambio, disponibles en la fecha prevista y no antes. |
| 9 | Subir el precio después de contratar cobra comisión sobre el aumento; bajarlo no devuelve comisión y deja el sobrante a favor. | Prueba de integración de las dos direcciones del cambio de presupuesto. |
| 10 | No se puede crear una orden de «pago al terminar», y la opción no aparece en el panel de módulos. | Prueba de integración: pedir ese modo → la publicación sale con protección (o 400, según P3); el panel no lista el módulo. |
| 11 | Transferencia: sin comprobante del cliente la publicación no pasa a revisión, y el administrador no puede aprobarla sin aprobar el comprobante. | Prueba de integración de las dos puertas. |
| 12 | Tarjeta: el cliente puede subir un comprobante y no está obligado. | Prueba de navegador: el botón está en la ficha de un trabajo pagado con tarjeta; la publicación avanza sin usarlo. |
| 13 | Tarjeta: el administrador no puede aprobar la publicación sin un comprobante cargado, según lo que se decida en P5. | Prueba de integración: aprobar sin comprobante → rechazo con motivo; con comprobante → aprobada. |
| 14 | Las publicaciones a cotizar y las órdenes de pago al terminar que ya existen siguen el camino que se decida en P2 y P3, y ningún contrato ni pago hecho cambia de monto. | Prueba de integración con datos de antes del cambio + conteo antes y después en staging. |
| 15 | Los términos y condiciones, la ayuda y los correos no mencionan «a cotizar» ni «pago al terminar» como opciones vigentes. | Búsqueda de los textos en el contenido público: 0 apariciones fuera del historial de versiones. |
| 17 | El buscador filtra por «acepta contraofertas». | Prueba de integración del listado con el filtro + prueba de navegador. |
| 18 | El cliente filtra sus postulados por opiniones y profesión, y las ofertas por precio, opiniones y profesión. | Prueba de navegador en la ficha del trabajo con postulados de distinto puntaje, rubro y monto. |
| 19 | Una publicación de equipo muestra el pago total y el reparto; al ofertar, el trabajador ve su parte. | Prueba de navegador en la ficha y en el formulario de oferta de un equipo de 2. |
| 20 | Con Mercado Pago verificado, la publicación se publica sola, queda «sin revisar» para el administrador y ve el registro de la operación como comprobante; si nadie la revisa, sigue publicada. Con otro medio, no se publica sin aprobación. | Prueba de integración con el gemelo de Mercado Pago: pagar → en el muro sin intervención, marcada sin revisar, comprobante con número, monto y fecha; marcarla revisada la saca de la lista. Pagar por transferencia → no aparece hasta aprobarla. |
| 16 | Nada de lo que ya pasaba se rompe. | Suites completas: unitarias, integración, modelos y navegador. |

## Restricciones

- **Plata**: ningún sobrante se acredita sin comprobar que ese dinero entró. Es la regla actual del cambio de presupuesto y se mantiene.
- **Datos existentes**: publicaciones, contratos, pagos y saldos ya hechos no se reescriben ni se recalculan. El cambio de datos es reversible y
  se puede correr dos veces (constitución, art. VI).
- **La app móvil publicada**: una versión vieja puede seguir mandando el modo «a cotizar» o «pago al terminar». El servidor tiene que responder
  algo claro y nunca crear una publicación sin precio.
- **Paridad staging / producción**: lo mismo en los dos entornos.
- **Producción tiene menos de 15 usuarios reales**: los datos a migrar son pocos y se pueden revisar uno por uno.

## Preguntas abiertas

- **P1. La cotización formal** (documento con ítems, impuestos y PDF): ¿se elimina y queda solo «la misma oferta con otro monto», se mantiene
  como adjunto opcional de la oferta, o se mantiene para otro uso?
- **P2. Publicaciones a cotizar que ya existen** sin pagar: ¿se dejan seguir hasta que cierren, se le pide a quien publicó que ponga precio y pague,
  o se cancelan con aviso?
- **P3. «Pago al terminar»**: ¿se borra todo el circuito o solo se apaga y se esconde? Si quedaron órdenes o contratos de ese tipo, ¿se terminan
  como están? Un pedido con ese modo de una app vieja, ¿se publica con protección (como hoy con el módulo apagado) o se rechaza?
- **P4. «Acepta cotizaciones»**: ¿empieza en sí o en no al crear? Hoy «permitir contraofertas» empieza en sí.
- **P5. Comprobante obligatorio para el administrador con tarjeta**: ¿qué cuenta como comprobante? Un archivo que sube el administrador, el
  comprobante de Mercado Pago que se obtiene solo con el número de operación, u otra cosa. Y con la aprobación de publicaciones apagada, ¿la
  publicación espera el comprobante o se publica igual?
- **P6. Choque con 007**: sin «a cotizar», ¿una publicación de equipo puede aceptar cotizaciones? Hoy cada lugar de un equipo admite contraoferta
  por su parte.
- **P7. Cuándo se libera el saldo a favor**: hoy hay dos plazos, «cuando la pasarela libera el pago original» (oferta menor) y «cuando el trabajo
  termina y la pasarela liberó el pago» (baja de presupuesto). ¿Cuál dicen los términos y condiciones para los dos casos?
- **P8. Binance**: ¿sigue con las reglas de transferencia (comprobante obligatorio para el cliente y para el administrador)?
