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
5. **Una protección no puede frenar a su propia operación.** Una regla del tipo
   «no hagas X si hay un pago en revisión» tiene que excluir el pago de la
   misma operación. Para cada protección, probá el camino feliz completo con
   la protección activa: el pago del aumento contaba como «otro pago en
   revisión», el pedido se vencía solo y la plata quedaba cobrada sin aplicar
   (caso 25b, T18r).
6. **Un fallo silencioso con plata adentro no existe.** Si algo cobrado no se
   pudo aplicar, se marca en el registro y se muestra en el panel; un
   `console.warn` no alcanza.
7. **Mismo efecto, misma función, en todos los caminos.** Si algo se puede
   acreditar por varios caminos (aviso de Mercado Pago, aprobación del panel,
   transferencia, Binance, saldo), todos tienen que terminar en la **misma**
   función que concreta el efecto (crear el contrato, aplicar el precio,
   publicar), y la prueba recorre cada camino. La cotización pagada solo se
   concretaba con el aviso de Mercado Pago; aprobada desde el panel, quedaba
   sin contrato (caso 18, T18s).
8. **Vincular no es adivinar.** Si hay más de un registro posible, no se toma
   «el más reciente»: se deja suelto y marcado para que decida una persona.
9. **Una regla, un lugar.** Si una lista o regla de negocio (profesiones con
   matrícula, tipos de pago, estados) vive dentro de una pantalla, otra
   pantalla la reinventa mal. Va en `shared/` y la importan las dos. La tarea
   «Datos de matrícula» usaba «tiene profesión» en vez de «tiene una profesión
   regulada» (T18t).
10. **Un botón del panel que mueve plata se valida en el servidor contra el
    estado del NEGOCIO, no solo contra el del pago.** «Confirmar para pago»
    miraba que el pago estuviera en garantía, pero no que el trabajo hubiera
    terminado. Ante cada acción de dinero preguntate: ¿qué tiene que haber
    pasado en el mundo real para que esto sea correcto? Y probá la acción
    con ese hecho todavía sin cumplirse (T18u).
11. **Antes de nombrar una columna en una consulta, mirá el modelo.** Que un
    tipo o una función lean `contract.completedAt` no quiere decir que la
    columna exista (no existe: el fin real está en `clientConfirmedAt`). Una
    columna inventada rompe la lista entera, y la prueba lo vio solo porque
    pedía el dato desde la ruta (T18v).
    Lo mismo al revés: **antes de proponer una columna nueva, buscá si el dato
    ya existe** y preguntá qué representa para el dueño. En el plan 009 propuse
    una columna «fecha de fin» y el contrato ya tenía `endDate` (la del
    formulario), `actualEndDate` y `proposedEndTime`. Un dato repetido en dos
    columnas es justamente lo que separa los plazos.
12. **Antes de ofrecerle opciones al dueño, leé lo que ya decidió.** Las
    tablas de decisiones de los `clarify.md` anteriores son ley: una opción que
    las contradice no es una opción. En 009 Q1 ofrecí «fijar el fin al
    terminar» y el dueño ya había decidido en 007 C3 que el fin se pacta antes
    del inicio. Buscá la palabra clave (`grep -rn "fin\|fecha" specs/*/clarify.md`)
    antes de escribir la pregunta. Y si la regla existe pero el código no la
    cumple en todos los estados, el hallazgo es el hueco, no una pregunta
    nueva (la regla de 007 solo valía con la publicación abierta).
13. **Una regla nueva que lee un campo se verifica con la suite entera, en
    tandas, no con las suites que elegí por nombre.** En 009 T3 el piso del
    reclamo empezó a leer `endDate`; corrí 48 suites «de reclamos y
    liquidación» y el CI de staging encontró otra (`cobroDelTrabajador`) cuyo
    armado creaba un contrato terminado sin `endDate`, con el de por defecto en
    el futuro. Dos pasos: (a) buscá los armados que no ponen el campo
    (`grep -L endDate` sobre las pruebas que crean contratos terminados) y
    corregilos todos juntos; (b) corré `scripts/integracion-por-tandas.sh N 4`
    para N = 1..4 (la suite en un solo proceso se queda sin memoria) antes de
    mezclar a staging.
14. **Una sola corrida de integración a la vez, y sin tocar código mientras
    corre.** Cada archivo borra y rehace el esquema de la base de prueba: en
    009 T6 corrí una prueba suelta mientras la suite en tandas corría de fondo
    y además cambié código a mitad. Esa corrida no vale como verificación.
    Mientras corre la suite larga, solo se lee; si hace falta cambiar algo, se
    para la corrida (por su id), se cambia y se vuelve a largar.
15. **Cada tarea corre las tres verificaciones: unitarias, integración y
    tipos con lint.** En 009 T6 corrí la integración entera y subí la tarea
    sin las unitarias: 4 controles estáticos (el inventario de reglas, la
    lista de quién escribe contratos y la fecha del cobro) seguían apuntando
    al lugar viejo del código y los vi recién en T7. Mover una función de
    lugar es un cambio que esos controles miran: corré
    `npx jest --selectProjects esm` antes de cada commit, no solo cuando la
    tarea «toca reglas».
16. **Una corrida verde se mira con dos números: la línea `Test Suites:` y la cantidad de casos contra la esperada.** Una suite que no compila no muestra ningún caso fallido (`● …›`), así que filtrar solo los casos la hace pasar por verde. Antes de dar por buena una corrida, chequeá que no haya suites fallidas y que el total sea el de antes, más los casos agregados y menos los sacados. Y cuando borres código con un script, mirá el diff de cada archivo antes de correr nada: un corte que busca «el cierre del bloque» puede llevarse el bloque de al lado (009 T9, 2026-12-25: un corte se llevó un `beforeAll` y otro dejó un `});` suelto).
17. **El entorno de navegador se para por nombre y se verifica vacío antes de volver a levantarlo.** Matar el árbol desde `npm` no alcanza a los nietos: quedan vivos `gemelos/index.ts` o el servidor con sus puertos, el entorno nuevo arranca sin servidor («puerto 3101 ya está en uso» en `.registros/servidor.log`) y las pruebas fallan en el alta con un 500 que no tiene nada que ver con el cambio. Matá `mantener.ts`, `gemelos/index.ts`, `vite preview` y `esbuild --service` por nombre, y confirmá que no quede ninguno ni ningún puerto (4273, 3101, 3201–3203, 2526) antes de levantarlo. Si una prueba falla antes de llegar a lo que mide, mirá primero `.registros/servidor.log`. Y para medir la línea de base con el código viejo (`git stash`), después del `stash pop` mirá `git status`: un archivo borrado vuelve como borrado sin registrar, y los controles que leen `git ls-files` fallan por eso (009 T10, 2026-12-25).
18. **Cuando una tarea cambia lo que significa un estado, se releen las tareas que siguen y nombran ese estado.** T11 decía «borrar lo que escribe `pending_payout`», pero se escribió antes de que T6 lo convirtiera en la marca de «cobro sin acreditar»: hecha al pie de la letra, un cobro que falla habría quedado sin rastro (y T10 ya había sacado la única lista que lo mostraba). Al cerrar una tarea que cambia el sentido de un estado o de un campo, buscá ese nombre en el resto de `tasks.md` y corregí las tareas antes de llegar a ellas; al empezar una tarea, revisá con `grep` quién escribe y quién lee lo que vas a borrar (009 T11, 2026-12-26).
19. **Una regla cubre solo el caso que el dueño decidió.** C2 y P1 hablaban de devoluciones de Mercado Pago; al escribir T13 la extendí a transferencias y pagos con saldo sin preguntar, y después le di al dueño un motivo («con una transferencia no hay contracargo») que no tenía fuente. Si una tarea aplica una decisión a un caso que la decisión no nombra, eso es una decisión nueva: se pregunta, con la alternativa. Y lo que se le dice al dueño como hecho tiene que tener fuente; si no, se dice «no lo sé» (009 T13, 2026-12-26).
20. **Antes de cambiar el sentido de un campo, mirá todo lo que lo lee.** `disponibleDesde` decidía a la vez «a favor pendiente» (no se usa ni en la app) y «desde cuándo se retira»: ponerle la fecha de T13 cambiaba las dos cosas. Se le preguntó al dueño antes de escribir código (eligió una sola fecha para todo). Al cambiar una función compartida (`liberacionDeLaPublicacion`), corré primero todas las suites que la usan y separá las fallas esperadas de las que no: acá fueron 15 en 5 archivos, todas por la fecha nueva (009 T14).
21. **Cuando la plata empieza a moverse antes, revisá todo lo que podía deshacer el movimiento.** T6 acreditó el cobro del trabajador al terminar, pero no revisé la resolución de reclamos, que después de terminar puede devolverle la plata al cliente: quedaba un pago doble. Al adelantar un movimiento de plata, buscá cada camino posterior que lo revierte o lo reduce (reclamos, devoluciones del panel, cancelaciones tardías) y probá cada uno con el movimiento ya hecho (009 T15).
22. **Una selección de suites sale de la configuración, no de una carpeta que me acuerdo.** El proyecto de integración corre `tests/integration/` y `tests/routes/` (`jest.config`, `testMatch`); elegí las suites de reclamos solo en la primera, y la falla de `tests/routes/admin-disputes.test.ts` apareció recién en la corrida completa. Antes de una corrida selectiva, mirá el `testMatch` del proyecto y buscá en todas sus carpetas (009 T15).
23. **Mientras corre una verificación, el árbol de trabajo no se toca.** Para comparar el lint con la versión anterior hice `git stash` con la integración en tandas corriendo: por unos segundos, cualquier suite que cargara un archivo leía el código viejo, y un resultado verde ya no habría probado nada. La corrida se cortó y se volvió a lanzar. Para mirar la versión anterior de un archivo sin tocar el árbol: `git show HEAD:<archivo> > $SCRATCH/x.ts` y se corre la herramienta sobre esa copia (009 T16).
24. **Las verificaciones rápidas se leen antes de lanzar la larga, nunca en el mismo comando.** En T22 puse unitarias, modelos y la integración en tandas en una sola línea: las unitarias dieron 2 fallas (`.env.schema` sin las variables nuevas de Binance) y la integración ya estaba corriendo, así que para corregir hubo que esperar 25 minutos sin tocar el árbol (lección 23). Orden: tipos, lint, unitarias y modelos; se leen; recién con todo en verde se lanza la integración. Y una variable de entorno nueva va en `.env.example` **y** en `.env.schema` (009 T22).
25. **Si una tarea cambia lo que contesta una ruta, se corren las pruebas de navegador de las pantallas que la usan, en esa misma tarea.** En T20 el retiro a una cuenta que no es de Mercado Pago empezó a pedir confirmar la comisión (409), y solo corrí la integración. Las 4 pruebas de navegador de `I-saldo-y-retiros` que retiran a Galicia o a Lemon quedaron rotas hasta T23, y en T23 casi tampoco las corro: el riesgo de la tarea decía «su prueba del navegador existente» y lo salteé. Antes de marcar una tarea se relee su línea de **Riesgo de romper** y se corre lo que nombra. Y una prueba busca sus datos por la persona que creó (su correo o su id), nunca por un valor como «el saldo de $6.000»: las corridas anteriores dejan otras filas con ese valor (009 T23). Las pruebas de navegador de un flujo se buscan con `grep` del texto o de la ruta (por ejemplo «Solicitud de retiro enviada» o `/api/balance/withdraw`) en **todos** los casos, no solo en el archivo que tengo a mano: en T23 arreglé `I-saldo-y-retiros` y el mismo arrastre seguía en `tiempo-real`, que apareció recién en T24a (009 T24a).
26. **Una lectura nueva en una ruta se escribe sabiendo con qué permisos corre.** Las rutas corren con los permisos de quien llama (RLS): quien abre un reclamo no ve el saldo de la otra parte. En T24c leí el cobro del trabajador desde la ruta del reclamo sin `conSistema` y la consulta volvía vacía sin error: el aviso salía sin monto ni fecha, y solo lo agarró la prueba que pasaba por la ruta de verdad con datos de las dos partes. Antes de agregar una consulta en una ruta, se mira de quién son los datos que lee; si son de otra persona y solo sirven para armar algo para su dueño, van con `conSistema` y un comentario que lo diga. Y la prueba del caso arma los datos del otro, no solo los de quien llama (009 T24c).
27. **El SQL a mano de una prueba se escribe mirando el modelo, y una prueba que espera un efecto lo espera, no lo cuenta al instante.** En T25 puse `completed_at` en un `UPDATE contracts`: esa columna es de las entregas, no del contrato (es `client_confirmed_at`), y la prueba falló sin decir qué columna. Antes de escribir SQL a mano se busca la columna en el modelo (`grep -n field: ...model.ts` o el nombre en `underscored`). Y en la misma tanda el deploy de T24c cayó por `destinoDeLaPublicacionPagada`: esperaba un cambio de estado y contaba enseguida un aviso que se crea tres pasos después; en mi máquina llegaba, en CI no. Si un efecto sale de algo asincrónico, la prueba lo espera (`esperar(...)`) y lo cuenta por su propio id. Y en ese arreglo volví a romper la lección 23: edité la prueba con la integración de T25 corriendo, porque era «otro problema». Cualquier cambio en el árbol espera a que termine la verificación, o se prepara en el scratchpad y se aplica después (009 T25).
28. **Cuando una decisión saca una regla, se busca la regla por lo que dice, no por su nombre en el código.** En T25c saqué «para retirar, el contrato o el trabajo tienen que haber terminado» y busqué solo los códigos del motivo (`contrato_sin_terminar`, `trabajo_en_curso`) y una frase. La integración completa dio cuatro fallas de pruebas que afirmaban la regla vieja con otras palabras, y quedaba en el servidor una tercera frase («Para retirarlo, además tiene que terminar el trabajo») que se le seguía mostrando a la gente. Antes de lanzar la verificación larga se hace un `grep -rnE` en `server shared client mobile tests` con las formas en que se puede decir la regla (sus verbos y sustantivos: «termine», «terminar el trabajo», «para retirar», los códigos de error que devuelve y los estados HTTP que esperan las pruebas), y cada resultado se lee (009 T25c).
29. **Una prueba de navegador crea todo lo que necesita: no toma «alguien que ya esté» de la base.** En T25d el caso del freno buscaba «otro usuario cualquiera» para poner como denunciante. En celular había gente de los casos anteriores y pasó; en escritorio la base es nueva, no había nadie y el ticket no se creó. Cada persona o fila de la que depende un caso se crea en ese caso (`Persona.nueva(...).darseDeAlta()`), y lo que se inserta a mano se comprueba enseguida (`expect(fila?.id).toBeTruthy()`), para que el error diga qué faltó y no aparezca tres pasos después (009 T25d).
30. **Lanzar la verificación larga es un comando solo, sin nada antes en la misma línea.** En T26 volví a romper la lección 24: puse los modelos y el lanzamiento de la integración en un mismo comando, separados por `;`. Los modelos dieron 203 fallas (una falla pasajera de la base que no se repitió en dos corridas más) y la integración ya había arrancado sobre esa base. La lección 24 decía «no en el mismo comando», y la rompí por costumbre de encadenar. El método ahora: el comando que lanza `tandas.sh` no lleva nada más, y se escribe recién después de leer el resultado de cada verificación rápida en su propia salida. En la misma tarea rompí también la lección 27: escribí `RETURNING id` en un `DELETE` de `user_moments`, que no tiene `id`, sin mirar el modelo. Las dos son el mismo patrón: aplicar una lección «de memoria» en vez de mirar la lista antes de escribir. Antes de escribir SQL a mano o de lanzar la verificación larga, se relee la lección que corresponde (009 T26).
31. **Una tarea que cambia una pantalla corre todos los casos de navegador que pasan por ella, y el navegador completo se corre antes de cada mezcla con staging de una tarea de pantallas.** Entre T10 y T26 corrí solo los casos que había escrito o tocado, y dos casos viejos (`B1` y `H25b`) quedaron fallando sin que lo viera hasta la corrida completa de T27. El método ahora: antes de cerrar, buscar con `grep` los casos de `tests/e2e-real/casos` que visitan las rutas de las pantallas cambiadas, y correrlos. Antes de reiniciar el entorno, esperar con `lsof -ti tcp:3101 -sTCP:LISTEN` a que nadie escuche el puerto: que `curl` deje de contestar no alcanza, y dos veces arrancó con «ya está en uso» (009 T27). (Ampliado en T32: se espera que se liberen **todos** los puertos del entorno, los de los gemelos incluidos —`tests/e2e-real/entorno/variables.ts`—, no solo el 3101: el gemelo del correo tardó en cerrarse y el arranque se cayó con `EADDRINUSE` en el 2526.)
32. **Antes de corregir una prueba que falla, se busca desde cuándo falla y qué la cambió, y la espera de un proceso corta si ese proceso se cae.** En T27b, las dos pruebas viejas afirmaban algo que una tarea anterior había cambiado a propósito (T18q arregló el monto sumado como texto; la spec 009 dejó lo que sobra «a liquidar»). Con `git log -G` sobre la pantalla se encontró la tarea, y con eso se supo que había que corregir la prueba y no la pantalla. Además, el entorno se cayó porque Postgres no estaba (el contenedor se reinició) y mi `until grep "todo listo"` esperó para siempre: ahora la espera mira también si el proceso terminó con error, y corta (009 T27b).
33. **Una prueba que arma fechas a partir de «ahora» y lee un texto con la fecha o la hora se escribe para cualquier hora del día.** En el cierre de 009, `contratosEstados` armaba el inicio «dentro de 3 horas» y esperaba «a las HH:MM»: de 21 a 24 de Argentina el inicio cae al otro día, el servidor suma la fecha y la prueba fallaba (desde el 2026-12-04, sin que nadie corriera las pruebas a esa hora), y frenó el despliegue de staging. Por eso: si la fecha sale de `Date.now()`, la prueba acepta el cambio de día y de mes (o fija el reloj), y al escribirla se pregunta «¿qué pasa si esto corre a las 23:30 o el último día del mes?».
34. **Los tipos se verifican con los tres proyectos, siempre: `tsconfig.json` (web y pruebas), `tsconfig.server.json` y `mobile`.** En T30 corrí solo el del servidor porque «cambié un archivo del servidor», y la prueba nueva (que entra por `tsconfig.json`) quedó en el commit con un error de tipos que el CI iba a frenar. El archivo que cambiás no dice qué proyecto lo revisa: una prueba, un archivo de `shared/` o uno del servidor que importa la web caen en otro. Por eso: antes de cada commit van los tres comandos, aunque la tarea parezca de un solo lado.
35. **La base de las pruebas no tiene el mismo esquema que staging y producción.** La de las pruebas se crea desde los modelos (`ARRAY(STRING)` → `varchar[]`); las de verdad, por migraciones y a mano (`text[]`). En T27 escribí `tags && ARRAY[…]::varchar[]`: pasó todas las pruebas y en staging `GET /api/balance` dio 500 en cada carga (T35). `problemasDelTrabajo.ts` ya hacía `tags::text[] @> ARRAY[…]::text[]` y no lo miré. Por eso: (a) en SQL escrito a mano, una comparación de arreglos o de tipos parecidos castea **los dos lados** al mismo tipo (`::text[]`); (b) antes de escribir una consulta así, busco cómo la escribió otra parte del código que ya anda en staging; (c) la prueba de esa consulta corre también con el tipo de las bases de verdad (una tabla temporal con el otro tipo, dentro de una transacción, como `frenoConTagsText009`).
