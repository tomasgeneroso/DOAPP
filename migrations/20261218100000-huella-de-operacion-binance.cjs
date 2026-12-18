'use strict';

/**
 * Spec 008, T18f: huella del ID de la operación de Binance en los comprobantes.
 *
 * El ID se guarda cifrado y cada cifrado es distinto, así que no se puede buscar por igualdad: para frenar un comprobante que repite una
 * operación ya usada se guarda al lado su huella (HMAC con la clave del servidor, como `users.dni_hash`). La llena el modelo al crear o
 * cambiar el comprobante. Los comprobantes de antes se completan con `server/scripts/rellenarHuellasDeBinance.ts` (necesita la clave del
 * servidor para descifrar, por eso no va en esta migración); el despliegue lo corre después de las migraciones.
 *
 * Sin índice único: un comprobante rechazado puede repetir la operación en el siguiente intento del mismo pago.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columnas = await queryInterface.describeTable('payment_proofs');
    if (!columnas.binance_transaction_hash) {
      await queryInterface.addColumn('payment_proofs', 'binance_transaction_hash', { type: Sequelize.STRING(64), allowNull: true });
    }
    await queryInterface.sequelize.query(
      'CREATE INDEX IF NOT EXISTS payment_proofs_binance_transaction_hash ON payment_proofs (binance_transaction_hash)',
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS payment_proofs_binance_transaction_hash');
    const columnas = await queryInterface.describeTable('payment_proofs');
    if (columnas.binance_transaction_hash) await queryInterface.removeColumn('payment_proofs', 'binance_transaction_hash');
  },
};
