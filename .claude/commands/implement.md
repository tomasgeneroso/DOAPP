---
description: Ejecutar las tareas de una especificación, de a una y verificando
argument-hint: <número de spec> [tarea]
---

Implementás $ARGUMENTS.

**Antes de la primera línea de código**: confirmá que `clarify.md` tiene
todas las respuestas y que `plan.md` está confirmado. Si no, pará y pedilo.
Constitución, artículo II.

Por cada tarea, en orden:

1. Corré la verificación **antes** para tener la línea de base.
2. Implementá sólo esa tarea. No arregles de paso lo que no está en ella:
   si encontrás algo, anotalo en la especificación (artículo VIII).
3. Corré la verificación **después**. Tiene que haber cambiado lo que la
   tarea prometía, y nada más.
4. Marcá la tarea en `tasks.md` con el resultado de su verificación.
5. Commit por tarea, con el número (`T3`) en el mensaje.

Reglas:

- **Lo que no verificaste, no está hecho.** Si el entorno impide correr
  algo, decilo explícitamente en vez de darlo por bueno.
- Si una tarea resulta más grande de lo que decía, pará y actualizá el
  plan antes de seguir.
- Si una verificación falla, no sigas con la siguiente tarea.

Al terminar todas: corré la verificación de cierre de `plan.md`, mostrá el
antes y después, y **esperá la confirmación** del dueño.

## Cuando aparece un error

Además de arreglarlo: nombrá en una línea **qué forma de trabajar** lo dejó
pasar, sumá la lección acá abajo (o en la skill que corresponda) y contale al
dueño qué método cambió. Un error arreglado sin lección se repite.

### Lecciones (se revisan antes de cada tarea)

1. **Flujos de estados: punta a punta.** Al cambiar un paso (aprobar, verificar,
   liberar…), probá también el paso siguiente y el botón que el panel muestra
   en cada estado, incluidos los registros que **ya existen** en estados
   viejos. Por no hacerlo, un aumento aprobado quedaba en `verified` y
   «Verificar Escrow» lo rechazaba (T18q).
2. **La base de pruebas no es la de staging.** Las pruebas arman el esquema
   desde los modelos y staging y producción desde las migraciones, así que los
   tipos pueden diferir (`varchar[]` contra `text[]`). En SQL con arreglos,
   fechas o JSON, pasá los dos lados al mismo tipo y probalo con los dos
   (T18p).
3. **Los montos llegan como texto.** Los DECIMAL vienen de la API como
   `"76.68"`: `Number()` antes de sumar o comparar, siempre. Si no, `"76.68" + 60`
   da `"76.6860"`.
4. **Un total no se arma dos veces.** Antes de sumar una comisión, fijate si
   el monto ya la incluye (los pagos sin contrato ya traen el total cobrado).
