# Especificación 006 — Correcciones del informe UX/UI mobile-first (2026-12-05)

- **Estado**: IMPLEMENTADA en `staging`, **pendiente de confirmación del dueño** (Constitución: el dueño confirma antes de cerrar)
- **Fecha**: 2026-12-08
- **Origen**: «Auditoría UX/UI mobile-first de DOAPP» (hallazgos 1–25), hecha con perfiles y pagos ficticios en staging
- **Por qué hay spec**: varios cambios tocan **permisos** (16), **dinero** (12, 19, 25) y la regla de contratación (17). El resto es interfaz.

> Regla de evidencia (Constitución): «un hallazgo sin evidencia es una hipótesis». Cada fila dice si la causa se **reprodujo** o es **hipótesis**.

## Estado por hallazgo

| # | Hallazgo | Causa | Qué se hizo | Archivos |
|---|---|---|---|---|
| 1 | Menú de usuario fuera de pantalla a 320 px | Reproducida leyendo la cabecera y medida con Playwright (dev + API simulada) | Cabecera compacta < 400 px («Publicar» solo ícono con nombre accesible, admin solo en el menú, chevron oculto). Menú con teclado: abre con foco en el primer ítem, flechas/Inicio/Fin, Esc devuelve el foco, Tab cierra. Desplegable limitado al ancho y alto de la pantalla. Medido: documento de 320/390/1440 sin desplazamiento horizontal. También el tooltip del tutorial (350 px fijos) se salía a 320: ahora se ajusta al ancho. | `components/app/Header.tsx`, `components/onboarding/OnboardingTooltip.tsx` |
| 2 | Términos desde PRO → 404 | Reproducida (enlace a `/legal/terms`, ruta inexistente) | El enlace va a `/legal/terminos-y-condiciones#s8p1` (en pestaña nueva) y `/legal/terms` redirige ahí. La página de términos salta al ancla. **Confirmar con Producto que §8.1 es la sección aplicable a PRO.** | `pages/MembershipCheckout.tsx`, `App.tsx`, `pages/legal/TermsAndConditions.tsx` |
| 3 | Artículo de la beta inexistente | Reproducida: el artículo vive en `shared` pero no siempre en la base | `GET /api/blogs/que-incluye-la-beta-de-doapp` sirve el artículo de `shared` si la base no lo tiene. | `server/routes/blogs.ts` |
| 4 | Primer campo de publicar debajo del pantallazo | Reproducida por jerarquía | «¿Estás preparando algo?» pasa a «Ideas opcionales», plegado. Aviso beta plegado en celular. Espaciado compacto. Rótulos asociados a sus campos. Se quitó el modal de datos bancarios al publicar (los pide el retiro). | `components/momentos/Ocasiones.tsx`, `components/BetaBanner.tsx`, `pages/CreateContractScreen.tsx` |
| 5 | «Accesibilidad» → 404 | Reproducida | Página `/accessibility` con declaración honesta (WCAG 2.2 AA como referencia, **sin** declarar conformidad) y canal de contacto. Indexable y en el sitemap. `/accesibilidad` redirige. | `pages/legal/AccessibilityPage.tsx`, `App.tsx`, `shared/seo/indexacion.ts`, `public/sitemap.xml` |
| 6 | «Perfiles» cambia antes que sus resultados | Reproducida: el cambio de pestaña esperaba al debounce | Al cambiar de pestaña se busca enseguida con el tipo nuevo. | `components/SearchBar.tsx` |
| 7 | «Mapa del sitio» abre «Mapa de trabajos» | Reproducida | Todos los accesos dicen «Mapa de trabajos» / «Job map». **Regresión del 2026-12-09:** en EN el título de /sitemap seguía en español. Ahora el título, la descripción, el contador y los botones de la página salen de `footer.sitemap*` (es/en). | `Header.tsx`, `pages/SiteMap.tsx`, `i18n` |
| 8 | Editores sin nombre accesible | Reproducida en el DOM | Blog y portafolio: `label/for`, `aria-required`, el editor Quill con `role=textbox` + `aria-labelledby` y nombres en la barra. | `components/user/CreatePost.tsx`, `pages/CreatePortfolioPost.tsx` |
| 9 | Compositor del chat debajo de la ventana | Reproducida (`h-screen` sin restar cabecera/aviso) | La altura del chat se mide del espacio visible (incluye teclado virtual vía `visualViewport`). Nombres en volver, enviar, adjuntar y el campo. | `hooks/useAlturaDisponible.ts`, `pages/MessagesScreen.tsx` |
| 10 | Tarjetas de notificación no enfocables | Reproducida | La acción principal es un `<Link>` enfocable que marca como leída. Tarjeta `role=article`, «Sin leer» para lector, acciones secundarias visibles en celular y al enfocar. Igual en el desplegable (que en celular ocupa el ancho). **Regresión del 2026-12-09:** al cerrar el desplegable con Escape, el foco quedaba en el body. Ahora vuelve al botón «Notificaciones». | `pages/NotificationsScreen.tsx`, `components/NotificationDropdown.tsx` |
| 11 | Botón de pagar PRO sin precio cargado | Reproducida leyendo el código | Estados cargando/listo/error con reintento; el botón espera al precio. | `pages/MembershipCheckout.tsx` |
| 12 | Error al elegir trabajador aunque el contrato se creó | **Hipótesis**: no se reprodujo el fallo; el código mostraba error de página completa si algo fallaba después de `contratar()` | **Decisión del dueño (2026-12-09): si falla, no responde éxito.** Se quitó `pasoPosteriorFallido`. El cliente sólo trata como éxito `data.success`; si falla, vuelve a leer el trabajo y avisa el error. | `server/routes/proposals.ts`, `pages/JobDetail.tsx` |
| 13 | No se sabe quién confirma qué ni cuándo se libera el pago | Reproducida | `confirmacionDelFin()` en `shared` da el rótulo y el efecto por rol («Completé el trabajo» / «Confirmar y liberar el pago» / «El trabajo está terminado: confirmar»). El diálogo dice el monto que se libera. Sin botón duplicado en la ficha embebida. | `shared/contratos/inicioYFinDelContrato.ts`, `ContractDetail.tsx`, `JobDetail.tsx`, `MyJobsScreen.tsx` |
| 14 | «Reclamar tareas incompletas» con 0 tareas | Reproducida leyendo el modal | Sin lista de tareas se explica el motivo y se ofrece soporte; las filas de tareas son casillas accesibles con teclado (Espacio/Enter). | `components/contracts/TaskClaimModal.tsx` |
| 15 | Equipo: la ficha no muestra contratos mientras el trabajo sigue «open» | Reproducida: `fetchAllContracts` salteaba trabajos abiertos | Se cargan siempre; plazas desde contratos no cancelados; total del equipo y «Suma de N contratos». | `pages/JobDetail.tsx` |
| 16 | Publicación en revisión visible por URL directa | Reproducida leyendo `GET /api/jobs/:id` | **Decisión del dueño (2026-12-09):** en `draft`, `pending_payment` y `pending_approval` sólo la ve el cliente dueño. Para todos los demás responde 404 `TRABAJO_NO_PUBLICADO`, sin excepciones. | `server/routes/jobs.ts` |
| 17 | Se puede postular después de la hora de inicio | Reproducida | Servidor: `POST /api/proposals` y `POST /api/quotes` (con trabajo) devuelven 409 `HORA_DE_INICIO_PASADA`. **Decisión del dueño (2026-12-09):** si llega la fecha de inicio y no hubo postulados, la publicación se **pausa** (no se cancela) y se avisa al cliente que actualice la fecha. No se puede volver a publicar sin una fecha nueva (409 `FECHA_DE_INICIO_PASADA`). `server/jobs/pausaSinPostulados.ts`. | `server/routes/proposals.ts`, `server/routes/quotes.ts`, `JobDetail.tsx` |
| 18 | «Mis contratos» confunde cliente y trabajador | Reproducida: la lista no traía el `id` de las partes | La lista incluye `id` de cliente y trabajador; el rol se calcula con `clientId`. | `server/routes/contracts.ts`, `pages/ContractsScreen.tsx` |
| 19 | Cotización sigue «pendiente» tras asignar | Reproducida | **Decisión del dueño (2026-12-09): las cotizaciones abiertas no se cierran solas.** Se revirtió el cierre automático en `contratacion.ts`. Se mantiene el 409 `CONTRATO_YA_EXISTE` al pagar una cotización con contrato vivo, para evitar un doble cobro: **pendiente de confirmar**. | `server/services/contratacion.ts`, `server/routes/proposals.ts`, `server/routes/quotes.ts` |
| 20 | Indicadores de emparejamiento «Pendiente» tras confirmar | **Hipótesis**: el contrato ya había empezado solo (`alreadyStarted`) y el servidor no registra el código | Se dice lo que pasó; sin código y con el trabajo ya empezado, el indicador dice «Sin código (el trabajo empezó solo)». | `pages/ContractDetail.tsx` |
| 21 | Cobro $10.377 vs presupuesto $15.000 sin desglose visible | No reproducida en este entorno | **Pendiente.** Requiere mostrar el desglose comisión/IVA/neto en el cobro del trabajador. Toca dinero: necesita decisión del dueño sobre qué se muestra. | — |
| 22 | Admin → Publicaciones desborda a 320/390 px | Reproducida con Playwright (documento 579 px a 320) | Causa: el «Ir a» oculto (`sr-only`, `position:absolute`) de la tabla se ubicaba fuera del contenedor con scroll porque éste no estaba posicionado. `relative` en el contenedor; igual en Cancelaciones. Medido: 320 → 320, 390 → 390. | `pages/admin/PanelGeneralDePublicaciones.tsx`, `pages/admin/CancelacionesDeContrato.tsx` |
| 23 | Puerta del panel parpadea «Creá tu clave» | Reproducida | Se recuerda el último estado por usuario en la pestaña; mientras no se sabe dice «Comprobando el acceso al panel». | `components/admin/ClaveDePanel.tsx` |
| 24 | Tareas marcables antes del inicio (equipo flexible) | No reproducida en este entorno | **Pendiente.** Decidir si el avance de tareas se bloquea hasta el inicio o se permite como preparación. | — |
| 25 | Plazas vacantes en equipo flexible: regla 50 %/100 % | Requisito nuevo de Producto | **Parcial.** La devolución de la plaza vacante sí ocurre (verificado en el informe). Se corrigió el concepto: decía «la cotización aceptada» aunque no hubo cotización, y no nombraba el trabajo (no se encontraba en Balance). Ahora: «Plazas sin cubrir «título»: …». **Pendiente**: la opción de pagar el 100 % a la única persona — es una regla de dinero nueva (formulario, publicación, postulación, contrato y liquidación): necesita spec propia y confirmación. | `server/services/presupuestoDelTrabajo.ts` |

## Qué confirmar (dueño)

1. **16** — quién más que el dueño y el equipo puede ver una publicación no publicada (hoy: quien tiene postulación o contrato).
2. **12 y 19** — que una falla después de crear el contrato responda éxito, y el cierre automático de cotizaciones al contratar.
3. **2** — que §8.1 de los T&C es lo aplicable a PRO.
4. **25** — si se hace la modalidad del 100 % (spec nueva) y **21/24** qué se muestra o se bloquea.

## Qué volver a probar en staging

- Artículo de la beta con y sin sesión; con el seed vacío y con el artículo cargado en la base.
- Elegir trabajador (individual y equipo): sin pantalla de error; la cotización del chat pasa a aceptada/cancelada; pagar una cotización ya contratada → 409.
- Equipo con trabajo «open»: contratos, plazas y total visibles en la ficha.
- Postular/cotizar después de la hora de inicio → aviso y 409.
- Publicación en transferencia en revisión: URL directa desde otro perfil → «no encontrado»; el dueño y un postulante de una reprogramación la siguen viendo.
- Confirmación del fin desde cada rol, en la ficha del trabajo y en el contrato.
- Equipo flexible 1 de 2: el concepto de la devolución en Balance nombra el trabajo.
- Cabecera, chat, notificaciones y admin → Publicaciones a 320, 390 y 1440 px, con teclado y lector de pantalla.
