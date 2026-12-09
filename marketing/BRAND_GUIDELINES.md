# Guía de marca — DOAPP

**Logo:** se mantiene el actual, sin cambios ("MANTENER LOGO ACTUAL").

## Esencia

- **Promesa:** "Lo que se acuerda, se cumple."
- **Para quien contrata:** resolver lo que necesita con un acuerdo claro y el pago protegido.
- **Para quien trabaja:** ganar haciendo lo que sabe, con el pago guardado antes de empezar.
- **Sellos:**
  - Pagos protegidos;
  - Acuerdos claros;
  - Sin vueltas.

## Voz

- **Español rioplatense, con voseo** ("Resolvé", "Ganá", "Contá").
- **Concreta.** Cada afirmación tiene que ser verdad en el código hoy. Las cifras (comisión, plazos, precios, fecha de la beta) salen de las constantes, nunca escritas a mano.
- **Sin promesas absolutas.** No se usan "asegurado", "garantizado", "100% seguro" ni "verificado" (este último solo cuando la verificación está encendida).
- **Decir también lo que DOAPP no hace.** Por ejemplo, que no verifica matrículas profesionales (T&C 4.6).

## Paleta (tokens en `tailwind.config.ts` → `marca.*` y variables en `client/global.css`)

| Token | Hex | Uso | No usar para |
|---|---|---|---|
| `marca-noche` | `#0B1423` | Fondo institucional; texto sobre naranja | — |
| `marca-superficie` | `#152238` | Tarjetas sobre noche | — |
| `marca-cielo` | `#38B8E4` | Acentos, íconos, texto destacado y CTA secundario **sobre oscuro** | Texto sobre fondo claro (2.30:1) |
| `marca-cielo-texto` | `#036C91` | Enlaces y datos sobre claro (5.50:1) | — |
| `marca-accion` | `#F77B19` | **Una** acción principal por pantalla, siempre con texto noche (6.85:1) | Decoración; texto blanco encima (2.7:1) |
| `marca-accion-hover` | `#FB923C` | Estado hover del CTA | — |
| `marca-fondo` | `#F5F7FA` | Fondo de las pantallas operativas | — |
| `marca-texto-secundario` | `#5B6B80` | Texto secundario sobre claro (5.07:1) | — |

**Corrección al brief:** el `#64748B` propuesto para el texto secundario da 4.43:1 sobre `#F5F7FA` y no cumple AA. Se reemplazó por `#5B6B80`.

## Botones

- **Principal:** `ESTILO_BOTON_PRINCIPAL` (en `HeroDeLaPortada.tsx`). Fondo acción, texto noche, alto mínimo de 52 px y anillo de foco cielo.
- **Secundario:** `ESTILO_BOTON_SECUNDARIO`. Borde y texto cielo sobre noche.
- Se reutilizan las mismas constantes en las demás secciones. No se crean variantes nuevas.

## Componentes

- Pestañas: siempre `client/components/ui/Pestanas.tsx`.
- Las secciones de la portada viven en `client/components/home/portada/`. Cada una toma sus cifras de `POLITICAS`, `COMMISSION_RATES`, `MINIMUM_COMMISSION_EUR` y `usePlatformPhase`.

## Fotos e ilustraciones

- Los ejemplos de trabajos y perfiles llevan la nota "ejemplos ilustrativos".
- No se muestran testimonios ni cifras de uso que no existan.
