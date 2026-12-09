# Backlog UX/UI y marketing

Prioridad: P1 alta · P2 media · P3 baja. "Autorización" significa que toca una condición comercial, el SEO o una regla de negocio y necesita la decisión del dueño antes de hacerse.

| ID | Prioridad | Qué | Por qué | Autorización |
|---|---|---|---|---|
| MKT-01 | P1 | Reemplazar el texto blanco sobre `sky-500` (2.77:1) en los botones de la app, empezando por "Registrarme" del encabezado: usar `marca-noche` sobre `marca-cielo`, o `sky-700` con blanco | WCAG 2.2 AA (1.4.3) | No (es visual) |
| MKT-02 | P1 | Atomicidad del webhook de Mercado Pago: el pago y el contrato se guardan en dos escrituras separadas | Puede quedar un pago acreditado con el contrato sin actualizar. El test `pagoDelContratoCadena` tuvo que esperar al contrato | Sí (flujo de pagos) |
| MKT-03 | P1 | No mostrar el modal que ofrece PRO después de registrarse mientras dure la beta (la cuenta ya tiene PRO) | Interrumpe la vuelta al formulario y ofrece algo que la persona ya tiene | No |
| MKT-04 | P2 | Corregir las preguntas frecuentes de Configuración: dicen "ambas partes confirman" y que siempre aprueba un administrador | No coinciden con el flujo actual (confirma el cliente, con autoconfirmación) | No |
| MKT-05 | P2 | Definir qué significa "1 mes de PRO" de la oferta de lanzamiento cuando se activa durante la beta (¿cuenta desde el fin de la beta?) | Hoy se aclara con una nota, pero la condición es ambigua | **Sí** (condición comercial) |
| MKT-06 | P2 | `index.html`: el `<h1>` oculto, el meta description, el og:title y el JSON-LD dicen "Pagos Seguros mediante Escrow" | Hay dos `<h1>`, y es un término y una promesa que el sitio ya no usa | **Sí** (SEO) |
| MKT-07 | P2 | Medir la profundidad de scroll de la portada (pasó de ~9.100 a ~14.400 px a 390 px de ancho) y decidir si "Comparación" y "Ejemplos" se colapsan en el móvil | Riesgo de que el visitante abandone antes de llegar al cierre | No |
| MKT-08 | P2 | Publicaciones en `pending_approval` sin postulantes: hoy se cancelan y se reembolsan al llegar el `endDate`, mientras que las `open` se pausan (decisión del dueño, punto 17) | Dos comportamientos para el mismo caso | **Sí** |
| MKT-09 | P2 | ¿Qué pasa si una publicación pausada sin postulantes nunca se reprograma? El dinero de la publicación queda guardado sin fecha | Hace falta una regla (¿recordatorio? ¿plazo y saldo a favor?) | **Sí** |
| MKT-10 | P3 | Experimento A/B del mensaje principal (variantes b, c y d con `?mensaje=`) | Ver CONVERSION_STRATEGY.md | No |
| MKT-11 | P3 | Página por categoría (`/profesionales?rubro=` ya filtra); sumar un título y una descripción por rubro para el SEO local | Captación orgánica | No |
| MKT-12 | P3 | Revisar el 409 `CONTRATO_YA_EXISTE` de `POST /quotes/:id/pay` | Se mantuvo para evitar el doble cobro; el dueño decide si queda | **Sí** |
| MKT-18 | P3 | Pregunta frecuente sobre "¿Cuánto tarda en aparecer mi publicación?", con el plazo de aprobación real | Hoy el plazo no está definido en `POLITICAS` | **Sí** (plazo) |
| MKT-20 | P3 | Análisis de la competencia con navegación en vivo (no se hizo en esta entrega) | Para posicionar con datos y no con supuestos | No |
