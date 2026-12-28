import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import { duenoDelEsquema } from '../helpers/ddl.js';
import { comoUsuario, conSistema } from '../../server/db/contextoRls.js';
import { WithdrawalRequest } from '../../server/models/sql/WithdrawalRequest.model.js';
import { User } from '../../server/models/sql/User.model.js';
import { crearUsuario } from '../helpers/fixtures.js';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const migracion = require('../../migrations/20261228100000-soporte-aprueba-retiros.cjs');

/**
 * Spec 009, T21: la migración que deja a soporte leer y actualizar los retiros. Aplicada dos veces queda igual; deshecha, soporte vuelve a no
 * verlos; vuelta a aplicar, los ve de nuevo. Se corre con el dueño de la base, como el deploy.
 */
describe('migración: soporte aprueba retiros (up idempotente, down y vuelta a aplicar)', () => {
  let quien: any, soporte: any, retiro: any;
  const qi = () => duenoDelEsquema().getQueryInterface();
  const veSoporte = () => comoUsuario(soporte.id, 'support', () => WithdrawalRequest.count({ where: { id: retiro.id } as any }));
  const actualizaSoporte = async () =>
    (await comoUsuario(soporte.id, 'support', () => WithdrawalRequest.update({ adminNotes: 'visto' } as any, { where: { id: retiro.id } as any })))[0];

  beforeAll(async () => {
    quien = await crearUsuario({ balanceArs: 0 });
    soporte = await crearUsuario({ role: 'admin', adminRole: 'support' });
    retiro = await conSistema(() =>
      WithdrawalRequest.create({
        userId: quien.id, amount: 500, status: 'pending', balanceBeforeWithdrawal: 500, balanceAfterWithdrawal: 0,
        bankingInfo: { accountHolder: 'Persona de Prueba', bankName: 'Mercado Pago', cbu: '0000003100012345678901', accountType: 'savings' },
        metadata: { saldoDebitado: 500 },
      } as any),
    );
  });

  afterAll(async () => {
    try {
      await migracion.up(qi()); // las demás pruebas asumen la política nueva
      await conSistema(async () => {
        await WithdrawalRequest.destroy({ where: { id: retiro.id } as any });
        await User.destroy({ where: { id: [quien.id, soporte.id] } as any, force: true });
      });
    } catch {
      /* el próximo DROP SCHEMA lo limpia */
    }
  });

  it('aplicada dos veces, soporte lee y actualiza el retiro', async () => {
    await migracion.up(qi());
    await migracion.up(qi());
    expect([await veSoporte(), await actualizaSoporte()]).toEqual([1, 1]);
  });

  it('deshecha, soporte no lo ve ni lo toca; vuelta a aplicar, sí', async () => {
    await migracion.down(qi());
    expect([await veSoporte(), await actualizaSoporte()]).toEqual([0, 0]);
    await migracion.up(qi());
    expect([await veSoporte(), await actualizaSoporte()]).toEqual([1, 1]);
  });
});
