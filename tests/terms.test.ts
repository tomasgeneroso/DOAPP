import {
  TERMS_BODY_KEYS,
  termsBodyKeys,
} from '../shared/legal/terms.structure.js';
import { cambioVigente } from '../shared/legal/cambiosDePoliticas.js';
import { termsEs } from '../shared/legal/terms.es.js';
import { termsEn } from '../shared/legal/terms.en.js';
import { VERSION_DE_LOS_TERMINOS } from '../shared/legal/version.js';

/**
 * Los terminos se arman recorriendo TERMS_BODY_KEYS y buscando cada clave en el
 * diccionario del idioma. Una clave agregada a la estructura pero no al texto
 * no rompe nada visible: la clausula simplemente no aparece. Eso es lo peor que
 * puede pasar en un documento que define que se cobra y por que.
 */

describe('terminos y condiciones', () => {
  it('cada clave de la estructura tiene texto en espanol', () => {
    const todas = [...TERMS_BODY_KEYS];
    const faltan = todas.filter((k) => !(termsEs as any)[k]);
    expect(faltan).toEqual([]);
  });

  it('cada clave de la estructura tiene texto en ingles', () => {
    const todas = [...TERMS_BODY_KEYS];
    const faltan = todas.filter((k) => !(termsEn as any)[k]);
    expect(faltan).toEqual([]);
  });

  it('no hay claves repetidas en la estructura', () => {
    // Una clave duplicada renderiza la clausula dos veces; una clave que se
    // repite en el diccionario hace que la segunda pise a la primera en
    // silencio, que ya paso una vez con s10p6.
    expect(new Set(TERMS_BODY_KEYS).size).toBe(TERMS_BODY_KEYS.length);
  });

  describe('spec 008 T16: sin «a cotizar» ni «pago al terminar»', () => {
    const textos = (d: Record<string, unknown>) => Object.values(d).map(String).join('\n');

    it('la seccion 19 ya no existe: ni en el documento ni en los textos', () => {
      expect(termsBodyKeys()).toEqual(TERMS_BODY_KEYS);
      expect(TERMS_BODY_KEYS[TERMS_BODY_KEYS.length - 1]).toBe('importantNote');
      for (const d of [termsEs, termsEn]) expect(Object.keys(d).filter((k) => /^s19/.test(k))).toEqual([]);
    });

    it('ningun texto habla de publicar «a cotizar» ni de «pago al terminar», en los dos idiomas', () => {
      expect(textos(termsEs)).not.toMatch(/a cotizar|pago al terminar|orden de pago/i);
      expect(textos(termsEn)).not.toMatch(/open to quotes|pay(ment)? on completion|payment order/i);
    });

    it('la seccion 6 va del 6.1 al 6.8 sin huecos: se borro el 6.6 viejo y se corrieron los siguientes, en los dos idiomas', () => {
      for (const d of [termsEs, termsEn] as Array<Record<string, string>>) {
        const claves = Object.keys(d).filter((k) => /^s6p\d+$/.test(k));
        expect(claves).toEqual(['s6p1', 's6p2', 's6p3', 's6p4', 's6p5', 's6p6', 's6p7', 's6p8']);
        for (const k of claves) expect(d[k]).toMatch(new RegExp(`^6\\.${k.slice(3)}\\. `));
        expect(textos(d)).not.toMatch(/Sin contenido|No content/);
      }
      expect(termsEs.s6p6).toMatch(/Reseñas/);
      expect(termsEs.s6p7).toMatch(/Fotos de los trabajos/);
      expect(termsEs.s6p8).toMatch(/Cambio de presupuesto/);
    });

    it('6.4: toda publicacion tiene precio; contraofertas solo si se aceptan; en un equipo, partes iguales', () => {
      expect(termsEs.s6p4).toMatch(/Toda publicación indica un monto/);
      expect(termsEs.s6p4).toMatch(/acepta contraofertas/);
      expect(termsEs.s6p4).toMatch(/partes iguales/);
      expect(termsEn.s6p4).toMatch(/accepts counter-offers/);
    });

    it('7.9 y 7.12 (D11, al día con la spec 009 T26): el sobrante va siempre a saldo, con una sola fecha', () => {
      expect(termsEs.s7p9).toMatch(/se acredita en el saldo de la cuenta<\/b>, nunca al medio de pago: lo que sobra cuando el Cliente acepta una oferta menor/);
      expect(termsEn.s7p9).toMatch(/credited to the account balance<\/b>, never to the payment method/);
      expect(termsEs.s7p12).toMatch(/una única fecha/);
      expect(termsEn.s7p12).toMatch(/a single date/);
    });

    it('la version sube y se avisa: el cambio vigente nombra los puntos que cambiaron', () => {
      const c = cambioVigente();
      expect(c.version).toBeGreaterThanOrEqual(4);
      expect(c.enlace).toBe('/legal/terminos-y-condiciones');
      expect(c.puntos.join(' ')).toMatch(/7\.9/);
      expect(c.puntos.join(' ')).toMatch(/7\.12/);
      expect(termsEs.lastUpdated).toMatch(/28 de Diciembre de 2026/);
    });
  });

  describe('spec 009 T26: todo al saldo, retiro con su costo y una sola fecha', () => {
    const cuerpo = (d: Record<string, string>) => TERMS_BODY_KEYS.map((k) => d[k] || '').join('\n');

    it('ya no hay devolución al medio de pago ni transferencia al Trabajador, en los dos idiomas', () => {
      expect(cuerpo(termsEs)).not.toMatch(/devolución al medio de pago|al medio de pago utilizado|transferencia (efectiva )?al Trabajador|liberado automáticamente a los Trabajadores|recién cuando el trabajo termina/i);
      expect(cuerpo(termsEn)).not.toMatch(/refund to the payment method|transfer(red)? to the Worker|released automatically to the Workers/i);
    });

    it('7.9: los tres destinos del retiro con su costo, sin mínimo, con aprobación del equipo y sin obligación de retirar', () => {
      for (const [d, mp, banco, binance, minimo, equipo, obligatorio] of [
        [termsEs, /Mercado Pago, sin costo/, /1,2 % del importe retirado/, /Binance, en USDT/, /No hay un monto mínimo/, /nunca puede aprobar un retiro propio/, /Retirar no es obligatorio/],
        [termsEn, /Mercado Pago account, at no cost/, /1\.2% of the amount withdrawn/, /Binance wallet, in USDT/, /There is no minimum/, /never approve their own withdrawal/, /Withdrawing is not mandatory/],
      ] as const) {
        for (const re of [mp, banco, binance, minimo, equipo, obligatorio]) expect(d.s7p9).toMatch(re);
      }
    });

    it('7.12: liquidado se usa o se retira, y la conducta limpia frena solo lo que confirmó el equipo (R12 a R14)', () => {
      expect(termsEs.s7p12).toMatch(/liquidado, se puede utilizar o retirar, aunque el trabajo del que proviene siga en curso/);
      expect(termsEs.s7p12).toMatch(/confirmó como estafa, mal trabajo o problema con el contrato/);
      expect(termsEn.s7p12).toMatch(/confirmed as fraud, poor work or a contract problem/);
      expect(termsEs.s7p12).not.toMatch(/para retirarlo, además/i);
    });

    it('10.7: una devolución total deja sin efecto el cobro del Trabajador y una parcial se descuenta (T15)', () => {
      expect(termsEs.s10p7).toMatch(/una devolución total deja sin efecto el cobro del Trabajador y una parcial se descuenta de él/);
      expect(termsEn.s10p7).toMatch(/a full refund cancels the Worker's earnings and a partial one is deducted from them/);
    });

    it('la versión de los términos es la fecha de la última actualización', () => {
      expect(VERSION_DE_LOS_TERMINOS).toBe('2026-12-28');
      expect(termsEs.lastUpdated).toMatch(/28 de Diciembre de 2026/);
      expect(termsEn.lastUpdated).toMatch(/December 28, 2026/);
    });
  });

  describe('lo que el usuario tiene que poder leer antes de pagar', () => {
    it('dice que el precio publicado es el precio', () => {
      expect(termsEs.s6p4).toMatch(/precio publicado es el precio/i);
    });

    it('dice que hay que pagar antes de que el trabajador quede seleccionado', () => {
      expect(termsEs.s6p5).toMatch(/despu[ée]s de que el pago se acredite/i);
    });

    it('no promete un monto minimo de trabajo: solo existe el de ampliacion, sin numero', () => {
      // El minimo de trabajo se elimino (la comision minima es lo unico que
      // se valida). El de ampliacion sigue, y su importe no va en los
      // terminos: se deriva del costo de pasarela y del costo fijo, asi que
      // cambia solo. Un numero escrito quedaria mintiendo.
      expect(termsEs.s7p8).not.toMatch(/\d{2}\.\d{3}/);
      expect(termsEs.s7p8).not.toMatch(/m[ií]nimo de contrataci[oó]n/i);
      expect(termsEs.s7p8).toMatch(/ampliaci[oó]n/i);
      expect(termsEs.s7p8).toMatch(/costo fijo/i);
      expect(termsEs.s7p8).toMatch(/se informa/i);
      expect(termsEs.s7p4).toMatch(/no existe un monto m[ií]nimo de trabajo/i);
    });

    it('al cancelar la plata va al saldo, que se usa sin costo (spec 009: CancelJobModal ya no ofrece devolver al medio de pago)', () => {
      for (const t of [termsEs.s7p9, termsEn.s7p9]) {
        expect(t).not.toMatch(/elige entre dos vías|chooses between two routes/i);
        expect(t).toMatch(/9\.1/);
      }
      expect(termsEs.s7p9).toMatch(/lo que se le devuelve por una cancelación/);
      expect(termsEs.s7p9).toMatch(/puede utilizarse sin costo en cualquier publicación o contratación/);
      // Ya no se le descuenta la pasarela al retirar: la pago el cliente al pagar.
      expect(termsEs.s7p9).not.toMatch(/se descuentan el costo de procesamiento/i);
    });

    it('el procesamiento lo paga el cliente, con una tasa unica, no se devuelve, y el trabajador cobra el precio entero', () => {
      for (const t of [termsEs.s7p10, termsEn.s7p10]) {
        expect(t).toMatch(/a cargo del Cliente|borne by the Client/);
        expect(t).toMatch(/única tasa|single rate/i);
        expect(t).toMatch(/igual para todos los medios|same for every payment method/i);
        expect(t).toMatch(/no es reembolsable|non-refundable/i);
        expect(t).toMatch(/precio del trabajo íntegro|full job price/i);
      }
      // Y en la beta se cobra igual: la comision es 0, el procesamiento no.
      expect(termsEs.s7p3).toMatch(/se cobra también durante la beta/i);
    });

    it('sin trabajador seleccionado vuelve todo (menos el procesamiento) como saldo; con trabajador la comision se retiene', () => {
      expect(termsEs.s9p1).toMatch(/totalidad de lo abonado, comisi[oó]n incluida/i);
      expect(termsEs.s9p1).toMatch(/excepci[oó]n del costo de procesamiento/i);
      expect(termsEs.s9p1).toMatch(/rechazo de una publicaci[oó]n/i);
      expect(termsEs.s9p1).toMatch(/indicar el motivo/i);
      expect(termsEs.s9p2).toMatch(/comisi[oó]n de publicaci[oó]n no se reembolsa/i);
      expect(termsEs.s9p3).toMatch(/íntegro/i);
      expect(termsEs.s7p5).toMatch(/una vez que hubo un Trabajador seleccionado/i);
    });

    it('ninguna disputa ni acuerdo mueve plata sin un administrador', () => {
      // El codigo lo hace asi (disputeSilence marca en revision; aceptar un
      // acuerdo no mueve plata; ejecutarAcuerdo es del admin). El texto tiene
      // que decir lo mismo.
      for (const t of [termsEs.s10p10, termsEn.s10p10]) {
        expect(t).not.toMatch(/autom[aá]ticamente|automatically resolved/i);
        expect(t).toMatch(/Administrador|Administrator/);
      }
      for (const t of [termsEs.s10p11, termsEn.s10p11]) {
        expect(t).not.toMatch(/se aplica de inmediato|applied immediately/i);
        expect(t).toMatch(/la ejecuta un Administrador|an Administrator executes it/);
      }
    });
  });
});
