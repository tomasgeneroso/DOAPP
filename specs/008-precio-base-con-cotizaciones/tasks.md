# Tareas 008 — Precio base con cotizaciones

Cada tarea se puede revertir sola y trae su verificación. `clarify.md` respondido y `plan.md` confirmado por el dueño el 2026-12-16 (con sus
ajustes). Integración siempre con `DB_NAME=doapp_test` y `scripts/integracion-por-tandas.sh`; navegador con el entorno local
(`npm run test:real:entorno` + `E2E_REUSAR=1 npx playwright test --config tests/e2e-real/playwright.local.config.ts --trace off`).

---

## Bloque A — Fijar lo que ya funciona (F0)

- [x] **T1 — Pruebas de las reglas de dinero (D2)** · `tests/integration/reglasDeDineroDe008.test.ts` (nueva)
  - Con números fijos, sobre el código de hoy:
    - Precio 10.000, oferta 12.000 → se piden 2.000 + comisión de 2.000, y no hay contrato sin pagar.
    - Oferta 8.000 → 2.000 a favor **pendiente** en el libro del cliente, comisión cobrada sin cambio, fecha de liberación = la de la pasarela.
    - Subir el presupuesto → comisión solo sobre el aumento.
    - Bajarlo → comisión sin devolver, sobrante a favor, liberación al terminar el trabajo.
  - **Verificación**: la prueba pasa **sin tocar código de la app**. Si no pasa, se para: la regla no es la que el plan supone.
  - **Riesgo**: ninguno, solo agrega pruebas.
  - ✅ **Verificado 2026-12-16**: 3/3 sobre el código sin tocar (oferta 12.000 → 402 con aPagar 2.000 y comisión de 2.000, sin contrato; oferta
    8.000 → 2.000 a favor pendiente con liberación a los 10 días, saldo sin cambio, comisión cobrada 500 sin tocar, contrato por 8.000; suba
    10.000 → 12.000 → comisión de 2.000). Junto con `cambioDePresupuesto.test.ts` (40/40), es el juego «D2» que corre en cada tarea.

- [x] **T2 — Conteo de lo viejo** · `server/scripts/contarModalidadesViejas.ts` (nuevo)
  - Solo lectura. Cuenta publicaciones a cotizar (por estado), trabajos y contratos con «pago al terminar», pagos de ese tipo y si el módulo está
    encendido. Imprime números, nunca datos personales.
  - **Verificación**: corrido en la base de pruebas sembrada da números que coinciden con un `SELECT count(*)` a mano; corrido en staging, los
    números se anotan acá abajo. En producción lo corre el dueño, o se corre en el despliegue, antes de F8.
  - **Riesgo**: ninguno, no escribe.
  - ✅ **Verificado 2026-12-16**: en la base local del navegador, con 2 publicaciones a cotizar y 1 trabajo con pago al terminar sembrados a mano
    (y después revertidos), el script da 2 (open 1, pending_approval 1) y 1, igual que el `SELECT count(*)`. **Staging y producción no se
    pueden consultar desde esta sesión**: el script se agregó al despliegue de los dos entornos (paso de solo lectura) y los números salen en el
    registro del próximo despliegue. Paridad de workflows 17/17.

---

## Bloque B — «Acepta contraofertas» (F1) · necesita A

- [x] **T3 — Regla única para ofrecer otro precio** · `shared/jobs/precioDelLugar.ts`, `server/routes/proposals.ts` (alta ~537), `server/routes/quotes.ts` (crear ~146, contraofertar ~630)
  - Una función compartida «¿esta publicación acepta este precio?» que usan la postulación y la cotización formal. Con «no», una cotización
    formal por otro monto se rechaza igual que una postulación (hoy no se mira).
  - **Verificación**: integración (criterio 5): con «no», postulación con otro monto → 400 y cotización formal con otro total → 400; con «sí»,
    las dos se aceptan; con el monto exacto se aceptan siempre.
  - **Riesgo**: rechazar cotizaciones que hoy se aceptan en publicaciones con «no». Es lo buscado. Las cotizaciones ya enviadas no se tocan.
  - ✅ **Verificado 2026-12-16**: `aceptaContraofertas.test.ts` **antes 3/6** (con el código sin cambiar, la cotización formal por otro total entraba con
    «no») → **después 6/6** (con «no», postulación y cotización por otro monto → 400 `SIN_CONTRAOFERTAS`, el borrador se guarda pero no se envía; el
    precio publicado —también el de un lugar en un equipo de 2— entra; con «sí», entran las dos). Cotizaciones, postulaciones y D2: 14 archivos,
    133/133. La contraoferta del **cliente** a una cotización recibida no se frena: la opción es sobre lo que ofrecen los trabajadores.

- [x] **T4 — La opción al crear (web y móvil)** · `client/pages/CreateContractScreen.tsx`, `mobile/app/create-job.tsx`, `server/routes/jobs.ts` (crear ~1344)
  - El tilde «Acepta contraofertas (con otro monto o con una cotización)» al crear, arrancando en sí (C2). El texto de ayuda explica las dos
    maneras. Editar ya lo tiene; se le cambia el texto para que diga lo mismo.
  - **Verificación**: navegador (criterio 4): crear con «no» → la publicación queda con «no» y editar lo muestra destildado; móvil: prueba de
    la pantalla con el tilde.
  - **Riesgo**: que un formulario viejo sin el campo quede en «no». Mitigación: sin el campo el servidor deja «sí», como hoy.
  - **Hallazgo (art. III)**: la web **ya tenía** la casilla al crear; lo que faltaba era el celular, al crear y al editar
    (`mobile/app/job/edit/[id].tsx` se sumó a la tarea). Corregidos spec y plan. El servidor no cambió.
  - ✅ **Verificado 2026-12-16**: rótulo y ayuda comunes en `shared/jobs/precioDelLugar.ts`, usados por web (i18n es/en) y celular. Celular:
    `aceptaContraofertas.test.ts` **antes 3/3 fallan → después 3/3** (casilla en crear y editar, se envía `allowCounterOffers`, por defecto sí);
    `tsc` del celular limpio y su jest completo 39 suites, 508/508. Navegador: `contraofertas-008.spec.ts` 2/2 (crear con «no» → la base guarda
    `false` y editar muestra la casilla destildada; sin tocarla queda `true`). `A-publicar-y-pagar` 14/14. `tsc` web limpio.

- [x] **T5 — Filtro de búsqueda «acepta contraofertas»** · `server/routes/jobs.ts` (listado ~150–280), `client/components/SearchBar.tsx`, `client/pages/Index.tsx`, `mobile/app/(tabs)/search.tsx`
  - Parámetro nuevo del listado. Tildado, solo publicaciones con «sí»; sin tildar, todas.
  - **Verificación**: integración (criterio 17): dos publicaciones, una con cada valor; con el filtro sale una, sin el filtro salen las dos.
    Navegador: tildar y ver la lista cambiar.
  - **Riesgo**: romper otros filtros del listado. Mitigación: las pruebas actuales del listado se corren enteras.
  - ✅ **Verificado 2026-12-16**: parámetro `acceptsCounterOffers=1` en `GET /api/jobs` (entra en la clave de la caché). Integración
    `listadoPublicoDeTrabajos.test.ts` **antes 17/18 → después 18/18** (con el filtro sale solo la que dice sí; sin él o con `0`, las dos).
    Listado y búsqueda: 5 archivos, 84/84. Web: casilla en «Filtros», cuenta como filtro activo y «Limpiar» la saca. Navegador
    `contraofertas-008.spec.ts` 3/3 (tildar oculta la que dice no, destildar la vuelve a mostrar). Celular: casilla en la pestaña Trabajos,
    `busquedaEnLaAppRender` **antes 12/13 → después 13/13**; jest del celular 509/509, `tsc` limpio. Unitarias web 2817 (+1 omitida).

---

## Bloque C — Sacar «a cotizar» (F2) · necesita B

- [x] **T6 — Crear sin precio se rechaza** · `server/routes/jobs.ts` (crear), `shared/jobs/modalidadDePrecio.ts`
  - Pedir modo «a cotizar» o precio 0 → 400 «Poné un precio: todas las publicaciones tienen precio base» (D7, también para una app vieja).
  - **Verificación**: integración (criterios 1 y 3).
  - **Riesgo**: pruebas que publican a cotizar caen. Se actualizan en T7.
  - ✅ **Verificado 2026-12-16**: `precioBaseObligatorio.test.ts` **antes 4/5 fallan → después 5/5** (modo a cotizar con o sin precio, sin precio
    y precio 0 → 400 `PRECIO_OBLIGATORIO` «Poné un precio: todas las publicaciones tienen precio base.» y no se crea nada; con precio, 201 fijo).
    Los 7 archivos que publican por la ruta más D2: 71/73; caen solo los 2 casos de `aCotizarUnTrabajador.test.ts` que crean a cotizar
    (esperado: ese archivo sale en T7). **Anotado para T9**: con el módulo de pago al terminar encendido, la ruta todavía convierte el pedido en
    «a cotizar» (precio 0) después de este control; se va con T9.

- [x] **T7 — Borrar las ramas de «a cotizar»** · los 42 archivos de la lista del plan (servidor, web, compartido, móvil), más los 12 archivos de prueba
  - Se borran el modo, los textos («A cotizar», «Precio a definir», «No pagás nada todavía»), el límite de un trabajador
    (`A_COTIZAR_UN_TRABAJADOR`) y las ramas de pago a $0. El código deja de **leer** la columna, pero la columna queda hasta T17.
  - **Verificación**: `grep` de `pricingMode`, `esACotizar`, `'quote'` en código de la app = 0; tsc limpio; unitarias, integración y modelos
    completas; T1 en verde.
  - **Riesgo**: alto. Cambiar una cuenta de dinero al sacar una rama. Mitigación: T1 corre en cada paso, y la tarea se hace por carpetas
    (compartido → servidor → web → móvil) con las suites entre cada una.
  - ✅ **Verificado 2026-12-16**: 41 archivos de la app (compartido, servidor, web y celular) sin la modalidad: crear nace siempre en borrador
    esperando el pago; sin «A cotizar», «Precio a definir», «No pagás nada todavía», `A_COTIZAR_UN_TRABAJADOR` ni las ramas de pago a $0
    (resumen, detalle y estado de la publicación, panel, padrones, expediente). `shared/jobs/modalidadDePrecio.ts` queda con el precio y el
    rechazo de T6. El código no lee ni escribe `pricing_mode`; quedan a propósito: el modelo (la columna, hasta T17), `ensureSchema` (T17), el
    script de conteo de T2 y el rechazo del modo viejo (D7). Pruebas: se borran 3 archivos que solo probaban «a cotizar»
    (`aCotizarSinDeudaFicticia`, `aCotizarSinPrecioCero`, `aCotizarUnTrabajador`); 16 se ajustan (sin `pricingMode`, precio real). En
    `correoConfirmado` el caso pasaba de casualidad (con «a cotizar» ahora es 400 y caía en un `else`): queda exigiendo 201 en borrador.
    Resultados: `tsc` web y celular limpios; eslint 0 errores; unitarias 2805 (+1 omitida); modelos 203/203; integración completa 231
    archivos, **2534/2534**; D2 43/43 (también después de cada carpeta); celular 509/509. Navegador: `contraofertas-008` 3/3,
    `A-publicar-y-pagar`, `cambio-de-presupuesto` y `botones-que-faltaban` 24/25 en la tanda, y A14 pasa sola (falló una vez con la
    integración corriendo en paralelo: un botón que tardó en habilitarse; se anota como intermitente). Hallazgos en el plan, «Anotado
    durante la implementación».

- [x] **T8 — Limpiar staging** · `server/scripts/borrarACotizarDeStaging.ts` (nuevo)
  - Borra las publicaciones a cotizar con sus postulaciones, cotizaciones y conversaciones. Sin `--borrar` solo lista; se niega a correr con
    `NODE_ENV=production` o contra la base de producción.
  - **Verificación**: en la base de pruebas, el listado coincide con un `SELECT`, y con `--borrar` el conteo de T2 da 0. Se corre en staging
    después de desplegar el bloque C.
  - **Riesgo**: borrar algo que no era a cotizar. Mitigación: el filtro es solo por la modalidad, y la lista se revisa antes de `--borrar`.
  - **Ajuste**: staging corre con `NODE_ENV=production` (ecosystem de staging), así que negarse por `NODE_ENV` le impedía correr justo ahí.
    La guarda es por la base: solo corre si el nombre dice staging o pruebas, y nunca con `doapp` (la de producción, la misma que usa
    `guardaDeStaging`). Una a cotizar con contrato o pago no se borra: se lista aparte para mirarla a mano.
  - **Cómo se corre en staging**: cada deploy de staging la lista (solo números e ids); borra únicamente si el deploy se lanza a mano con
    «borrar_a_cotizar» tildado, y después vuelve a contar (T2).
  - ✅ **Verificado 2026-12-16** (en la base de pruebas): `borrarACotizarDeStaging.test.ts` 4/4: con `doapp` se niega y no toca nada; sin
    `--borrar` lo listado coincide con el `SELECT` y no borra; con `--borrar` se va la a cotizar con sus cotizaciones, postulaciones,
    conversación y mensajes, y quedan intactas la de precio fijo (con sus hijos) y la a cotizar con contrato; el conteo de T2 da 0 cuando no
    queda ninguna. Por consola contra `doapp_e2e`: lista 0; contra `doapp`: se niega. Paridad y workflows 18/18. **En staging (2026-12-16)**:
    el despliegue de `5edf813` contó 12 a cotizar (2 abiertas, 5 pausadas, 5 suspendidas), todas borrables, y 0 de pago al terminar con el
    módulo apagado. Con el despliegue manual con «borrar_a_cotizar» (corrida 49912916255) se borraron las 12 y el conteo dio 0 en todo:
    «No queda nada de las modalidades viejas». Producción no se tocó.

---

## Bloque D — Sacar «pago al terminar» (F3) · necesita C

- [x] **T9 — Borrar el circuito** · `server/services/pagoAlTerminar.ts`, `server/jobs/vencerOrdenesDePago.ts`, `server/routes/paymentOrders.ts`, `server/index.ts` (~434), `server/routes/admin/modules.ts`, `server/routes/disputes.ts` (~123), `server/routes/balance.ts`, `server/routes/webhooks.ts`, `shared/pagos/modoDePago.ts`, `shared/pagos/tiposDePago.ts`, `shared/constants/modulos.ts`, `shared/reglas/puertasDelContrato.ts`, componentes `OrdenDePago`, `AvisoSinProteccion`, `BotonReclamo`, `ComoFuncionaElPago` (web y móvil) y las pantallas que los usan, `mobile/services/pagos.ts`, más los 5 archivos de prueba y los 3 de la app móvil
  - Un pedido con ese modo (app vieja) se ignora y sale con protección. El modo de pago de trabajos y contratos deja de leerse; las columnas
    quedan hasta T17.
  - **Verificación**: `grep` de `on_completion`, `pagoAlTerminar`, `paymentMode` en código de la app = 0 (salvo la migración); el panel de
    módulos no lo lista (criterio 10); suites completas; T1 en verde.
  - **Riesgo**: que un contrato viejo de ese modo quede sin pantalla. Mitigación: T2 tiene que dar 0 en staging y en producción antes de
    desplegar; si no da 0, se para.
  - **Hecho (2026-12-16, `7c2a1f4`)**: fuera el servicio, las rutas de órdenes, la tarea que las vencía, las ramas del webhook, del reclamo
    y de la publicación, la contraseña de acción del modo, los componentes (web y celular), la pantalla de órdenes del panel y la opción al
    crear. El panel no lista ni deja ver o cambiar el módulo viejo aunque su fila siga (`MODULOS_RETIRADOS`). La sección 19 ya no entra en
    los términos (texto en T16; el plazo quedó fijo en 7 hasta entonces). Columnas y `ensureSchema` quedan para T17.
    **Verificación**: `grep` en código de la app = sólo lo esperado (columnas y `ensureSchema` → T17, script de conteo, lista de retirados,
    pruebas). `pagoAlTerminarRetirado` antes 0/4, después 4/4 (pedido viejo sale con protección; el panel no lo lista ni deja cambiarlo; la
    app no monta las órdenes). tsc web y celular limpios; lint web 0 errores; unitarias 187/187 (2776); modelos 203/203; integración
    232/232 archivos (2535); celular 509/509. Se borraron `pagoAlTerminar.test.ts` y `reclamoSinPago.test.ts`. **Falta**: T2 en 0 en staging
    y en producción antes de desplegarla (no se mezcla a staging hasta entonces). Anotado en el plan: «Reportar» en la lista web.

---

## Bloque E — Adónde va una publicación pagada (F4) · necesita D

- [x] **T10 — Marca «revisada»** · migración nueva `jobs.reviewed_at` y `jobs.reviewed_by_id` (nulos), `server/models/sql/Job.model.ts`
  - Rellena como revisadas las publicaciones que ya pasaron por un administrador (todo lo que no está esperando pago ni aprobación), para que la
    lista arranque vacía. `down` borra las dos columnas.
  - **Verificación**: migración ida y vuelta en una base con el esquema actual; después de la ida, 0 publicaciones abiertas «sin revisar».
  - **Riesgo**: bajo, son columnas nuevas y nulas.
  - **Hecho (2026-12-16)**, con un cambio anotado en el plan: las columnas ya existían (`reviewed_at`, `reviewed_by`), así que no se crean; la
    migración `20261216120000-publicaciones-revisadas.cjs` solo rellena (`reviewed_at = created_at`, sin revisor, en abiertas, en curso,
    terminadas, pausadas y suspendidas) y su `down` deshace exactamente eso. Comentario del significado en `Job.model.ts`.
    **Verificación**: `migracionPublicacionesRevisadas` (nueva; antes no podía correr) 2/2: ida dos veces, marca las publicadas, no toca
    borrador, esperando pago o aprobación, canceladas ni las que ya tenían revisor, no mueve `COALESCE(reviewed_at, created_at)`, y deja 0
    abiertas sin revisar en la base; vuelta deshace solo lo suyo. tsc limpio; unitarias 187/187. En una base nueva queda anotada como
    aplicada (`crearBaseNueva`); el paso de CI «deshacer la última migración» corre su `down`/`up`.

- [x] **T11 — Regla única del destino** · `shared/jobs/destinoDeLaPublicacionPagada.ts` (nueva), `server/routes/webhooks.ts` (~934), `server/routes/payments.ts` (~1062, ~1157), `server/services/creditoDePublicacion.ts` (~344), `server/services/aumentoDePrecio.ts` (~302)
  - Mercado Pago verificado → publicada y sin revisar; otro medio → pendiente de aprobación; módulo de aprobación encendido → todas pendientes
    (freno). El aumento pagado por Mercado Pago sigue la misma regla. Arregla que el aviso de Mercado Pago ignore el módulo.
  - **Verificación**: integración (criterio 20) con el gemelo de Mercado Pago: pagar → en el muro, sin revisar; transferencia → no aparece
    hasta aprobar; con el módulo encendido → Mercado Pago también espera. La prueba de navegador A15 se actualiza al significado nuevo. La prueba de navegador A7 («pagar y cerrar la pestaña antes de volver») hoy acepta «en revisión o publicada»; se ajusta para exigir **publicada y sin revisar** solo con el aviso de Mercado Pago, sin que el cliente vuelva.
  - **Riesgo**: que una publicación pague y no aparezca, o aparezca sin pagar. Mitigación: la prueba cubre los 5 lugares, uno por uno.
  - **Hecho (2026-12-17)**: regla `shared/jobs/destinoDeLaPublicacionPagada.ts` y servicio único `server/services/publicacionPagada.ts`
    (estado con UPDATE condicional, «sin revisar», avisos). Lo usan la vuelta del pago y el aviso de Mercado Pago, que vuelve a confirmar
    publicaciones (salió de `TIPOS_QUE_CONFIRMA_EL_RETORNO`) con el mismo reclamo atómico; saldo y transferencia, a aprobación. El freno arranca
    apagado (semilla y lectura sin fila); el aumento pagado por Mercado Pago se aplica al volver y queda «sin revisar». Dos hallazgos
    corregidos dentro de la tarea (plan, «Anotado durante la implementación»): reactivar salteaba la revisión con el freno apagado, y el aviso
    al administrador por un pago en cuotas salía dos veces.
  - **Verificación**: integración nueva `destinoDeLaPublicacionPagada` antes 3/9 (pasaban freno encendido, transferencia y saldo), después
    11/11 (sumó los dos casos de cuotas). Unitarias 189/189 (2792, con la regla nueva y la de reactivar). Integración completa 232/232 archivos
    salvo `cicloDeLaPublicacion` (2 casos del hallazgo de reactivar); corregido, ese archivo y los 8 que reactivan 104/104. Navegador:
    `A-publicar-y-pagar` (A1, A2, A5, A7, A10, A14, A15 reescritas), `tiempo-real` M12 y `pago-con-saldo-en-el-panel` 17/18 en tanda; la
    que falló fue A14, la intermitente ya anotada (el servidor la dejó bien en revisión, la pantalla tardó), y sola 2/2. A7 exige ahora
    «publicada y sin revisar» solo con el aviso automático. No se corrió A7 contra el código viejo (la integración cubre ese antes).

- [x] **T12 — Lista «sin revisar» y comprobantes** · `server/routes/admin/jobs.ts` (ruta nueva «marcar revisada»), `client/pages/admin/JobManager.tsx`, `server/routes/payments.ts` (subir comprobante ~1773)
  - Lista y filtro «Sin revisar» en Publicaciones, con «Marcar revisada», pausar y rechazar, que ya existen. El registro de la operación de
    Mercado Pago (número, monto, fecha, controles) se ve como comprobante. Con tarjeta, el cliente puede subir un comprobante opcional y el
    administrador también puede subir uno. Hoy la subida rechaza los pagos ya procesados (409): se habilita para Mercado Pago como **agregado**,
    sin cambiar el estado del pago.
  - **Verificación**: integración (criterios 12 y 13): subir con tarjeta no cambia el estado del pago ni de la publicación; marcar revisada la
    saca de la lista y queda en auditoría con quién y cuándo. Navegador: la lista, el comprobante de Mercado Pago a la vista y la subida opcional.
  - **Riesgo**: que la excepción a la regla «pago procesado no admite comprobante» abra la puerta a cambiar un pago por transferencia. Mitigación:
    la excepción es solo para Mercado Pago, solo agrega, y hay una prueba que lo comprueba con una transferencia.
  - ✅ **Verificado 2026-12-17**: `publicacionesSinRevisar.test.ts`: antes 2/9 (7 fallaban), después 9/9. Cubre la lista y el contador «sin revisar»,
    «Marcar revisada» con asiento `job.reviewed` (quién y cuándo; una segunda vez no pisa ni repite), soporte 403, en espera 409, el viejo
    «Marcarme como revisor» ya no existe (404), el registro de Mercado Pago en el detalle (equipo y dueño) y en la fila, el comprobante opcional
    (201, el pago sigue `completed` y la publicación `open`, guardado inactivo) y la transferencia procesada que sigue con 409. Integración
    relacionada (17 archivos del panel, pagos y comprobantes) 185/185; unitarias 2792; tipos y lint limpios. Navegador:
    `publicaciones-sin-revisar.spec.ts` (detalle con el registro de Mercado Pago, subida opcional, tarjeta «Sin revisar», registro en la fila y
    «Marcar revisada») más A y B: 20/20. La subida del equipo ya existía para cualquier pago («Agregar comprobante»), sin cambios.

---

## Bloque F — Equipo (F5) · necesita B

- [x] **T13 — Pago total, reparto y «tu parte»** · `client/pages/JobDetail.tsx`, `client/pages/JobApplicationSummary.tsx`, `mobile/app/job/[id].tsx`, `mobile/app/job/apply/[id].tsx`, `shared/jobs/plazasSinCubrir.ts`
  - La ficha de un equipo muestra el pago total, cuánto es cada parte y qué pasa con los lugares sin cubrir (D10). Al ofertar, «Tu parte es $X;
    tu oferta es solo por tu parte». Si se quiere pagar distinto, la ficha lo dice: es otro trabajo.
  - **Verificación**: navegador (criterio 19) con un equipo de 2 en escritorio y celular; prueba de la pantalla móvil.
  - **Riesgo**: bajo, son textos con datos que ya existen.
  - ✅ **Verificado 2026-12-17**: textos en `shared/jobs/plazasSinCubrir.ts` (pago total y parte, sin cubrir con equipo completo → saldo a favor,
    «para pagar distinto, otro trabajo», «tu parte»): unitarias antes 4 fallaban, después 14/14; celular antes 2 fallaban, después 516/516.
    Navegador `equipo-pago-total-y-tu-parte.spec.ts` (equipo de 2, flexible y completo: ficha, postulación y cotización) antes fallaba en
    escritorio y celular, después 2/2; los demás recorridos con equipos (regresión 006 y otros 6 archivos) 28/28. Unitarias 2796; tipos limpios;
    lint sin advertencias nuevas. Se sacó «si al elegirte el cliente reparte distinto» (web y celular): con T14 no hay montos a medida.

- [x] **T14 — Sin montos a medida por trabajador** · `server/routes/proposals.ts` (aprobar)
  - La API de aprobar deja de aceptar un monto a medida por trabajador: el monto es el de la parte o el de su oferta. Ninguna pantalla lo usa
    (comprobado). El dueño confirmó sacarlo (2026-12-16).
  - **Verificación**: integración: aprobar mandando un monto a medida → se ignora y el contrato sale con el monto de la parte o de la oferta.
  - **Riesgo**: que algún script o prueba lo use. Mitigación: `grep` antes de borrar.
  - ✅ **Verificado 2026-12-17**: `grep` sin usos del pedido en pantallas, celular, scripts ni pruebas. `sinMontoAMedida.test.ts` antes 0/3, después
    3/3 (un monto a medida se ignora: sale la parte o la oferta, y ya no frena con «excede el presupuesto restante»). Integración de postular,
    aprobar, cotizar y equipos (17 archivos) 161/161; tipos y lint limpios. Sin oferta, el contrato sale con la parte (antes, con el total).
    La columna `allocatedAmount` del contrato queda: la usan el reparto, los cobros y los cambios de presupuesto (no es el monto a medida).

---

## Bloque G — Filtros del cliente (F6) · sin dependencias

- [x] **T15 — Filtrar postulados y ofertas** · `client/pages/JobDetail.tsx` (lista de postulaciones), `mobile/app/proposals/[id].tsx` o la pantalla móvil equivalente
  - En la pantalla, sin cambiar el servidor:
    - Postulados: por puntaje mínimo y por profesión.
    - Ofertas (con otro monto o con cotización): por rango de precio, puntaje y profesión.
  - **Verificación**: navegador (criterio 18): 3 postulados de distinto puntaje, profesión y monto; cada filtro deja los que corresponde.
  - **Riesgo**: bajo.
  - ✅ **Verificado 2026-12-17**: regla única en `shared/jobs/filtrosDePostulaciones.ts` (tipo, puntaje mínimo, profesión y rango sobre lo que
    pide cada uno, la cotización si cotizó; en un equipo, pedir la parte no es oferta): unitarias antes 0/6, después 6/6. Web
    (`FiltrosDePostulaciones`, con «Mostrando X de N», «Limpiar filtros» y «Nadie cumple estos filtros») y celular (mismo filtro en la ficha):
    navegador `filtros-de-postulaciones.spec.ts` con el código viejo falla, con el nuevo pasa, más contraofertas, un solo chat, estados y
    cotizar 12/12; celular 518/518 (prueba de pantalla nueva 2/2); unitarias 2802; tipos limpios. La pantalla del celular usa la regla
    pero el navegador solo recorre la web. De paso en esa lista del celular: el nombre de quien se postula salía «Usuario» (el servidor
    lo manda como `freelancer`, la app leía `doer`); se lee de los dos.

---

## Bloque H — Textos y términos (F7) · necesita C, D y E

- [x] **T16 — Términos y ayuda** · `shared/legal/terms.es.ts`, `shared/legal/terms.en.ts`, `shared/legal/terms.structure.ts`, `client/content/ayudas.ts`, `client/pages/admin/manualContenido.ts`, plantillas de correo que lo nombren
  - 6.4 reescrito sin modalidades; 6.6 y sección 19 fuera; 7.9 y 7.12 con los dos plazos de hoy (D11) y «siempre saldo a favor, retiro desde
    la vista de saldo»; sube la versión y se avisa a los usuarios.
  - **Verificación**: criterio 15, búsqueda de «a cotizar», «pago al terminar», «quote», «pay on completion» en contenido público y móvil = 0
    fuera del historial; prueba de términos actualizada.
  - **Riesgo**: dejar una referencia cruzada rota (otro punto que cite el 6.6 o el 19). Mitigación: buscar los números de punto citados.
  - ✅ **Verificado 2026-12-17**: 6.4 reescrito (toda publicación tiene precio, contraofertas solo si se aceptan, en un equipo partes iguales);
    6.6 «sin contenido» para no renumerar (6.8 y 6.9 se citan en 18 lugares); sección 19 fuera, con `TERMS_PAGO_AL_TERMINAR_KEYS` y
    `DIAS_ORDEN`; 7.9 (el sobrante de una oferta menor o de una baja va siempre a saldo y se retira desde la vista de saldo; la cancelación
    sigue con sus dos vías, como hace el código) y 7.12 con los dos plazos de hoy (D11), en español e inglés; fecha 17/12/2026 y aviso
    versión 3 en `cambiosDePoliticas.ts` (cartel a las cuentas existentes; el correo se manda aparte desde `/admin/correos`, ver lista de
    salida). Búsqueda de «a cotizar», «pago al terminar», «open to quotes», «pay on completion» en contenido público, ayuda, manual, correos
    y celular: 0 fuera de comentarios y de los scripts de conteo del administrador; se corrigió un texto suelto en
    `situacionParaLaPersona.ts`. Pruebas de términos: antes 6 fallaban, después 16/16; términos sincronizados y momentos 113/113;
    integración de avisos 37/37; navegador `terminos-008.spec.ts` 2/2 (escritorio y celular; es nueva, no se corrió con el texto viejo);
    unitarias 2804; celular 518/518; tipos limpios. Hallazgo anotado en el plan: `pauseStaleJobs` sigue y no hace nada.

---

## Bloque I — Borrar las columnas viejas (F8) · en un despliegue aparte, después de A–H en staging

- [x] **T17 — Migración y esquema al arrancar** · migración nueva, `server/config/ensureSchema.ts` (~181–220 y ~382), `server/models/sql/Job.model.ts`, `server/models/sql/Contract.model.ts`
  - Borra `jobs.pricing_mode`, `jobs.payment_mode` y `contracts.payment_mode`. Se niega si queda alguna fila a cotizar o con «pago al
    terminar». `down` las recrea con su valor de siempre. El esquema al arrancar deja de crearlas, con una prueba que falla si vuelven. El
    valor del tipo de pago queda (Postgres no lo saca) y se anota.
  - **Verificación**: ida y vuelta en una base con el esquema actual; con una fila a cotizar sembrada, la ida falla con un mensaje claro;
    reiniciar el servidor no las vuelve a crear; suites completas.
  - **Riesgo**: que corra con código viejo todavía desplegado. Mitigación: va en un despliegue posterior a A–H.
  - ✅ **Verificado 2026-12-17**: `migrations/20261217100000-borrar-modalidades-viejas.cjs` (las tres juntas en una transacción; se niega con
    «quedan N publicaciones a cotizar / contratos con pago al terminar… No se cambió nada»; se puede repetir; `down` las recrea con 'fixed' y
    'escrow'). Campos fuera de `Job` y `Contract`; `ensureSchema` ya no crea las columnas ni agrega 'on_completion' al tipo de pago (el valor
    que ya existe queda: Postgres no lo saca). `migracionBorrarModalidadesViejas.test.ts`: antes 3/6, después 6/6 (ida y vuelta, se niega con
    una a cotizar y con un contrato de pago al terminar, el código crea y lee trabajos y contratos sin las columnas, el esquema al arrancar no
    las vuelve a crear). Integración completa: todo pasa salvo `borrarACotizarDeStaging` (sembraba «a cotizar» sin la columna: ahora la
    recrea con el `down`); los archivos que fallaron por correr dos pruebas a la vez sobre la misma base pasan solos (82/82). Unitarias 2804;
    navegador A, B y regresión 006 25/25; tipos y lint limpios.
  - **Despliegue**: la migración corre con el `db:migrate` del despliegue. Para respetar «I en un despliegue aparte», primero se mezcla a
    staging hasta el commit de T16 y, cuando eso anda, el de T17 (lista de salida 4.8).

---

## Cierre (F9)

- [x] **T18a — Segunda puerta de la transferencia (criterio 11)** · `server/routes/admin/jobs.ts` (aprobar publicación)
  - Hallado en la verificación de cierre: el criterio 11 no estaba en ninguna tarea. La primera puerta (sin comprobante no pasa a revisión)
    ya estaba. La segunda no: con el comprobante subido pero sin aprobar, la publicación queda «pendiente de aprobación» con el pago sin
    confirmar, y `PUT /admin/jobs/:id/status` la aprobaba igual (200, al muro, `publicationPaid` en falso). Ahora responde 409
    `PAGO_SIN_APROBAR` con el motivo; aprobar el comprobante sigue siendo lo que la publica. Mercado Pago con el freno encendido y el saldo
    llegan a «pendiente de aprobación» ya pagados y no cambian.
  - ✅ **Verificado 2026-12-17**: `puertasDeLaTransferencia.test.ts` (nueva): antes 1/3, después 3/3. Dos pruebas armaban justo el caso del
    hueco (una publicación «pendiente de aprobación» sin pagar) y se corrigieron al caso real, pagada: `aprobarConPlazoVencido` y
    `adminTrabajos` (24/24). Relacionadas (aprobación, destino, sin revisar, pago propio, papelera, expediente) 52/52 y 49/49; tipos limpios.
    Las pantallas que aprueban (Publicaciones y Pagos pendientes) ya muestran el `message` del servidor.


- [x] **T18b — Borrar la pausa automática (`pauseStaleJobs`)** · `server/jobs/pauseStaleJobs.ts` (borrado), `server/index.ts`,
  `shared/constants/policies.ts`, `server/services/quotePayment.ts`, `server/routes/admin/jobs.ts` (tablero), `client/pages/admin/JobBoard.tsx`,
  `client/pages/admin/manualContenido.ts`, `client/pages/CreateContractScreen.tsx`
  - Decisión del dueño (2026-12-17): se borra. Pausaba las publicaciones abiertas **sin pagar** con 10 días hábiles sin postulación
    aceptada; con 008 no queda ninguna, así que no hacía nada. La columna `paused_for_inactivity_at` y «Reanudar» quedan por si hay alguna
    pausada de antes.
  - Lo que arrastraba: el plazo lo sigue usando el tablero del panel para marcar las trabadas (la constante pasa a llamarse
    `DIAS_HABILES_PARA_MARCAR_TRABADA`). El estado «Pagada fantasma» ya no distinguía nada (toda abierta está pagada): una vencida dice si
    nadie se postuló o si el cliente no eligió, sin «se va a pausar en la próxima corrida». La pantalla de crear decía «al abonar, tu
    trabajo no se pausa por inactividad»: ahora «una vez paga, queda publicada hasta que la canceles». El tablero habla de postulaciones.
  - ✅ **Verificado 2026-12-17**: `panelDePublicaciones.test.ts` con un caso nuevo (dos vencidas pagadas): antes 2/3 (salía «pagada
    fantasma»), después 3/3; `estadisticasDeTrabajos` 3/3; unitarias 2804; tipos limpios.

- [x] **T18c — Renumerar la sección 6 de los términos** · `shared/legal/terms.es.ts`, `terms.en.ts`, `terms.structure.ts`, `privacy.es.ts`,
  `privacy.en.ts`, `cambiosDePoliticas.ts` y las citas en código y pruebas
  - Decisión del dueño (2026-12-17): renumerar en vez de dejar el 6.6 «sin contenido». Sale el 6.6; reseñas pasa a 6.6, fotos de los trabajos
    a 6.7 y cambio de presupuesto a 6.8 (claves `s6p6`–`s6p8`). La sección 19 era la última: no corre nada. Las citas a «6.8» (fotos) pasan
    a «6.7»: privacidad (web y documento), la ficha del contrato, los momentos y comentarios del servidor. El aviso de la versión 3 (todavía
    no salió) lo explica en un punto. El aviso de la versión 1 es historial y queda como se dijo.
  - ✅ **Verificado 2026-12-17**: `terms.test.ts` (la sección 6 va del 6.1 al 6.8 sin huecos en los dos idiomas), `terminosSincronizados`,
    `ventanaRating`: unitarias 2804. Navegador `terminos-008.spec.ts` (6.6 reseñas, 6.7 fotos, 6.8 presupuesto, sin «Sin contenido» ni 6.9),
    escritorio y celular 2/2.

- [x] **T18d — «Que quede todo bien hecho»: lo que la verificación tapaba** (pedido del dueño, 2026-12-17)
  - **Pago que no coincide (error real)**: con la máquina cargada, el aviso de Mercado Pago pasaba el pago a revisión en una escritura y
    guardaba el número de la operación en otra; la vuelta del cliente que leía en el medio no lo reconocía y mostraba «Error al capturar el
    pago… contactá a soporte» en vez de «quedó en revisión, no pagues de nuevo». Era lo que hacía fallar A12 y A13 en la corrida completa.
    Ahora va todo en una escritura (`server/routes/webhooks.ts`). Prueba nueva en `destinoDeLaPublicacionPagada` que hace la vuelta justo
    entre las dos escrituras: con el código viejo da `PAYMENT_NOT_CAPTURABLE`, con el nuevo `PAYMENT_UNDER_REVIEW` (12/12).
  - **`require` dentro de modelos del servidor (error real, latente)**: `Advertisement`, `MatchingCode`, `PasswordResetToken` y
    `RefreshToken` usaban `require('sequelize').Op`; el servidor corre como módulo ES, donde `require` no existe. Nadie las llama hoy, por
    eso no se veía. Ahora importan `Op`.
  - **Lint en todo el repositorio**: `npm run lint` y el CI (producción y staging) revisan `client`, `server`, `shared` y `tests`, y frenan
    con errores (el del servidor era informativo, `|| true`). Se corrigieron 47 errores: escapes de más en expresiones, `let` que eran
    `const`, un `catch` vacío que ahora deja registro (claves del panel), una autoasignación, un número que perdía precisión, el BOM del CSV
    escrito como `\uFEFF`. Excepciones con motivo: caracteres de control a propósito (se rechazan o se limpian), `require` de migraciones
    en las pruebas de jest, y las fixtures de Playwright.
  - **Las suites terminan solas, sin `--forceExit`**: `cacheService` y el WAF arrancaban un temporizador al importarse que mantenía vivo el
    proceso (ahora `unref`); la integración no cerraba sus conexiones (ahora las cierra el entorno `tests/entornoDeIntegracion.cjs`
    después de todos los `afterAll`, también la del dueño del esquema); dos pruebas salían a internet a buscar la cotización (ahora con
    reemplazo). Las pruebas de integración ya no pueden salir a internet: un `fetch` a otro host falla al instante con el motivo.
  - **Una sola configuración para las pruebas de modelos**: se borró `jest.config.sql.js` (copia vieja que truncaba tablas y cerraba la
    conexión antes de la limpieza de cada archivo: por eso fallaba el cierre de `flujoDinero`). `test:models:watch` y
    `test:models:coverage` reemplazan a `test:sql*`.
  - **Prueba del horario del perfil**: pasar el mouse y mirar se reintentan juntos (si el perfil termina de cargar algo y corre el bloque,
    el mouse queda afuera); suma que el aviso aparece también con el teclado.
  - **Comentarios viejos** que hablaban de «a cotizar» y «pago al terminar» como vigentes: corregidos.
  - **Caché de módulos (error real)**: si una lectura del estado de un módulo (por ejemplo el freno de emergencia) estaba en camino
    cuando el panel lo cambiaba, guardaba el valor viejo por 30 segundos: el freno recién encendido no frenaba. Era lo que hacía fallar
    A14 en la corrida completa. Ahora `olvidarModulos` sube una generación y una lectura vieja no se guarda
    (`server/services/moduleFlags.ts`). Prueba nueva `cacheDeModulos`: con el código viejo 1/2, con el nuevo 2/2.

- [x] **T18e — Aprobar con comprobante, también subido por el administrador** (pedido del dueño, 2026-12-18: «se debe poder aprobar una
  publicación justamente subiendo el comprobante… que el admin pueda subirlo él también, siempre dejando rastro en la historia»)
  - **Antes**: en Publicaciones, «Aprobar» una transferencia sin el pago aprobado daba error (`PAGO_SIN_APROBAR`, T18a) y mandaba a Pagos;
    si el cliente nunca subió el comprobante, la publicación ni siquiera tenía el botón. En el servidor, aprobar un pago de transferencia o
    Binance **sin ningún comprobante** pasaba (D4 dice obligatorio), y aprobar el pago volvía la publicación a «publicada» desde cualquier
    estado (también cancelada o con la cancelación pedida), sin marcarla revisada ni refrescar el muro.
  - **Ahora**: «Aprobar» en Publicaciones abre «Aprobar con comprobante»: muestra el del cliente (con «Ver comprobante») o avisa que no hay,
    y deja subir uno y el número de operación. «Aprobar y publicar» usa la misma aprobación de Pagos (mismos controles, factura y auditoría):
    publica, deja la publicación revisada por quien aprobó y refresca el muro. Sin comprobante del cliente ni archivo no se puede aprobar
    (409 `FALTA_COMPROBANTE`); si el cliente pidió cancelar (409 `CANCELACION_PEDIDA`) o ya no espera el pago (409
    `PUBLICACION_NO_ESPERA_EL_PAGO`) no se toca nada; un `proofUrl` que no salió de la subida del panel se rechaza (400).
  - **Historia**: el comprobante que sube el administrador deja `payment.proof_upload` en la auditoría y el expediente lo muestra en la
    cronología como «Comprobante subido por un administrador», con quién; «Pago aprobado» y «Revisada por un administrador» dicen quién aprobó.
  - Regla compartida: `shared/pagos/aprobacionConComprobante.ts` (la usan el servidor y el botón).
  - ✅ **Verificado 2026-12-18**: `aprobarConComprobante.test.ts` **antes 1/5** (solo pasaba el caso del comprobante del cliente) →
    **después 5/5**. Cuatro pruebas de antes aprobaban transferencias sin comprobante: ahora lo suben como el cliente
    (`subirComprobanteDelCliente`), sin cambiar lo que prueban. Las 70 pruebas de integración de pagos, publicaciones y expediente: 733/733.
    Navegador nuevo `aprobar-con-comprobante-008`: el cliente no sube el comprobante, el administrador lo sube desde Publicaciones, queda
    publicada, revisada y aprobada por él, y la cronología lo cuenta (1/1).
    Suites completas después del cambio: integración 2579/2579 (10 tandas, ninguna «did not exit»), navegador 135/135, unitarias 2804,
    tipos limpios y lint 0 errores. En una corrida intermedia A15 falló una vez por tiempo (la pantalla de pago exitoso se va sola a los
    15 s y la prueba estaba cerrando el cartel de avisos); el trabajo quedó bien «En revisión», sola pasa 3/3 y la corrida final la pasó.
  - **Error que destapó la prueba del navegador (corregido, es parte de que la ventana funcione)**: la pantalla de Publicaciones del panel
    se recargaba con cada publicación que cambiaba en cualquier lado (aviso en vivo) y, mientras, reemplazaba toda la pantalla por la ruedita:
    la ventana abierta perdía el archivo elegido (también se perdía un rechazo a medio escribir). Con la corrida completa la prueba nueva
    quedaba con «Aprobar y publicar» apagado. Ahora la ruedita es solo al entrar o al cambiar el filtro; lo demás recarga por detrás, y si
    dos respuestas llegan desordenadas gana la última.
  - **CI de staging**: la primera vez falló `webhooksMercadoPago` (3 casos, ninguno tocado acá). Era la prueba: el aviso de Mercado Pago se
    contesta y se procesa después, y la prueba miraba las notificaciones apenas cambiaba el estado del pago (llegan un instante después);
    el aviso tardío caía en la prueba siguiente. Ahora cada una espera lo que mira (estado, avisos y correo). Local 23/23 tres veces con la
    máquina cargada.
  - 🔎 **Hallazgo aparte (artículo VIII, sin tocar)**: pagar una **publicación** con **Binance** no tiene camino propio en el servidor
    (`/api/payments/create-order` solo separa la transferencia): cae en el de Mercado Pago y el pago queda registrado como Mercado Pago, con
    el comprobante de Binance subido encima. La pantalla de pago sí ofrece Binance. El aumento de presupuesto sí lo separa bien. → **resuelto en T18f**.

- [x] **T18f — Publicar pagando con Binance** (pedido del dueño, 2026-12-18: «pago por Binance debe visualizar los datos de pago, luego
  subir comprobante, ahí el admin aprueba»)
  - **Antes**: elegir Binance para una publicación caía en el camino de Mercado Pago (se creaba una orden de Mercado Pago y el pago quedaba
    registrado como Mercado Pago, con el comprobante de Binance subido encima). El servidor no pedía el ID de la operación de Binance ni
    miraba si se repetía (el ID se guarda cifrado y no se podía comparar). Sin ID de Binance cargado, la pantalla no mostraba a dónde pagar y
    dejaba seguir igual.
  - **Ahora**: elegir Binance crea un pago **de Binance** esperando el comprobante (como la transferencia) y devuelve los datos; la pantalla
    muestra el ID de Binance de DOAPP, el QR, el alias y el monto en USDT. Quien paga carga su ID de Binance, el ID de la operación y la
    captura; la publicación queda «pendiente de aprobación» y el administrador la aprueba con el comprobante (T18e). Sin ID de Binance
    cargado: 503 `BINANCE_NO_DISPONIBLE` (también en el aumento de presupuesto) y la pantalla lo dice antes de pagar.
  - **Operación repetida**: el comprobante exige el ID de la operación (400 `DATOS_DE_BINANCE_INVALIDOS`) y no puede figurar en otro pago
    (409 `NUMERO_DE_OPERACION_REPETIDO`). Como el ID va cifrado, se compara su **huella** (HMAC con la clave del servidor, igual que el DNI
    en la spec 001): columna nueva `payment_proofs.binance_transaction_hash` (migración `20261218100000`), la llenan los ganchos del modelo;
    los comprobantes de antes los completa `server/scripts/rellenarHuellasDeBinance.ts`, que el despliegue corre después de las migraciones
    (producción y staging, iguales; solo completa las que faltan; imprime números).
  - Accesibilidad: los rótulos de los campos de Binance quedaron unidos a sus campos.
  - ✅ **Verificado 2026-12-18**: `publicarConBinance.test.ts` **antes 0/3** → **después 4/4** (más el caso de las huellas viejas: el script
    las completa, mayúsculas y espacios no cuentan, una segunda corrida no toca nada). Navegador nuevo `publicar-con-binance-008`: se ven el
    ID, el alias y el USDT, se sube el comprobante, el pago queda de Binance y sin orden de Mercado Pago, y el administrador lo aprueba desde
    Publicaciones (1/1). Suites completas: integración 2583/2583 (ninguna «did not exit»), navegador 136/136, unitarias 2804, modelos,
    tipos y lint 0 errores, auditor 0 altas.
  - 🔎 **Hallazgos aparte (artículo VIII, sin tocar)**:
    - El servidor no mira si un medio de pago está apagado en Módulos (`payment:binance`, `payment:bank_transfer`): solo la pantalla lo
      oculta. Vale para todos los medios, viene de antes.
    - Subir un comprobante a un pago de publicación pasa la publicación a «pendiente de aprobación» sin mirar en qué estado estaba. La
      aprobación (T18e) ya no la publica si no espera el pago, pero el estado intermedio puede quedar raro si el cliente la había cancelado. → **los dos resueltos en T18g**.

- [x] **T18g — Los dos hallazgos de T18f** (pedido del dueño, 2026-12-18: «corregir»)
  - `create-order` rechaza un medio apagado en Módulos (`payment:mercadopago`, `payment:binance`, `payment:bank_transfer`) con 400
    `MEDIO_DE_PAGO_APAGADO` («no está disponible en este momento, elegí otro») antes de crear nada. Sin fila en la base cuenta como
    encendido, igual que los valores por defecto del panel. El saldo no es un módulo y no cambia.
  - Subir un comprobante a un pago de publicación solo la pasa a «pendiente de aprobación» si todavía espera el pago (borrador o pago
    pendiente) y nadie pidió cancelarla; la escritura es condicional, así una cancelación al mismo tiempo no se pisa. El comprobante se
    guarda igual: es la prueba de la plata, para devolverla o resolverla a mano.
  - El respaldo de `/api/config/modules` (si la base no contesta) ahora incluye la transferencia, que también viene encendida por defecto.
  - ✅ **Verificado 2026-12-18**: `mediosApagadosYComprobanteTardio.test.ts` **antes 1/7** (solo pasaba «si todavía espera el pago…», que
    es lo de antes) → **después 7/7**; `publicarConBinance` 4/4. Suites completas: integración 2590/2590 (las 7 nuevas;
    ninguna «did not exit»), navegador 136/136, unitarias 2804, modelos 203/203, tipos limpios, lint 0 errores, auditor 0 altas.
  - 🔧 De paso, en el navegador: `botones-que-faltaban` no se podía correr dos veces seguidas sobre la misma base (guardaba el mismo tope
    que la corrida anterior, así «Guardar topes» quedaba apagado, y el campo «Empresa» chocaba con los promotores de corridas viejas).
    Es la prueba, no la app: ahora usa un monto distinto en cada corrida y busca el campo por su nombre exacto. 4/4 dos veces seguidas.

- [x] **T18h — Hallazgos del QA manual de staging (cbac530)** (informe de QA pasado por el dueño, 2026-12-21)
  - **Corregidos** (cada uno con su prueba, antes → después):
    - Caso 31: los comprobantes y documentos privados quedaban en la caché del navegador un día (`private, max-age=86400`). Ahora
      `private, no-store`. `archivosPrivadosSinCache.test.ts` **1/3 → 3/3**.
    - Panel, analítica de usuarios y contratos: las rutas devolvían listas vacías (eran un TODO). Ahora cuentan por rol, verificación,
      altas por día (día argentino), contratos por estado y por día, valor promedio e ingresos (comisión, sin cancelados ni rechazados).
      `analyticsUsuariosYContratos.test.ts` **0/2 → 2/2**.
    - El detector de teléfonos en el texto público tomaba fechas («15/03/2027») por teléfonos. Ahora se tapan las fechas válidas antes
      de buscar. `textoPublicoFechas.test.ts` **3 fallas → 10/10**.
    - Caso 22: el filtro de profesión desaparecía si ningún postulado la cargó. Ahora está siempre, deshabilitado y con «Nadie indicó su
      profesión» (web y celular).
    - Caso 18: aceptar desde la ficha una oferta mayor al presupuesto pagado no hacía nada visible (el 402 se perdía). Ahora lleva a la
      cotización con la ventana de pago abierta, y el desglose muestra el costo de procesamiento con IVA. Navegador «QA 22 y 18»: con el
      código viejo falla en el filtro y en el paso a la cotización → con el nuevo **2/2**.
    - Desglose del cobro de una publicación: tomaba el precio actual del trabajo en vez del cobrado, y aparecía «diferencia sin
      identificar». Ahora usa el precio guardado en el pago. `desgloseDelCobroHistorico.test.ts` **falla → 5/5**.
    - Caso 25: al cambiar el presupuesto, la ventana mostraba el precio publicado y no el vigente (`GET /jobs/:id/budget/vigente`,
      `presupuestoVigente.test.ts` 2/2, la ruta no existía); el trabajador que acepta una suba ve «ya quedó con el monto nuevo» y el
      cliente recibe el aviso del débito del saldo. `cambioDePresupuesto.test.ts` **falla → 40/40**.
    - Resumen de postulación sin contraofertas: ya no aconseja contraofertar. Módulos del panel en castellano, con el nombre y la
      descripción del código (la base tenía el texto viejo del freno).
  - ✅ **Verificado 2026-12-21**: integración 2597/2597 (la tanda 2 falló en masa porque corrí modelos contra la misma base al mismo
    tiempo; sola dio 341/341), navegador 137/137, unitarias 2815 (1 saltada), modelos 203/203, tipos de web, servidor y celular limpios,
    lint 0 errores, auditor 0 altas.
  - **No eran errores**: caso 2 (el prompt decía duración mínima de 24 h; la regla es que el fin quede fijado 24 h antes del inicio; se
    corrigió el prompt); caso 19 (con transferencia o saldo la oferta menor se acredita al instante, por diseño); B5 (los 29 minutos son
    porque en staging el webhook de Mercado Pago no procesa pagos, `MP_WEBHOOK_PROCESA_PAGOS` apagada; se confirma solo cuando el
    cliente vuelve).
  - **Para que decida el dueño** (art. VIII, sin tocar):
    - Caso 7: con «Pagar y publicar después» sin tocar «Ya pagué», no hay pago creado y el panel no tiene qué aprobar. → **el dueño
      pidió agregarlo: resuelto en T18j**.
    - La cotización aceptada sigue «Pendiente» después del contrato (regla del 2026-12-09: las abiertas no se cierran solas). ¿Debería
      cerrarse la aceptada?
    - Estados distintos entre la vista general del panel y Moderación; el encabezado de la publicación muestra `job.price` (publicado
      menos lo devuelto) y no el del contrato.
    - Auditoría nocturna de staging: inv9 es una devolución doble vieja (`server/scripts/corregirDobleDevolucion.ts`, sin `--aplicar`
      solo muestra); inv1 (dos saldos que no coinciden con el libro) hay que mirarlo en la base de staging.

- [x] **T18i — Corregir la devolución duplicada desde el panel** (pedido del dueño, 2026-12-21: «permitir corregir la doble devolución
  desde el admin, rol owner y admin»)
  - **Antes**: solo con `server/scripts/corregirDobleDevolucion.ts --aplicar` en el servidor. La pantalla Auditoría de saldos ni siquiera
    mostraba el invariante 9 (listaba del 1 al 8) y el menú la ofrecía solo a owner y super_admin.
  - **Ahora**: Auditoría de saldos tiene la sección «Devoluciones duplicadas» (solo owner y admin): cada publicación con su excedente, el
    saldo actual y «Corregir» → «¿Descontar $X del saldo de …?» → «Sí, descontar». Deja la primera devolución y descuenta el resto con un
    asiento de ajuste (`origen: correccion_doble_devolucion`, `corregidaPor`), una sola vez aunque se toque dos veces a la vez (la clave
    se mira con el usuario bloqueado, también contra el script), y queda en la auditoría (`balance.correccion_doble_devolucion`, con
    quién). Si el saldo no alcanza, el botón queda apagado y lo dice. Soporte ve la auditoría pero no la sección (403 en el servidor).
    La pantalla muestra el invariante 9 y el menú incluye al admin. El aviso del invariante 9 apunta a la sección.
  - ✅ **Verificado 2026-12-21**: `corregirDobleDevolucionDesdeElPanel.test.ts` **antes 0/4** (la ruta no existía) → **después 4/4**;
    `corregirDobleDevolucion.test.ts` (el script) sigue 3/3. Navegador nuevo `corregir-doble-devolucion`: el admin corrige con
    confirmación, el saldo baja el excedente y queda el rastro; soporte no ve la sección (2/2).
  - Staging: el dueño ya corrigió la devolución duplicada que marcó la auditoría nocturna (2026-12-21).
  - 🔎 **Hallazgo aparte**: las rutas de `/api/admin/hubs` (entre ellas la auditoría) admitían owner, admin y support, pero no
    super_admin, aunque el menú le muestra esas pantallas: entraba y le daba 403. → **corregido el 2026-12-22 (pedido del dueño:
    «corregir lo del superadmin»)**: super_admin entra a todas las rutas de `/api/admin/hubs`; corregir devoluciones duplicadas sigue
    siendo solo de owner y admin, como pidió el dueño. Caso nuevo en `corregirDobleDevolucionDesdeElPanel.test.ts`: **antes 403 → después
    200** (y 403 al corregir); las 6 suites que usan esas rutas, 48/48.

- [x] **T18j — Registrar desde el panel la transferencia de una publicación sin pago** (QA de staging, caso 7; pedido del dueño,
  2026-12-21: «agregalo al panel»)
  - **Antes**: si el cliente tocaba «Pagar y publicar después» y transfería sin tocar «Ya pagué», la publicación no tenía ningún pago y
    el administrador no tenía qué aprobar (T18e necesita un pago esperando).
  - **Ahora**: en Publicaciones (vista Moderación), una publicación que espera el pago sin ninguno por aprobar tiene «Registrar
    transferencia con comprobante». La ventana muestra el costo que calcula el servidor (trabajo, comisión, procesamiento, IVA y total; la
    misma cuenta que la pantalla de pago del cliente, contrato libre de comisión incluido) y pide el comprobante (obligatorio).
    «Registrar y publicar» crea el pago por transferencia a nombre del cliente (`registradoPor` en el pago) y lo aprueba con el
    comprobante por el mismo camino de T18e (mismos controles, factura y auditoría). Si la aprobación falla, el pago queda registrado y la
    fila pasa a «Aprobar con comprobante».
  - Controles en el servidor (`POST /api/admin/jobs/:id/transferencia`, roles que aprueban pagos): no registra si ya hay una
    transferencia o Binance esperando (`YA_HAY_UN_PAGO_POR_APROBAR`), si está pagada, si el cliente pidió cancelar (`CANCELACION_PEDIDA`)
    o si ya no espera el pago (`PUBLICACION_NO_ESPERA_EL_PAGO`); dos registros a la vez crean un solo pago (candado por publicación).
    La historia de la publicación dice «Transferencia registrada por un administrador», con quién. Regla compartida:
    `sePuedeRegistrarLaTransferencia` en `shared/pagos/aprobacionConComprobante.ts`.
  - ✅ **Verificado 2026-12-21**: `registrarTransferenciaDesdeElPanel.test.ts` **antes 0/6** (la ruta no existía) → **después 6/6**;
    `aprobarConComprobante.test.ts` sigue 5/5. Navegador nuevo `registrar-transferencia-caso-7`: el cliente toca «Pagar y publicar
    después» (ningún pago), el administrador ve el mismo total que vio el cliente, no puede registrar sin comprobante, registra y queda
    publicada, con el pago aprobado y la línea en la cronología (1/1). `aprobar-con-comprobante-008` sigue 1/1.

- [x] **T18k — El antes y después se publicaba dos veces con la máquina cargada** (lo destapó la corrida completa de T18i–T18j)
  - **Qué pasaba**: con la autorización de fotos, el primer pedido marca la fila «publicado» y recién después copia las fotos y crea la
    publicación. Un segundo pedido en ese intervalo veía «publicado sin publicación», la tomaba como reutilizable y publicaba otra vez
    (dos publicaciones del mismo trabajo). Con la máquina tranquila el intervalo es corto; con el navegador corriendo al lado, no.
    `momentos.test.ts` falló así una vez en la corrida completa (los dos pedidos dieron 200).
  - **Ahora**: «publicado» sin publicación y marcado hace menos de 10 minutos cuenta como «se está publicando» → 409. Si quedó así hace
    más, la publicación se cortó a mitad de camino y se puede volver a intentar, como antes.
  - ✅ **Verificado 2026-12-21**: caso nuevo en `momentos.test.ts` que arma el intervalo a mano: **antes 26/27** (el nuevo publicaba)
    → **después 27/27**.
  - **Suites completas después de T18i–T18k**: integración 2608/2608 (la tanda 10 falló en masa con «relation "users" does not exist»
    porque corrí `momentos` contra la misma base al mismo tiempo; sola dio 267/267), navegador 140/140, unitarias 2815 (1 saltada),
    modelos 203/203, tipos de web, servidor y celular limpios, lint 0 errores (118 avisos, como antes), auditor 0 altas.

- [x] **T18l — Hallazgos del dueño en staging (2026-12-23)**
  - **«Clickeo en pagar y no hace nada» (transferencia y Binance), «si pongo algún dato erróneo tengo que recargar la página»** — el
    candado contra el doble clic de `JobPayment.tsx` solo se soltaba ante un error. El primer toque (que abre «Ya pagué»), un dato que
    faltaba o estaba mal (p. ej. un DNI de 5 dígitos) o un 409 lo dejaban puesto, y ningún clic volvía a hacer nada. **Ahora** se suelta
    siempre, salvo cuando la página se va (a Mercado Pago o a otra pantalla).
  - **«Si voy a pagar con MP, no lo hago, vuelvo y quiero pagar por transferencia, se bloquea en Procesando»** — el navegador devuelve la
    página guardada al volver con «Atrás», con el candado y el «Procesando» puestos. **Ahora** al volver así (`pageshow` con `persisted`)
    se sueltan.
  - ✅ **Verificado**: `completar-pago-no-se-traba.spec.ts` (transferencia y Binance: pagar sin el dato, aparece el aviso, completarlo y
    pagar) y `volver-de-mercado-pago.spec.ts` (ir al gemelo de Mercado Pago, volver con «Atrás» con la caché del navegador encendida como en
    un navegador de verdad, y pagar por transferencia): **antes 0/3 → después 3/3**.
  - **«Cada vez que entro a my-jobs se actualiza 3 veces la pantalla»** — al entrar se abrían **6 conexiones** del aviso en vivo, no una: el
    encabezado y cada pantalla que se montaba mientras la primera se conectaba abrían otra (solo se reusaba la que ya estaba conectada), y
    cada una que se sumaba contaba como «reconexión» y hacía recargar todo. Encima, «Mis trabajos» tapaba la pantalla con la ruedita en cada
    recarga, y el encabezado volvía a contar chats y reclamos cada vez que se refrescaban los datos de la persona. Pasaba en todas las
    pantallas, no solo ahí. **Ahora**: una sola conexión, aunque todavía se esté conectando; «Mis trabajos» recarga por detrás (la ruedita
    solo la primera vez); los contadores del encabezado dependen de que haya sesión, no del objeto de la persona.
  - ✅ **Verificado**: `mis-trabajos-sin-parpadeo.spec.ts`: al entrar, **antes** «Mis trabajos» 2 pedidos y chats y reclamos 3 cada uno →
    **después** 1, 1 y 1; y una reconexión del aviso en vivo no vuelve a tapar la pantalla con «Cargando…».
  - **Auditoría de saldos: «"" · 2 devoluciones del mismo pago · saldo actual: $0,00 · el saldo no alcanza»** — la persona y su saldo se
    leían a través de la publicación; si la publicación ya no está en la base, salían vacíos y el saldo en $0 aunque la persona tuviera
    saldo. **Ahora** se leen del asiento (a quién se le acreditó).
  - ✅ **Verificado**: caso nuevo en `corregirDobleDevolucionDesdeElPanel.test.ts`: **antes 5/6 → después 6/6**.
  - **Filtro de profesión (caso 22)**: el código manda la profesión de cada postulado y el filtro está siempre visible desde T18h; queda
    gris («Nadie indicó su profesión») si ningún postulado la cargó en su perfil. Pendiente de lo que ve el dueño (art. VIII).
  - **Suites después de T18l**: navegador completo 143/145. Las 2 que fallaron (A «Pago espera la aprobación» y Tiempo real M12) fallan en el
    mismo paso de `publicarYPagar` (el cartel de la pantalla de éxito, que se va sola a los 15 s) y solas pasan 17/17; esa ayuda ya había
    fallado así una vez antes del cambio del aviso en vivo: es de tiempos con la máquina cargada (anotado, art. VIII). Unitarias 2815 (1
    saltada), devoluciones y auditoría 44/44, tipos de web y servidor limpios, lint 0 errores (118 avisos, como antes), auditor 0 altas.
  - **Caso 5 de la adenda (Mercado Pago sin volver)**: el aviso de Mercado Pago ya acredita y publica (T11), pero solo con
    `MP_WEBHOOK_PROCESA_PAGOS=true`, que en staging estaba apagada cuando se pagó. Al encenderla (reinicio del 23/12 12:11) Mercado Pago
    reintentó el aviso y se acreditó; quedó «Pendiente de aprobación» porque el freno está encendido en staging.

- [x] **T18m — El mínimo de comisión se cobra solo la primera vez** (decisión del dueño, 2026-12-23, por el caso 18 del QA)
  - **Qué pasaba**: una oferta de $12.000 sobre una publicación de $10.000 ya pagada cobraba otra vez el mínimo de $3.600 por $2.000 de
    diferencia. Igual en los aumentos de presupuesto y en la ampliación de un contrato.
  - **Ahora**: el primer pago lleva el mínimo, como antes. Lo que se paga después sobre una diferencia (cotización u oferta por encima de
    lo ya pagado, aumento de presupuesto, ampliación del contrato) lleva solo el porcentaje sobre esa diferencia. Si no se había pagado nada
    (la cotización es el primer pago), el mínimo sigue. `calculateCommission(..., { sinMinimo })`.
  - ✅ **Verificado**: `minimoDeComisionSoloLaPrimeraVez.test.ts`: **antes 1/3** (sobre $2.000 cobraba $3.600) → **después 3/3** ($200
    con la tasa del 10 %).
  - **Integración completa después de T18m**: 2608/2609. La que falló (`webhooksMercadoPago`, «aviso aprobado sin monto o sin moneda»: cuenta
    2 notificaciones a los admins y vio 1) no toca la comisión y sola pasa 23/23 dos veces: intermitente, anotada (art. VIII).

- [ ] **T18 — Verificación de cierre y paso a producción**
  - Suites completas (unitarias, integración, modelos, navegador, app móvil), auditor, criterios 1–20 uno por uno, recorrido en staging. Con
    tu confirmación del cierre: conteo T2 en producción (✅ corrido por el dueño, 2026-12-18: 0 publicaciones a cotizar, 0 trabajos, 0 contratos y 0 pagos con pago al terminar, módulo apagado), `ENCRYPTION_KEY` confirmada en producción (✅ confirmada por el dueño, 2026-12-17), promoción de staging a producción y prueba
    de humo.
  - 🟡 **Verificación de cierre 2026-12-17, repetida después de T18a–T18d (falta tu confirmación y el paso a producción)**:
    - Unitarias 2804 (1 saltada, como antes); integración completa 2574/2574 en 10 tandas, sin `--forceExit` y ninguna «did not exit»;
      modelos 203/203 (sale solo); celular tipos limpios y 518/518; tipos del servidor y de la web limpios; lint de `client`, `server`,
      `shared` y `tests` con 0 errores; auditor 0 altas (la media de las fotos del DNI ya estaba); la web compila.
    - Navegador completo (escritorio y celular): 134/134. Las tres que antes fallaban en la corrida completa (A12, A13, A14) eran errores
      reales de carrera y se corrigieron en T18d; el horario del perfil era la prueba.
    - Criterios 1–20: todos con su prueba verde. El 11 fallaba (segunda puerta de la transferencia) y se corrigió en T18a. El 14 tiene el
      conteo de staging en 0; falta el de producción.
    - **Staging, 2026-12-18 (pedido del dueño: «pasá todo a staging»)**: en dos despliegues, como pide el plan. Primero hasta T16 (sin tocar
      la base): CI y prueba de humo en verde, conteo T2 en 0. Después T17 y T18a–d: la migración `borrar-modalidades-viejas` corrió, el
      conteo dice «la columna ya no existe» y 0 pagos de pago al terminar, módulo apagado. CI, despliegue y prueba de humo en verde;
      `/api/health` responde.
    - Falta: el conteo T2 en producción (sale en el registro del despliegue a producción, o lo corre el dueño en el servidor) y tu
      recorrido de los pagos en staging.

## Orden de ejecución

A → B → C → D → E → H → (despliegue a staging, T8) → I → T18. F y G van en cualquier momento después de B.

- B antes que C: sin «a cotizar», todas las publicaciones dependen de la opción de contraofertas.
- C antes que D: «pago al terminar» exige «a cotizar»; con C hecho, D es solo borrar.
- E después de D: comparten los archivos de pagos.
- H después de C, D y E: los términos describen el comportamiento final.
- I en un despliegue aparte: el código viejo no corre nunca contra una base sin las columnas.

## Estado

| Tarea | Estado | Verificada |
|---|---|---|
| T1–T17, T18a | hechas | 2026-12-17 |
| T18 | verificación hecha; falta la confirmación del dueño y el paso a producción | — |

### T18n — Ver el detalle de un pago (pedido del dueño, 2026-12-23) ✅
- Regla `shared/pagos/detalleDelPago.ts` (`armarDetalleDelPago`), servicio `server/services/detalleDelPago.ts` y `GET /api/payments/:id/detalle`: quien pagó, quien recibió y el equipo; a los demás, 404. Sin correos.
- Pantalla `/payments/:paymentId`; se abre tocando el pago en «Mis pagos» y con «Ver el detalle del pago» desde el contrato.
- Piezas reutilizables: `ui/Dato`, `ui/Insignia` (los `TONOS` del panel viven ahí), `payments/detalle/{RegistroDeMercadoPago,ComprobanteOpcional,PartesDelCobro,HistoriaDelPago,DetalleDelPago}`. Los «Detalles del pago» de la ficha del trabajo usan las mismas piezas. Los estados de «Mis pagos» y del contrato salen de `rotuloDelEstadoDeUnPago`.
- Skill `/componentes` (`.claude/commands/componentes.md`) con los patrones.
- Verificación: unitarias 2819 (+4 de `detalleDelPago.test.ts`); integración `detalleDelPagoEnMisPagos` 3/3; navegador `detalle-del-pago` 2/2 (desde «Mis pagos» y desde el contrato); tipos limpios; lint 0 errores.

### T18o — «Trabajos para vos» desplegable (pedido del dueño, 2026-12-23) ✅
- Usa el `ui/Desplegable` común, que ahora admite `acciones` al lado del título y `montadoSiempre`, para que el carrusel infinito no pierda su estado. Recuerda cómo lo dejó la persona.
- Verificación: navegador `sugerencias-e-invitaciones` en verde (pliega, recuerda al recargar y vuelve a desplegar).
- Pendiente: la app del celular sigue sin plegarse.

### T18p — Aviso del contrato: `text[] @> character varying[]` en staging ✅
- `tickets.tags` es `text[]` en staging y producción, y `varchar[]` en las bases armadas por el modelo. Ahora los dos lados se pasan a `text[]` (`problemasDelTrabajo.ts`).
- Verificación: en Postgres, `text[] @> varchar[]` da error y la forma nueva devuelve `t` con los dos tipos; integración `huboProblemasConTicket` en verde.

### T18q — El panel detalla los pagos por modificación del monto y los aprueba como siempre (pedido del dueño, 2026-12-23) ✅
- Regla `shared/pagos/cambioDeMonto.ts`. Dice si el pago es un aumento del presupuesto del trabajo o una ampliación de un contrato, de cuánto a cuánto, la diferencia y el motivo. Al crear el pago se anota en `metadata.cambioDeMonto` (`payments.ts` en los dos caminos, `contracts.ts` en la ampliación). En los pagos viejos sale del pedido pendiente del trabajo o de su historial, sin inventar números.
- Panel: la columna del tipo usa `nombreDelTipoDePago` (antes decía `budget_increase`) y suma el recuadro `CambioDeMonto`, que también aparece en la ventana de aprobar y en el detalle del pago que ve la persona.
- «Total esperado»: antes sumaba el monto como texto («$76.6860») y, sin contrato, sumaba la comisión dos veces. Ahora usa el monto cobrado.
- Aprobación: el aumento del presupuesto de un **trabajo** se aprueba en un paso y queda `completed` con cualquier medio. Antes, pagado por transferencia o Binance, quedaba en `verified` y «Verificar Escrow» lo rechazaba: quedaba trabado. Los que ya estaban en `verified` se completan desde ese botón, que ahora dice «Completar». La ampliación de un **contrato** pasa a la garantía («Pasar a garantía»).
- Verificación:
  - integración `aumentoDePrecioAprobacion`: 24/24 (antes del cambio fallan los 3 casos nuevos);
  - `aprobarConComprobante`, `aprobarPagoDosVeces`, `cambioDePresupuesto` y `detalleDelPagoEnMisPagos`: en verde;
  - unitarias: 2825;
  - navegador: `cambio-de-monto-en-el-panel`, `detalle-del-pago` y `pago-con-saldo-en-el-panel` en verde;
  - lint: 0 errores.

### T18r — Caso 25b: el aumento pagado con alguien elegido no se aplicaba ✅
- Causa: con una persona elegida, el aumento aceptado queda «esperando el pago». Al pagarlo por transferencia (`pending_verification`), el chequeo de vencimiento (lo corre la pasada programada) veía «un pago en revisión» y cerraba el pedido como vencido, aunque ese pago era el del propio aumento. Así se borraba `pendingNewPrice` y al aprobar no había nada que aplicar: la plata quedaba cobrada y el precio, sin cambiar (pago d4051b74, trabajo bfe8226a).
- Arreglo:
  - `datosDelPresupuesto(..., { sinLosPagosDelAumento })`: el pago del aumento ya no vence el pedido que lo espera.
  - Si al aprobar un aumento no se puede aplicar, el pago queda con `metadata.aumentoSinAplicar` y el panel lo avisa en rojo, con el pedido de devolverlo.
- Verificación:
  - integración `cambioDePresupuesto`: 41/41, con el caso 25b nuevo (antes fallaba: `pendingNewPrice` 0);
  - `aumentoDePrecioAprobacion`: 25/25;
  - `presupuestoVigente`: en verde;
  - unitarias: 2826.
- Datos de staging: d4051b74 ya está aprobado sin aplicar. El arreglo no lo repara, porque el pedido ya se cerró. Hay que devolverlo («Reembolsar») o pedir el cambio de nuevo.

### T18s — Caso 18: la cotización pagada y aprobada desde el panel quedaba sin contrato ✅
- Causa: el contrato de una cotización pagada solo lo creaba el aviso de Mercado Pago (`confirmarPagoDeCotizacion`). Aprobada desde el panel (transferencia o comprobante del equipo), el pago quedaba en `verified` sin contrato y la propuesta pendiente (pago 5be32644).
- Arreglo: `concretarCotizacionPagada` (en `quotePayment.ts`), que usan la aprobación del panel y «Pasar a garantía» (para destrabar los que ya quedaron así). Elige al trabajador, crea el contrato y pasa el pago a su garantía. Si hay más de un contrato posible, no adivina: el pago queda suelto y marcado.
- Verificación:
  - integración `cotizacionAprobadaDesdeElPanel`: 2/2 (con el código anterior, 0/2);
  - `vinculoDePagos`, `cotizacionUnSoloPaso`, `webhooksMercadoPago`, `aprobarConComprobante`, `aprobarPagoDosVeces`, `aprobacionDePagoPropio`, `registrarTransferenciaDesdeElPanel`, `aumentoDePrecioAprobacion` y `minimoDeComisionSoloLaPrimeraVez`: en verde.
- Datos de staging: el pago 5be32644 se destraba con «Pasar a garantía» en el panel. El mínimo repetido de ese pago es anterior a T18m.

### T18t — Hallazgos medios de la adenda de QA (22–23/12) ✅
- **Pantalla rota al elegir trabajador** (`(intermediate value) || 0).toFixed is not a function`): el puntaje llega como texto. Se pasa por `Number()` en los 7 lugares con ese patrón (JobDetail, AdminJobDetailsPanel, MultipleRatings, ProfilePromotion, ProfilePage). Para que no vuelva, `tests/numerosQueLleganComoTexto.test.ts` revisa todo el cliente; con el código viejo encuentra los 3 casos de JobDetail.
- **El pago del aumento decía «Contrato libre de comisión» y cobraba $60**: un aumento no trae `quote` y su comisión se leía como 0. `isFreeContract` ahora exige que sea una publicación con presupuesto calculado.
- **Se pedía matrícula para Limpieza**: la tarea «Datos de matrícula» de Inicio salía con cualquier profesión. La lista de profesiones reguladas pasa a `shared/perfil/profesionesReguladas.ts` y la usan la tarea y los ajustes. Prueba: `tests/profesionesReguladas.test.ts`.
- **La columna Precio de /admin/contracts mostraba el total (4.600)**: ahora muestra el precio y, debajo, «Total cobrado». El orden y «precio modificado» comparan precio con precio, con `Number()`.
- **Sin cambios**:
  - «Diferencia a favor sin identificar −1.000» era consecuencia de 25b (T18r);
  - los 502 de /api/proposals y /api/actividad/latido coinciden con los reinicios del despliegue;
  - **pendiente (bajo):** «Pedir un cambio al contrato» lleva al Centro de ayuda.
- Verificación:
  - unitarias: 2830;
  - tipos: ok;
  - lint: 0 errores y 118 avisos de base;
  - navegador: `cambio-de-monto-en-el-panel`, `detalle-del-pago`, `cambio-de-presupuesto` y `sincronia-del-contrato`, 10/10.

### T18u — La garantía se libera cuando el trabajo termina ✅
- Hallazgo del dueño (24/12): en el pago 5be32644, «Confirmar para pago» se aceptó con el contrato recién creado. El trabajador recibió «Pronto recibirás el dinero», el contrato entró a «Pagos a trabajadores» y se podía marcar pagado sin que hubiera hecho el trabajo. La plata no salió: la transferencia la marca un administrador.
- Arreglo:
  - `confirm-for-payout` exige el contrato completado (409 `PAYOUT_ANTES_DE_TERMINAR`);
  - la lista de «Pagos a trabajadores» y `mark-paid` exigen el contrato completado;
  - `back-to-escrow` devuelve a la garantía un pago confirmado antes de tiempo (solo con el contrato sin terminar y sin pagar);
  - en el panel, «En garantía hasta que el trabajo termine» y el botón «Volver a garantía».
- Verificación:
  - `garantiaHastaTerminar`: 4/4 (con el código anterior, fallan 3);
  - las 10 suites del pago al trabajador: 149/149;
  - unitarias: 2830;
  - tipos: ok;
  - lint: 0 errores.
- Staging: 5be32644 se arregla con «Volver a garantía».

### T18v — El pago sigue al contrato, y cada paso dice sus fechas ✅
- Pedido del dueño (24/12): «debe estar todo sincronizado… informar sobre fechas y plazos siguientes en la línea de tiempo, notificaciones, mensajes». Es la continuación de T18u.
- Hecho:
  - **sin contrato no hay garantía:** `verify-escrow` rechaza un pago de contrato sin contrato (409 `GARANTIA_SIN_CONTRATO`); las cotizaciones se concretan antes (T18s);
  - **una cotización que avanzó sin contrato** (5be32644) se arregla con «Crear el contrato» en la fila: `back-to-escrow` crea el contrato y deja el pago en su garantía;
  - **`shared/pagos/plazosDeLaGarantia.ts`:** etapa, inicio, fin y desde cuándo se le paga al trabajador, con la misma regla que `pagableDesde` (fin + días de reclamo, o la liberación de Mercado Pago si es después). Es estimada hasta que el trabajo termina;
  - **los avisos de «Pago en garantía»** al cliente y al trabajador dicen las fechas. Se quitó «Pronto recibirás tu pago» y «el pago al trabajador está listo»;
  - **la línea de tiempo del panel** suma «Empieza el trabajo» y «Termina el trabajo» con sus fechas. «Confirmado para pago» dice desde cuándo y no se marca como siguiente hasta que el trabajo termina; el último paso es «Pagado al trabajador»;
  - **el componente `PlazosDeLaGarantia`** aparece en el detalle del pago del usuario y en el panel.
- Verificación:
  - unitarias `plazosDeLaGarantia`: 4 casos;
  - integración `garantiaHastaTerminar`: 7/7;
  - las 14 suites de pagos y garantía: 196/196;
  - unitarias: 2834;
  - lint: 0 errores;
  - navegador: 10/10.
- Pendiente: «Te contrataron», el inicio y el fin del contrato todavía no repiten la fecha de liberación; cuando el contrato termina, el aviso de la fecha de cobro sale de `cobrosDelTrabajador`.
