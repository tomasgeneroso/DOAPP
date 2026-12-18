import { POLITICAS } from "../../../shared/constants/policies";

/**
 * El manual del equipo. Vive en código y no en una base de datos a propósito:
 * cada proceso acá describe lo que el código hace, y cuando el código cambia,
 * el manual se edita en el mismo commit. Un manual en otro lado se desactualiza
 * el primer día y nadie se entera.
 *
 * Los números salen de POLITICAS, así que un cambio de política reescribe el
 * manual solo.
 */

export type RolManual = "admin" | "owner" | "support" | "marketing" | "dpo";

export interface EntradaManual {
  id: string;
  titulo: string;
  /** Quién necesita leer esto. */
  roles: RolManual[];
  /** Una línea: qué resuelve. */
  resumen: string;
  /** Palabras por las que alguien la va a buscar, además del texto. */
  claves: string[];
  /** Pasos o reglas. El texto puede traer <b> y <code>. */
  cuerpo: string[];
  /** Links internos o externos. */
  links?: Array<{ texto: string; href: string; externo?: boolean }>;
}

export const ROLES: Record<RolManual, string> = {
  admin: "Administración",
  owner: "Dueño",
  support: "Soporte",
  marketing: "Marketing",
  dpo: "Datos personales",
};

export const MANUAL: EntradaManual[] = [
  {
    id: "guia-de-errores",
    titulo: "El sistema frenó un movimiento de dinero: qué significa el código",
    roles: ["admin", "owner", "support"],
    resumen: "Cada vez que el sistema detecta algo raro al mover plata, avisa con un código y los números exactos. Acá se explica qué hacer.",
    claves: ["error", "código", "saldo no cierra", "devolución", "retiro", "balance calculation", "plata sin mover", "guía"],
    cuerpo: [
      "<b>Antes de mover plata, el sistema comprueba.</b> Al devolver o acreditar por una cancelación mira que el pago exista, sea del cliente y de esa publicación, esté confirmado (solo o por un administrador) y cierre en monto, moneda y fecha; si sale por Mercado Pago, además se lo pregunta a Mercado Pago en ese momento. Antes de sacar plata o mover un saldo, comprueba que el saldo sea la suma de los movimientos del usuario.",
      "<b>Si algo no cierra, no mueve nada a ciegas</b>: avisa a administración con un código (por ejemplo <code>SALDO-NO-CIERRA-LIBRO</code>), lo que esperaba y lo que encontró. Al usuario le dice qué pasó con su plata, sin números internos.",
      "<b>Qué hacer:</b> abrí la guía, buscá el código y seguí los pasos. Está todo ahí: qué significa, por qué pasa y adónde ir. Si un código no está en la guía, avisá al equipo técnico.",
    ],
    links: [{ texto: "Abrir la guía de errores", href: "/admin/guia-de-errores" }],
  },
  {
    id: "plata",
    titulo: "Qué pasa con la plata en cada fase",
    roles: ["admin", "owner", "support"],
    resumen: "A dónde va cada peso cuando algo se cancela, se reclama o llega un contracargo.",
    claves: ["dinero", "plata", "cancelación", "reembolso", "devolución", "escrow", "comisión", "pasarela", "contracargo", "saldo"],
    cuerpo: [
      "Es la página de referencia: las siete fases de una publicación con un mismo ejemplo numérico, quién se lleva cada peso y qué tiene que hacer el admin en cada caso.",
      "Cuatro cosas no cambian nunca: <b>el cliente paga el costo de procesamiento del pago</b> al pagar, con una tasa única igual para todos los medios, y <b>ese costo no se devuelve en ningún caso</b> (la pasarela ya lo cobró); <b>el trabajador recibe el precio entero</b>, sin descuentos; <b>la comisión se retiene en el acto solo si hubo un trabajador seleccionado</b>; y <b>lo que vuelve al cliente por una cancelación va a su saldo a favor</b>, con el que puede republicar sin pagar de nuevo. Retirar saldo a un CBU no tiene costo de pasarela.",
      "El IVA: DOAPP factura con IVA la comisión y el procesamiento; el IVA que Mercado Pago le cobra a DOAPP sobre su tarifa es crédito fiscal y compensa el del procesamiento. A DOAPP le queda la comisión, limpia.",
    ],
    links: [{ texto: "Abrir la página completa", href: "https://claude.ai/artifact/NiuAeCNy4vzu4164CF5HFN", externo: true }],
  },
  {
    id: "reclamo",
    titulo: `Reclamo directo: las ${POLITICAS.RECLAMO_DIRECTO_HORAS} h entre las partes`,
    roles: ["admin", "support"],
    resumen: "Qué podés y qué no podés hacer mientras el reclamo está en manos de las partes.",
    claves: ["reclamo", "disputa", "72 horas", "acuerdo", "negociación", "intervenir"],
    cuerpo: [
      `Abrir una disputa no te llama a vos: abre un reclamo con un reloj de ${POLITICAS.RECLAMO_DIRECTO_HORAS} h a la vista. Las partes pueden retirarlo, proponer devolver todo o parte del precio, o acordar que el trabajador rehaga el trabajo.`,
      "<b>Mientras está en reclamo no podés resolver.</b> El panel devuelve 409 si lo intentás. Si hace falta meterse antes (abuso evidente, emergencia), usá <b>Intervenir antes del plazo</b> y escribí por qué: la justificación la leen las dos partes en el registro.",
      `Si vence sin acuerdo, escala solo. Si una parte ya respondió y no se ponen de acuerdo, cualquiera de las dos puede pedirte a vos antes de tiempo.`,
      "Cuando las partes aceptan un acuerdo con plata, <b>la transacción no se ejecuta sola</b>: aparece el botón «Ejecutar el acuerdo y mover la plata». Antes de apretarlo, mirá que el acuerdo tenga sentido: dos partes pueden acordar algo imposible, o una puede haber aceptado bajo presión.",
    ],
  },
  {
    id: "disputa",
    titulo: "Resolver una disputa",
    roles: ["admin", "support"],
    resumen: "Las tres salidas, qué mirar antes y en cuánto tiempo.",
    claves: ["disputa", "resolver", "liberar", "devolver", "parcial", "pruebas", "evidencia", "sla"],
    cuerpo: [
      "Antes de decidir, mirá las <b>pruebas por detalle obligatorio</b>: cada tarea del trabajo con sus fotos y si fue reclamada. Solo esos detalles pueden fundar una disputa (T&C 10.5). Abajo está el control diario con quién subió cada foto.",
      "Tres salidas: <b>liberar todo</b> al trabajador, <b>devolver todo</b> al cliente (el precio, no la comisión) o <b>devolución parcial</b> con el monto que fijes. La devolución sale por Mercado Pago al medio con que pagó el cliente, aunque el dinero todavía esté a liberar.",
      `Objetivo del equipo: resolver en ${POLITICAS.DISPUTA_OBJETIVO_RESOLUCION_DIAS} días, tope ${POLITICAS.DISPUTA_MAXIMO_RESOLUCION_DIAS}. El reloj de cada disputa está en la lista y en el detalle. Si está en gris («esperando parte»), la demora no cuenta contra el equipo.`,
      `Si una parte deja de responder ${POLITICAS.DISPUTA_DIAS_PARA_RESPONDER} días, el sistema marca la disputa como lista y te dice a favor de quién corresponde resolver según el punto 10.10. <b>No mueve la plata: la resolvés vos.</b>`,
      "En una parcial, explicá en la resolución por qué ese monto y no otro. Es lo que más se discute después.",
    ],
  },
  {
    id: "publicaciones",
    titulo: "Aprobar, rechazar y cancelar publicaciones",
    roles: ["admin"],
    resumen: "La cola de revisión y qué pasa con la plata en cada decisión.",
    claves: ["publicación", "aprobar", "rechazar", "cancelar", "tablero", "revisión"],
    cuerpo: [
      "El tablero ordena por lo que está trabado, no por fecha. Primero «Pidió cancelar», después las vencidas: «el cliente no eligió» (hay que llamarlo a él) y «nadie se postuló» (hay que revisar la publicación). Ninguna se pausa sola: pagaron la publicación.",
      "<b>Rechazar exige motivo</b> (10 caracteres o más). El cliente lo lee tal cual, así que escribilo como para que pueda corregir y volver a publicar.",
      "Rechazar y aprobar una cancelación liquidan igual: sin trabajador seleccionado, precio y comisión vuelven a su saldo a favor. Solo si retira ese saldo al banco se le descuenta media comisión. El costo de procesamiento del pago no vuelve: ya se lo llevó la pasarela, y el mensaje al cliente lo dice.",
      "No se puede aprobar una publicación cuyo dueño ya pidió cancelar: el panel rebota. Si querés publicarla igual, hablá con el cliente primero.",
      "<b>Transferencia o Binance: se aprueba con el comprobante.</b> «Aprobar» abre «Aprobar con comprobante»: ahí ves el que subió el cliente, o subís vos el que te mandó por otro lado (WhatsApp, mail), con el número de operación si lo tenés. «Aprobar y publicar» aprueba el pago y la publica en un paso. Sin ningún comprobante no se puede. En el expediente queda quién subió el comprobante y quién aprobó.",
      "<b>Expediente de la publicación</b> (botón «Expediente» en cada fila): quién la creó, la revisó, la pausó o la canceló; el pago que la respalda y quién lo confirmó; los movimientos de saldo que generó, con quién los hizo; contratos, postulaciones y auditoría, en una cronología. Arriba aparecen las <b>alertas</b>: lo grave (por ejemplo, plata devuelta de una publicación sin ningún pago detrás) sale en rojo, y lo a revisar (por ejemplo, un pago por transferencia que aprobó la misma cuenta que pagó) en ámbar, con qué hacer en cada caso.",
    ],
  },
  {
    id: "trabajador-se-baja",
    titulo: "El trabajador se baja",
    roles: ["admin", "support"],
    resumen: "Quién decide, qué pasa con la plata y por qué el aviso tiene que quedar registrado.",
    claves: ["trabajador", "no puede", "se baja", "abandona", "escalera", "penalidad", "republicar"],
    cuerpo: [
      "El trabajador avisa desde el contrato que no puede (antes de empezar o en curso). El aviso queda registrado como solicitud de cancelación suya: es lo que hace correr la <b>escalera</b> (aviso → marca visible 90 días → 7 días sin postularse → 14) y lo que le permite al cliente decidir.",
      "El cliente elige entre tres salidas, desde el contrato: <b>dejarla publicada</b> con la plata que ya está (otro trabajador la toma por el mismo precio, sin pagar de nuevo); <b>republicarla por menos</b> (la diferencia a su saldo); o <b>pasar el precio a su saldo a favor</b>. En las tres la comisión de publicación se retiene: ya hubo un trabajador seleccionado (T&C 7.5). Retirar el saldo al banco no tiene costo.",
      "<b>Sin aviso registrado el cliente no puede usar este camino.</b> Si lo intenta, el sistema le dice que le pida al trabajador que avise por la app, o que use la cancelación normal (que es suya, con sus reglas de 24 h). Es lo que impide que un cliente cancele por su cuenta y le cargue la penalidad al otro.",
      "Un trabajo ya entregado (esperando confirmación o completado) no pasa por acá: hay trabajo hecho que valorar y eso es un reclamo.",
    ],
  },
  {
    id: "pagos",
    titulo: "Pagarle al trabajador",
    roles: ["admin", "owner"],
    resumen: "Cuándo se puede pagar, cuánto, y por qué el panel a veces rebota.",
    claves: ["pago", "pendientes", "transferencia", "cbu", "liberar", "retención"],
    cuerpo: [
      `El día de pago es el <b>máximo</b> entre dos relojes: contrato completado + ${POLITICAS.DIAS_PARA_DISPUTAR} días de reclamo, y pago del cliente + los días que Mercado Pago retiene (10 con tarjeta de crédito). El panel ya lo calcula y lo muestra.`,
      "Antes de esa fecha, «marcar pagado» devuelve 409. Se puede forzar con justificación de 15 caracteres o más, y queda en el libro con severidad alta. Forzar es para casos raros, no para apurar.",
      "<b>Transferí el monto que muestra el panel</b>, no lo recalcules: es el precio del trabajo (su parte, si hay varios trabajadores) menos lo que se haya devuelto en una disputa parcial. Ni la comisión ni la pasarela se le descuentan: las pagó el cliente. Subí el comprobante antes de marcar pagado.",
      "Es el único movimiento irreversible de todo el circuito. Si hay una disputa abierta, el ledger bloquea el pago solo.",
      "<b>Un pago propio no lo aprobás vos.</b> Si pagaste ese pago o ese contrato (o lo vas a cobrar), aprobar, verificar la garantía, confirmar para el pago o marcar pagado rebota con el código APROBACION-DE-PAGO-PROPIO: lo hace otra persona del equipo, comprobando en el banco que el dinero entró. El dueño sí puede y queda anotado como aprobación propia.",
    ],
  },
  {
    id: "contracargo",
    titulo: "Contracargo",
    roles: ["admin", "owner"],
    resumen: "Llega por webhook, congela el pago y corre un plazo que fija la tarjeta.",
    claves: ["contracargo", "chargeback", "banco", "descargo", "fraude"],
    cuerpo: [
      "El webhook congela el pago, pone el contrato en disputa, arma el expediente (control diario, fotos, chat) y avisa con la <b>fecha límite para presentar descargo</b>, que fija Mercado Pago según la marca de la tarjeta.",
      "Si el webhook no pudo asociar el pago, igual avisa: hay que buscarlo a mano en el panel de MP.",
      "Si llega antes de pagarle al trabajador, no hay pérdida: la plata está. Si llega después y perdemos, la absorbe DOAPP. Por eso el expediente diario existe: es lo que se le muestra al banco.",
      "Después de resolverlo, mirá al usuario en «Usuarios con advertencia» y en su historial.",
    ],
  },
  {
    id: "emergencia",
    titulo: "Botón de emergencia",
    roles: ["admin", "support", "owner"],
    resumen: "Qué hacer cuando entra un aviso, y qué no prometemos.",
    claves: ["emergencia", "911", "seguridad", "pánico", "gps"],
    cuerpo: [
      "Llega por app, socket y email, con quién apretó, la otra parte, la dirección del trabajo y la ubicación GPS si el navegador la dio.",
      "<b>Llamá a quien apretó.</b> Si no contesta, a la otra parte. El evento queda registrado con severidad crítica aunque después se cancele el contrato.",
      "DOAPP no es un servicio de seguridad ni de respuesta (T&C 11.3). No prometas que va a ir alguien: el botón acerca el 911 y avisa al equipo.",
    ],
  },
  {
    id: "retiros",
    titulo: "Retiros de saldo",
    roles: ["admin", "owner"],
    resumen: "Qué se descuenta al sacar plata de la plataforma y por qué.",
    claves: ["retiro", "cbu", "saldo", "transferencia", "withdrawal"],
    cuerpo: [
      "Usar el saldo dentro de la app no cuesta nada, y sacarlo a un CBU tampoco: el costo de procesamiento lo pagó el cliente al pagar. Lo único que se descuenta al retirar es la mitad de la comisión cuando el saldo viene de una publicación cancelada sin trabajador (T&C 9.1).",
      "El usuario ve el número antes de confirmar. Si no acepta, el saldo queda disponible sin vencimiento.",
      "Cambiar el CBU activa un enfriamiento: es la única protección contra una cuenta tomada. No lo saltees.",
    ],
  },
  {
    id: "usuarios",
    titulo: "Usuarios con advertencia e historial",
    roles: ["admin", "support", "owner"],
    resumen: "Cómo leer la marca y el expediente antes de decidir sobre alguien.",
    claves: ["abuso", "advertencia", "historial", "patrón", "reincidente"],
    cuerpo: [
      "La marca es una <b>proporción</b>, no un número: tres disputas en tres contratos es un patrón; tres en cuarenta es mala suerte. Con menos de 3 contratos no se evalúa.",
      "No bloquea nada: es lo que mirás antes de resolver la próxima disputa o devolución de esa persona.",
      "El historial muestra el patrón por mes y cómo terminó cada disputa (a favor de quién y por cuánto).",
    ],
    links: [{ texto: "Usuarios con advertencia", href: "/admin/usuarios-marcados" }],
  },
  {
    id: "ficha-usuario",
    titulo: "La ficha de un usuario",
    roles: ["admin", "support", "owner"],
    resumen: "Todo lo que sabemos de una persona en un solo lugar: tocá su nombre en la lista de Usuarios.",
    claves: ["ficha", "expediente", "usuario", "historial", "documentos", "contratos", "trabajos", "dinero", "actividad"],
    cuerpo: [
      "<b>Resumen</b>: datos, verificaciones (correo, teléfono, identidad, matrícula, seguro) y si está baneado. <b>Historial</b>: el patrón por mes de contratos, disputas, cancelaciones y contracargos.",
      "<b>Contratos</b> y <b>Trabajos</b>: todo lo que hizo como cliente y como trabajador. <b>Documentos</b>: estado de cada verificación; las fotos del DNI y la selfie se abren con el visor, que <b>deja registro de quién las miró</b>.",
      "<b>Dinero</b>: movimientos de saldo (con desde cuándo se puede retirar lo que está en liberación), retiros y pagos. <b>Actividad</b>: lo que administración hizo sobre esa cuenta (baneos, verificaciones, cambios).",
      "Para banear, verificar o cambiar el plan usá «Gestionar» desde el resumen. <b>Identidades</b> reúne las que hay que revisar (un DNI que ya usa otra cuenta) y las baneadas.",
    ],
    links: [{ texto: "Usuarios", href: "/admin/users" }, { texto: "Identidades", href: "/admin/identidades" }],
  },
  {
    id: "datos",
    titulo: "Datos sensibles: qué se puede mostrar",
    roles: ["admin", "support", "dpo", "marketing"],
    resumen: "La regla que no se negocia, ni para ayudar a alguien.",
    claves: ["privacidad", "dirección", "teléfono", "email", "datos", "gdpr", "dpo"],
    cuerpo: [
      `Entre usuarios <b>nunca</b> se muestran teléfono ni email: para eso está el chat. La dirección exacta la ve el trabajador contratado desde ${POLITICAS.DIRECCION_VISIBLE_HORAS_ANTES} h antes del inicio; antes de eso, y para todos los demás, solo barrio y zona.`,
      "Si un usuario te pide el contacto del otro «para coordinar», la respuesta es el chat. La dirección de una casa donde va a entrar un desconocido es el dato más sensible de la plataforma.",
      "Un pedido de borrado o de exportación de datos va al rol DPO, no se resuelve por chat.",
    ],
  },
  {
    id: "owner",
    titulo: "Lo que solo ve el dueño",
    roles: ["owner"],
    resumen: "Balance de la empresa, variables de entorno y cambios de política.",
    claves: ["owner", "dueño", "balance", "empresa", "env", "política", "comisión"],
    cuerpo: [
      "El balance de la empresa y el libro de movimientos de dinero son del rol <code>owner</code>.",
      "Las tarifas y plazos de Mercado Pago son <b>espejo del panel de MP</b>: se configuran en el <code>.env</code> del VPS y no cambian nada en MP. Si el número de acá no coincide con el del panel, se le descuenta de más o de menos al trabajador y nadie lo nota.",
      "Cambiar una comisión, un piso o un plazo se hace en <code>shared/constants/policies.ts</code>: los Términos y Condiciones lo leen de ahí y cambian en el mismo deploy. Nunca edites el número en el texto legal.",
    ],
  },
  {
    id: "avisos-de-fallas",
    titulo: "Avisos cuando algo falla",
    roles: ["owner"],
    resumen: "Qué partes de DOAPP avisan por correo, cómo probarlo y qué queda afuera.",
    claves: ["aviso", "falla", "caído", "error", "correo", "mapas", "fotos", "pagos", "salud", "monitor", "estado"],
    cuerpo: [
      "A quienes tienen el rol <b>owner</b> les llega un correo cuando falla: la base de datos, el envío de correos, las fotos y el disco, la búsqueda de direcciones, los mapas, Mercado Pago, la cotización, las notificaciones del teléfono, el ingreso con Google o X, los avisos en vivo, una pantalla de la web, una tarea automática o cualquier pedido que el servidor responda con error. Cada correo dice a quién afecta y qué hacer.",
      "Para que no sea ruido: un tropiezo suelto no avisa (hacen falta 3 en 15 minutos, 2 chequeos seguidos, o 3 conexiones distintas si lo cuenta el navegador). El mismo problema no se repite hasta dentro de 6 horas, y cuando vuelve a andar llega otro correo con cuánto duró.",
      "<b>Si lo que falla es el correo</b>, no puede avisar por correo: queda el aviso dentro de DOAPP (la campanita) y el correo llega cuando vuelve.",
      "<b>Probarlo</b>, en el servidor: <code>npx tsx server/scripts/estadoDeComponentes.ts</code> prueba cada parte ahora y dice cuáles andan. Agregando <code>--probar-aviso</code> manda además un correo de prueba.",
      "Solo funciona en los servidores (en staging el asunto empieza con [STAGING]).",
      "<b>Queda afuera:</b> si se cae el servidor entero (VPS, nginx o Cloudflare), DOAPP no puede avisar de sí mismo. Para eso hace falta un vigilante externo que consulte <code>https://doapparg.com/api/health</code> cada pocos minutos.",
    ],
  },
  {
    id: "clave-de-panel",
    titulo: "La clave de panel",
    roles: ["admin", "support", "dpo", "marketing"],
    resumen: "La segunda clave para usar la administración: cómo se crea, qué hacer si se pierde.",
    claves: ["clave", "panel", "contraseña", "ingresar", "admin", "perdí", "olvidé", "bloqueado", "trabada", "seguridad", "vence", "venció", "renovar", "no coincide"],
    cuerpo: [
      "Para usar la administración hacen falta <b>dos cosas</b>: la contraseña de tu cuenta y tu <b>clave de panel</b>. La segunda la genera DOAPP (32 caracteres al azar), es solo tuya y <b>se muestra una sola vez</b>: copiala y guardala en un administrador de contraseñas.",
      "La primera vez que entrás al panel te pide la contraseña de tu cuenta y te muestra la clave. Después la ponés al entrar: queda abierto 8 horas en ese navegador. «Bloquear el panel» lo cierra antes.",
      "Mientras no la pongas, en el resto de DOAPP funcionás como un usuario común: no ves tickets, disputas ni archivos de otras personas.",
      "Al <b>quinto intento fallido</b> se traba 15 minutos.",
      "<b>Vence cada mes</b> (30 días después de generada). Una semana antes la puerta del panel te avisa; el día que vence, ponés la misma clave y DOAPP te da una nueva al instante. La fecha se ve en Roles → «Tu clave de panel». En la app, la clave vencida se renueva en la web.",
      "<b>Si la perdiste:</b> «Perdí mi clave» manda un código a tu correo; con ese código y la contraseña de tu cuenta generás una nueva. La anterior no se puede ver porque DOAPP no la guarda. Si el correo no te llega, el owner puede reiniciarla desde Roles → «Reiniciar clave de panel».",
      "Si dice <b>«La clave de panel no coincide»</b>: staging y el sitio de verdad tienen <b>cada uno su clave</b>, y cada clave nueva (cambiarla, recuperarla o un reinicio del owner) reemplaza a la anterior. Pegala desde donde la guardaste en vez de escribirla a mano.",
      "Para cambiarla cuando quieras: Roles → «Tu clave de panel».",
      "En la app del celular se pone al entrar a las pantallas de administración. Se crea y se recupera en la web.",
    ],
  },
  {
    id: "borrar-cuenta-sin-rastro",
    titulo: "Borrar una cuenta sin dejar rastro",
    roles: ["owner"],
    resumen: "Para sacar de la base una cuenta (por ejemplo una de prueba) y todo lo que la nombra.",
    claves: ["borrar", "eliminar", "usuario", "cuenta", "rastro", "gdpr", "suprimir", "delete", "base de datos", "db"],
    cuerpo: [
      "Se corre <b>en el servidor</b>, desde la carpeta de la app. <b>Primero</b> hacé un respaldo de la base: <code>pg_dump -U &lt;usuario&gt; -h localhost &lt;base&gt; &gt; respaldo-$(date +%F).sql</code>. Es irreversible y no deja ningún asiento, ni en el registro de auditoría.",
      "<b>1) Vista previa</b> (no borra nada, muestra qué encontró): <code>npx tsx server/scripts/borrarUsuarioSinRastro.ts --email=correo@ejemplo.com</code>. Lista cada tabla que nombra a la cuenta (por su id o por su correo dentro de un texto) y avisa si hay <b>dinero</b> (pagos confirmados, saldo, retiros) o <b>contratos con otras personas</b>.",
      "<b>2) Borrar</b>: el mismo comando con <code>--aplicar</code>. Te pide escribir el correo para confirmar. Es todo o nada: si algo no se puede borrar, no se borra nada y te dice qué quedó trabado.",
      "Si la vista previa avisó de dinero o de contratos con terceros, el script frena: borrar eso también lo borra de las cuentas de las otras personas y son registros contables. Si estás seguro (por ejemplo una cuenta de prueba), agregá <code>--forzar</code>.",
      "Qué borra: la cuenta y todas las filas que guardan su id (trabajos, contratos, mensajes, pagos, notificaciones, sesiones…). Las otras cuentas que la nombran (la que la refirió, una unión) <b>no se borran</b>: solo pierden ese vínculo. Los avisos y registros que nombran su correo o su id dentro de un texto se borran en las tablas de puro rastro; en cualquier otra se lista «a revisar a mano».",
      "Si dice <i>permiso denegado a la tabla audit_logs</i> (o <code>data_access_logs</code>): el rastro de auditoría es de solo agregar para la app. Corré el mismo comando con el usuario dueño de la base: <code>DB_USER=postgres DB_PASSWORD=&lt;clave&gt; npx tsx server/scripts/borrarUsuarioSinRastro.ts --email=… --aplicar</code>.",
      "Después de borrar: la sesión de esa cuenta deja de servir, y el correo queda libre para registrarse de nuevo. Lo único que puede quedar son <b>copias de respaldo viejas</b> de la base (se borran con el ciclo normal de respaldos) y los registros del proveedor de correo.",
      "Además del id y el correo, busca el <b>nombre de usuario</b>, el <b>DNI</b> y el <b>teléfono</b> de la cuenta (cuando aparecen enteros en una columna). Si la cuenta figura en la <b>lista de identidades baneadas</b> (<code>banned_identities</code>), esa fila también se borra, pero antes el script avisa: <i>esa persona podría volver a registrarse</i>, y por eso pide <code>--forzar</code>.",
      "<b>«Revisá a mano»</b>: son filas de OTRAS tablas que nombran a la cuenta dentro de un texto y el script no se anima a borrar solo. Debajo de cada una imprime una consulta lista para pegar: entrá a la base con <code>psql -U &lt;usuario&gt; -h localhost &lt;base&gt;</code>, pegala (empieza con <code>SELECT * FROM …</code>) y mirá las filas. Si son de la cuenta borrada, repetí la misma consulta cambiando <code>SELECT *</code> por <code>DELETE</code>; si no, dejalas.",
      "Nunca borra a una cuenta <code>owner</code>. El script anterior <code>deleteUser.ts</code> solo hacía <code>user.destroy()</code> (depende de cada <code>ON DELETE CASCADE</code>) y no mira el rastro: usá este.",
    ],
  },
  {
    id: "confirmar-correo-en-staging",
    titulo: "Confirmar el correo de una cuenta en staging",
    roles: ["owner"],
    resumen: "Staging no manda el correo de verificación: con esto confirmás la cuenta a mano, sin pedir la clave de la base.",
    claves: ["staging", "correo", "verificación", "verificar", "confirmar", "email", "no puedo ingresar", "login", "cuenta", "prueba"],
    cuerpo: [
      "Se corre <b>en el servidor de staging</b>, desde la carpeta de la app de staging. <b>No pide la clave de la base</b>: la lee del <code>.env</code> como la propia app (no hace falta entrar con <code>psql</code>).",
      "<b>1) Vista previa</b>: <code>npx tsx server/scripts/confirmarCorreo.ts --email=correo@ejemplo.com</code> (también acepta el nombre de usuario). Dice si la cuenta existe en la base de staging, si el correo está confirmado y cuándo ingresó por última vez.",
      "<b>2) Confirmar</b>: el mismo comando con <code>--aplicar</code>. Deja el correo como confirmado igual que el enlace del correo (y entrega el beneficio de lanzamiento si corresponde). Después ya se puede ingresar.",
      "Si dice que <b>no existe la cuenta</b>: staging tiene su propia base, separada de producción. Registrate de nuevo en staging y volvé a correr el comando.",
      "<b>Solo funciona con una base que no sea la de producción</b> (<code>doapp</code>): en producción la persona confirma con el enlace que recibe. Los enlaces que salen de staging (verificación, recuperar contraseña, pagos) vuelven a <code>staging.doapparg.com</code> aunque el <code>.env</code> se haya copiado de producción.",
    ],
  },
  {
    id: "comandos-del-servidor",
    titulo: "Comandos del servidor (referencia del dueño)",
    roles: ["owner"],
    resumen: "Todo lo que se corre por SSH en el VPS, con cuál mira y cuál escribe.",
    claves: ["comandos", "servidor", "ssh", "pm2", "deploy", "migrar", "migración", "respaldo", "backup", "script", "vps", "logs", "reiniciar"],
    cuerpo: [
      "<b>Regla de oro de los scripts de dinero:</b> todos muestran primero qué harían (vista previa) y solo escriben con <code>--aplicar</code>. Corré siempre la vista previa y leela. Cada uno deja rastro en el registro de auditoría. Se corren desde la carpeta de la app: <code>npx tsx server/scripts/&lt;script&gt;.ts</code>.",
      "<b>Dinero.</b> Anular un pago que figura como recibido pero nunca entró: <code>anularPago.ts --pago=&lt;id&gt; --motivo=\"…\"</code>. Corregir un saldo con un asiento de ajuste (nunca editando el saldo): <code>ajustarSaldo.ts --email=&lt;correo&gt; --monto=-&lt;exceso&gt; --motivo=\"…\" --publicacion=&lt;id&gt;</code>. Solo mirar de dónde salió un movimiento: <code>investigarMovimiento.ts --movimiento=&lt;id&gt;</code> (o <code>--publicacion=</code> / <code>--email=</code>). Marcar a las cuentas que ya existían como «primeras»: <code>asignarContratosLibres.ts</code>.",
      "<b>Revisiones del 27/11 (primero miran; corrélas en staging y después en producción).</b> Saldo acreditado al bajar un presupuesto que nunca se pagó (<b>solo lee</b>): <code>revisarBajasSinPago.ts</code>. Cobros anotados dos veces o sin acreditar: <code>revisarCobrosDeContratos.ts</code> (vista previa) y con <code>--aplicar</code>. Pasar el portfolio viejo a publicaciones del perfil: <code>moverPortfolioAlPerfil.ts</code> (vista previa) y con <code>--aplicar</code>.",
      "<b>Deshacer una baja de precio que no correspondía</b> (se hizo con alguien ya elegido): <code>revertirBajaDePresupuesto.ts --publicacion=&lt;id&gt;</code> (vista previa) y con <code>--aplicar</code>. Primero imprime la cronología de la publicación con fechas y horas. El trabajo y el contrato vuelven al monto original y lo acreditado sale del saldo con un asiento de ajuste; si el cliente ya usó esa plata, no hace nada y lo dice. Si en la cronología no aparece nadie elegido antes de la baja no toca nada: si sabés que sí lo había, agregá <code>--forzar</code>.",
      "<b>Contratos que siguen «en disputa» con el reclamo ya cerrado</b> (pasaba al resolver «sin medidas»): <code>destrabarContratosEnDisputa.ts</code> (vista previa) y con <code>--aplicar</code>. El contrato y el pago vuelven a como estaban y las dos partes reciben el aviso. No toca los que tienen un reclamo abierto; los que no tienen reclamo o se cerraron con una decisión sobre la plata los lista para mirar a mano.",
      "<b>Trabajos con estados que no coinciden</b> (alguien elegido sin contrato, o cerrados con un contrato abierto; el panel los avisa en «Lo que tenés que hacer»): <code>revisarCoherenciaDeEstados.ts</code> los lista sin tocar nada. Con <code>--publicacion=&lt;id&gt;</code> muestra ese trabajo y las dos salidas: <code>--accion=contratar</code> (crea el contrato que falta: usalo si el trabajo se hizo) o <code>--accion=reabrir</code> (deja la postulación pendiente: usalo si no se hizo; si la fecha de fin ya pasó, la app lo cancela y la plata queda a favor de quien publicó). Siempre es vista previa hasta que agregues <code>--aplicar</code>.",
      "<b>Correo.</b> <code>SMTP_FROM_EMAIL</code> es el remitente de los correos automáticos (noreply@, que tiene que existir como alias en Hostinger de la casilla <code>SMTP_USER</code>; si no, el envío falla con el código 553). Contacto, tickets y los correos que piden respuesta usan la casilla de soporte (<code>SUPPORT_EMAIL</code>; si no está, support@doapparg.com).",
      "<b>Cuentas y roles.</b> Dar un rol de equipo: <code>assignAdminRoleSQL.ts correo@ejemplo.com owner</code> (o <code>admin</code>, <code>support</code>, <code>marketing</code>, <code>dpo</code>; <code>none</code> lo quita). La persona tiene que cerrar sesión y volver a entrar. Borrar una cuenta sin rastro: ver «Borrar una cuenta sin dejar rastro».",
      "<b>Clave de panel perdida (salida de emergencia).</b> Si el owner la perdió y el correo no sale: <code>npx tsx server/scripts/reiniciarClaveDePanel.ts --email=correo@ejemplo.com</code> (vista previa) y el mismo comando con <code>--aplicar</code>. Borra la clave: esa persona crea una nueva al entrar al panel.",
      "<b>Base de datos.</b> Aplicar migraciones pendientes: <code>npx sequelize-cli db:migrate</code>. Ver cuáles faltan: <code>npx sequelize-cli db:migrate:status</code>. Deshacer la última: <code>npx sequelize-cli db:migrate:undo</code> (solo si sabés qué hace su <code>down()</code>).",
      "<b>La aplicación (PM2).</b> Estado: <code>pm2 status</code>. Últimas líneas del registro: <code>pm2 logs doapp --lines 100</code> (staging: <code>doapp-staging</code>). Reiniciar: <code>pm2 restart doapp</code>. ¿Responde?: <code>curl http://localhost:3001/api/health</code>.",
      "<b>Publicar cambios.</b> Todo va <b>primero a la rama <code>staging</code></b> (el push despliega <code>doapp-staging</code>). Cuando probaste y anda, se pasa <code>staging</code> a <code>master</code> (el push a <code>master</code> despliega producción). Nunca se sube directo a <code>master</code>. Si el deploy falla, vuelve solo al commit anterior.",
      "<b>Comparar staging con producción.</b> <code>npx tsx server/scripts/paridadDeEntornos.ts</code> compara los nombres de variables, el commit y las migraciones (no los valores ni los datos).",
      "<b>App Android (APK).</b> Se compila sola en GitHub al subir cambios de <code>mobile/</code> a <code>staging</code>, o a mano en Actions → «Android APK». Queda en <code>/var/www/doapp-descargas/doapp.apk</code>. La clave de firma está en <code>/var/www/doapp-descargas/.firma</code>: <b>hacé copia</b> (<code>scp -r usuario@servidor:/var/www/doapp-descargas/.firma .</code>); si se pierde, nadie puede actualizar la app sin desinstalarla. Por ahora el botón se ve solo en staging.",
      "<b>Respaldo de la base.</b> <code>pg_dump -U &lt;usuario&gt; -h localhost &lt;base&gt; &gt; respaldo-$(date +%F).sql</code>. Hacelo antes de cualquier script que escriba o borre.",
      "<b>Códigos de familia.</b> Se emiten desde el panel: <code>/admin/codigos</code> → «Códigos de familia» (uno por uno, o muchos pegando nombres separados por comas). El código se puede usar con o sin <code>FAM-</code>, al registrarse o ya registrado (Configuración → Membresía).",
      "<b>Ante un error raro.</b> La guía de errores del panel explica cada código y qué hacer: <code>/admin/guia-de-errores</code>.",
    ],
    links: [
      { texto: "Guía de errores", href: "/admin/guia-de-errores" },
      { texto: "Códigos de familia", href: "/admin/codigos" },
    ],
  },
  {
    id: "soporte",
    titulo: "Tickets: qué es ticket y qué es disputa",
    roles: ["support", "admin"],
    resumen: "Para no meter un problema de plata en la cola equivocada.",
    claves: ["ticket", "soporte", "ayuda", "consulta"],
    cuerpo: [
      "<b>Ticket</b>: dudas, bugs, problemas de cuenta, preguntas de pago. No congela plata.",
      "<b>Disputa</b>: un problema con un contrato concreto (no lo hizo, lo hizo mal, no pagó). Congela el pago hasta resolverse.",
      "Si alguien abre un ticket que es una disputa, decile que la abra desde el contrato: un ticket no frena el pago y el plazo para reclamar sigue corriendo.",
    ],
  },
];
