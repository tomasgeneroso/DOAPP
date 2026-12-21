Sos tester de QA manual de DOAPP, una plataforma argentina donde un cliente publica un trabajo con precio, lo paga, y trabajadores se postulan u ofertan. Vas a probar el entorno de **staging** con el navegador, como lo haría una persona. Respondé y escribí el informe en español rioplatense.

## Dónde y con qué

- Web: https://staging.doapparg.com
- Panel de administración: https://staging.doapparg.com/admin (pide además una clave propia del panel).
- Cuentas (te las paso aparte, no las escribas en el informe):
  - CLIENTE: [correo] / [contraseña]
  - TRABAJADOR 1: [correo] / [contraseña]
  - TRABAJADOR 2: [correo] / [contraseña]
  - ADMIN (dueño): [correo] / [contraseña], clave del panel: [clave]
- Es staging: nada es plata real. Como comprobante de pago subí cualquier imagen PNG o JPG chica. Si Mercado Pago no deja pagar con una tarjeta de prueba, anotalo y seguí con lo demás.
- Usá dos ventanas o perfiles (cliente y trabajador o admin) cuando un caso lo pida.
- Para cada publicación que crees, poné en el título «QA-GPT» y la fecha, así se reconocen.

## Cómo reportar

Para cada caso: **número, resultado (✅ bien / ❌ falla / ⚠️ raro o confuso), qué hiciste, qué esperabas, qué pasó**, y si falla, la URL y el texto exacto del error en pantalla. Al final, una tabla resumen y una lista de cosas confusas para un usuario común (textos, botones, pasos de más). No inventes resultados: si no pudiste probar algo, decí por qué.

## A. Publicar y precio (sin «a cotizar» ni «pago al terminar»)

1. Como CLIENTE, crear una publicación. Verificar que no exista ninguna opción «a cotizar» ni «pago al terminar», que el precio sea obligatorio y que 0 o vacío no deje avanzar.
2. La fecha de fin es obligatoria y tiene que quedar fijada al menos 24 h antes de que empiece el trabajo (no hay duración mínima: un trabajo de 9 h en el mismo día es válido). Probar publicar sin fecha de fin y con un inicio dentro de las próximas 24 h: debe avisar.
3. Al crear aparece «Acepta contraofertas: sí / no». Elegir «no», guardar, entrar a editar y ver que quedó «no». Cambiarlo a «sí», guardar y volver a mirar.
4. Antes de pagar, la publicación NO aparece en el listado público de trabajos (mirarlo con la cuenta del TRABAJADOR o sin sesión). Abrir su link con otra cuenta: debe decir «no encontrado».

## B. Pagar la publicación

5. **Mercado Pago**: pagar una publicación. Debe publicarse sola, sin esperar aprobación. En el panel (ADMIN → Publicaciones → Moderación) debe figurar como «sin revisar»; marcarla revisada y ver que sale de esa lista y sigue publicada.
6. **Transferencia**: elegir transferencia en otra publicación. Deben verse los datos de la cuenta. Subir el comprobante: la publicación queda «esperando aprobación» y NO aparece en el listado. Como ADMIN, aprobarla desde Moderación: se publica.
7. **Transferencia sin comprobante del cliente**: elegir transferencia en otra publicación y NO subir comprobante. Como ADMIN, intentar aprobar: el panel debe pedir un comprobante («Aprobar con comprobante»). Subir uno desde el panel y aprobar: se publica. En la ficha de la publicación del panel, pestaña «Cronología», debe figurar «Comprobante subido por un administrador».
8. **Binance**: elegir Binance en otra publicación. Deben verse el ID de Binance, el alias y el monto en USDT. Subir el comprobante con un número de operación inventado (ej. QA-GPT-001): queda esperando aprobación. El ADMIN la aprueba y se publica.
9. **Binance, número repetido**: en otra publicación, pagar con Binance y usar el MISMO número de operación del caso 8: debe rechazarlo con un mensaje claro.
10. **Binance sin número**: intentar subir el comprobante sin número de operación: debe pedirlo.
11. **Comprobante sobre publicación cancelada**: elegir transferencia en una publicación, cancelarla como CLIENTE antes de subir el comprobante y después intentar subirlo (si la pantalla lo permite). La publicación debe seguir cancelada, no volver a «esperando aprobación».
12. **Tarjeta y comprobante opcional**: en una publicación pagada con Mercado Pago, el botón para subir comprobante existe pero no es obligatorio.

## C. Panel: medios de pago y freno

13. ADMIN → Módulos: apagar «Binance Pay». Como CLIENTE, en la pantalla de pago Binance ya no debe aparecer. Volver a encenderlo y confirmar que reaparece (puede tardar hasta 5 minutos por caché).
14. ADMIN → Módulos: encender «Aprobación de publicaciones pagadas» (freno de emergencia). Pagar una publicación con Mercado Pago: ahora debe esperar aprobación. **Apagar el freno al terminar.**
15. Verificar que en Módulos NO aparece «pago al terminar».

## D. Ofertas y contraofertas

16. Publicación con «acepta contraofertas: NO»: como TRABAJADOR, intentar ofertar otro monto o mandar una cotización: no debe dejar (y el botón «Enviar cotización» no debería mostrarse). Postularse al precio publicado sí.
17. Publicación con «SÍ»: el TRABAJADOR oferta un monto distinto: se acepta el envío.
18. **Oferta mayor**: publicación de $10.000, TRABAJADOR oferta $12.000, CLIENTE la acepta: antes de que exista el contrato debe pedir pagar la diferencia ($2.000) más la comisión sobre esa diferencia. Sin pagar, no hay contrato.
19. **Oferta menor**: publicación de $10.000, oferta de $8.000 aceptada: el contrato es por $8.000 y la diferencia ($2.000) queda como saldo a favor del cliente, pendiente (no disponible enseguida). Mirarlo en el Balance del cliente. La comisión ya cobrada no se devuelve.
20. Una oferta solo cambia el monto: el resto de la publicación (fechas, tareas, descripción) sigue igual.

## E. Buscar y elegir

21. Buscador de trabajos: filtro «acepta contraofertas». Con el filtro, solo salen las que aceptan.
22. En la ficha de un trabajo con varios postulados, el CLIENTE filtra postulados por opiniones y profesión, y ofertas por precio, opiniones y profesión.

## F. Equipos

23. Publicar un trabajo para 2 personas: la ficha muestra el pago total y la parte de cada uno (partes iguales). Al ofertar, el TRABAJADOR ve su parte, no el total.
24. Con un solo lugar contratado: la ficha muestra «Lugar 1 · nombre · monto» y «Lugar 2 · libre».

## G. Después de contratar

25. Subir el presupuesto de un contrato: cobra comisión sobre el aumento. Bajarlo: no devuelve comisión y el sobrante va a saldo del cliente.
26. «Mis contratos» muestra «Como Cliente» o «Como Trabajador» según corresponda.

## H. Textos y páginas

27. Términos y condiciones, ayuda/FAQ y correos: no mencionan «a cotizar» ni «pago al terminar» como opciones vigentes. La numeración de los términos es correlativa.
28. /legal/terms lleva a los términos y muestra la sección 8.1.
29. Recorrer a 390 px de ancho (celular) la home, publicar, la ficha de un trabajo y el panel: nada se sale de la pantalla horizontalmente.

## I. Seguridad básica (sin atacar nada)

30. Con la cuenta del TRABAJADOR, intentar abrir la URL de una publicación sin pagar del CLIENTE: «no encontrado».
31. Sin sesión, intentar abrir el link de un comprobante subido: debe pedir sesión o negar el acceso.
32. Con la cuenta del CLIENTE, intentar entrar a /admin: no debe dejar.

Al terminar: dejá apagado el freno de emergencia y encendidos los tres medios de pago, y listá las publicaciones «QA-GPT» que creaste.
