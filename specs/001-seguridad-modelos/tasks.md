# Tareas 001 — Seguridad de los modelos

Cada tarea se puede revertir sola y trae su verificación. `clarify.md` respondido y `plan.md` confirmado por el dueño el 2026-12-16.

---

## Bloque A — Lo explotable hoy (H3)

- [ ] **T1 — Helper de campos permitidos** · `server/utils/pick.ts`
  - Función `pick(body, campos)` que devuelve sólo las claves listadas.
  - **Verificación**: prueba unitaria — claves no listadas no aparecen, y
    un `undefined` no pisa un valor existente.
  - **Riesgo**: ninguno, es código nuevo.

- [ ] **T2 — Editar trabajo con lista de campos** · `server/routes/jobs.ts:1166`
  - Reemplazar `{ ...req.body }` por `pick(req.body, [...])` con los campos
    que el dueño puede editar. `status`, `clientId`, `price` y
    `permanentlyCancelled` quedan fuera.
  - **Verificación**: `audit` sin SEC-05; y un PUT con `status: completed`
    en el body no cambia el estado del trabajo.
  - **Riesgo**: si falta un campo legítimo, la edición deja de guardarlo.
    Mitigación: comparar la lista contra el formulario del cliente.

---

## Bloque B — Secretos (H1)

- [ ] **T3 — `defaultScope` en los tres modelos** · `User`, `RefreshToken`, `PasswordResetToken`
  - Excluir `password`, `twoFactorSecret`, `verificationToken`,
    `phoneVerificationCode`, `token`, `replacedByToken`.
  - Agregar scope `withSecrets`.
  - **Verificación**: `User.findByPk(id)` no trae `password`;
    `User.scope('withSecrets').findByPk(id)` sí.
  - **Riesgo**: rompe el login hasta T4. Van en el mismo commit.

- [ ] **T4 — Usar `withSecrets` donde hace falta** · `server/routes/auth.ts` y servicios
  - Login, refresh, cambio de contraseña, verificación de email/teléfono, 2FA.
  - **Verificación**: probar los cinco flujos a mano, uno por uno.
  - **Riesgo**: un flujo olvidado falla en producción. Mitigación: buscar
    todos los usos de los campos excluidos antes de dar por cerrada la tarea.

- [ ] **T5 — `toJSON` como segunda capa** · los tres modelos
  - Borrar los secretos al serializar, incluso con el scope explícito.
  - **Verificación**: `JSON.stringify(await User.scope('withSecrets').findByPk(id))`
    no contiene el hash.
  - **Riesgo**: bajo.

---

## Bloque C — Identidad cifrada (H2)

- [ ] **T6 — Esquema: `dni_hash` y columnas más anchas** · migración
  - Agregar `dni_hash` indexado en `users` y `banned_identities`. Ampliar
    las columnas que van a guardar texto cifrado.
  - **Verificación**: migración `up` y `down` corridas sobre una copia.
  - **Riesgo**: bajo, sólo esquema.

- [ ] **T7 — Cifrado en el modelo + backfill** · `User`, `BannedIdentity`, `WithdrawalRequest`
  - Hooks de cifrado como los del CBU. Getters que descifran. `isEncrypted()`
    como guarda para no cifrar dos veces.
  - Backfill por lotes de 500.
  - **Verificación**: `audit` sin SEC-02; `SELECT dni FROM users LIMIT 5`
    devuelve texto cifrado; el getter devuelve el original; conteo de filas
    con dato igual antes y después.
  - **Riesgo**: el más alto de todos. Correr primero en copia, con conteo.

- [ ] **T8 — Búsquedas por hash** · `auth.ts:160`, `auth.ts:612`
  - `where: { dni }` pasa a `where: { dniHash: hashDni(dni) }`.
  - **Verificación**: un DNI baneado sigue bloqueando el registro; un DNI
    duplicado sigue siendo rechazado.
  - **Riesgo**: si se omite un lugar, el bloqueo de baneados deja de
    funcionar en silencio. Buscar todos los usos de `dni` en `where`.

---

## Bloque D — Cierre

- [ ] **T9 — Restricciones en `ModuleConfig` y `Quote`** · modelos + migración
  - **Verificación**: `audit` sin SEC-04.
  - **Riesgo**: una fila existente que viole la restricción frena la
    migración. Revisar antes con un `SELECT` de nulos.

- [ ] **T10 — Auditor en CI** · `.github/workflows/`
  - `node specs/tools/audit-model-security.mjs --ci` en el pipeline.
  - **Verificación**: introducir un hallazgo alto a propósito y comprobar
    que el pipeline falla; después revertirlo.
  - **Riesgo**: ninguno si va al final.

---

## Estado

| Tarea | Estado | Verificada |
|---|---|---|
| T1 | no hizo falta | El arreglo de T2 (commit `3a77a7a`, 2026-11-20) usa una lista explícita dentro de la ruta (`CAMPOS_EDITABLES_DEL_TRABAJO`) en lugar de un helper: cumple lo mismo sin código nuevo. |
| T2 | hecha (`3a77a7a`) | 2026-12-16: `audit` sin SEC-05; `tests/integration/trabajoEdicion.test.ts` 11/11 (`status`, `publicationPaid`, `clientId`, `doerId`, `permanentlyCancelled` del body se ignoran). **Diferencia con el plan**: `price` sigue editable a propósito: el cambio de presupuesto cobra o devuelve la diferencia (`server/services/cambioDePresupuesto.ts`), regla posterior al plan. |
| T3 | hecha (`2ff0646`) | `audit`: SEC-01 de User, RefreshToken y PasswordResetToken desaparecen (alta 4 → 1), ninguno nuevo. `tests/integration/secretosFueraDelAlcance.test.ts`: sin scope no vienen, con `withSecrets` sí, un `include` tampoco los trae y guardar no los borra. Integración completa 229/229. El auditor no reconocía `@DefaultScope`: se corrigió. |
| T4 | hecha (`2ff0646`) | 16 lecturas de secretos pasan a `withSecrets` (ingreso, 2FA del panel, clave de panel, cambio y alta de contraseña, verificación del dueño, teléfono, exportación). La integración encontró 11 pruebas que leían secretos con `findByPk` (ninguna en el código de la app); algunas, como las de borrar el 2FA, habrían pasado vacías. Los flujos en el navegador se prueban al cerrar (ver Verificación de cierre). |
| T5 | hecha | `JSON.stringify` de una fila leída con `withSecrets` no contiene el hash, la semilla, el token ni el código (prueba en `secretosFueraDelAlcance.test.ts`, 7/7). Integración completa 229/229 y unitarias 2816. Límite anotado: un modelo anidado en un `include` se serializa sin pasar por su `toJSON`; ahí protege T3. |
| T6 | hecha | Migración `20261216100000-dni-cifrado-con-huella`: `dni_hash` en `users` y `banned_identities`, `dni` a TEXT, índice único a `dni_hash`. Probada sobre una base con el esquema anterior y DNI en claro: `up` → backfill → `down` se niega con DNI cifrados → descifrar → `down` deja el esquema y los índices como estaban → `up` de nuevo. |
| T7 | hecha | Setter/getter en `User` y `BannedIdentity` (`server/utils/dniCifrado.ts`); backfill al arrancar (`server/services/dniExistentes.ts`, lotes de 500, idempotente, conteo antes/después, choques de DNI escrito distinto avisados y no unidos); vuelta atrás `server/scripts/descifrarDnis.ts`. En la base: texto cifrado; por el modelo: el DNI en claro. `audit`: alta 1 → 0. La clave derivada se guarda en memoria: `scryptSync` costaba ~28 ms por cada cifrado/descifrado. |
| T8 | hecha | 12 búsquedas pasan a `dni_hash` (registro ×2, completar registro, cambio de cuenta, registro en pasos ×2, Didit, panel de usuarios, identidades baneadas, beneficio de lanzamiento en SQL, borrar sin rastro). `tests/integration/dniCifrado.test.ts` 11/11: un DNI repetido se rechaza (también con puntos, en el modelo), uno baneado no se registra, el panel lo encuentra entero. Integración completa: 229 archivos, 1 falla en una prueba que contaba por `dni` en texto (corregida, 45/45 al repetir). Modelos 203/203. **Cambio visible**: el buscador del panel encuentra el DNI escrito entero, ya no por pedazos. |
| T9 | hecha | `@AllowNull(false)` en los 3 campos obligatorios de `ModuleConfig` y 11 de `Quote`; `quoteNumber` obligatorio solo en la base (lo pone un `@BeforeCreate`, que corre después de validar). Migración `20261216110000`: mira los nulos antes; completa los que tienen un valor por defecto obvio y saltea con aviso los que no (probado: `status` nulo → «sent», `is_active` nulo → true, `title` nulo → se saltea y avisa; `down` y `up` de nuevo). `audit`: SEC-04 desaparece (baja 2 → 0). Integración completa 229/229. |
| T10 | hecha | `node specs/tools/audit-model-security.mjs --ci` como puerta en `ci-cd.yml` y `staging.yml` (y `tests/paridadDeStaging.test.ts` lo ata). Verificado: con un modelo de prueba que guarda `password` sin protección sale con 1; sin él, con 0. |

## Verificación de cierre (2026-12-16)

| Qué | Antes | Después |
|---|---|---|
| `audit` alta / media / baja | 4 / 2 / 2 | **0** / 1 / **0** (la media que queda: rutas de las fotos del documento, anotada en `spec.md`) |
| `audit --ci` | — | sale con 0; con un hallazgo alto puesto a propósito, con 1 |
| `npm run typecheck` | limpio | limpio |
| `npm test` (unitarias) | 2811 de 2812 | 2817, 1 salteada (la de `CLAUDE.md`) |
| Integración completa | 223 archivos | 229 archivos (+ `secretosFueraDelAlcance`, `dniCifrado`, `secretosEnElPanel`…), 0 fallas |
| Modelos | 203 | 203 |
| `SELECT dni FROM users` | `30000001` | `e727b347…:fd7654c…:…` (texto cifrado); el modelo devuelve `30000001` |
| Base nueva desde cero | la primera migración fallaba | se arma y `db:migrate` no encuentra nada pendiente (166 migraciones) |
| Navegador (ingreso, registro, 2FA, pagos…) | 119/119 | **119/119** (25,8 min), con el esquema nuevo armado de cero |
| Base del navegador después de la corrida | — | 178 personas con DNI: 0 en claro, 178 con huella; 0 contraseñas sin hash |

**Estado: implementada y verificada. Falta la confirmación del dueño para cerrarla (Constitución, art. II).**
