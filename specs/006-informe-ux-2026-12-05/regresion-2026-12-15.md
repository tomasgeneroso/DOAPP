# Regresión 006 sobre `1c3c5fa` (2026-12-15)

- **Código probado**: `1c3c5fadf2f6ccd23d23e4596d9a719175f20890`, el mismo que corre staging (confirmado en `/api/deploy/info`).
- **Dónde**:
  - **Staging, sin sesión**, con Chromium (Playwright): páginas públicas y la API sin credenciales.
  - **Entorno de pruebas reales** (`tests/e2e-real`): build de producción, servidor en modo producción, base propia y gemelos de Mercado Pago, Didit y correo. Ahí se prueba con personas que se registran, pagan y administran.
- **Staging con sesión** (segunda tanda): una cuenta común, una del dueño (owner) y una de soporte (support), sólo mirando: sin publicar, pagar ni cambiar nada.
- **Qué no se probó**: lector de pantalla real, red lenta (la carrera del código postal, H05) y el chat a 390 px en staging (la cuenta común no tiene conversaciones).

## Resultado

| Corrida | Resultado |
|---|---|
| Suite completa de pruebas reales, escritorio (104 casos) | 96 pasan. Los 8 que fallaron eran **pruebas desactualizadas o con carreras propias**, no fallas de la web (ver abajo). Una vez corregidas, pasan. |
| Casos nuevos de esta regresión (`casos/regresion-006.spec.ts`) | 5 de 5 pasan |
| Segunda tanda (`casos/regresion-006-parte-2.spec.ts`) | 5 pasan y 2 documentan fallas reales (marcadas como fallas conocidas) |
| Staging con sesión (owner, support y una cuenta común) | Todo lo comprobado pasa |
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

Los hallazgos 12 (elegir trabajador deja el contrato, sin pantalla de error) y 13 (confirmar el fin desde cada parte, un solo botón) los recorren casos que ya existían en la suite, y pasaron.

### Segunda tanda: 15, 18, 19 y 25 (`casos/regresion-006-parte-2.spec.ts`)

| # | Qué se comprobó | Resultado |
|---|---|---|
| 15 | Equipo de 2 con el trabajo «open» y un contrato de $10.000: el cliente y el trabajador ven «Lugar 1 · nombre · $10.000», «Lugar 2 · libre» y «Suma de 1 contrato $10.000» | ✅ |
| 18 | La misma persona es cliente en un contrato y trabajadora en otro: «Mis contratos» dice «Como Cliente» y «Como Trabajador» donde corresponde, y la otra parte lo ve al revés | ✅ |
| 19 | La cotización enviada sigue «sent» después de contratar (decisión del 2026-12-09). Pagarla responde 409 `CONTRATO_YA_EXISTE` con `requiereConfirmacion` y no crea ningún pago; confirmando, se paga | ✅ |
| 25 | Equipo flexible 1 de 2: con el contrato aceptado, «empezar con los que hay» le paga el 100 % ($20.000) a quien empieza y no deja saldo a favor (regla del 2026-12-10) | ✅ (forzando el contrato a «accepted»: ver falla 1) |
| 25 | Equipo de 2 completo contratado por $16.000 de $20.000: vuelven $4.000 al saldo y el concepto nombra el trabajo en Balance | ✅ (el texto del concepto: ver falla 2) |

### Staging con sesión

| # | Qué se comprobó | Resultado |
|---|---|---|
| 10 | Escape en Notificaciones devuelve el foco al botón | ✅ |
| 1 | Cabecera y menú de usuario a 320, 390 y 1440 px: sin desborde, foco en el primer ítem, el menú no se sale y Esc devuelve el foco | ✅ |
| 18 | Los 6 contratos de la cuenta común: el rol en pantalla coincide con el de la API | ✅ |
| 23 | La puerta del panel nunca muestra «Creá tu clave»: pasa por «Comprobando el acceso al panel» y pide la clave (owner y support) | ✅ |
| 22 | Admin → Publicaciones a 320 y 390 px sin desborde (owner y support) | ✅ |
| — | Support recibe 403 en métricas de tickets; owner, 200 | ✅ |

## Fallas encontradas (arregladas el mismo día)

1. **Un equipo flexible no puede empezar con menos (importante).** Contratar crea el contrato en «pending» con las dos aceptaciones ya marcadas. Aceptarlo otra vez responde «Ya has aceptado este contrato», y nada lo pasa a «accepted». «Empezar con 1 de 2» (el botón de la ficha y la ruta `start-with-current`) exige un contrato «accepted»: el botón nunca aparece y la ruta responde 409 «Esperá a que al menos uno de los trabajadores elegidos acepte el contrato». Las pruebas de integración no lo detectan porque ponen «accepted» directo en la base. **Arreglo:** «aceptado por las dos partes» ahora se decide con `contratoAceptadoPorLasDosPartes` (`shared/contratos/aceptacion.ts`): cuenta «accepted»/«in_progress» y también «pending»/«ready» con las dos aceptaciones. Lo usan la ruta `start-with-current` y el botón de la ficha (la lista de contratos del trabajo ahora trae las dos aceptaciones). `H25a` ya no toca la base: aprieta el botón, confirma y verifica que quien empieza cobra el 100 % y no queda saldo a favor. Prueba de integración nueva con el contrato tal como nace.
2. **El concepto dice «Plazas sin cubrir» con el equipo completo.** Si un equipo de 2 se completa por menos del presupuesto, el saldo a favor dice «Plazas sin cubrir «título»: …», aunque todos los lugares se cubrieron. El propio servicio lo llama «una cotización menor, no una plaza vacía», pero el texto se elige por «hay más de un lugar». **Arreglo:** «Plazas sin cubrir» sólo si quedaron lugares sin contrato. Un equipo completo contratado por menos dice «Diferencia a favor «título»: publicaste por X y los trabajadores contratados suman Y.» (`presupuestoDelTrabajo.ts`). El origen contable (`equipo_parcial` / `cotizacion_menor`) no cambia. `H25c` pasa.

**Verificado en staging (`82deab0`, 2026-12-15, con las cuentas de QA):** dos publicaciones «[PRUEBA QA]» de $6.000 para 2 personas, pagadas con saldo y aprobadas desde Publicaciones → moderación.
- Equipo flexible (`63b1ebf5`): la persona contratada queda con el contrato «pending» y las dos aceptaciones; el botón «Empezar con 1 de 2» aparece, la ruta responde 200, el trabajo pasa a «in_progress» y el contrato a $6.000 (100 %), sin saldo a favor.
- Equipo completo (`853cd4f7`): dos contratos de $2.500; el saldo a favor es de $1.000 y dice «Diferencia a favor «[PRUEBA QA] Equipo completo por menos 2143»: publicaste por $6.000 y los trabajadores contratados suman $5.000.»
- Las dos publicaciones quedan en staging (una empezada y otra con el equipo completo).

## Pruebas que estaban desactualizadas (corregidas)

1. **A1, A10, pago con saldo y M12**: esperaban el rótulo «Pendiente Aprobación» en admin → Publicaciones. Desde `c53a650` el rótulo unificado es «En revisión». Se actualizó la ayuda `aprobarPublicacion`.
2. **B1**: leía los datos de la cuenta de DOAPP apenas aparecía el título «Datos para la transferencia», antes de que llegaran las filas. Ahora espera a que esté la cuenta. La pantalla los mostraba bien.
3. **Reseñas y clave de panel que vence**: `reingresar()` borraba las cookies y navegaba a `/` mientras la web también navegaba sola, y Chromium cortaba una de las dos (`ERR_ABORTED`). Ahora reintenta una vez.
4. **Experiencia y currículum**: desde el 11/12 (pedido del dueño), «Configurar el perfil» y la edición de la experiencia y del currículum van en ventanas, y en la tarjeta sólo queda «Descargar». La prueba se adaptó a eso.
5. **Topes diarios** (sólo al repetir la prueba sobre la misma base): el tope ya guardado deja «Guardar topes» deshabilitado. Con base nueva pasa. No es una falla de la web.

## Observaciones nuevas (no son de la spec 006; las decide el dueño)

- **A. Dos `<h1>` en todas las páginas.** `index.html` tiene un `<h1>` oculto para buscadores («DoApp - Plataforma Freelance Argentina…»), en español también con la web en inglés. Un lector de pantalla lo anuncia primero en cada página, antes del título real. Arreglarlo tiene efecto en el SEO: decisión del dueño. **Decisión (dueño, 2026-12-16): «lo que sea mejor para el SEO».** **Arreglado:** el `<h1>` oculto se sacó; el mismo título (y una línea de descripción) pasó a ser contenido **visible** de partida dentro de `#root`. Un buscador que no ejecuta JavaScript lo lee igual; React lo reemplaza al montar, así que la página viva tiene un solo `<h1>`, el de cada pantalla. Es lo mejor de los dos lados: texto oculto puede tomarse como engaño, y Google ejecuta JavaScript y ve el `<h1>` real. Prueba: `tests/e2e-real/casos/regresion-006-observaciones.spec.ts` (A).
- **B. Admin → Publicaciones: el filtro dice «Pendiente Aprobación»** y la etiqueta de la fila dice «En revisión», para el mismo estado. También dice «Sin comprobante» en publicaciones pagadas con tarjeta, donde no corresponde un comprobante. **Decisión (dueño, 2026-12-16):** el rótulo correcto es «Pendiente de aprobación»; «Sin comprobante» está bien cuando no hay comprobante; el cliente también tiene que poder subirlo. **Arreglado:** «Pendiente de aprobación» en todos lados para ese estado de una publicación (rótulo compartido, «Mis trabajos», filtro y fichas del panel, padrón, perfil). Subir el comprobante **ya existía** para pagos por transferencia y Binance (botón «Subir el comprobante de pago» en la ficha del trabajo y en «Mis trabajos», pantalla `/payments/:id/comprobante`); con tarjeta Mercado Pago confirma solo el cobro y no se pide comprobante. Si se quiere permitir también ahí, queda preguntado al dueño.
- **C. Al tocar «Perfiles» se piden los perfiles dos veces**: una enseguida (el arreglo de H6) y otra ~600 ms después, cuando el cambio de tipo dispara la búsqueda con espera. No se ve en pantalla; es un pedido de más al servidor. **Arreglado** (dueño, 2026-12-16: «arreglar»): el buscador recuerda los filtros de la búsqueda que mandó sin esperar al tocar la pestaña y la búsqueda con espera no la repite (`SearchBar.tsx`). Prueba: mismo archivo (C), un solo pedido a `/api/users/directory`.
- **D. «Tu guía de inicio»** (el panel flotante abajo a la derecha) tapa a 1280×720 parte de los datos de la transferencia (titular, CUIT y banco) en la pantalla de pago. **Decisión (dueño, 2026-12-16): «permitir abrir o cerrar».** **Arreglado:** el botón de la cabecera ahora **minimiza** la guía a un botón redondo de 44 px en la esquina, que la vuelve a abrir; queda minimizada al volver. En las pantallas de pago y de comprobante arranca minimizada. Para que no aparezca más, «No mostrar más la guía» adentro. Prueba: mismo archivo (D).
- **E. Balance: el saldo a favor de una publicación activa figura como «Vinculado a publicaciones canceladas».** En staging, después del reintegro de $1.000 del equipo completo, la cuenta muestra «Libre: $0» y «Vinculado a publicaciones canceladas: $11.500» atribuido entero a otra publicación cancelada. El saldo total cuadra; el desglose no. Además, el saldo grande se escribe «$11500.00» y el resto de la pantalla «$11.500». **Arreglado:** gastar saldo (pagar otra publicación con saldo, o un aumento de precio) ahora baja el crédito de las publicaciones canceladas igual que un retiro: primero se usa lo libre (y el crédito de la misma publicación), después el de las otras, de la más vieja a la más nueva, con aviso «Usaste el saldo de una publicación» (`consumirCreditosAlGastar`). El saldo grande se pasa a número antes de darle formato. Los créditos que ya quedaron mal en staging no se corrigen solos: se van ajustando a medida que la cuenta gasta.
- **F. Pago con saldo: el resumen dice «Total a pagar ahora $6.336,60»** (con el costo de procesamiento de Mercado Pago) y con saldo se descuentan $6.000 (según el saldo que quedó: $22.500 − 2 × $6.000 + $1.000 = $11.500). El cobro está bien; el total que se muestra antes de elegir saldo no. **Arreglado:** si el saldo alcanza, el resumen agrega «Con tu saldo pagás (sin costo de procesamiento) $X», y la nota dice «Pagás lo mismo con Mercado Pago o con transferencia».
- **G. La franja de staging dice `master@82deab0`** aunque lo desplegado vino de la rama `staging`. **Arreglado:** el deploy deja la rama local en `master` y le pone encima `origin/staging`; ahora la franja toma la rama remota que apunta al commit que corre (`ramaDesplegada` en `server/services/deployInfo.ts`). El workflow no se tocó, para no romper la paridad con producción.
