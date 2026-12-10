# Auditoría de marketing, marca y UX de la portada — DOAPP

Fecha: 2026-12-09 · Alcance: portada pública (`/`), textos de comisión (Términos, artículo de la beta, checkout y avisos), paleta y accesibilidad de color. Las capturas están en `marketing/capturas/antes/` y `marketing/capturas/despues/`.

> **Qué no se hizo:** el análisis de la competencia **no** se hizo con navegación en vivo. Esta sesión no relevó otros sitios, y no hay datos de competidores en este documento. Hacerlo queda como pendiente (backlog MKT-20).

## 1. Resumen ejecutivo

| Tema | Antes | Problema | Ahora |
|---|---|---|---|
| Mensaje principal | Un título genérico de "plataforma freelance" con un CTA único, "Crear cuenta gratis" | No le hablaba a ninguno de los dos públicos ni decía qué se resuelve. Mandaba a registrarse antes de mostrar valor | "Resolvé lo que necesitás. / Ganá haciendo lo que sabés.", con dos caminos: **Necesito contratar** y **Busco trabajo** |
| Contraste del CTA | Texto blanco sobre naranja (2.69–2.80:1) | No llega a WCAG 2.2 AA (4.5:1) | Texto `#0B1423` sobre `#F77B19` (6.85:1) |
| Promesas | "Pagos asegurados", "el pago llega" | Prometían algo que DOAPP no garantiza: el pago se libera con la confirmación, o por la autoconfirmación de `AUTO_CONFIRMACION_HORAS` | "Pagos protegidos": el pago queda guardado en DOAPP hasta que se confirma el trabajo. Hay además un bloque "Lo que DOAPP no promete" (no verifica matrículas, T&C 4.6) |
| Orden de la página | El hero, después todo mezclado | La oferta aparecía antes de la propuesta de valor | Hero → qué necesitás resolver → cómo funciona → tranquilidad del acuerdo → comparación con lo informal → ejemplos → trabajos → oferta de lanzamiento → preguntas frecuentes → cierre |
| Comisión por plan | Los Términos y el checkout decían "PRO: 1 contrato libre por mes y 3%". El artículo de la beta, los avisos de fin de beta, el modal PRO y el panel admin decían "la misma para todos los planes" | Dos reglas distintas para la misma cosa. El código cobra la de los Términos | Todos los textos dicen la regla de `COMMISSION_RATES`: gratuito, PRO (más menor) y un contrato libre por mes con PRO. Un test lo controla |

## 2. Lo que se verificó en el código antes de escribir cada texto

- **Pago protegido:**
  - La publicación se paga antes de publicarse.
  - El dinero queda en DOAPP y se libera cuando el cliente confirma.
  - Si el cliente no confirma, se libera solo a las `AUTO_CONFIRMACION_HORAS` (24 h).
- **Reclamos:** se pueden hacer durante `RECLAMO_DIRECTO_HORAS` (72 h), con el dinero congelado. El plazo para disputar es `DIAS_PARA_DISPUTAR`.
- **Perfiles y trabajos:** las reseñas, los perfiles públicos (el buscador del inicio, pestaña «Perfiles») y los trabajos públicos (`/jobs/:id`) existen.
- **Cuentas:** la misma cuenta puede contratar y postularse.
- **Comisión:**
  - Fuera de la beta: `COMMISSION_RATES.free` en el plan gratuito y `COMMISSION_RATES.pro` con PRO, más `POLITICAS.CONTRATOS_LIBRES_POR_MES` contrato libre por mes.
  - Durante la beta es 0%.
  - Hay un piso de `MINIMUM_COMMISSION_EUR`.
  - La paga el cliente.
- **Oferta de lanzamiento:** las primeras 2000 personas verificadas reciben un contrato sin comisión y un mes de PRO.
- **Verificación de identidad:** si Didit está apagado, no se promete "perfil verificado" (`useVerificacionEncendida`).

Ningún texto de la portada escribe a mano números de comisión ni la fecha de fin de la beta. Salen de las constantes y de `usePlatformPhase`.

## 3. Hallazgos

### Resueltos en esta entrega

1. **Hero sin propuesta de valor ni segmentación.** Se rehízo con dos caminos. Ninguno de los dos manda a `/register` de entrada: "Necesito contratar" baja a las categorías y "Busco trabajo" baja a los trabajos disponibles.
2. **CTA naranja con texto blanco**, que no cumplía el contraste. Ahora tiene texto noche.
3. **Promesas que el producto no cumple tal cual** ("Pagos asegurados", "el pago llega"). Se reemplazaron.
4. **Falta de respuesta a las dudas típicas** ("¿y si no viene?", "¿y si no me pagan?"). Se agregó la sección "Tranquilidad del acuerdo" con los mecanismos reales y sus plazos.
5. **Sin preguntas frecuentes en la portada.** Se agregaron 9; la de costos usa las constantes.
6. **Las pestañas de "Cómo funciona" estaban hechas a mano** (`role="tab"` fuera de `Pestanas`). Ahora usan `client/components/ui/Pestanas.tsx`.
7. **Las tarjetas de ejemplo no se distinguían de datos reales.** Ahora tienen la nota "ejemplos ilustrativos".
8. **Inconsistencia de la comisión por plan** (sección 1). Se corrigieron:
   - `shared/content/betaPost.ts`, en el resumen y en el cuerpo;
   - `BetaBanner.tsx` y `BetaNotice.tsx`;
   - `ProMembershipModal.tsx`;
   - `admin/FinancialTransactions.tsx`;
   - `membership.commissionInfo`, `commissionTitle` y `commissionSame` en `en.json`, y `commissionStructure` en `es.json`.
9. **Gris secundario de la propuesta** (`#64748B` sobre `#F5F7FA`) da 4.43:1 y no cumple. Se usa `#5B6B80` (5.07:1).

### Pendientes (ver el backlog)

- **Blanco sobre `sky-500`** (2.77:1). Se usa en muchos botones de la app, entre ellos "Registrarme" del encabezado. Es un cambio transversal → MKT-01.
- **Después del registro aparece un modal que ofrece PRO**, aunque durante la beta todas las cuentas ya tienen PRO → MKT-03.
- **Las preguntas frecuentes de Configuración** dicen "ambas partes confirman" y que siempre aprueba un administrador. No coincide con el flujo actual → MKT-04.
- **La promo "1 mes de PRO" durante la beta** confunde, porque la beta ya da PRO. Se aclara con una nota, pero la condición comercial no se cambió → MKT-05.
- **`index.html` tiene un `<h1>` oculto** ("…Pagos Seguros mediante Escrow") además del `<h1>` del hero, y el meta description y el og dicen "escrow". Son dos `<h1>` y un término que el resto del sitio ya no usa. Como afecta al SEO, no se cambió sin decisión → MKT-06.
- **La portada pasó de ~9.100 px a ~14.400 px de alto** (a 390 px de ancho). Hay que medir la profundidad de scroll antes de sumar más secciones → MKT-07.

## 4. Accesibilidad del color (medido)

| Combinación | Contraste | Uso |
|---|---|---|
| `#0B1423` sobre `#F77B19` | 6.85:1 ✅ | CTA principal |
| Blanco sobre `#F77B19` | 2.69–2.80:1 ❌ | No se usa |
| `#38B8E4` sobre `#0B1423` | 8.03:1 ✅ | Acentos y CTA secundario sobre oscuro |
| `#38B8E4` sobre blanco | 2.30:1 ❌ | No se usa como texto sobre claro |
| `#036C91` sobre `#F5F7FA` | 5.50:1 ✅ | Enlaces sobre claro |
| `#5B6B80` sobre `#F5F7FA` | 5.07:1 ✅ | Texto secundario |
| `#64748B` sobre `#F5F7FA` | 4.43:1 ❌ | Lo proponía el brief; se reemplazó |
| slate-500 sobre `#0B1423` | 3.88:1 ❌ | Se reemplazó por slate-400 en la portada |
| Blanco sobre sky-500 | 2.77:1 ❌ | Pendiente (MKT-01) |

## 5. Medidas antes y después (portada, visitante)

| Ancho | Antes: alto / primer CTA | Después: alto / CTAs | Desborde horizontal |
|---|---|---|---|
| 320 | 9.367 px / "Crear cuenta gratis" en y 612–668 | 15.390 px / "Necesito contratar" en y 409–461, "Busco trabajo" en 473–529 | No |
| 390 | 9.135 / 581–637 | 14.424 / 409–461, 473–529 | No |
| 768 | 6.378 / 750–806 | 10.354 / 438–494 (en la misma fila) | No |
| 1440 | 5.125 / 742–798 | 8.866 / 534–590 | No |

Con un viewport de 320×800, los dos caminos entran en la primera pantalla.
