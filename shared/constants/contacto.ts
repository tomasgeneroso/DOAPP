/**
 * Las direcciones de correo de DOAPP, en un solo lugar.
 *
 * ── Por qué existe este archivo ─────────────────────────────────────────────
 *
 * Los documentos legales le decían al usuario que escribiera a
 * `privacy@doapp.com`, `dpo@doapp.com`, `disputes@doapp.com` y
 * `support@doapp.com`. El dominio de la plataforma es **doapparg.com**:
 * `doapp.com` no es de DOAPP.
 *
 * O sea que la política de privacidad —el documento que explica cómo ejercer
 * derechos sobre datos personales— mandaba esos pedidos a un dominio ajeno,
 * con el nombre de quien escribía y lo que estuviera reclamando adentro. Lo
 * mismo con las disputas y el soporte.
 *
 * No fue una decisión: fue una dirección de ejemplo copiada veinte veces que
 * nadie volvió a mirar. Por eso ahora hay una sola constante y un test
 * (`tests/legal/correosDelDominio.test.ts`) que falla si algún documento legal
 * nombra una dirección fuera del dominio.
 *
 * ── Por qué una sola dirección ──────────────────────────────────────────────
 *
 * Porque es la única casilla que existe. Tener `privacy@`, `dpo@` y
 * `disputes@` escritos en los términos sin que esas casillas existan es peor
 * que no tenerlas: el usuario escribe, le rebota, y queda con la impresión
 * —correcta— de que la plataforma publicó un canal que no atiende.
 *
 * Cuando existan de verdad, se agregan acá y los documentos las toman solas.
 */

/** El dominio de la plataforma. Todo correo publicado tiene que estar acá. */
export const DOMINIO = 'doapparg.com';

/**
 * La dirección del sitio, para los enlaces que viajan fuera de la aplicación.
 *
 * ── Por qué también hace falta esto ─────────────────────────────────────────
 *
 * El test que verifica los correos busca cosas con forma de correo: algo con
 * una arroba. Los enlaces no tienen arroba, así que pasaron enteros — y había
 * tres escritos a mano sobre dominios que no son nuestros:
 *
 *   - `https://doapp.com` como valor por defecto de FRONTEND_URL en el correo
 *     de reclamo de tareas. FRONTEND_URL no está definida en ningún archivo de
 *     entorno, así que no era un respaldo que no se usa: era el valor real, y
 *     ese correo mandaba al trabajador al dominio de un tercero.
 *   - `http://localhost:5173` en el correo que pide completar la profesión.
 *     Misma variable sin definir: un enlace a la máquina del destinatario.
 *   - `https://doapp.com.ar/...` como URI de retorno del OAuth de Mercado Pago.
 *
 * Es el mismo error que las direcciones de correo, con otra forma. Por eso vive
 * en la misma constante, y el test ahora mira las dos formas.
 *
 * `doapparg.site` es nuestro y también existe, pero nginx lo redirige con 301 a
 * doapparg.com: sirve para enlaces viejos que todavía circulan, no para
 * construir enlaces nuevos.
 */
export const SITIO = `https://${DOMINIO}`;

/**
 * La casilla de soporte. Hoy es la única que existe, así que es la que
 * aparece en todos lados: soporte, privacidad, disputas y datos personales.
 */
export const SOPORTE = `support@${DOMINIO}`;

/**
 * Las direcciones por propósito.
 *
 * Hoy las cuatro apuntan a la misma casilla, y está bien: lo que no puede
 * pasar es que un documento nombre una dirección que no existe. Cuando se
 * creen las casillas específicas, se cambian acá y los documentos las toman
 * sin tocarlos — que es exactamente lo que no pasó la primera vez.
 */
export const CORREOS = {
  soporte: SOPORTE,
  privacidad: SOPORTE,
  /** Responsable de protección de datos (GDPR / Ley 25.326). */
  dpo: SOPORTE,
  disputas: SOPORTE,
  facturacion: SOPORTE,
  /**
   * La casilla desde la que se autentica el envío. Los correos automáticos salen con `SMTP_FROM_EMAIL` (noreply@, un alias de esta casilla en Hostinger); los que piden
   * respuesta y los que van al equipo salen de soporte (`server/utils/remitenteDeCorreo.ts`).
   *
   * Tiene que ser una casilla real del dominio: el SMTP es de Hostinger sobre
   * doapparg.com, y mandar desde otro dominio hace que SPF y DKIM no validen.
   * El correo entonces no rebota —sería mejor si rebotara— sino que llega a
   * spam, que es la forma más silenciosa de que un aviso de pago no se lea.
   */
  remitente: SOPORTE,
} as const;

/**
 * El teléfono que se publica en el pie de la web. Sale del `.env` del servidor (`VITE_CONTACT_PHONE`, se lee al compilar la web) y no se
 * escribe en el código. Sin la variable, o con algo que no es un teléfono, el pie no muestra ninguno: antes mostraba un número de ejemplo.
 */
export function telefonoDeContacto(valor: unknown): { texto: string; enlace: string } | null {
  if (typeof valor !== 'string') return null;
  const texto = valor.trim();
  if (!/^\+?[0-9][0-9 ().-]*$/.test(texto)) return null;
  const digitos = texto.replace(/\D/g, '');
  if (digitos.length < 8 || digitos.length > 15) return null;
  return { texto, enlace: `tel:${texto.startsWith('+') ? '+' : ''}${digitos}` };
}

/** Todas las direcciones publicadas, para poder verificarlas de una. */
export const CORREOS_PUBLICADOS: string[] = Array.from(new Set(Object.values(CORREOS)));

/** Si una dirección pertenece al dominio de la plataforma. */
export function esDelDominio(correo: string): boolean {
  return correo.trim().toLowerCase().endsWith(`@${DOMINIO}`);
}
