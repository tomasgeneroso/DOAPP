import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Un tipo de pago nuevo tiene que decir QUIÉN lo confirma. La promoción de perfil se agregó sin decirlo: con el aviso automático de Mercado Pago encendido caía en
 * la rama de «pago de un contrato», quedaba en revisión y nunca se activaba. Agregar un tipo acá obliga a decidir su camino y a escribirlo.
 */
const leer = (ruta: string) => readFileSync(join(process.cwd(), ruta), 'utf8').replace(/\r\n/g, '\n');

const CAMINO: Record<string, 'al_volver' | 'webhook_propio' | 'webhook_de_contrato' | 'interno'> = {
  // Los confirma `capture-order` cuando la persona vuelve; el webhook solo guarda el vínculo (TIPOS_QUE_CONFIRMA_EL_RETORNO).
  // La publicación la confirman los dos: la vuelta y su rama propia del webhook (spec 008, T11), con el mismo reclamo atómico.
  job_publication: 'webhook_propio', membership: 'al_volver', budget_increase: 'al_volver', profile_promotion: 'al_volver', advertisement: 'al_volver',
  contract_payment: 'webhook_de_contrato', escrow_deposit: 'webhook_de_contrato', contract: 'webhook_de_contrato', quote_payment: 'webhook_de_contrato',
  // Movimientos que anota DOAPP: Mercado Pago no confirma nada.
  escrow_release: 'interno', refund: 'interno',
};

const sinComentarios = (codigo: string) => codigo.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
const union = sinComentarios(leer('server/models/sql/Payment.model.ts')).split('export type PaymentType =')[1].split(';')[0];
const TIPOS = [...union.matchAll(/\|\s*'([a-z_]+)'/g)].map((m) => m[1]);
const delRetorno = [...leer('server/services/pagoMercadoPago.ts').split('export const TIPOS_QUE_CONFIRMA_EL_RETORNO')[1].split(';')[0].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);

describe('cada tipo de pago dice quién lo confirma', () => {
  it('la lista de tipos se lee del modelo', () => {
    expect(TIPOS.length).toBeGreaterThan(8);
  });

  it('no hay tipos sin camino ni caminos de tipos que ya no existen', () => {
    expect(TIPOS.filter((t) => !CAMINO[t])).toEqual([]);
    expect(Object.keys(CAMINO).filter((t) => !TIPOS.includes(t))).toEqual([]);
  });

  it('lo que se confirma al volver es exactamente lo que el webhook deja pasar', () => {
    expect(Object.keys(CAMINO).filter((t) => CAMINO[t] === 'al_volver').sort()).toEqual([...delRetorno].sort());
  });

  it('lo que se confirma al volver tiene qué hacer en capture-order', () => {
    const rutas = leer('server/routes/payments.ts');
    for (const t of delRetorno) expect(rutas).toMatch(new RegExp(`paymentType ===? ["']${t}["']`));
  });

  it('lo que tiene rama propia en el webhook, la tiene de verdad', () => {
    const webhook = leer('server/routes/webhooks.ts');
    for (const t of Object.keys(CAMINO).filter((x) => CAMINO[x] === 'webhook_propio')) expect(webhook).toContain(`paymentType === '${t}'`);
  });
});
