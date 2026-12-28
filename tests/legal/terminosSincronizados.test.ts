import { readFileSync } from 'fs';
import { join } from 'path';
import { POLITICAS, DISPUTA_AVISO_DIAS_ANTES, PAGO_TRABAJADOR_RETENCION_DIAS } from '../../shared/constants/policies.js';
import { COMMISSION_RATES, MEMBERSHIP_PRICES_EUR, MEMBERSHIP_PROMO_DAYS, precioConIva } from '../../shared/constants/membershipPricing.js';
import { MINIMUM_COMMISSION_EUR } from '../../shared/pricing/minimums.js';
import { termsEs } from '../../shared/legal/terms.es.js';
import { COMISION_RETIRO_A_BANCO } from '../../shared/pagos/comisionDelRetiro.js';
import { termsEn } from '../../shared/legal/terms.en.js';
import { TERMS_COMMISSION_ROWS, TERMS_BODY_KEYS } from '../../shared/legal/terms.structure.js';

/**
 * Los terminos dicen lo que hace el codigo.
 *
 * Cada numero que aparece en una clausula tiene su constante en
 * shared/constants/policies.ts (o en pricing), y la clausula lo interpola. Este
 * test es la red por si alguien vuelve a escribir un literal: comprueba que la
 * clausula nombra el valor vigente, en los dos idiomas.
 *
 * Tambien lista lo que NO puede aparecer: los restos de la version anterior
 * (SUPER PRO, $4.999, 8%, $8.000) que quedaron durante meses diciendo cosas que
 * el sistema ya no hacia.
 */

/** Clausula → constantes que tiene que nombrar. */
const CLAUSULAS: Array<{ key: string; valores: Array<number | string>; que: string }> = [
  { key: 's6p8', valores: [POLITICAS.CAMBIO_DE_PRESUPUESTO_HASTA_HORAS_ANTES], que: 'horas antes del inicio para cambiar el presupuesto' },
  { key: 's7p3', valores: [`${COMMISSION_RATES.free}%`, `${COMMISSION_RATES.pro}%`], que: 'comision' },
  { key: 's7p4', valores: [`EUR ${MINIMUM_COMMISSION_EUR}`], que: 'piso de comision' },
  { key: 's7p11', valores: [POLITICAS.INVITACION_DIAS_SIN_COMISION], que: 'dias sin comision de una invitacion de creador' },
  { key: 's7p6', valores: [POLITICAS.AUTO_CONFIRMACION_HORAS], que: 'horas de auto-confirmacion' },
  { key: 's7p12', valores: [POLITICAS.DIAS_LIBERACION_PAGO, POLITICAS.DIAS_PARA_DISPUTAR], que: 'dias de liberacion de la pasarela y del plazo para reclamar (una sola fecha)' },
  { key: 's9p1', valores: [`${Math.round(POLITICAS.CANCELACION_EN_REVISION_PARTE_COMISION * 100)}%`], que: 'parte de la comision que se retiene al retirar lo de una cancelacion sin trabajador' },
  {
    key: 's7p13',
    // La clausula dice «el primer periodo mensual» de PRO sin costo: por eso hay un test aparte que fija MESES_DE_PRO_DE_LANZAMIENTO en 1.
    valores: [POLITICAS.PRIMEROS_USUARIOS_CON_CONTRATOS_LIBRES, POLITICAS.CONTRATOS_LIBRES_DE_LANZAMIENTO],
    que: 'beneficio de lanzamiento (contrato libre unico y PRO sin costo)',
  },
  {
    key: 's7p14',
    valores: [
      POLITICAS.REFERIDOS_MAXIMOS,
      POLITICAS.REFERIDOS_PREMIO_PRIMERO_CONTRATOS,
      POLITICAS.REFERIDOS_PREMIO_SEGUNDO_CONTRATOS,
      POLITICAS.REFERIDOS_CONTRATOS_AL_REGISTRARSE,
      `${POLITICAS.COMISION_PREMIO_DE_REFERIDOS}%`,
      POLITICAS.DIAS_PREMIO_DE_REFERIDOS,
      POLITICAS.PRIMEROS_USUARIOS_CON_CONTRATOS_LIBRES,
    ],
    que: 'premio por referidos',
  },
  { key: 's8p1', valores: [`€${MEMBERSHIP_PRICES_EUR.pro}`, `${COMMISSION_RATES.pro}%`, MEMBERSHIP_PROMO_DAYS], que: 'precio y beneficios de la membresia' },
  { key: 's9p2', valores: [POLITICAS.CANCELACION_CLIENTE_HORAS_ANTES], que: 'horas para cancelar con devolucion' },
  {
    key: 's9p3',
    valores: [
      POLITICAS.CANCELACION_CLIENTE_HORAS_ANTES,
      `${Math.round(POLITICAS.CANCELACION_TARDIA_PARTE_TRABAJADOR * 100)}%`,
    ],
    que: 'cancelacion tardia',
  },
  {
    key: 's9p4',
    valores: [
      POLITICAS.CANCELACION_VENTANA_DIAS,
      POLITICAS.CANCELACION_MARCA_VISIBLE_DIAS,
      POLITICAS.CANCELACION_SUSPENSION_3RA_DIAS,
      POLITICAS.CANCELACION_SUSPENSION_4TA_DIAS,
    ],
    que: 'escalera de cancelaciones',
  },
  { key: 's10p7', valores: [POLITICAS.DIAS_PARA_DISPUTAR], que: 'dias para disputar' },
  {
    key: 's10p10',
    valores: [POLITICAS.DISPUTA_DIAS_PARA_RESPONDER, DISPUTA_AVISO_DIAS_ANTES],
    que: 'silencio en disputas',
  },
];

/** Tasas de la tabla vieja (8/3/1) que hoy no son ninguna tasa vigente. */
const TASAS_VIGENTES: number[] = [...Object.values(COMMISSION_RATES), POLITICAS.COMISION_PREMIO_DE_REFERIDOS];
const TASAS_VIEJAS = [8, 3, 1].filter((n) => !TASAS_VIGENTES.includes(n));

/** Texto que ya no describe el sistema y no puede volver a aparecer. */
const RESTOS_VIEJOS = [
  /SUPER PRO/,
  /4[.,]999/,
  /8[.,]999/,
  /8[.,]000 ARS/,
  ...TASAS_VIEJAS.map((n) => new RegExp(`(^|[^\\d])${n}%`)),
  /2 \(dos\) horas|dos horas|two hours/i,
  /1 mes|un mes|one month/i,
];

const contiene = (texto: string, v: number | string) =>
  typeof v === 'number'
    ? new RegExp(`(^|[^\\d.,])${v}([^\\d]|$)`).test(texto)
    : texto.includes(v);

describe('los terminos nombran los numeros vigentes', () => {
  for (const idioma of [['es', termsEs], ['en', termsEn]] as const) {
    const [nombre, dic] = idioma;

    describe(nombre, () => {
      for (const c of CLAUSULAS) {
        it(`${c.key} (${c.que}) nombra ${c.valores.join(', ')}`, () => {
          const texto = dic[c.key];
          expect(texto).toBeTruthy();
          for (const v of c.valores) {
            if (!contiene(texto, v)) {
              throw new Error(
                `La clausula ${c.key} (${nombre}) no menciona ${v}.\n` +
                `Si cambiaste la constante, la clausula tiene que interpolarla desde POLITICAS.\n` +
                `Texto actual: ${texto}`,
              );
            }
          }
        });
      }

      it('no quedan restos de la version anterior', () => {
        const cuerpo = TERMS_BODY_KEYS.map((k) => dic[k] || '').join('\n');
        const encontrados = RESTOS_VIEJOS.filter((re) => re.test(cuerpo));
        expect(encontrados.map(String)).toEqual([]);
      });
    });
  }
});

describe('spec 009 T26: el costo del retiro a otro banco sale de la constante del retiro', () => {
  it('el 7.9 nombra COMISION_RETIRO_A_BANCO, con coma en español y punto en inglés', () => {
    const pct = COMISION_RETIRO_A_BANCO * 100;
    expect(termsEs.s7p9).toContain(`${pct.toLocaleString('es-AR')} %`);
    expect(termsEn.s7p9).toContain(`${pct.toLocaleString('en-US')}%`);
  });
});

describe('la tabla de comisiones sale de las tasas reales', () => {
  it('cada fila coincide con COMMISSION_RATES', () => {
    const free = TERMS_COMMISSION_ROWS.find((r) => r.plan === 'FREE');
    const pro = TERMS_COMMISSION_ROWS.find((r) => r.planKey === 'planProMonth');
    expect(free?.commission).toBe(`${COMMISSION_RATES.free}%`);
    expect(pro?.commission).toBe(`${COMMISSION_RATES.pro}%`);
  });

  it('no hay filas de planes que no existen', () => {
    const planes = TERMS_COMMISSION_ROWS.map((r) => r.planKey || r.plan);
    expect(planes).not.toContain('planSuperProMonth');
    // Cada planKey tiene texto en los dos idiomas.
    for (const r of TERMS_COMMISSION_ROWS) {
      if (!r.planKey) continue;
      expect(termsEs[r.planKey]).toBeTruthy();
      expect(termsEn[r.planKey]).toBeTruthy();
    }
  });
});

describe('los textos de la app dicen lo mismo que los terminos', () => {
  /**
   * Los terminos interpolan los numeros, pero los JSON de i18n, los emails y
   * los `defaults` de los componentes son texto plano. Ahi es donde quedo
   * escrito "2 horas" durante meses despues de que la regla pasara a 24, y
   * "solo podes cancelar hasta 24 horas antes" cuando la cancelacion tardia
   * existe y tiene su propia regla. Este test lee esos archivos.
   */
  const raiz = process.cwd();
  const leer = (p: string) => readFileSync(join(raiz, p), 'utf8');

  const ARCHIVOS_DE_COPY = [
    'client/i18n/locales/es.json',
    'client/i18n/locales/en.json',
    'client/pages/JobPayment.tsx',
    'client/components/jobDetail/CancelJobModal.tsx',
    'server/services/email.ts',
    'server/jobs/autoConfirmContracts.ts',
  ];

  it('ninguno menciona los plazos viejos de auto-confirmacion', () => {
    // 2 horas (los terminos viejos) y 5 horas (el cron viejo). Los dos
    // sobrevivieron meses en textos que el usuario leia.
    const viejo = /\b(2|dos|two|5|cinco|five) (horas|hours)\b/i;
    const culpables = ARCHIVOS_DE_COPY.filter((p) => viejo.test(leer(p)));
    expect(culpables).toEqual([]);
  });

  it('la retencion del pago al trabajador es el plazo para disputar, y los terminos lo dicen', () => {
    // Si se separaran, la promesa "podes reclamar hasta X dias" dejaria de
    // tener plata detras. Desde la spec 009 (T26) no hay transferencia al
    // Trabajador: 7.6 y 10.7 dicen que el cobro se liquida vencido el plazo
    // y que una disputa lo congela.
    expect(PAGO_TRABAJADOR_RETENCION_DIAS).toBe(POLITICAS.DIAS_PARA_DISPUTAR);
    expect(termsEs.s7p6).toMatch(/se liquida —y desde ese día el Trabajador puede utilizarlo o retirarlo— una vez vencido ese plazo/i);
    expect(termsEs.s10p7).toMatch(/congela el cobro del Trabajador/i);
    expect(termsEn.s7p6).toMatch(/settle —and from that day the Worker can use or withdraw them— once that period has expired/i);
    expect(termsEn.s10p7).toMatch(/freezes the Worker's earnings/i);
  });

  it('el aviso de cancelacion nombra el plazo vigente', () => {
    const h = String(POLITICAS.CANCELACION_CLIENTE_HORAS_ANTES);
    for (const p of ['client/i18n/locales/es.json', 'client/i18n/locales/en.json']) {
      const src = leer(p);
      const m = src.match(/"cantCancel":\s*"([^"]+)"/);
      expect(m?.[1]).toBeTruthy();
      expect(m![1]).toContain(h);
      // Y dice que hay consecuencia, no que esta prohibido: la cancelacion
      // tardia existe. "no podes" fue el texto viejo.
      expect(m![1]).not.toMatch(/ya no pued|can no longer/i);
    }
  });

  it('el email de confirmacion pendiente usa la constante, no un literal', () => {
    const src = leer('server/services/email.ts');
    expect(src).toMatch(/POLITICAS\.AUTO_CONFIRMACION_HORAS/);
  });
});

describe('la suscripcion PRO paga IVA (regla del dueño, 2026-11-06)', () => {
  it('precioConIva suma el 21% sobre el neto, en pesos enteros, y neto + IVA es siempre el total', () => {
    expect(precioConIva(10500)).toEqual({ neto: 10500, iva: 2205, total: 12705, alicuotaIva: 21 });
    expect(precioConIva(10499.6)).toMatchObject({ neto: 10500 });
    for (const n of [0, 1, 7, 12345, 99999]) {
      const p = precioConIva(n);
      expect({ n, suma: p.neto + p.iva }).toEqual({ n, suma: p.total });
    }
    expect(precioConIva(Number.NaN).total).toBe(0); // un dato roto no cobra un importe raro
  });

  it('los terminos lo dicen en los dos idiomas: la cuota es SIN IVA y el IVA se suma', () => {
    expect(termsEs.s8p1).toMatch(/más IVA del 21%/);
    expect(termsEn.s8p1).toMatch(/plus 21% VAT/);
    expect(termsEs.planProMonth).toMatch(/\+ IVA/);
    expect(termsEn.planProMonth).toMatch(/\+ VAT/);
  });
});

describe('las politicas son coherentes entre si', () => {
  it('el aviso de silencio llega antes del vencimiento', () => {
    expect(POLITICAS.DISPUTA_DIAS_PARA_AVISAR).toBeLessThan(POLITICAS.DISPUTA_DIAS_PARA_RESPONDER);
    expect(DISPUTA_AVISO_DIAS_ANTES).toBeGreaterThan(0);
  });

  it('la parte del trabajador en una cancelacion tardia es una proporcion', () => {
    expect(POLITICAS.CANCELACION_TARDIA_PARTE_TRABAJADOR).toBeGreaterThan(0);
    expect(POLITICAS.CANCELACION_TARDIA_PARTE_TRABAJADOR).toBeLessThanOrEqual(1);
  });

  it('la ventana para disputar es mas larga que la auto-confirmacion', () => {
    // Si no, auto-confirmar cerraria la puerta al reclamo, y la clausula 7.6
    // promete lo contrario.
    expect(POLITICAS.DIAS_PARA_DISPUTAR * 24).toBeGreaterThan(POLITICAS.AUTO_CONFIRMACION_HORAS);
  });
});

describe('el IVA y el costo de la pasarela se dicen UNA vez y valen siempre (regla del dueño, 2026-11-09)', () => {
  for (const [nombre, dic] of [['es', termsEs], ['en', termsEn]] as const) {
    describe(nombre, () => {
      it('hay una cláusula 7.16 que suma SIEMPRE la comisión, el IVA y el costo de procesamiento al precio, y dice que ninguna exención los alcanza', () => {
        const t = dic.s7p16;
        expect(t).toBeTruthy();
        expect(t).toMatch(/7\.16/);
        expect(t).toMatch(/IVA|VAT/);
        expect(t).toMatch(/procesamiento|processing/i);
        expect(t).toMatch(/siempre|always/i);
        // las promociones y exenciones que existen, nombradas una vez
        expect(t).toMatch(/lanzamiento|launch/i);
        expect(t).toMatch(/invitaciones|invitations/i);
        expect(t).toMatch(/Plan Familia|Family Plan/);
        expect(t).toMatch(/membres[ií]a|membership/i);
      });

      it('está en el cuerpo del documento, después de la 7.15 (la web y la app recorren TERMS_BODY_KEYS)', () => {
        const i = TERMS_BODY_KEYS.indexOf('s7p16');
        expect(i).toBeGreaterThan(TERMS_BODY_KEYS.indexOf('s7p15'));
        expect(i).toBeLessThan(TERMS_BODY_KEYS.indexOf('s8Title'));
      });

      it('las cláusulas de exención no repiten la lista de lo que se abona igual: remiten a la 7.16', () => {
        for (const k of ['s7p11', 's7p13', 's7p14', 's7p15', 's8p1']) {
          expect(dic[k]).toMatch(/7\.16/);
        }
        const cuerpo = TERMS_BODY_KEYS.map((k) => dic[k] || '').join('\n');
        // la enumeración que se repetía en cinco lugares
        expect(cuerpo).not.toMatch(/se abonan igual el precio|the job price, the payment processing cost (\(section 7\.10\) )?and (applicable )?taxes are still paid/);
      });

      it('7.3 también remite a la 7.16 (el IVA y el costo de procesamiento no son parte de la comisión)', () => {
        expect(dic.s7p3).toMatch(/7\.16/);
      });
    });
  }
});
