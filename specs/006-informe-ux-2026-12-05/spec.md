# Especificación 006 — Correcciones del informe UX/UI mobile-first (2026-12-05)

- **Estado**: IMPLEMENTADA en `staging` (hallazgos 1–25) · **Regresión 006 (2026-12-12) corregida en rama, sin verificar en staging** · **ABIERTA**: falta la confirmación del dueño (Constitución: el dueño confirma antes de cerrar)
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

---

## Regresión 006 (informe QA del 2026-12-12, staging `18bacbd`)

- **Estado**: corregido en la rama `claude/epic-knuth-hronx3` y probado **localmente** (pruebas unitarias e integración con Postgres aislado). **Sin verificar en staging** y **sin confirmación del dueño**: la especificación sigue **abierta**.
- **Regla de evidencia**: según el informe, «no declarar una prueba aprobada por la existencia de un botón o por ver el código». Por eso cada caso dice qué prueba lo cubre, y nada se da por aprobado en staging.
- **Suite de integración completa (Postgres aislado, 2026-12-12)**: 218 de 220 archivos y 2465 de 2466 pruebas pasan. Fallan `sugerencias.test.ts` (borrado en cascada de invitaciones) y `webhooksMercadoPago.test.ts` (limpieza del usuario de prueba), y fallan igual con el código anterior (`18bacbd`): no los causa esta regresión y quedan anotados como problemas encontrados en el camino.
- **No se tocó**: reglas fiscales (M04), datos históricos, contratos cerrados (no se recalculan) ni la regla de reparto para un equipo a cotizar (D-QA-04).

### Defectos

| ID | Causa (reproducida en el código) | Corrección | Prueba | Estado |
|---|---|---|---|---|
| QA-006-01 Pago contradictorio a cotizar | `estadoDelPagoDePublicacion` ignoraba `pricingMode`: una publicación a cotizar abierta caía en «sin pagar → esperando pago»; `estadoDePublicacion` decía «Ya está pagado» en revisión; el detalle mostraba «Esperando pago · $0,00». | Nueva clave `a_cotizar` («sin pago hasta aceptar una cotización»), con prioridad del pago real si existe; `sin_publicar` para el borrador; el detalle oculta el monto («A definir con la cotización») y no muestra «Pago por aprobar». Una sola fuente: `shared/admin/resumenDePublicacion.ts`. | `tests/aCotizarSinDeudaFicticia.test.ts`, `tests/integration/aCotizarSinPrecioCero.test.ts` | Corregido local · pendiente staging |
| QA-006-02 Fin indefinido a menos de 24 h | Crear o editar con «No lo sé aún» no miraba el plazo: L2755 nacía vencida y la suspendía el barrido horario. | `motivoDelFinFlexibleFueraDePlazo` (misma regla que `seCancelaPorFaltaDeFin`) → 400 `FIN_FLEXIBLE_FUERA_DE_PLAZO` al crear y al editar sin elegidos, con el plazo en **hora de Argentina**. Los formularios web muestran el plazo exacto y frenan antes de enviar; la app móvil, al crear. | `tests/finFlexibleReloj.test.ts` (T-24h-1s, T-24h, T-24h+1s), `tests/integration/finFlexibleDentroDelPlazo.test.ts` | Corregido local · pendiente staging |
| QA-006-03 «Ya hay un trabajador» con 0 | El aviso de la ficha salía solo de la hora (`jobs.actions.cantCancel`). | `shared/jobs/avisoDeCancelacion.ts`: el aviso sale de elegidos, hora y plata retenida, con la **misma regla** que `liquidarCancelacion` (0, 1 y N; sin pago no promete reparto). Ficha y modal. | `tests/avisoDeCancelacion.test.ts` (incluye la igualdad con la liquidación) | Corregido local · pendiente staging |
| QA-006-04 Equipo a cotizar con $0 | La web no conocía `pricingMode`: $0, «ya lo pagaste», el aviso de sin contraofertas y postularse a $0. El servidor aceptaba `proposedPrice` 0, y un trabajo a cotizar con contraofertas apagadas rechazaba toda cotización. | «A cotizar · Precio a definir» en web y móvil; el botón manda a enviar cotización; el servidor rechaza importe ≤ 0 (`COTIZACION_SIN_IMPORTE` / `PRECIO_INVALIDO`); a cotizar siempre admite cotizaciones y no las marca contraoferta. | `tests/integration/aCotizarSinPrecioCero.test.ts` | Corregido local · **reparto pendiente de decisión (D-QA-04)** |
| QA-006-05 Tarjetas retiradas «Pendiente» | Hay una postulación por trabajo y trabajador. `conEstadoActual` pintaba **todas** sus tarjetas con el estado vigente, y rechazar o retirar reescribía la metadata de todas. Una tarjeta vieja actuaba sobre la ronda vigente. | Columna `proposals.round` (migración `20261212100000-ronda-de-la-postulacion.cjs` con `down`, espejo en `ensureSchema.ts`). Volver a postularse suma una ronda y la tarjeta la guarda. Aceptar, rechazar y retirar con una ronda vieja → 409 `PROPUESTA_DESACTUALIZADA`; la transición es un UPDATE condicional (id + `pending` + ronda), incluido el de `contratar`. Solo cambia la tarjeta de la ronda vigente, sumando a su metadata. Las tarjetas anteriores a la columna se leen como ronda 1 y la vigente es la más reciente. **No se reescribe el historial.** | `tests/integration/tarjetasDePropuestasRetiradas.test.ts` (5 casos, falló 3/4 antes de corregir) | Corregido local · pendiente staging |
| QA-006-06 La dirección cambia de provincia | (a) `ubicarCodigoPostal` comparaba solo 4 dígitos y, si no encontraba, buscaba en todo el país: el 5402 existe en San Juan. (b) El CP del mapa inverso no se cotejaba con la provincia del punto. (c) Las respuestas tardías de la calle, el lugar o el pin no tenían turno. (d) Una calle homónima de otra zona cambiaba la ubicación. | La letra del CPA fija la provincia (`shared/geo/provinciaDelCodigoPostal.ts`; «Buenos Aires» a secas admite B y C). La búsqueda amplia se hace dentro de la provincia. Hay turno por elección. La calle de otra zona no se aplica y se avisa. El servidor rechaza el CP de otra provincia (400 `CODIGO_POSTAL_DE_OTRA_PROVINCIA`). | `tests/codigoPostalDeOtraProvincia.test.ts`, `tests/integration/finFlexibleDentroDelPlazo.test.ts` (bloque CP) | Corregido local · **hipótesis** de la secuencia exacta de E7345 (no se atribuye al proveedor) · pendiente staging |
| QA-006-07 Regla nueva en contrato histórico | La ficha explicaba la regla vigente del 100 % aunque el equipo ya estuviera cerrado. | Con el equipo cerrado se muestra lo **pactado** en los contratos (`textoDelRepartoAplicado`); la plaza sin cubrir se nombra con su monto, sin afirmar adónde fue. Web y móvil. Nada se recalcula. | `tests/repartoHistorico.test.ts` (caso B4163) | Corregido local · conciliación de la devolución de B4163 **bloqueada** (necesita el libro de staging) |
| QA-006-08 «Lugar libre» y error durante la carga | La ficha no distinguía «cargando» de «falló» ni de «sin contratos». | Estados `cargando/listo/error` por consulta: mientras carga muestra «Cargando…»; el error solo si la consulta falla (un 404 es una respuesta, no un fallo). | Sin prueba automática de interfaz (falta E2E con latencia y 4xx/5xx simulados) | Corregido local · **pendiente E2E** |
| QA-006-09 Desglose y historial de B4163 | El detalle no mostraba el procesamiento. La historia decía «Todavía no pasó» en hechos ya ocurridos sin fecha guardada. | «Qué incluye el total» sale del pago guardado (precio, comisión, IVA de la comisión, procesamiento con IVA). Lo que no cierra aparece como «Diferencia sin identificar», sin suponer qué es. Un hecho no pendiente y sin fecha dice «Sin fecha registrada». La aprobación automática toma la fecha de la aprobación del pago y lo aclara. | `tests/desgloseDelCobroHistorico.test.ts` | Corregido local · la naturaleza de los $841,48 de B4163 es **hipótesis** (procesamiento) hasta leer su `processing_charge` en staging |
| QA-006-10 «Tu Contraoferta» al receptor | Rótulo fijo. | «Contraoferta recibida» para quien publicó y «Tu contraoferta» para quien la mandó. Formato único `$15.000,00` (`shared/pagos/pesos.ts`) en el detalle de la propuesta. | `tests/rotuloDeContraoferta.test.ts` | Corregido local · pendiente staging |

### Mejoras e investigación (M01–M08)

| ID | Qué se hizo | Estado |
|---|---|---|
| M01 | Con «No lo sé aún», el texto del calendario dice que se toca solo el día de inicio, cuándo se carga el fin y en qué horario. El plazo exacto se muestra debajo (QA-006-02). | Hecho local |
| M02 | Botón «Definir fecha de fin» en la ficha: no se hizo. Requiere decidir si cambiar el fin con alguien elegido pasa por aceptación. | Pendiente de decisión |
| M03 | Cotización sin tarjeta en «Enviar mensaje»: no se reprodujo en el código. | Pendiente (necesita staging) |
| M04 | IVA por defecto en la cotización: no se tocó (regla fiscal). | Pendiente de decisión del dueño |
| M05 | **Decidida e implementada (D-M05).** Causa: `PATCH /api/jobs/:id/resume` manda a revisión si `reviewedAt` está vacío, y las publicaciones aprobadas solas nunca lo tienen. | Hecho local |
| M06 | «Proponer precio» del chat ya no ofrece trabajos propios. El servidor ya lo rechazaba. | Hecho local |
| M07 | «Vos cobrás $15.000» (hallazgo 21): no se cerró, falta contrastar con pagos reales. | Pendiente |
| M08 | La regla del 100 % se muestra solo mientras el equipo se arma (QA-006-07). Contratación, contrato, pagos, cancelación y devolución: sin verificar en staging. | Pendiente staging |

### Decisiones que faltan (dueño)

- **D-QA-04 — decidida (dueño, 2026-12-12)**: no es una bolsa a repartir; cada parte (plomero, albañil) tiene su cotización, su trabajador, su inicio y su fin, y cada tarea tiene fecha de fin. Es un cambio de modelo y de dinero, así que va en `specs/007-equipo-a-cotizar-por-partes/` (en clarificación). C1 respondida por el dueño: **B**, «si es a cotizar o por cotización, es para un solo trabajador»; implementado al crear (400 `A_COTIZAR_UN_TRABAJADOR`, formulario fijo en 1 lugar, `tests/integration/aCotizarUnTrabajador.test.ts`), sin reescribir las publicaciones viejas. El proyecto que agrupa partes y la fecha de fin por tarea esperan C2–C5. Lo de antes: cómo se reparte un **equipo a cotizar** después de la primera cotización aceptada. Hoy aceptar la primera pasa el trabajo a precio fijo con el precio de esa cotización, y los lugares siguientes quedan en `price / maxWorkers`. No se inventó una modalidad: la interfaz dice que cada persona cotiza su parte y que se acuerda al aceptar.
- **D-M05 — decidida e implementada (dueño, 2026-12-12)**: reactivar sin cambios **no** pasa por moderación si la publicación ya estaba publicada al pausarla y la fecha sigue vigente; en cualquier otro caso (estaba en revisión al pausarla, editada en pausa, pausada por un admin, fecha vencida) pasa. Precisión del dueño: «si fue publicada entonces fue moderada al menos una vez», así que lo que cuenta es haber estado publicada, no haberla pagado (una a cotizar publicada tampoco vuelve a revisión). `shared/jobs/reactivarPublicacion.ts`, `tests/reactivarPublicacion.test.ts`. Lo de antes: ¿reactivar una publicación sin cambios pasa por moderación? Si pasa, avisarlo antes de confirmar. Si no, la condición debería ser «tiene cambios sin revisar» y no «`reviewedAt` vacío».
- **D-QA-02 — decidida e implementada (dueño, 2026-12-12)**: «que cuando el admin apruebe, corra esa función para ese trabajo y si falta menos de una hora, avisar al admin». Al aprobar una publicación (`PUT /api/admin/jobs/:id/status`) o el pago de una publicación (`/api/admin/payments/:id/approve`) se corre `revisarElFinAlPublicar` para ese trabajo: si el plazo de la fecha de fin ya venció, se cancela sola en el momento y se le avisa a quien publicó; si faltan menos de 60 minutos, la respuesta trae `avisoAlAdmin` y las pantallas del admin lo muestran; si falta más, nada. El barrido sigue cada hora (no se acortó). `server/jobs/suspendFlexibleEndDateJobs.ts`, `tests/integration/finAlAprobarLaPublicacion.test.ts`. Lo de antes: entre T-24h y el barrido, una publicación aprobada por un admin podía verse abierta hasta 59 minutos.
- **D-QA-05**: las postulaciones de staging que ya se reabrieron quedaron en ronda 1 y sus tarjetas, sin ronda. Se leen bien: la más reciente es la vigente y las otras muestran el estado guardado o «Cancelada». No hay migración de datos, por la regla de no sobrescribir el historial.

### Qué volver a probar en staging (Regresión 006)

- N2010: postularse, retirar y volver a postularse dos veces. En el chat de las dos partes, solo la última tarjeta queda pendiente. Desde una pestaña vieja, aceptar o rechazar responde «postulación anterior» y no crea contrato.
- L2755 y E7345: «No lo sé aún» con el inicio a menos de 24 h se rechaza con el plazo en hora de Argentina. Con más de 24 h se publica.
- Ficha de L2755 con 0 de 2 elegidos y menos de 24 h: el aviso no habla de trabajador.
- E7345 con «Corrientes», San Martín 100 y CP 3400: queda en Corrientes después de recargar.
- B4163: ficha (lo pactado, sin el 100 %), detalle del pago («Qué incluye el total») e historia («Sin fecha registrada» en lugar de «Todavía no pasó»).
- Detalle de la propuesta de $18.000 abierto por el cliente: «Contraoferta recibida» y montos `$18.000,00`.
- Sin verificar en este entorno: la app móvil (no tiene `node_modules` ni typecheck aquí), los E2E, los pagos sandbox y los webhooks.

## Regresión del 2026-12-12 sobre `4e1adc6` (informe QA, 12:04–12:17)

Dictamen del informe: no promover. Lo que se contrastó con el código y se corrigió:

| Hallazgo | Contraste con el código | Corrección | Prueba |
|---|---|---|---|
| H-01 Alto: editar una a cotizar exige presupuesto | Confirmado. `EditJobScreen` mostraba «Presupuesto» `required` para cualquier modalidad; la app móvil además validaba y mandaba el precio. | Web y móvil: a cotizar muestra «A cotizar · Precio a definir» sin campo y no manda precio. Servidor: en una publicación a cotizar, un `price` en la edición se ignora (un formulario viejo en caché lo manda). | `aCotizarUnTrabajador` (editar en pausa sin precio guarda; con precio se ignora y queda a cotizar; `previousStatus` pasa a revisión por D-M05) |
| H-02 Medio: «Proponer precio» muestra $0 | Confirmado. `ProponerPrecioEnElChat` armaba el rótulo con `price` sin mirar `pricingMode`. | Usa `precioParaMostrar`; a cotizar se manda como cotización (no contraoferta) y sin precio original. | Typecheck; volver a probar en staging |
| H-03 Alto: L2755 sigue abierta 12 h después del plazo | **Causa encontrada y reproducida.** El barrido sí la suspendía, pero en la misma corrida la reabría: `puedeVolverAPublicarse` hacía `{ ...t }` sobre el trabajo de Sequelize, que no copia sus campos (son getters); sin `startDate`, la regla decía «no se cancela». Pasaba cada hora con todas, no solo con L2755 ni solo con las viejas. | La regla lee los campos uno por uno. El barrido salió a `barrerFinesFlexibles(now)` para poder probarlo, cuenta las reactivaciones reales y no reabre una que suspendió un admin (con estado anterior). | `barridoDelFinFlexible` (falla con el código anterior), `finFlexibleConGetters` |
| H-04 Bajo: código postal descartado en silencio | Mecanismo encontrado: al ubicar el barrio, el código postal se reemplazaba por el del barrio (o se vaciaba) y se borraba el aviso, sin decir nada. Coincide con A5025 (Corrientes, CP vacío). El servidor ya rechaza un CP de otra provincia. | Si el barrio cambia o borra el código escrito, se avisa cuál era y cuál queda. | Typecheck; volver a probar en staging |

**Datos de staging**: no se tocaron. Con el despliegue, el próximo barrido cancela L2755 (y cualquier otra en su situación) y le avisa a quien publicó. No hay excepción para las publicaciones viejas: la regla de la fecha de fin vale para todas; si el dueño quiere una excepción, se documenta antes.

**Bloqueos del informe que no son del producto**: clave del panel de admin, sin respuestas HTTP capturadas, sin segunda cuenta, sin app móvil, sin reloj controlado. D-QA-02 quedó sin probar en staging en todas sus ramas.

### Qué volver a probar en staging (después del despliegue)

- H-01 en L8151: editar el título con «No lo sé aún» y guardar; reactivar: va a revisión (se editó en pausa).
- H-02 en el chat de N2010: L2755 aparece como «A cotizar · Precio a definir»; mandar un importe crea una cotización.
- H-03: después de la próxima hora en punto, L2755 queda cancelada (suspendida) con una sola notificación; a la hora siguiente sigue igual.
- H-04: Corrientes, barrio Centro y J5402DBP: el aviso dice qué pasó con el código.
- D-QA-02 completo, con la clave del panel.

## Regresión del 2026-12-12 sobre `dd9d076` (informe final consolidado de QA, con ZIP de evidencias)

Dictamen del informe: no promover (H-08 confirmado y D-QA-02 sin validar entero). Lo que se contrastó con el código:

| Hallazgo | Contraste con el código | Corrección | Prueba |
|---|---|---|---|
| H-08 Medio: al aprobar con el plazo vencido, «aprobada y ya está visible» + «se canceló sola» (D7322) | Confirmado (captura `D7322_doble_aviso.jpg`). La ruta de aprobación corría la revisión del fin (D-QA-02), que suspendía y avisaba, y después igual creaba la notificación de aprobada. La aprobación del pago decía «¡El trabajo está ahora publicado!». | Si se canceló al aprobar: no se manda «aprobada», el socket dice `suspended` y el admin lee «aprobada, pero se canceló sola…». En el pago: «el pago fue aprobado, pero la publicación no quedó visible…». | `aprobarConPlazoVencido` (falla con el código anterior: 2 avisos) |
| H-07 Medio: Soporte ve «Aprobar» | Confirmado: las pantallas no miraban el rol; el servidor rechazaba bien. | Una sola lista de roles que moderan (`shared/admin/rolesDeModeracion.ts`), usada por las rutas `/:id/status` y `/:id/action` y por Moderación, Pagos pendientes y el tablero de publicaciones. No cambia ningún permiso. | `aprobarConPlazoVencido` (Soporte: 403 al aprobar y al pausar, sin cambios), `suspendidaNoEsDeuda` |
| H-06 Bajo: `suspended` sin traducir | Confirmado: faltaba la clave y la rama en la ficha. | «Cancelada: falta la fecha de fin», el mismo texto que ya usaba la app móvil. | Typecheck |
| H-09 Medio: rótulos de pago en a cotizar y suspendidas | Confirmado en tres lugares: (1) el estado de punta a punta no conocía `suspended` y lo mandaba a «Esperando pago» → «Falta pagar la publicación»; (2) Moderación marcaba «Esperando pago» a toda publicación en revisión sin pago, también a las a cotizar; (3) el expediente mostraba $0 y «Todavía no se pagó». | Estado `suspendida` con su texto para cada rol; Moderación excluye a cotizar; el expediente dice «A cotizar · Precio a definir» y que se cobra al aceptar una cotización. Sin tocar lógica financiera. | `suspendidaNoEsDeuda` |
| H-05 Bajo (hipótesis): código postal reemplazado durante la geocodificación | No reproducido. Mismo hueco que H-04 en otro camino: al ubicar la calle en el mapa, el código postal se reemplazaba sin aviso (coincide con W3400CEI). | Aviso con el código anterior y el nuevo. Sigue como hipótesis hasta repetirlo con latencia controlada. | Typecheck |
| M06 servidor | Faltaba la prueba: proponer en un trabajo propio. | — | `aCotizarSinPrecioCero` (400, sin propuesta creada) |

Pruebas de servidor que QA no pudo hacer por API y ya están cubiertas en la suite: PUT con precio sobre a cotizar (`aCotizarUnTrabajador`), POST a cotizar con 2 o más lugares (`aCotizarUnTrabajador`), CP de otra provincia (`finFlexibleDentroDelPlazo`), propuesta propia (`aCotizarSinPrecioCero`), ronda desactualizada (`tarjetasDePropuestasRetiradas`).

**Fuera de alcance**: la auditoría nocturna de saldos (posible doble devolución histórica) no se investigó en esta ronda; necesita su propia revisión con autorización del dueño y sin recalcular contratos cerrados.

## Reintento del 2026-12-13 sobre `77a7efb`

Versión confirmada por QA en el pie de staging. Casi todo quedó bloqueado por acceso (clave del panel, segunda cuenta, pagos de sandbox, API, móvil); dictamen: no promover.

| Hallazgo | Contraste con el código | Corrección | Prueba |
|---|---|---|---|
| H-06 residual: «Estado del trabajo» muestra `suspended` (ES y EN) | Confirmado. La ficha tiene dos cadenas de estados (encabezado y «Estado del trabajo»); la ronda anterior corrigió solo la del encabezado. | Un solo rótulo para cualquier estado sin texto propio, usado por las dos; nunca se muestra el valor en crudo. | Typecheck; volver a ver L2755 en ES y EN |
| H-10 Bajo: «Cancelados 0» al lado de una tarjeta «Cancelada: falta la fecha de fin» | Confirmado: `suspended` no tenía grupo y caía en «Borradores». | **Decisión del dueño (2026-12-13): va en «Pausados».** El rótulo pasó a «Pausada: falta la fecha de fin» (web ES/EN, móvil, panel) para que la tarjeta no contradiga al contador. Solo agrupa la pantalla: el estado guardado (`suspended`) y lo que se puede hacer con ella no cambian. Las notificaciones y el correo siguen diciendo «se canceló sola» (texto aprobado el 12/12); cambiarlo queda a decisión del dueño. | `suspendidaNoEsDeuda` (grupo y suma de tarjetas = total) |

## Regresión del 2026-12-14 sobre `56d32a7` (informe QA 008/006, 11:42–12:10 ART)

Versión confirmada por QA con `/api/deploy/info` al empezar y al cerrar. Ningún Alto nuevo. Dictamen del informe: no promover (D-QA-02-a sin validar, controles con reloj pendientes y H19 abierto).

| Hallazgo | Contraste con el código | Corrección | Prueba |
|---|---|---|---|
| H19 Medio: «Analytics de tickets» en 0 con tickets en el padrón | Confirmado. `GET /api/admin/analytics/tickets` devolvía listas vacías fijas (TODO) desde siempre; no es regresión de esta ronda. | `server/services/metricasDeTickets.ts`: cuenta por estado, categoría y prioridad los tickets **creados en el período** (7, 30 o 90 días), la misma población que el padrón. El estado viejo `waiting_response` se cuenta como `waiting_user`. Si la consulta falla, la pantalla muestra el error y no ceros ni los números del período anterior. **Tiempo promedio de resolución: no se calcula** (ver decisión D-H19). | `metricasDeTickets` (3 pruebas; fallan con el código anterior) |
| H05-race Bajo (hipótesis de QA) | Confirmado en el código. Al elegir la localidad (o una calle, o mover el pin) la pantalla consulta el mapa con su propio contador de turnos; lo que la persona escribía en el código postal solo avanzaba el contador del hook, no ese. La respuesta tardía reemplazaba el código escrito sin aviso (J5402DBP → 3400). | `shared/geo/guardiaDelCodigoPostal.ts`: la respuesta del mapa completa el código postal solo si nadie lo escribió a mano desde la consulta. Usada en crear y editar publicación. El barrio y el mapa se siguen completando. | `guardiaDelCodigoPostal` (secuencia del informe) |
| D-QA-02-b/c: la publicación nueva quedó abierta sin revisión | No es un defecto. Una publicación **a cotizar** se publica al crearla (`server/routes/jobs.ts`, `willPublish`): no tiene pago que aprobar. El módulo «Aprobación de publicaciones pagadas» (`feature:aprobacion_de_publicaciones`, encendido por defecto) solo rige para las de precio fijo pagadas (con saldo, crédito o pago). *Corrección del 14/12: primero se atribuyó al módulo apagado; no es la causa.* | Ninguna. D-QA-02-a se valida con una publicación de **precio fijo pagada** sin fecha de fin (como D7322 del 12/12), con el módulo encendido, que Owner aprueba cuando faltan menos de 24 h para el inicio. | — |
| H10-e: «No disponible» no aparece para el trabajador | El bloque de situación de la ficha se muestra **solo a quien publicó** (por diseño, desde el 2026-11-12). El texto «No disponible» para el trabajador está definido pero ninguna pantalla del trabajador lo muestra: la expectativa del pedido a QA era incorrecta. El trabajador ve el rótulo de la publicación («Pausada: falta la fecha de fin»). | Ninguna (ver D-H10e). | — |
| Mis Publicaciones 6 y Total 7 | El total y la tarjeta «Borradores» suman el borrador a medio completar guardado en el navegador; la insignia de la pestaña cuenta solo lo guardado en el servidor. | Ninguna (ver D-MP). | — |

**Decisiones pendientes del dueño (nuevas):**
- **D-H19**: qué es «tiempo de resolución» de un ticket. Un ticket «resuelto» no guarda fecha; solo «cerrado» guarda `closedAt`. Opciones: (a) solo cerrados, desde la creación hasta el cierre; (b) agregar la fecha de resolución y medir hasta «resuelto». Mientras tanto la pantalla muestra «—».
- **D-H10e**: si el trabajador debe ver «No disponible» en lugar de «Pausada: falta la fecha de fin» en la ficha de una publicación pausada por falta de fecha de fin.
- **D-MP**: si la insignia de «Mis Publicaciones» debe sumar el borrador del navegador, igual que el total.

**Mismo defecto que H19, sin evidencia de QA todavía**: `GET /api/admin/analytics/users`, `/contracts` y `/audit` también devuelven listas vacías fijas (TODO). No se tocaron en esta ronda: pedir a QA que confirme qué muestran esas pantallas antes de corregirlas.
