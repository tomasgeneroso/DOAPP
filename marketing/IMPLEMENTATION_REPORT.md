# Informe de implementación

Rama: `staging`. No se agregaron dependencias. No se cambiaron permisos ni roles, salvo lo que el dueño pidió en el punto 16. Tampoco se cambiaron las tasas ni las condiciones comerciales: solo se corrigieron los textos que contradecían la regla vigente.

## Qué se implementó

### Portada (`client/pages/Index.tsx` + `client/components/home/portada/`)

| Componente | Contenido |
|---|---|
| `HeroDeLaPortada.tsx` | El mensaje con dos líneas, el subtítulo, los CTAs **Necesito contratar** (acción, texto noche) y **Busco trabajo** (borde cielo), los tres sellos y el lema |
| `mensajesDeLaPortada.ts` | Las variantes a/b/c/d para los experimentos (`?mensaje=`) |
| `QueNecesitasResolver.tsx` | Las categorías reales (`JOB_CATEGORIES`) que llevan al buscador del inicio con la pestaña de perfiles y el rubro (`/?buscar=perfiles&rubro=#trabajos`) |
| `TranquilidadDelAcuerdo.tsx` | Las dudas de cada lado, los mecanismos con los plazos de `POLITICAS` y lo que DOAPP no promete |
| `ComparacionInformal.tsx` | DOAPP contra el arreglo informal |
| `VentajaDeLanzamiento.tsx` | La oferta de lanzamiento, con la nota de la beta tomada de `usePlatformPhase` |
| `PreguntasFrecuentes.tsx` | 9 preguntas; la de costos usa las constantes |
| `CierreDeLaPortada.tsx` | El CTA final |

- "Cómo funciona" usa `Pestanas`.
- Las tarjetas de trabajos llevan a `/jobs/:id`.
- Los ejemplos llevan la nota "ejemplos ilustrativos".
- El buscador del inicio (`SearchBar.tsx`) acepta `?buscar=perfiles&rubro=` (solo si es una categoría válida); la página `/profesionales` se eliminó el 2026-12-10 y redirige ahí.

### Marca y color

- Los tokens `marca.*` están en `tailwind.config.ts`, y las variables CSS en `client/global.css`. Ver BRAND_GUIDELINES.md.

### Analítica

- `portadaCamino`, `portadaRubro` y `portadaPregunta`, con consentimiento y sin datos personales.

### Comisión por plan, una sola regla (pedido de Producto)

La regla es la del código (`commissionService`, `COMMISSION_RATES`) y la de los Términos (7.3 y 8.1):

- plan gratuito: `COMMISSION_RATES.free`;
- PRO: `COMMISSION_RATES.pro`, más `POLITICAS.CONTRATOS_LIBRES_POR_MES` contrato libre de comisión por mes;
- beta: 0%;
- la comisión la paga el cliente.

El checkout (`MembershipCheckout.tsx`) ya la decía. Se corrigió lo que afirmaba "la misma para todos los planes":

- `shared/content/betaPost.ts` (el resumen, la respuesta "¿Qué significa sin comisión?" y el cuerpo);
- `client/components/BetaBanner.tsx` y `BetaNotice.tsx`, en el aviso de fin de la beta;
- `client/components/ProMembershipModal.tsx` y `membership.commissionInfo` (es/en);
- `en.json` → `membership.commissionTitle` y `commissionSame` (decían "PRO does not change it");
- `es.json` → `commissionStructure`;
- `client/pages/admin/FinancialTransactions.tsx` (la ayuda y el título de la columna);
- los comentarios de `Membership.model.ts` y `commissionService.ts`.

Test nuevo: `tests/comisionesSincronizadas.test.ts`, bloque "la comisión por plan es una sola regla…". Comprueba que ningún texto diga "igual o misma para todos los planes" (es/en) y que los Términos, el artículo, el checkout, el modal y los avisos usen la tasa de PRO y el contrato libre por mes.

### Correcciones a partir de las respuestas del dueño (informe UX 006)

- **12:** si algo falla, no se responde éxito. Se quitó `pasoPosteriorFallido`.
- **19:** las cotizaciones abiertas ya no se cierran solas. Se revirtió `contratacion.ts`.
- **16:** una publicación sin publicar solo la ve el cliente dueño. Para cualquier otra persona responde 404.
- **17:** si llega la fecha de inicio y no hay postulados, la publicación se pausa y se avisa al cliente con una notificación y un correo (`server/jobs/pausaSinPostulados.ts`). No se puede reanudar sin una fecha nueva (409 `FECHA_DE_INICIO_PASADA`). En la publicación, el botón pasa a ser "Actualizar la fecha".
- **2:** sin respuesta del dueño. Queda como estaba.

## Pruebas

- `npm run typecheck`: ✅.
- **Tests unitarios y de textos:**
  - `tests/portadaTextos.test.ts`, actualizado para la portada nueva;
  - `tests/comisionesSincronizadas.test.ts`: 57 de 58. El que falla ya fallaba antes: lee `CLAUDE.md`, que no está en el repositorio.
- **Integración**, sobre Postgres local en tandas, porque la corrida completa se queda sin memoria. Tests ajustados:
  - `reprogramarDosVeces` y `devolucionesPendientes`: ahora esperan la pausa en vez de la cancelación.
  - `unaSolaPuertaParaContratar`, `aceptacionDePostulaciones` y `chatYAceptacion`: postularse después de la hora de inicio ya no se puede, así que se postula a tiempo y después se mueve la fecha.
  - `pagoDelContratoCadena`: espera al contrato. Ver el pendiente siguiente.
- **Capturas:** `marketing/capturas/antes/` y `marketing/capturas/despues/`, de 320 a 1440 px, con `mediciones.json`:
  - no hay desborde horizontal en ningún ancho;
  - a 320×800 los dos CTAs entran en la primera pantalla.

## Pendientes y riesgos documentados (no ejecutados sin autorización)

1. **El webhook de Mercado Pago no es atómico.** Guarda el pago y el contrato en dos escrituras. El commit `6690525` hizo visible la carrera en `pagoDelContratoCadena`: el test leía el contrato entre las dos escrituras. Se arregló el test, no el flujo (MKT-02).
2. **El 409 `CONTRATO_YA_EXISTE` al pagar una cotización** con contrato vivo se mantiene para evitar un doble cobro. Falta la decisión del dueño (MKT-12).
3. **Una publicación pausada sin postulantes que nunca se reprograma** deja el dinero guardado sin plazo (MKT-09).
4. **Las publicaciones en `pending_approval` sin postulantes** se siguen cancelando al llegar el `endDate` (MKT-08).
5. **SEO de `index.html`:** tiene un `<h1>` duplicado y usa "escrow" (MKT-06).
6. **Contraste del blanco sobre `sky-500`** en toda la app (MKT-01).
7. **El análisis de la competencia** no se hizo con navegación en vivo (MKT-20).
