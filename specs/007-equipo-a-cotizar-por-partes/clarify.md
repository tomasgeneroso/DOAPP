# Clarificación 007 — Equipo a cotizar por partes

Cada pregunta tiene opciones y una recomendación con su motivo. Respondé con el número y la letra; si ninguna sirve, escribí la tuya.

---

## C1. ¿Una publicación con partes, o varias publicaciones agrupadas?

**Contexto**: «trabajoA… luego trabajoB» puede leerse de dos formas.

| # | Opción | Implica |
|---|---|---|
| A | **Una publicación con partes**: «Baño completo», con una parte «Plomería» y otra «Albañilería». Cada parte tiene sus tareas, su cotización, su trabajador y sus fechas. | Una ficha, un chat de equipo y una sola dirección. Cambio grande en tareas, contratos y pagos. |
| B | **Publicaciones separadas** (una para plomería y otra para albañilería), unidas en un «proyecto». | Casi todo ya existe: cada una es una publicación a cotizar de un lugar. Falta solo el agrupador y la vista conjunta. |

**Recomendación**: B, porque reutiliza lo que ya funciona (cotizar, pagar y contratar un lugar) y no inventa un reparto. Si el cliente quiere ver todo junto, el proyecto lo muestra.

**Respuesta**: **B** (dueño, 2026-12-12): «mejor C1-B. Entonces si es a cotizar o por cotización, es para un solo trabajador». Implementado lo que no depende de C2–C5: crear una publicación a cotizar con más de un lugar se rechaza (400 `A_COTIZAR_UN_TRABAJADOR`) y el formulario web y móvil lo fija en 1 (`shared/jobs/modalidadDePrecio.ts`, `tests/integration/aCotizarUnTrabajador.test.ts`). Las publicaciones a cotizar viejas con varios lugares no se reescriben. El agrupador de proyecto y la fecha de fin por tarea esperan C2–C5.

---

## C2. ¿Cuándo se paga cada parte?

| # | Opción | Implica |
|---|---|---|
| A | Al aceptar la cotización de esa parte, como hoy con una cotización. | Cada parte tiene su pago y su comisión. |
| B | Todas juntas, cuando están cotizadas todas las partes. | Ninguna parte arranca hasta tener todas. |

**Recomendación**: A, porque el plomero puede arrancar antes que el albañil.

**Respuesta**: **A** (dueño, 2026-12-16): «Se paga por partes separadas, serían contratos distintos por trabajos distintos. Si es trabajo en equipo entonces se paga publicación antes de publicar y se paga a los trabajadores una vez terminado el plazo determinado por la app y las plataformas de pago, el cual empieza luego de terminar el trabajo». Cada parte es un trabajo con su propio contrato y su propio pago; no hay un pago conjunto. El cobro al trabajador sigue la regla general (plazo de retención que arranca al terminar el trabajo).

---

## C3. La fecha de fin de cada tarea, ¿es obligatoria?

| # | Opción | Implica |
|---|---|---|
| A | Obligatoria para cada tarea. | Más control y evidencia, pero cuesta más cargar la publicación. |
| B | Obligatoria por parte y opcional por tarea. Sin fecha propia, la tarea vence con su parte. | Siempre hay un fin pactado contra el cual comparar, sin pedir fechas de más. |

**Recomendación**: B.

**Respuesta** (dueño, 2026-12-16): «No es obligatoria para cada tarea, solo sirve como guía, pero cada tarea debe estar realizada para el final del trabajo para ser considerado el trabajo terminado, sino puede ser utilizado como evidencia para disputa. Solo es obligatoria por trabajo (en las últimas 24 horas)». Es decir, **B**: la fecha de fin es obligatoria por trabajo (parte) y opcional por tarea, donde es solo una guía; el trabajo cuenta como terminado cuando todas sus tareas están hechas, y una tarea sin hacer al final es evidencia para un reclamo. **Por confirmar**: qué quiere decir «en las últimas 24 horas» (ver la pregunta abierta abajo).

---

## C4. ¿Quién carga y cambia la fecha de fin de una tarea?

| # | Opción | Implica |
|---|---|---|
| A | La carga el cliente al publicar. Cambiarla con el trabajador ya elegido requiere que el trabajador la acepte, y queda en el historial. | Es la misma regla que hoy para los cambios con alguien elegido: no hay cambios sin aceptación. |
| B | La propone el trabajador en su cotización y el cliente la acepta con ella. | Las fechas forman parte de lo que se cotiza. |

**Recomendación**: A y B juntas: el cliente propone fechas, la cotización puede traer otras, y lo aceptado es lo que vale. Cualquier cambio posterior necesita aceptación.

**Respuesta**: **la recomendación** (dueño, 2026-12-16): A y B juntas. El cliente propone fechas, la cotización puede traer otras y lo aceptado es lo que vale; cualquier cambio posterior necesita aceptación de la otra parte y queda en el historial.

---

## C5. Si una tarea pasa su fecha de fin sin marcarse hecha

| # | Opción | Implica |
|---|---|---|
| A | Solo se muestra como «vencida» y se avisa a las dos partes. | No hay ninguna consecuencia automática de dinero. |
| B | Además, habilita abrir un reclamo de esa parte. | Encaja con «evidencias en caso de disputa». |

**Recomendación**: B, porque no mueve plata sola: solo abre la puerta al reclamo, con la evidencia por tarea.

**Respuesta**: **la recomendación, B** (dueño, 2026-12-16): se muestra «vencida», se avisa a las dos partes y se habilita abrir un reclamo de esa parte. Nada de plata se mueve solo.

---

## Decisiones tomadas

| # | Decisión | Fecha |
|---|---|---|
| D-QA-04 | Un equipo a cotizar no es una bolsa que se reparte: cada parte (trabajo) tiene su propia cotización, trabajador y fechas; cada tarea tiene fecha de fin. | 2026-12-12 |
| C1 = B | Publicaciones separadas unidas en un proyecto; a cotizar es para un solo trabajador (aplicado al crear). | 2026-12-12 |
| C2 = A | Cada parte es un trabajo con su contrato y su pago; en equipo se paga la publicación antes de publicar y a cada trabajador al terminar el plazo de retención, que arranca al terminar el trabajo. | 2026-12-16 |
| C3 = B | Fecha de fin obligatoria por trabajo, guía opcional por tarea; terminado = todas las tareas hechas; tarea sin hacer = evidencia para reclamo. | 2026-12-16 |
| C4 = A+B | Fechas: propone el cliente, la cotización puede cambiarlas, vale lo aceptado; cambios después, con aceptación. | 2026-12-16 |
| C5 = B | Tarea vencida: aviso a las dos partes y se habilita el reclamo; nada de plata automático. | 2026-12-16 |

## Abierto (2026-12-16)

- **C3, «en las últimas 24 horas»**: ¿quiere decir que la fecha de fin del trabajo tiene que estar puesta como mínimo 24 horas antes de que termine,
  o que las tareas se pueden marcar hechas hasta 24 horas después del fin? Pendiente del dueño.
- **Choque con R1** (`specs/REVISAR-ANTES-DE-PRODUCCION.md`): el dueño decidió que **la modalidad «a cotizar» deja de existir**; toda publicación
  tiene precio base y la opción «acepta cotizaciones o no». C1 se apoyaba en «a cotizar = un solo trabajador» (`A_COTIZAR_UN_TRABAJADOR`). Con R1,
  esa regla se reformula: ¿una publicación de equipo puede aceptar cotizaciones? Se resuelve en la spec de R1 antes de planificar 007.
