# Estrategia de conversión — portada

## Embudo

1. **Entender** (hero): qué es DOAPP y para quién, en 5 segundos. Dos caminos.
2. **Elegir camino:**
   - "Necesito contratar" → categorías (`#necesito-contratar`) → "Contar lo que necesito" (`/contracts/create`) o "Ver perfiles" (`/?buscar=perfiles&rubro=#trabajos`, el buscador del inicio; `/profesionales` redirige ahí).
   - "Busco trabajo" → trabajos disponibles (`#trabajos`) → detalle público (`/jobs/:id`).
3. **Confiar:** cómo funciona, la tranquilidad del acuerdo (mecanismos reales y plazos), la comparación con el arreglo informal y "lo que DOAPP no promete".
4. **Incentivo:** la oferta de lanzamiento, que aparece *después* de la propuesta de valor.
5. **Resolver objeciones:** las preguntas frecuentes.
6. **Cierre:** el CTA final.

El registro se pide recién cuando la persona hace algo que lo requiere (publicar o postularse). Después del login vuelve al formulario donde estaba.

## Eventos de analítica (`client/utils/analytics.ts`)

Se envían solo con el consentimiento de cookies (`gtagSeguro`). No incluyen datos personales: solo valores de una lista cerrada.

| Evento | Parámetros | Para qué |
|---|---|---|
| `portada_camino` | `intencion` (contratar, trabajar, registro, como_funciona, publicar, perfiles), `ubicacion` (hero/cierre/…), `mensaje` (a–d) | El reparto entre los dos públicos y qué mensaje convierte |
| `portada_rubro` | `rubro` (clave de `JOB_CATEGORIES`), `mensaje` | La demanda por categoría |
| `portada_pregunta` | `pregunta` (clave fija) | Qué objeciones pesan |

## KPIs

- **Clic en un camino / visitas a la portada** (objetivo inicial: medir la línea base 2 semanas).
- **Reparto contratar/trabajar.** Si trabajar supera ampliamente a contratar, hay que reforzar la captación de demanda.
- **Publicaciones iniciadas desde la portada / clics en "Necesito contratar".**
- **Postulaciones iniciadas desde `/jobs/:id` / clics en "Busco trabajo".**
- **Profundidad de scroll** hasta la oferta y el cierre (MKT-07).

## Experimentos

| # | Hipótesis | Variante | Métrica | Cómo |
|---|---|---|---|---|
| E1 | Un mensaje centrado en el pago protegido convierte más clientes | `?mensaje=b`, `c` y `d` contra `a` (`mensajesDeLaPortada.ts`) | Clic en "Necesito contratar" | Tráfico pago con UTM y `?mensaje=` (queda fijado en `sessionStorage`) |
| E2 | Colapsar "Comparación" en el móvil acerca más gente al cierre | Un acordeón | Scroll al cierre y clic final | Con la medición de MKT-07 |
| E3 | Mostrar los rubros con más demanda primero sube el clic de rubro | El orden por demanda | `portada_rubro` | Cuando haya datos de `portada_rubro` |

Sin datos reales todavía no hay "ganador". No se publica ninguna cifra de uso hasta tenerla.
