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

**Respuesta**: _(pendiente)_

---

## C3. La fecha de fin de cada tarea, ¿es obligatoria?

| # | Opción | Implica |
|---|---|---|
| A | Obligatoria para cada tarea. | Más control y evidencia, pero cuesta más cargar la publicación. |
| B | Obligatoria por parte y opcional por tarea. Sin fecha propia, la tarea vence con su parte. | Siempre hay un fin pactado contra el cual comparar, sin pedir fechas de más. |

**Recomendación**: B.

**Respuesta**: _(pendiente)_

---

## C4. ¿Quién carga y cambia la fecha de fin de una tarea?

| # | Opción | Implica |
|---|---|---|
| A | La carga el cliente al publicar. Cambiarla con el trabajador ya elegido requiere que el trabajador la acepte, y queda en el historial. | Es la misma regla que hoy para los cambios con alguien elegido: no hay cambios sin aceptación. |
| B | La propone el trabajador en su cotización y el cliente la acepta con ella. | Las fechas forman parte de lo que se cotiza. |

**Recomendación**: A y B juntas: el cliente propone fechas, la cotización puede traer otras, y lo aceptado es lo que vale. Cualquier cambio posterior necesita aceptación.

**Respuesta**: _(pendiente)_

---

## C5. Si una tarea pasa su fecha de fin sin marcarse hecha

| # | Opción | Implica |
|---|---|---|
| A | Solo se muestra como «vencida» y se avisa a las dos partes. | No hay ninguna consecuencia automática de dinero. |
| B | Además, habilita abrir un reclamo de esa parte. | Encaja con «evidencias en caso de disputa». |

**Recomendación**: B, porque no mueve plata sola: solo abre la puerta al reclamo, con la evidencia por tarea.

**Respuesta**: _(pendiente)_

---

## Decisiones tomadas

| # | Decisión | Fecha |
|---|---|---|
| D-QA-04 | Un equipo a cotizar no es una bolsa que se reparte: cada parte (trabajo) tiene su propia cotización, trabajador y fechas; cada tarea tiene fecha de fin. | 2026-12-12 |
| C1 = B | Publicaciones separadas unidas en un proyecto; a cotizar es para un solo trabajador (aplicado al crear). | 2026-12-12 |
