# Regresión 006 sobre `1c3c5fa` (2026-12-15)

- **Código probado**: `1c3c5fadf2f6ccd23d23e4596d9a719175f20890`, el mismo que corre staging (confirmado en `/api/deploy/info`).
- **Dónde**:
  - **Staging, sin sesión**, con Chromium (Playwright): páginas públicas y la API sin credenciales.
  - **Entorno de pruebas reales** (`tests/e2e-real`): build de producción, servidor en modo producción, base propia y gemelos de Mercado Pago, Didit y correo. Ahí se prueba con personas que se registran, pagan y administran.
- **Qué no se probó**: staging con sesión (no hay una cuenta QA cargada en esta sesión), lector de pantalla real, red lenta (la carrera del código postal, H05).

## Resultado

| Corrida | Resultado |
|---|---|
| Suite completa de pruebas reales, escritorio (104 casos) | 96 pasan. Los 8 que fallaron eran **pruebas desactualizadas o con carreras propias**, no fallas de la web (ver abajo). Una vez corregidas, pasan. |
| Casos nuevos de esta regresión (`casos/regresion-006.spec.ts`) | 5 de 5 pasan |
| Celular (Pixel 7, casos `@celular`) | 4 de 4 pasan |
| Pruebas unitarias (`npm test`) | 2804 de 2805. La que falla lee `CLAUDE.md`, que no está en el repositorio |
| Staging sin sesión | Todo lo comprobado pasa (tabla siguiente) |

## Por hallazgo

| # | Qué se comprobó | Dónde | Resultado |
|---|---|---|---|
| 1 | Cabecera con sesión a 320, 390 y 1440 px sin desplazamiento horizontal. Menú de usuario con teclado: Enter abre con foco en el primer ítem; ↓, Inicio y Fin; Esc cierra y devuelve el foco. El menú no se sale de la pantalla | e2e (nuevo) | ✅ |
| 1 | Páginas públicas (`/`, `/sitemap`, `/accessibility`, términos, `/login`, `/register`, `/blog`) sin desborde a 320, 390 y 1440 px | staging | ✅ |
| 2 | `/legal/terms` redirige a `/legal/terminos-y-condiciones#s8p1` y el ancla §8.1 queda a la vista | staging | ✅ |
| 3 | `GET /api/blogs/que-incluye-la-beta-de-doapp` sin sesión: 200 con el artículo | staging | ✅ |
| 5 | `/accesibilidad` redirige a `/accessibility`, que tiene título, es indexable y figura en `sitemap.xml` | staging | ✅ |
| 6 | Al tocar «Perfiles», la búsqueda de perfiles sale enseguida (~120 ms) | staging | ✅ (ver observación C) |
| 7 | `/sitemap` en inglés: el título de la pestaña y el encabezado dicen «Job map» y no queda texto en español | staging | ✅ |
| 10 | Notificaciones: al cerrar con Escape (abriendo con el mouse o con Enter), el foco vuelve al botón «Notificaciones» | e2e (nuevo) | ✅ |
| 16 | Publicación en `draft`, `pending_payment` y `pending_approval`: el dueño la ve (200). Otra persona y alguien sin sesión reciben 404 `TRABAJO_NO_PUBLICADO`, y en pantalla «no encontrado» sin el contenido | e2e (nuevo) | ✅ |
| 17 | Postularse a un trabajo cuya hora de inicio ya pasó: 409 `HORA_DE_INICIO_PASADA`, no se crea la postulación y la ficha no ofrece «Postularme» | e2e (nuevo) | ✅ |
| 22 | Admin → Publicaciones a 320 y 390 px sin desplazamiento horizontal | e2e (nuevo) | ✅ |
| — | Rutas de administración sin sesión: 401 | staging | ✅ |

Los hallazgos 12 (elegir trabajador deja el contrato, sin pantalla de error) y 13 (confirmar el fin desde cada parte, un solo botón) los recorren casos que ya existían en la suite, y pasaron. **Quedan sin recorrer en navegador** 15 (equipo con el trabajo «open»), 18 (rol en «Mis contratos»), 19 (cotización tras contratar y el 409 al pagarla) y 25 (concepto de la devolución en Balance).

## Pruebas que estaban desactualizadas (corregidas)

1. **A1, A10, pago con saldo y M12**: esperaban el rótulo «Pendiente Aprobación» en admin → Publicaciones. Desde `c53a650` el rótulo unificado es «En revisión». Se actualizó la ayuda `aprobarPublicacion`.
2. **B1**: leía los datos de la cuenta de DOAPP apenas aparecía el título «Datos para la transferencia», antes de que llegaran las filas. Ahora espera a que esté la cuenta. La pantalla los mostraba bien.
3. **Reseñas y clave de panel que vence**: `reingresar()` borraba las cookies y navegaba a `/` mientras la web también navegaba sola, y Chromium cortaba una de las dos (`ERR_ABORTED`). Ahora reintenta una vez.
4. **Experiencia y currículum**: desde el 11/12 (pedido del dueño), «Configurar el perfil» y la edición de la experiencia y del currículum van en ventanas, y en la tarjeta sólo queda «Descargar». La prueba se adaptó a eso.
5. **Topes diarios** (sólo al repetir la prueba sobre la misma base): el tope ya guardado deja «Guardar topes» deshabilitado. Con base nueva pasa. No es una falla de la web.

## Observaciones nuevas (no son de la spec 006; las decide el dueño)

- **A. Dos `<h1>` en todas las páginas.** `index.html` tiene un `<h1>` oculto para buscadores («DoApp - Plataforma Freelance Argentina…»), en español también con la web en inglés. Un lector de pantalla lo anuncia primero en cada página, antes del título real. Arreglarlo tiene efecto en el SEO: decisión del dueño.
- **B. Admin → Publicaciones: el filtro dice «Pendiente Aprobación»** y la etiqueta de la fila dice «En revisión», para el mismo estado. También dice «Sin comprobante» en publicaciones pagadas con tarjeta, donde no corresponde un comprobante.
- **C. Al tocar «Perfiles» se piden los perfiles dos veces**: una enseguida (el arreglo de H6) y otra ~600 ms después, cuando el cambio de tipo dispara la búsqueda con espera. No se ve en pantalla; es un pedido de más al servidor.
- **D. «Tu guía de inicio»** (el panel flotante abajo a la derecha) tapa a 1280×720 parte de los datos de la transferencia (titular, CUIT y banco) en la pantalla de pago.
