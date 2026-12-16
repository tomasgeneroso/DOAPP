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
| 1.5 | Lint del cliente | ⚠️ | 27 errores y 71 avisos de las reglas nuevas de React (`setState` dentro de efectos, refs leídas al dibujar, `Date.now` al dibujar). El CI solo frena `rules-of-hooks`, que está en 0. Es deuda de rendimiento, no un fallo visible. |
| 1.6 | El CI corre la integración | ✅ arreglado | Antes ningún workflow corría `tests/integration`. Ahora los dos (`ci-cd.yml` y `staging.yml`) tienen el job `integracion`: Postgres 16, 4 máquinas en paralelo, y dentro de cada una tandas de 25 archivos (`scripts/integracion-por-tandas.sh`, porque en un solo proceso se queda sin memoria). **Ningún deploy sale si falla.** `tests/paridadDeStaging.test.ts` lo ata. |
| 1.8 | Modelos contra Postgres real (`--selectProjects models`) | ✅ | 8 archivos, 203 de 203. La de banear estaba salteada: usaba un id de admin inventado que la base rechaza; ahora crea un admin real. |
| 1.7 | Migraciones desde cero | ⚠️ | En el CI corren solo como informe (`continue-on-error`): parte del esquema lo arma `ensureSchema` al arrancar, no una migración. Una base nueva (otro servidor, una restauración) depende de eso. |

## 2. Seguridad

| # | Qué | Estado | Detalle |
|---|---|---|---|
| 2.1 | Documentos privados sin sesión (spec 004) | ✅ | Probado en staging con un archivo real (adjunto del ticket de prueba TK-000007, carpeta privada `tickets`): sin sesión 401, con otra cuenta 403, la dueña 200. También frenados: mayúsculas en la carpeta, `../` codificado y la consulta por `/api/archivo`. La spec 004 dice «sin planificar» pero el arreglo ya está (`server/middleware/archivosPrivados.ts`): falta que el dueño la cierre. |
| 2.2 | Tokens de confirmación en el panel | ✅ arreglado | `/api/admin/users` (lista, detalle y ficha) devolvía el `verificationToken` de cada persona: con él se confirma el correo de otra cuenta. Ahora el panel y los perfiles públicos excluyen una lista única de secretos (`server/utils/secretosDeUsuario.ts`). Prueba: `tests/integration/secretosEnElPanel.test.ts` (falla con el código anterior, pasa con el nuevo). | Verificado en staging (`401e61f`): las 10 rutas del panel ya no lo devuelven.
| 2.3 | Secretos en las respuestas de la API | ✅ | Recorridas en staging 16 rutas de una persona común y 10 del panel: ninguna devuelve contraseñas, semillas del 2FA ni datos de otra persona. `/api/auth/me` y `/api/balance` devuelven el DNI y el CBU **propios**. |
| 2.4 | Spec 001, H1: los modelos cargan los secretos por defecto | 🔒 | Hoy no se filtra nada (2.3), pero depende de que cada consulta los saque a mano. El plan (`defaultScope` + `toJSON`) está escrito y las 5 preguntas respondidas: **falta que el dueño confirme el plan**. |
| 2.5 | Spec 001, H2: DNI, fotos del documento y datos bancarios legibles en la base | 🔒 | Un respaldo filtrado los entrega (Ley 25.326). Mismo estado que 2.4. Es la parte más delicada (migración con datos reales). |
| 2.6 | Spec 001, H4: `ModuleConfig` y `Quote` aceptan filas incompletas | 🔒 | Severidad baja. Mismo plan. |
| 2.7 | Cabeceras de seguridad, cookie de sesión, CORS | ✅ | HSTS, `nosniff`, `Referrer-Policy`, `frame-ancestors`; la cookie `token` es `httpOnly`, `secure` y `SameSite=Lax`; un origen ajeno no recibe CORS con credenciales. |
| 2.8 | Freno a intentos de ingreso | ✅ | 10 intentos fallidos seguidos y el 11.º responde 429. |
| 2.9 | Cabeceras duplicadas y política de scripts | ✅ arreglado / ⚠️ | Un middleware viejo (`securityHeaders`) corría después de helmet y pisaba `X-Frame-Options` con `DENY` (nginx pone `SAMEORIGIN`: salían las dos) y el `Permissions-Policy` con uno que apaga la cámara y la ubicación. Se sacó; `tests/cabecerasYCors.test.ts` frena que vuelva. Verificado en staging (`401e61f`): la API manda `SAMEORIGIN` y el `Permissions-Policy` con cámara y ubicación; salen dos veces con el mismo valor (nginx y la app), que ya no se contradicen. **Falta decidir:** la web ya manda una CSP con `script-src` en modo *solo informe* (`Content-Security-Policy-Report-Only`); pasarla a obligatoria es la defensa de fondo contra un XSS, pero si falta un dominio se rompe algo (analytics, Facebook, mapas): conviene mirar primero qué informa el navegador. |

## 3. Dinero

| # | Qué | Estado | Detalle |
|---|---|---|---|
| 3.1 | Cobro real con Mercado Pago de producción | 🔒 | Nunca se probó: todo fue con el gemelo de Mercado Pago o con saldo. Desde esta sesión no se puede (la red no llega a Mercado Pago y hace falta una tarjeta real). Propuesta: el dueño publica un trabajo de monto mínimo en producción, lo paga con su tarjeta y lo cancela. |
| 3.2 | Reembolso real | 🔒 | Lo mismo: el reembolso de 3.1, desde el panel. Ver que llegue a la tarjeta y que el saldo y la auditoría cuadren. |
| 3.3 | Transferencia bancaria real | 🔒 | Una transferencia real a la cuenta de DOAPP, el comprobante y la aprobación desde el panel. |
| 3.4 | Pago con saldo, equipos y reintegros | ✅ | Probado hoy de punta a punta en staging (regresión 006, hallazgo 25) y en la integración. |
| 3.5 | Retiro real a una cuenta bancaria | 🔒 | Un retiro chico de una cuenta de prueba, hasta que la plata llega. |

## 4. Operación

| # | Qué | Estado | Detalle |
|---|---|---|---|
| 4.1 | Copias de seguridad de la base | 🔒 ❌ | No hay nada en el repo que las haga; si existen, son un cron del servidor que desde acá no se ve. Hay que confirmar que existen, que salen del servidor y **probar una restauración**. |
| 4.2 | Monitoreo y alertas | ❌ | No hay monitoreo externo de errores ni de caídas: solo la prueba de humo de cada deploy. Propuesta: un aviso de caída (un servicio de uptime) y un registro de errores del servidor y de la web. |
| 4.3 | Carga | 🔒 | No se probó. Staging y producción están en el mismo servidor (los dos deploys usan el mismo `SSH_HOST`): una prueba de carga sobre staging puede afectar a producción. Necesita el OK del dueño y un horario. |
| 4.4 | Deploy de staging | ✅ | Probado hoy: un corte de SSH al servidor dejó el commit anterior andando (rollback) y el reintento desplegó bien. |

## 5. Decisiones abiertas

| # | Qué | Estado |
|---|---|---|
| 5.1 | R1 de `REVISAR-ANTES-DE-PRODUCCION.md` («a cotizar» o precio base) | 🔒 |
| 5.2 | Spec 007 (equipo a cotizar por partes): faltan C2–C5 | 🔒 |
| 5.3 | Spec 003 (antecedentes penales): en clarificación | 🔒 |
| 5.4 | Observaciones A–D de la regresión 006 (`specs/006-informe-ux-2026-12-05/regresion-2026-12-15.md`) | 🔒 |

## 6. Fuera del código

| # | Qué | Estado |
|---|---|---|
| 6.1 | Términos, privacidad y facturación revisados por un abogado y un contador | 🔒 |
| 6.2 | Registro de la base de datos ante la autoridad de datos personales (Ley 25.326) | 🔒 |
| 6.3 | Claves de producción (Mercado Pago, Didit, correo) cargadas y distintas de las de staging | 🔒 — `server/scripts/paridadDeEntornos.ts` compara qué variables tiene cada entorno (no sus valores) y las migraciones aplicadas: correrlo en el servidor. Que los valores sean los de producción lo confirma el dueño. |
| 6.4 | `CLAUDE.md` fuera del repo | ✅ — la prueba que lo lee se saltea si no está. Queda la pregunta de fondo: si las instrucciones del proyecto tienen que estar en el repo (hoy el `.gitignore` las excluye, en las líneas 52 y 135). |
