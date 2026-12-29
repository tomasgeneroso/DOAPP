# Lista de salida a producción

Qué tiene que estar resuelto antes de abrir DOAPP al público, con lo que se probó y lo que falta. No es una especificación: cuando un punto
necesita cambiar el modelo de datos o el dinero, pasa a su `spec.md` (Constitución, artículo II).

- **Armada**: 2026-12-15, sobre `staging` en `19fe444`; actualizada 2026-12-16 con `staging` en `401e61f`.
- **Leyenda**: ✅ probado y bien · ⚠️ funciona pero hay algo para decidir o mejorar · ❌ falta, bloquea la salida · 🔒 necesita al dueño (dinero real,
  acceso al servidor, una decisión).

## 1. Pruebas automáticas

| # | Qué | Estado | Detalle |
|---|---|---|---|
| 1.1 | Unitarias (`npm test`) | ✅ | 2813 pasan y 1 se saltea: la que lee `CLAUDE.md` ahora se saltea cuando el archivo no está (ver 6.4). |
| 1.2 | Integración completa (`tests/integration` y `tests/routes`) | ✅ | 228 archivos: 223 de `tests/integration` (2443 pruebas) y 5 de `tests/routes` (69 pruebas), todas pasan (2026-12-15/16). |
| 1.3 | Navegador, escritorio y celular (`tests/e2e-real`) | ✅ | 119 de 119 (escritorio 115, celular 4), contra el build de producción con los gemelos de Mercado Pago, Didit y el correo. |
| 1.4 | Typecheck | ✅ | Sin errores. |
| 1.5 | Lint del cliente | ✅ arreglado | 0 errores (98 avisos). Los 27 «errores» eran tres reglas del React Compiler (`set-state-in-effect`, `refs`, `purity`) que el plugin v7 trae como error; el proyecto usa React 18 **sin** el compilador y lo que marcaban son patrones correctos (cargar datos en un efecto, una ref con el último callback, `Date.now()` en una cuenta regresiva). Quedan como aviso. A cambio, el CI ahora frena **cualquier** error de lint del cliente (antes solo `rules-of-hooks`). |
| 1.6 | El CI corre la integración | ✅ arreglado | Antes ningún workflow corría `tests/integration`. Ahora los dos (`ci-cd.yml` y `staging.yml`) tienen el job `integracion`: Postgres 16, 4 máquinas en paralelo, y dentro de cada una tandas de 25 archivos (`scripts/integracion-por-tandas.sh`, porque en un solo proceso se queda sin memoria). **Ningún deploy sale si falla.** `tests/paridadDeStaging.test.ts` lo ata. |
| 1.8 | Modelos contra Postgres real (`--selectProjects models`) | ✅ | 8 archivos, 203 de 203. La de banear estaba salteada: usaba un id de admin inventado que la base rechaza; ahora crea un admin real. |
| 1.7 | Una base nueva se puede armar | ✅ arreglado | Las migraciones solas no arman una base vacía (la primera ya falla: `payments` la creó `sync()`, no una migración). `server/scripts/crearBaseNueva.ts` arma el esquema desde los modelos (el mismo contra el que corre toda la integración), aplica RLS y anota las migraciones; se niega si la base tiene tablas. El CI lo corre sobre un Postgres vacío y exige que `db:migrate` no encuentre nada pendiente: pasó de informe a **puerta**. Probado acá: 64 tablas, 21 con RLS, 165 migraciones anotadas. |

## 2. Seguridad

| # | Qué | Estado | Detalle |
|---|---|---|---|
| 2.1 | Documentos privados sin sesión (spec 004) | ✅ | Probado en staging con un archivo real (adjunto del ticket de prueba TK-000007, carpeta privada `tickets`): sin sesión 401, con otra cuenta 403, la dueña 200. También frenados: mayúsculas en la carpeta, `../` codificado y la consulta por `/api/archivo`. La spec 004 dice «sin planificar» pero el arreglo ya está (`server/middleware/archivosPrivados.ts`): falta que el dueño la cierre. |
| 2.2 | Tokens de confirmación en el panel | ✅ arreglado | `/api/admin/users` (lista, detalle y ficha) devolvía el `verificationToken` de cada persona: con él se confirma el correo de otra cuenta. Ahora el panel y los perfiles públicos excluyen una lista única de secretos (`server/utils/secretosDeUsuario.ts`). Prueba: `tests/integration/secretosEnElPanel.test.ts` (falla con el código anterior, pasa con el nuevo). | Verificado en staging (`401e61f`): las 10 rutas del panel ya no lo devuelven.
| 2.3 | Secretos en las respuestas de la API | ✅ | Recorridas en staging 16 rutas de una persona común y 10 del panel: ninguna devuelve contraseñas, semillas del 2FA ni datos de otra persona. `/api/auth/me` y `/api/balance` devuelven el DNI y el CBU **propios**. |
| 2.4 | Spec 001, H1: los modelos cargan los secretos por defecto | ✅ implementado, falta tu cierre | `@DefaultScope` + `scope('withSecrets')` en los 16 lugares que los leen + `toJSON` como segunda capa (T3–T5). |
| 2.5 | Spec 001, H2: DNI legible en la base | ✅ implementado, falta tu cierre | DNI cifrado con huella para buscar, backfill al arrancar y vuelta atrás probada (T6–T8). **Staging**: `ENCRYPTION_KEY` confirmada por el dueño (2026-12-16); desplegado en staging (e44c4d9), migraciones corridas, ingreso y `/api/auth/me` sin secretos verificados en el navegador. **Producción**: `ENCRYPTION_KEY` confirmada por el dueño (2026-12-17). Antes estaba pendiente porque, si faltaba, se usaba una de reserva y al ponerla después lo cifrado no se podía leer. Fotos del documento: aparte (ver `specs/001-seguridad-modelos/spec.md`). |
| 2.6 | Spec 001, H4: `ModuleConfig` y `Quote` aceptan filas incompletas | ✅ implementado, falta tu cierre | T9; y la auditoría frena el deploy si aparece un hallazgo alto (T10). |
| 2.7 | Cabeceras de seguridad, cookie de sesión, CORS | ✅ | HSTS, `nosniff`, `Referrer-Policy`, `frame-ancestors`; la cookie `token` es `httpOnly`, `secure` y `SameSite=Lax`; un origen ajeno no recibe CORS con credenciales. |
| 2.8 | Freno a intentos de ingreso | ✅ | 10 intentos fallidos seguidos y el 11.º responde 429. |
| 2.9 | Cabeceras duplicadas y política de scripts | ✅ arreglado / ⚠️ | Un middleware viejo (`securityHeaders`) corría después de helmet y pisaba `X-Frame-Options` con `DENY` (nginx pone `SAMEORIGIN`: salían las dos) y el `Permissions-Policy` con uno que apaga la cámara y la ubicación. Se sacó; `tests/cabecerasYCors.test.ts` frena que vuelva. Verificado en staging (`401e61f`): la API manda `SAMEORIGIN` y el `Permissions-Policy` con cámara y ubicación; salen dos veces con el mismo valor (nginx y la app), que ya no se contradicen. **Falta decidir:** la web ya manda una CSP con `script-src` en modo *solo informe* (`Content-Security-Policy-Report-Only`); pasarla a obligatoria es la defensa de fondo contra un XSS, pero si falta un dominio se rompe algo (analytics, Facebook, mapas): conviene mirar primero qué informa el navegador. | **Avance (2026-12-16)**: recorrí staging con la política en modo aviso y lo único que bloquearía es el analytics de Cloudflare (`static.cloudflareinsights.com`), que ya se agregó. Para encenderla: `CSP_SOLO_AVISA = false` en `shared/seguridad/csp.ts`, `npx tsx server/scripts/generarSeguridadNginx.ts` y copiar `nginx/seguridad.conf` al servidor (no lo instala el deploy). 🔒 Desde acá no se pudo cargar Facebook ni Google Tag Manager (la red de esta sesión los bloquea): conviene mirar la consola de producción un día antes de encenderla.

## 3. Dinero

| # | Qué | Estado | Detalle |
|---|---|---|---|
| 3.1 | Cobro real con Mercado Pago de producción | 🔒 | Nunca se probó: todo fue con el gemelo de Mercado Pago o con saldo. Desde esta sesión no se puede (la red no llega a Mercado Pago y hace falta una tarjeta real). Propuesta: el dueño publica un trabajo de monto mínimo en producción, lo paga con su tarjeta y lo cancela. | **El dueño lo prueba en producción** (2026-12-16).
| 3.2 | Reembolso real | 🔒 | Lo mismo: el reembolso de 3.1, desde el panel. Ver que llegue a la tarjeta y que el saldo y la auditoría cuadren. | **El dueño lo prueba en producción** (2026-12-16).
| 3.3 | Transferencia bancaria real | 🔒 | Una transferencia real a la cuenta de DOAPP, el comprobante y la aprobación desde el panel. | **El dueño lo prueba en producción** (2026-12-16).
| 3.4 | Pago con saldo, equipos y reintegros | ✅ | Probado hoy de punta a punta en staging (regresión 006, hallazgo 25) y en la integración. |
| 3.5 | Retiro real a una cuenta bancaria | 🔒 | Un retiro chico de una cuenta de prueba, hasta que la plata llega. | **El dueño lo prueba en producción** (2026-12-16).

## 4. Operación

| # | Qué | Estado | Detalle |
|---|---|---|---|
| 4.1 | Copias de seguridad de la base | 🔒 ❌ | No hay nada en el repo que las haga; si existen, son un cron del servidor que desde acá no se ve. Hay que confirmar que existen, que salen del servidor y **probar una restauración**. | **Avance (2026-12-18)**: el dueño sacó una copia manual de producción con `pg_dump -Fc` (431 KB), probó restaurarla en una base aparte (19 usuarios, coincide) y la bajó a su computadora. Sigue faltando que las copias salgan solas (un cron diario que las saque del servidor). |
| 4.2 | Monitoreo y alertas | ⚠️ en parte | `.github/workflows/vigilancia.yml`: cada 10 minutos corre la prueba de humo contra producción y staging; si falla dos veces seguidas, GitHub te manda un correo. **Empieza cuando llegue a master** (GitHub solo corre lo programado desde la rama principal). Falta, si lo querés: un registro de errores del servidor y de la web (Sentry o similar), que necesita una cuenta tuya. |
| 4.3 | Carga | 🔒 | No se probó. Staging y producción están en el mismo servidor (los dos deploys usan el mismo `SSH_HOST`): una prueba de carga sobre staging puede afectar a producción. Necesita el OK del dueño y un horario. | Producción tiene menos de 15 usuarios reales (2026-12-16): no bloquea la salida; conviene antes de una campaña que traiga mucha gente junta.
| 4.4 | Deploy de staging | ✅ | Probado hoy: un corte de SSH al servidor dejó el commit anterior andando (rollback) y el reintento desplegó bien. |
| 4.5 | `MP_WEBHOOK_PROCESA_PAGOS=true` en staging | ⏳ para más adelante (el dueño, 2026-12-17) | Producción la tiene; staging no. Sin ella, en staging el aviso automático de Mercado Pago no confirma nada: la publicación (spec 008, T11) se confirma solo cuando el cliente vuelve de pagar, y el pago en efectivo pide «recargá la página». Ponerla deja staging igual a producción y permite probar ahí que se publique aunque el cliente cierre la pestaña (prueba A7). |
| 4.6 | Freno de publicaciones en producción | ⏳ al desplegar 008 | La fila del módulo «Aprobación de publicaciones pagadas» en producción seguramente quedó encendida (antes arrancaba encendido). Con el freno encendido todo sigue yendo a aprobación: para que lo pagado por Mercado Pago se publique solo (D14), apagarlo desde Módulos después de desplegar. |
| 4.7 | Correo por los Términos nuevos (008) | ⏳ al desplegar 008 | El cartel de la versión 3 aparece solo a las cuentas que ya existían. El correo se manda aparte desde `/admin/correos`, categoría «servicio», con los puntos de `shared/legal/cambiosDePoliticas.ts`. |
| 4.8 | Borrar las columnas viejas (008 T17) en un despliegue aparte | ⏳ después de A–H | El commit de T17 trae una migración que borra `jobs.pricing_mode`, `jobs.payment_mode` y `contracts.payment_mode` con el `db:migrate` del despliegue. Mezclar a staging primero hasta T16 y, cuando eso anda, T17. En producción, igual, y con el conteo T2 en 0 (si no, la migración se niega y no cambia nada). |

## 5. Decisiones abiertas

| # | Qué | Estado |
|---|---|---|
| 5.1 | R1 de `REVISAR-ANTES-DE-PRODUCCION.md` («a cotizar» o precio base) | ✅ decidido: precio base con cotizaciones (spec 008, implementada y en staging; falta tu cierre) |
| 5.2 | Spec 007 (equipo a cotizar por partes): faltan C2–C5 | ✅ decididas por el dueño (2026-12-16, `specs/007-equipo-a-cotizar-por-partes/clarify.md`); falta planificarla e implementarla, no bloquea la salida de 008 |
| 5.3 | Spec 003 (antecedentes penales): en clarificación | 🔒 — C1 decidida (2026-10-25: solo el resultado); no bloquea la salida de 008 |
| 5.4 | Observaciones A–D de la regresión 006 (`specs/006-informe-ux-2026-12-05/regresion-2026-12-15.md`) | ✅ decididas por el dueño (2026-12-16) y arregladas |

## 6. Fuera del código

| # | Qué | Estado |
|---|---|---|
| 6.1 | Términos, privacidad y facturación revisados por un abogado y un contador | 🔒 |
| 6.2 | Registro de la base de datos ante la autoridad de datos personales (Ley 25.326) | 🔒 |
| 6.3 | Claves de producción (Mercado Pago, Didit, correo) cargadas y distintas de las de staging | 🔒 — `server/scripts/paridadDeEntornos.ts` compara qué variables tiene cada entorno (no sus valores) y las migraciones aplicadas: correrlo en el servidor. Que los valores sean los de producción lo confirma el dueño. |
| 6.4 | `CLAUDE.md` fuera del repo | ✅ — la prueba que lo lee se saltea si no está. Queda la pregunta de fondo: si las instrucciones del proyecto tienen que estar en el repo (hoy el `.gitignore` las excluye, en las líneas 52 y 135). |

## 7. Salida de 009 (todo al saldo y retiro)

Agregada 2026-12-29, con 009 cerrada en la rama y en staging (`specs/009-salidas-por-saldo-y-retiro/cierre.md`). Sale **junto con** 008: el flujo nuevo, los términos nuevos y el corte de los caminos viejos van en la misma salida a producción (plan de 009, «por qué no un interruptor»).

| # | Qué | Estado | Detalle |
|---|---|---|---|
| 7.1 | Los que esperan un pago a mano, **antes** del corte | 🔒 | En el servidor de producción: `npx tsx server/scripts/listarPagosEnEspera009.ts` (solo lee) y, para los de varios lugares, `npx tsx server/scripts/cerrarEsperasDeVariosLugares009.ts` (sin `--aplicar` solo lee). El dueño marca como pagados los que salgan, desde el panel de hoy, **antes de desplegar 009**; después del despliegue esas rutas responden 410. Los dos tienen que dar 0. En staging dieron 0. |
| 7.2 | Copia de seguridad antes de desplegar | 🔒 | `pg_dump -Fc` de producción justo antes, como en 4.1. 009 trae dos migraciones, las dos con `down`: `20261228100000-soporte-aprueba-retiros.cjs` y `20261228120000-version-de-los-terminos.cjs` (`users.terms_version`, admite nulos). |
| 7.3 | Términos publicados | ⏳ al desplegar | Versión `2026-12-28` (`shared/legal/version.ts`). Al entrar, cada cuenta acepta la versión nueva (428 `TERMINOS_NUEVOS`, T27). El correo del cambio (versión 4 de `shared/legal/cambiosDePoliticas.ts`) se manda desde `/admin/correos`, categoría «servicio», como en 4.7. **Antes**: la revisión de 6.1 (abogado), porque cambia 7.6, 7.9, 7.10, 7.12, 9.1–9.3 y 10.7. |
| 7.4 | La app del celular a la par | 🔒 | La versión publicada en las tiendas recibe 428 y no tiene la pantalla de aceptación; la nueva (T28) sí. Publicar la nueva app en las tiendas junto con el despliegue. La app nueva **no se vio en un aparato** desde estas sesiones: abrirla en Expo antes. |
| 7.5 | Auditoría de saldos antes y después | 🔒 | Administración → Auditoría de saldos (`GET /api/admin/hubs/auditoria-saldos`): cero diferencias antes del despliegue y después. En staging tampoco se corrió desde esta sesión (no tiene las cuentas). |
| 7.6 | Clave de Binance | 🔒 | Las comisiones de retiro a Binance se consultan con la clave de la cuenta de DOAPP, cargada como secreto del entorno (nunca en el código). Sin clave, el retiro a Binance responde 503 y no inventa una comisión. |
| 7.7 | Tasa del retiro a otra cuenta | ✅ decidido | 1,2 % fija por ahora (`COMISION_RETIRO_A_BANCO`, `shared/pagos/comisionDelRetiro.ts`); a una cuenta de Mercado Pago, 0. |
