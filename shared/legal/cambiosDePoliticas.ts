/**
 * Cambios SIGNIFICATIVOS de las políticas: lo que la Política de privacidad (sección 9) promete avisar con un cartel en la plataforma y un correo.
 *
 * **Cuándo agregar una entrada** (regla propuesta y aceptada el 2026-11-26): se junta un dato nuevo o se usa para algo nuevo; un tercero nuevo recibe datos;
 * los datos se guardan más tiempo; o cambian los derechos de la persona o cómo ejercerlos. Un error de tipeo o una redacción más clara NO se avisa: alcanza con
 * actualizar la fecha del documento.
 *
 * **Cómo:** agregar una entrada AL FINAL con la versión siguiente. El cartel aparece una vez a cada cuenta que ya existía (las que se registran después nacen
 * con la versión vigente marcada como vista). El correo se manda aparte desde `/admin/correos`, categoría «servicio».
 */
export interface CambioDePoliticas {
  version: number;
  titulo: string;
  puntos: string[];
  /** Ruta de la web donde se lee el documento completo. */
  enlace: string;
}

export const CAMBIOS_DE_POLITICAS: CambioDePoliticas[] = [
  {
    version: 1,
    titulo: 'Actualizamos los Términos y la Política de privacidad',
    puntos: [
      'Medimos nosotros cuánto se usa DOAPP: qué días ingresás, cuántas visitas, cuánto duran y si usás la web, Android o iOS. Se borra a los 400 días y no se comparte.',
      'Nombramos los servicios de mapas y direcciones: Photon, OpenStreetMap, Georef y Mapbox.',
      'Sumamos LocationIQ como buscador de direcciones de reserva: si Photon no responde, nuestro servidor le consulta solo el texto o el punto del mapa, sin tu dirección de internet ni datos de tu cuenta.',
      'Al aceptar un contrato aceptás que las fotos del trabajo se publiquen en DOAPP (Términos, punto 6.8). Quien trabajó puede mostrar en su perfil el trabajo que hizo.',
      'Presupuesto (Términos 6.9 y 7.12): con alguien elegido cambia solo si lo acepta; si cambia antes, las postulaciones se quitan. Lo que quede a favor se retira cuando el trabajo termina.',
    ],
    enlace: '/legal/privacidad',
  },
  {
    version: 2,
    titulo: 'Ahora guardamos lo que se busca en DOAPP',
    puntos: [
      'Cuando buscás trabajos o perfiles y tocás «Buscar», guardamos el texto que escribiste, el día y cuántas veces se buscó. No guardamos quién lo escribió, ni tu cuenta, ni tu dirección de internet, ni la hora. Se borra a los 400 días y no se comparte.',
      'Sirve para saber qué se pide y todavía no hay en DOAPP. No escribas en el buscador datos que no quieras que se guarden: no guardamos los textos que parecen un correo, un teléfono o un documento.',
      'Si elegís «Cerca de mí» en la búsqueda de perfiles u ordenás los trabajos por cercanía (en la web o en la app), usamos tu ubicación aproximada solo para ordenar la lista. No la guardamos.',
      'Cuando publicás un trabajo te sugerimos personas que podrían hacerlo (las que eligieron ese rubro y trabajan cerca) y podés invitarlas a postularse; si buscás trabajo, te sugerimos trabajos según tus rubros y tu cercanía, con la ubicación que compartís o, si no compartís ninguna, la dirección aproximada de tu perfil. Nunca mostramos la ubicación de nadie: solo etiquetas como «Cerca del trabajo». Las cuentas PRO aparecen antes y llevan su insignia. De cada invitación guardamos a qué trabajo, a quién y cuándo.',
    ],
    enlace: '/legal/privacidad',
  },
  {
    version: 3,
    titulo: 'Actualizamos los Términos: precio, contraofertas y saldo a favor',
    puntos: [
      'Toda publicación tiene precio y se paga al publicar (Términos 6.4): ya no hay publicaciones «sin precio». Si la publicación acepta contraofertas, quien trabaja puede ofrecer otro monto o cotizar; si no, se postula al precio publicado.',
      'En los trabajos para varias personas el precio es el total y cada lugar cobra una parte igual; cada oferta es solo por esa parte.',
      'Lo que sobra cuando aceptás una oferta menor o bajás el presupuesto queda siempre como saldo a favor (7.9 y 7.12). Desde tu saldo decidís si lo usás o lo transferís a tu banco.',
      'Ya no existe la modalidad sin protección de pago: se quitó la sección 19.',
      'Se quitó el punto 6.6 (la pausa de las publicaciones sin pagar) y se corrieron los siguientes: reseñas pasa a ser el 6.6, fotos de los trabajos el 6.7 y cambio de presupuesto el 6.8. La Política de privacidad ahora cita el 6.7.',
    ],
    enlace: '/legal/terminos-y-condiciones',
  },
  {
    version: 4,
    titulo: 'Actualizamos los Términos: todo va a tu saldo y lo retirás cuando quieras',
    puntos: [
      'Todo lo que DOAPP te devuelve o te acredita va a tu saldo, nunca al medio de pago: una oferta menor, una baja de presupuesto, una cancelación, un rechazo o un reclamo (Términos 7.9 y 9). Lo que cobrás por un trabajo también.',
      'Retirar a una cuenta de Mercado Pago no cuesta nada; a otro banco o billetera cuesta el 1,2 %; a Binance, en USDT, se descuenta la comisión de la red. Antes de confirmar ves cuánto recibís. No hay mínimo, y no estás obligado a retirar (7.9).',
      'Hay una sola fecha para usar o retirar cada peso: el fin del trabajo más los 7 días para reclamar, o cuando Mercado Pago libera el pago, la que llegue después (7.12).',
      'Un reclamo abierto en tu contra, o un reporte que el equipo confirmó por estafa, mal trabajo o problema con el contrato, frena tu saldo hasta que se resuelva: no se pierde (7.12).',
    ],
    enlace: '/legal/terminos-y-condiciones',
  },
];

export const cambioVigente = (): CambioDePoliticas => CAMBIOS_DE_POLITICAS[CAMBIOS_DE_POLITICAS.length - 1];
export const claveDelCambio = (version: number): string => `politicas:${version}`;
