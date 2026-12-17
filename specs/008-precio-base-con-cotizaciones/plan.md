# Plan 008 — Precio base con cotizaciones

- **Estado**: confirmado (dueño, 2026-12-16), con los ajustes de abajo
- **Depende de**: clarificaciones C1…C9 respondidas (2026-12-16), decisiones D1…D15

## Ajustes del dueño al confirmar (2026-12-16)

- **Decisiones 1 y 2 aceptadas**: el módulo de aprobación queda como freno de emergencia (arranca apagado), y el aumento de precio pagado por
  Mercado Pago sigue la misma regla que la publicación.
- **F4**: el administrador **también puede subir un comprobante** de un pago de Mercado Pago, además del registro automático de la operación y del
  comprobante opcional del cliente.
- **F5, reparto equitativo**: el reparto de un equipo es siempre por partes iguales; si se quiere pagar distinto a cada persona, es otro trabajo. Ya
  es así: cada lugar vale total ÷ lugares, y el presupuesto de los lugares sin cubrir se reparte por igual entre quienes empiezan. Lo único que no
  cumple es que la API de aprobar una postulación acepta un monto a medida por trabajador. Ninguna pantalla lo usa, y F5 lo saca. La contraoferta
  de cada trabajador sigue siendo por su parte (C6).
- **Producción**: cuando todo esté verificado en staging, se pasa a producción. Antes hay que confirmar que `ENCRYPTION_KEY` está cargada en
  producción, porque la promoción lleva también la spec 001, y hacer el conteo de F0 en producción.
- **Esquema al arrancar**: el servidor deja de crear `pricing_mode` y `payment_mode` en cada inicio (F8, con prueba que lo impide).
- **Contraofertas al crear y al editar**: es lo que hace F1.
- **Riesgo de dinero**: el dueño señala que los datos de staging no importan. Las pruebas de F0 se mantienen igual: protegen el **código** que va
  a producción, que es el que va a calcular la plata de los usuarios reales.

## Enfoque

**Primero se fija lo que ya funciona, después se saca lo que sobra, y al final se agrega lo nuevo.**

Las reglas de dinero que decidiste (D2: comisión sobre la diferencia en un aumento; en una baja no vuelve la comisión y el sobrante queda a favor)
**ya están en el código**, repartidas en tres servicios: la liquidación de una cotización, el presupuesto del trabajo y el cambio de presupuesto.
Sacar «a cotizar» obliga a tocar justo esos servicios. Entonces, antes de borrar nada, se escriben pruebas que fijan esas reglas con números
concretos. Si al borrar se rompe una cuenta, la prueba lo dice.

**Lo que se saca se borra, no se esconde** (C4 = A, C3: borrar). Hoy «a cotizar» aparece en 42 archivos (servidor, web, compartido y 8 pantallas
de la app móvil). «Pago al terminar» aparece en 45, incluidos los términos y 3 pruebas de la app móvil. Una opción escondida sigue costando: cada
arreglo de dinero hay que pensarlo con ella, y se puede volver a encender por error.

**Una sola regla para «acepta contraofertas»**, compartida por las dos maneras de ofrecer otro precio (postularse con otro monto y mandar una
cotización formal). Hoy la cotización formal no mira la opción en ningún lado. Con una regla en un solo lugar, el hallazgo no puede volver por una
tercera puerta.

**Una sola regla para «adónde va una publicación pagada».** Hoy esa decisión está repetida en 5 lugares: el aviso de Mercado Pago, la vuelta del
pago (dos rutas), el pago con saldo y el aumento de precio. Además, no coinciden: el aviso de Mercado Pago la deja siempre «pendiente de
aprobación» y no mira el módulo de aprobación (hallazgo, ver «Anotado»). La regla nueva (D14):
- Mercado Pago verificado: publicada y «sin revisar».
- Cualquier otro medio: «pendiente de aprobación».

Los 5 lugares pasan a preguntarle a esa regla.

**«Sin revisar» va en un campo aparte** (cuándo y quién la revisó), **no como un estado nuevo**. El muro, la búsqueda, los contadores y las
pantallas preguntan por «publicada» en decenas de lugares; un estado nuevo obligaría a tocarlos todos y a que ninguno se olvide. Un campo aparte
no cambia quién ve qué: solo agrega una lista para el administrador.

**Los filtros de postulados se hacen en la pantalla**, sin cambiar el servidor. Cada postulado ya trae puntaje, cantidad de opiniones, profesión y
precio, y un trabajo tiene pocos postulados. Filtrar en el servidor sumaría una ruta y pruebas sin ganar nada.

**Alternativas descartadas:**
- *Dejar las columnas de modalidad con un solo valor posible*: más fácil, pero una columna muerta invita a volver a usarla. Se borran, con una
  migración que se niega si queda algún dato que las use (ver «Datos existentes»).
- *Esconder «pago al terminar» y dejar el código*: descartado por C4.
- *Un estado nuevo «publicada sin revisar»*: descartado por lo dicho arriba.
- *Sacar el módulo «Aprobación de publicaciones pagadas»*: se descarta sacarlo. Se le cambia el significado: **encendido, frena también las
  publicaciones de Mercado Pago** hasta que un administrador las apruebe. Arranca apagado, que es el comportamiento que pediste. Sirve de freno de
  emergencia ante una ola de publicaciones falsas y ya existe, con su pantalla y su registro en auditoría. Aceptado por el dueño.
- *El aumento de precio pagado con Mercado Pago*: hoy espera a un administrador. Se le aplica la misma regla que a la publicación (se aplica solo
  y queda «sin revisar»), para no tener dos criterios para la misma plata. Aceptado por el dueño.

## Orden de trabajo

| Fase | Qué | Por qué en este lugar |
|---|---|---|
| **F0** | Contar en staging y en producción (solo lectura): publicaciones a cotizar, órdenes, pagos, contratos y trabajos de «pago al terminar». Pruebas que fijan D2 con números: oferta mayor (paga diferencia + comisión de la diferencia), oferta menor (a favor pendiente, comisión sin cambio, fecha de liberación), suba y baja del presupuesto. | Todo lo que sigue toca esos servicios. Las pruebas tienen que pasar **sobre el código de hoy**: si no pasan, la regla no es la que creemos y se para a preguntar. Los conteos dicen si producción tiene algo que la migración pueda pisar. |
| **F1** | Regla única «acepta contraofertas»: postulación con otro monto y cotización formal, las dos la respetan. La opción se ve al **crear** (web y móvil), además de al editar. Filtro «acepta contraofertas» en la búsqueda (servidor, web y móvil). | Hoy «a cotizar» fuerza la opción a «sí». Cuando F2 saque la modalidad, todas las publicaciones dependen de esta opción, así que tiene que funcionar antes. |
| **F2** | Sacar «a cotizar»: crear sin precio o con precio 0 se rechaza con un mensaje claro (lo ve también una app vieja); se borran las ramas de las 42 pantallas y servicios; se borran las publicaciones a cotizar de staging. | Va antes que F3 porque «pago al terminar» **exige** a cotizar: sin la modalidad, «pago al terminar» queda inalcanzable y F3 pasa a ser solo borrar. Al revés, F3 tendría que mantener viva una combinación que después se borra igual. |
| **F3** | Sacar «pago al terminar»: módulo, órdenes, vencimiento cada hora, rutas, pantallas web y móvil, puerta en reclamos. | Después de F2 ya no se puede usar, así que borrarlo no cambia ningún comportamiento vivo. |
| **F4** | Regla «adónde va una publicación pagada» (D14) en los 5 lugares; marca «sin revisar» y lista para el administrador con «marcar revisada», pausar o rechazar; el registro de la operación de Mercado Pago como comprobante; el cliente puede subir un comprobante opcional con tarjeta. | Toca los mismos archivos de pagos que F2 y F3; hacerlo después evita pelear con las ramas que se borran. |
| **F5** | Equipo: la ficha muestra pago total y reparto por partes iguales (D10); al ofertar, «tu parte es $X y tu oferta es solo por tu parte» (web y móvil); la API deja de aceptar un monto a medida por trabajador. | Necesita que F1 esté hecho: la contraoferta por lugar ya usa la regla única. |
| **F6** | Filtros del cliente sobre sus postulados (opiniones, profesión) y sobre las ofertas (precio, opiniones, profesión), web y móvil. | No depende de nada. Va al final de lo visible para no reabrir pantallas que F1, F2 y F5 están cambiando. |
| **F7** | Términos: 6.4 reescrito, 6.6 y sección 19 fuera, 7.9 y 7.12 ajustados a los plazos de hoy (D11), en español e inglés; sube la versión y se avisa. Ayuda y correos sin «a cotizar» ni «pago al terminar». | Los términos describen el comportamiento final; se escriben cuando no cambia más. |
| **F8** | Migración que borra las columnas de modalidad. Va **en un despliegue aparte**, después de que el de F1–F7 esté en staging. | Ver «Datos existentes»: si la columna se borra en el mismo despliegue, durante ~20 s corre código viejo contra una base sin la columna. |
| **F9** | Verificación de cierre en staging; con la confirmación del cierre, promoción a producción (conteo de F0 en producción y `ENCRYPTION_KEY` confirmada antes). | — |

F2 y F3 rompen pruebas a propósito: 12 archivos de prueba de «a cotizar» y 5 de «pago al terminar», más las pruebas de navegador que publican a
cotizar. Se corrigen dentro de la misma tarea. Cada prueba que cae marca un lugar que dependía de la modalidad, y conviene encontrarlos todos.

## Riesgos

| Riesgo | Probabilidad | Impacto | Mitigación |
|---|---|---|---|
| Al borrar ramas de «a cotizar» en los servicios de dinero cambia una cuenta (comisión, sobrante, fecha). | Media | Alto | F0 fija las reglas antes de tocar nada; esas pruebas corren en cada tarea. |
| El arranque del servidor vuelve a crear las columnas borradas: el esquema crítico agrega `pricing_mode` y `payment_mode` en cada inicio. | Alta si se olvida | Medio | Se sacan esas líneas en la misma tarea que la migración, con una prueba que falla si el esquema crítico las menciona. |
| Producción tiene alguna orden o contrato de «pago al terminar». | Baja (módulo apagado por defecto) | Alto | F0 los cuenta. La migración se niega a correr si encuentra alguno; primero se terminan como están. |
| La publicación automática deja ver algo indebido hasta que alguien lo revise. | Media | Medio | Lista «sin revisar» en el panel, aviso al administrador, y el módulo como freno de emergencia. |
| Una app móvil vieja manda «a cotizar» o «pago al terminar». | Media | Bajo | «A cotizar» recibe un rechazo que dice «poné un precio» (D7). «Pago al terminar» se ignora y sale con protección, como hoy con el módulo apagado. |
| Subir la versión de los términos obliga a todos a aceptarlos de nuevo. | Segura | Bajo | Es el camino previsto; menos de 15 usuarios reales. El texto del aviso resume qué cambió. |
| Algún texto o pantalla sigue hablando de «a cotizar». | Media | Bajo | Criterio 15: búsqueda de los textos en todo el contenido público, debe dar 0. |
| Los filtros de postulados no andan en la app móvil por diferencias de datos. | Baja | Bajo | Los datos salen de la misma ruta; prueba en las dos. |

## Datos existentes

- **Producción** (usuarios reales, C9): no se borra ni se recalcula nada. Contratos, pagos, saldos y publicaciones quedan como están. F0 confirma
  que hay 0 publicaciones a cotizar y 0 registros de «pago al terminar». Si aparece alguno, se para y se pregunta.
- **Staging**: un script borra las publicaciones a cotizar con sus postulaciones, cotizaciones y conversaciones. Por defecto solo lista; borra
  recién con una marca explícita, y se niega a correr contra producción.
- **Publicaciones ya publicadas**: el campo «revisada» se llena como revisada en todas las publicaciones que ya pasaron por un
  administrador, para que la lista «sin revisar» arranque vacía y no con todo lo viejo.
  - **Cambio durante T10 (2026-12-16)**: no hacen falta columnas nuevas. `jobs.reviewed_at` y `jobs.reviewed_by` ya existen y significan lo
    mismo (las llena el administrador al aprobar, rechazar o con «marcar revisor»). Se reusan: nula = sin revisar. El relleno pone
    `reviewed_at = created_at` sin revisor y solo en abiertas, en curso, terminadas, pausadas y suspendidas, porque las métricas y el aviso de
    «sin postulaciones» leen `COALESCE(reviewed_at, created_at)` como momento de publicación (así no cambia) y cuentan una cancelada con
    `reviewed_at` como «llegó a publicarse» (por eso las canceladas no se tocan). Sin cambio de comportamiento para el dueño.
- **Migración de columnas (F8)**: borra la modalidad de precio de los trabajos y la modalidad de pago de trabajos y contratos.
  - **Se niega a correr** si queda alguna fila que use «a cotizar» o «pago al terminar».
  - El `down` vuelve a crear las columnas con su valor de siempre (precio fijo, con protección). Como en producción todos los datos tienen ese
    valor, la vuelta atrás reproduce exactamente lo que había.
  - Lo único irreversible son las filas de staging borradas, que decidiste borrar.
  - Se prueba ida y vuelta sobre una base con el esquema actual, como en la 001.
- **El valor «pago al terminar» del tipo de pago** queda en la base: Postgres no permite sacar un valor de un tipo sin reconstruirlo. No lo usa
  nada después de F3, y se anota.
- **Mientras la migración está a medias**: F1–F7 dejan de leer las columnas pero no las borran. Así, el código nuevo funciona con la base vieja
  y el código viejo con la base todavía completa. F8 las borra en un despliegue posterior, cuando ya no corre ningún código que las lea.

## Verificación

**Antes** (F0):
- Suites completas en verde sobre el código de hoy: unitarias, integración, modelos y navegador.
- Las pruebas nuevas que fijan D2, en verde sobre el código sin tocar.
- Conteos de staging y producción anotados.

**Durante**: cada tarea corre sus pruebas más las de D2. Si una de D2 falla, se para.

**Después** (F9):

| Criterio de la spec | Cómo |
|---|---|
| 1, 3, 5, 7, 8, 9, 10, 11, 13, 14, 17, 20 | Pruebas de integración nuevas o actualizadas, con nombre de criterio |
| 2, 4, 12, 18, 19 | Pruebas de navegador nuevas, escritorio y celular |
| 6 | Prueba de integración: una cotización formal y una contraoferta llegan al contrato solo con su monto total |
| 15 | Búsqueda de «a cotizar», «pago al terminar» y sus equivalentes en inglés en el contenido público y la app móvil: 0 fuera del historial |
| 16 | Suites completas + pruebas de la app móvil + auditor de modelos sin hallazgos altos |
| Datos | Conteos de F0 repetidos en staging después de desplegar; migración ida y vuelta probada |
| Staging | Recorrido en el navegador sobre staging: publicar con Mercado Pago (gemelo), ver la lista «sin revisar», publicar por transferencia y aprobar, filtrar en la búsqueda y en los postulados |

## Anotado durante la planificación (art. VIII)

- **El aviso de Mercado Pago ignora el módulo de aprobación**: deja la publicación «pendiente de aprobación» siempre. La vuelta del pago sí mira
  el módulo. Con el módulo apagado, el resultado depende de cuál de los dos llega primero. F4 lo unifica.
- ~~**«Permitir contraofertas» solo se ofrece al editar**~~ **Corregido en T4 (2026-12-16)**: era falso para la web, que ya lo tenía al crear
  (escondido cuando el trabajo es a cotizar); la afirmación salió de una búsqueda recortada. Lo que faltaba era el **celular**, al crear y al
  editar. F1 lo agrega ahí y unifica el rótulo y la ayuda.

## Anotado durante la implementación (art. VIII)

- **El precio en el celular al crear no filtra bien lo que se escribe** (T7, 2026-12-16; viene del commit `3a77a7a`, anterior a esta spec):
  en `mobile/app/create-job.tsx` las expresiones del campo perdieron las barras invertidas (`/D/g` en vez de `/\D/g`, `(d{3})` en vez de
  `(\d{3})`). Quita la letra «D» en vez de lo que no es número y no pone los puntos de miles. Con el teclado numérico casi no se nota, pero
  un punto o una coma escritos llegan al servidor (`parseFloat("15.000")` = 15). No es de esta spec: queda para que el dueño decida.
  **Resuelto (2026-12-17, el dueño: «corregir»)**: las dos reglas pasan a `mobile/utils/precioEscrito.ts` (`digitosDelPrecio`,
  `precioConMiles`) con su prueba. Antes: «15.000» se mandaba como 15 y «2.500.000» como 2,5; ahora van 15000 y 2500000, y se ve el punto
  de miles al escribir.
- **El botón «Enviar cotización» se ve aunque la publicación no acepte contraofertas** (T7): en la ficha web, después de postularse, el
  botón aparece siempre. Desde T3 el servidor rechaza la cotización por otro total con «no», así que no hay riesgo de dinero, pero la pantalla
  ofrece algo que después se rechaza. Encaja en F1; se puede sumar a T15 (filtros y ofertas) o como arreglo aparte, lo que diga el dueño.
  **Resuelto (2026-12-17, decisión del dueño: «no se debe mostrar si no acepta cotización»)**: regla `aceptaCotizacion` en
  `shared/jobs/precioDelLugar.ts`. Sin el botón en la ficha después de postularse, en «Postularme con cotización», en «Cotizar / Facturar» del
  chat (web y app; el chat ahora trae `allowCounterOffers` del trabajo) y sin esos trabajos en la búsqueda del formulario; el formulario
  abierto con un enlace viejo dice por qué y no deja cotizar (web y app). Una cotización suelta, sin trabajo, sigue igual.
- **«Reportar» en la lista de contratos de la web puede llevar al contrato en vez de al reclamo** (T9): el botón está dentro del enlace de
  la tarjeta y no frena el clic, así que después de ir a «nuevo reclamo» el enlace de la tarjeta navega al contrato. Ya pasaba antes con
  el botón que se borró (`BotonReclamo`, versión habilitada); T9 lo dejó igual. No mueve dinero: queda para que el dueño decida.
  **Resuelto (2026-12-17, decisión del dueño: «debe llevar a donde tiene que hacerlo»)**: el botón frena el clic del enlace de la tarjeta.
  Prueba de navegador: con el código anterior terminaba en el contrato (falla); ahora queda en «nuevo reclamo» de ese contrato.
- **El aviso de Mercado Pago no confirma publicaciones** (T11, 2026-12-17): `job_publication` está en `TIPOS_QUE_CONFIRMA_EL_RETORNO`, así que
  el webhook solo guarda el id de Mercado Pago y nunca llega a la rama de publicación (la que la dejaba «pendiente de aprobación» sin mirar el
  módulo). Hoy la publicación la confirma únicamente el cliente al volver de pagar: si cierra la pestaña, el pago queda cobrado y la
  publicación en borrador. Se había sacado del webhook porque, al llegar primero, dejaba el pago en revisión y el cliente veía un error.
  **Enfoque** (agranda T11, mismo alcance de la regla D14): la decisión y lo que sigue (estado, avisos) pasan a un solo servicio,
  `server/services/publicacionPagada.ts`, que usan la vuelta del pago y el webhook. El webhook vuelve a confirmar `job_publication`
  reclamando el pago con el mismo UPDATE condicional que la vuelta (`pending`/`processing` → `completed`): el que llega segundo ve el pago ya
  procesado y responde lo mismo sin repetir nada. Sigue dependiendo de `MP_WEBHOOK_PROCESA_PAGOS` (encendida en producción, apagada en
  staging). El freno arranca apagado: la semilla del módulo y la lectura sin fila pasan a «apagado».
- **Con el freno apagado, reactivar salteaba la revisión del administrador** (T11, 2026-12-17): la regla de reactivar una publicación pausada
  (`shared/jobs/reactivarPublicacion.ts`) devolvía «sin revisión» siempre que el módulo estuviera apagado. Con el módulo apagado por defecto, el
  dueño de una publicación **pausada por un administrador**, o que **esperaba la aprobación** (por ejemplo de una transferencia), la habría
  vuelto a publicar sin que nadie la mire. Lo detectó la suite de integración (`cicloDeLaPublicacion`, 2 casos). Ahora esos dos casos van a
  revisión siempre, con o sin freno; el freno solo decide el resto, como antes. En producción, con el módulo encendido, no cambia nada.
- **Aviso duplicado al administrador por un pago en cuotas o con cupón** (T11): al confirmar publicaciones también por el aviso de Mercado Pago,
  el aviso y la vuelta del cliente avisaban cada uno («Pago en cuotas o con cupón» dos veces; lo detectó la prueba de navegador A12). Los dos
  pasan el pago a revisión con un UPDATE condicional y solo avisa el que lo cambió. Si el aviso llega primero, la vuelta responde «en revisión»
  (`PAYMENT_UNDER_REVIEW`) en vez de «no se puede volver a confirmar».
- **«Proponer precio» del chat se veía aunque el trabajo no aceptara contraofertas** (T11): el servidor ya rechazaba otro monto. **Resuelto
  (2026-12-17, el dueño: «ocultarlo»)**: el botón no se muestra si el trabajo del chat no acepta, y el panel tampoco ofrece trabajos que no
  aceptan (la regla `aceptaCotizacion`). La app no tiene ese botón. Prueba de navegador en `cotizar-y-reportar`: con el código anterior el panel
  ofrecía el trabajo que no acepta (falla); ahora pasa.
- **El detalle del pago decía «Lo aprobó un administrador» en pagos de Mercado Pago** (T12, 2026-12-17): la vuelta del pago guarda en
  `approvedAt` la fecha en que Mercado Pago aprobó, y el detalle leía cualquier `approvedAt` como aprobación de una persona. Con D14 esto es lo
  que el administrador mira para decidir si revisa: se corrige dentro de T12 (una persona aprobó solo si hay `approvedBy`; un pago de Mercado
  Pago sin persona es «automático»). **Enfoque de T12**: el registro de la operación de Mercado Pago (número, monto, fecha, medio, controles)
  va en el detalle del pago compartido (`shared/pagos/detalleDelPagoDeLaPublicacion.ts`), que ven el equipo y quien publicó; la subida
  del administrador ya existía (`admin-proof`, no cambia el estado). «Marcar revisada» pasa a ser una ruta con auditoría y reemplaza
  «Marcarme como revisor», que se podía desmarcar y no dejaba rastro.
- **Hallazgo en T16 (2026-12-17, art. VIII, no se arregla en T16)**: la tarea programada `server/jobs/pauseStaleJobs.ts` («pausa las
  publicaciones sin cotización aceptada a los 10 días hábiles», con su constante `COTIZAR_DIAS_HABILES_ANTES_DE_PAUSAR` y el conteo del
  panel en `server/routes/admin/jobs.ts`) sigue existiendo. Solo toca publicaciones abiertas **sin pagar**, que con la 008 ya no
  deberían existir, así que no hace nada; pero los términos ya no la nombran (el 6.6 se eliminó). Propuesta: borrarla en T17 junto con
  las columnas, o dejarla anotada para después. **Decisión del dueño (2026-12-17): se borra (T18b).**
- **Decisión de redacción en T16** (reemplazada el 2026-12-17: el dueño pidió renumerar, T18c): el 6.6 queda «sin contenido» en vez de renumerar: el 6.8 y el 6.9 se citan en 18 lugares
  (privacidad, avisos, contratos y pruebas) y renumerar los rompía.
- **Hallazgos en T18 (2026-12-17, art. VIII)**:
  - El criterio 11 (segunda puerta de la transferencia) no estaba en ninguna tarea y fallaba: se agregó T18a.
  - Quedan comentarios de código que nombran «a cotizar» o «pago al terminar» como si siguieran: `client/App.tsx` (~782),
    `client/pages/admin/ExpedienteDePublicacion.tsx` (~20), `client/pages/ProposalDetail.tsx` (~220), `server/services/quotePayment.ts`
    (~19–26). No los ve nadie (no es contenido público, el criterio 15 da 0). **Corregidos el 2026-12-17 (T18d)**, a pedido del dueño
    («que quede todo bien hecho»).
