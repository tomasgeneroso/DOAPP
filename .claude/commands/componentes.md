---
description: Construir o cambiar pantallas reutilizando las piezas comunes, para que toda la plataforma se vea igual
---

Vas a construir o cambiar algo que se ve. La plataforma tiene que tener un
estilo sólido: **el mismo dato se ve igual en todas las pantallas**. Antes de
escribir un componente nuevo, buscá si ya existe.

## 1. Buscá primero

```bash
ls client/components/ui                       # piezas básicas
grep -rln "<lo que vas a mostrar>" client/components shared
```

Piezas que ya existen y se usan siempre:

| Para… | Usá |
|---|---|
| Un dato con su rótulo («Monto» / «$15.000,00») | `ui/Dato` |
| Un estado con color | `ui/Insignia` + el rótulo y el tono de `shared/` (`rotuloDelEstadoDeUnPago`, `TonoDeEstado`) |
| Algo que se pliega | `ui/Desplegable` (con `acciones` y `montadoSiempre` si adentro hay un carrusel o algo que mide) |
| Aparecer y desaparecer | `ui/Transicion` |
| Ventana encima | `ui/Modal` |
| Pestañas | `ui/Pestanas` |
| Plata | `pesosArgentinos` (`shared/pagos/pesos.ts`) o `ui/MontoEnPesos` |
| Ayuda «i» | `ui/InfoIcono` |
| Cargando / vacío | `ui/Skeleton`, `ui/EmptyState` |
| Un pago (registro de MP, partes, historia, comprobante) | `components/payments/detalle/*` |

## 2. Dónde va cada cosa

1. **La regla** (qué rótulo, qué color, qué número): función pura en `shared/`,
   con prueba unitaria en `tests/`. Nunca un mapa de estados armado en la pantalla.
2. **El servidor** arma los datos con esa función y expone una ruta que
   devuelve **solo lo que se muestra** (sin correos ni datos internos), con
   prueba de integración de quién puede verla.
3. **Las piezas básicas** van en `client/components/ui/`, sin saber de negocio.
4. **Los componentes de dominio** (`components/payments/`, `components/jobs/`…)
   componen piezas básicas. Si un trozo sirve en dos pantallas, se saca a su
   propio archivo y las dos lo importan.
5. **La pantalla** (`client/pages/`) solo pide datos y arma.

## 3. Siempre

- Modo oscuro en cada clase de color (`dark:`).
- `data-testid` en lo que una prueba tenga que encontrar.
- Textos en español rioplatense; fechas y plata con `es-AR` (`pesosArgentinos`, que ya hace `Number()`: los montos llegan como texto).
- Si la pantalla tiene botones según el estado, revisá qué muestra en **cada** estado posible, también los de registros viejos (lecciones de `/implement`).
- Accesible: botones con `type`, `aria-expanded` en lo que se pliega, `role="alert"` en errores.
- Una prueba de navegador que recorra lo nuevo como lo haría una persona.
- Si al reutilizar encontrás otra pantalla que hace lo mismo a mano, pasala a la
  pieza común en el mismo cambio solo si es chico; si no, anotalo en la spec.
