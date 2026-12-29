import { describe, it, expect, beforeAll, jest } from '@jest/globals';

/**
 * Spec 009, T35 (QA de staging del 2026-12-29): en staging `GET /api/balance` daba 500 en cada carga, con
 * «operator does not exist: text[] && character varying[]» desde `frenoPorConducta`. La tabla `tickets` de staging tiene `tags` como `text[]`;
 * la de las pruebas (creada desde el modelo) la tiene como `varchar[]`, y la consulta forzaba `::varchar[]`, así que solo andaba acá.
 * Se reproduce con una tabla temporal `tickets` con `text[]`, que tapa a la real solo dentro de esta transacción (y se descarta al volver atrás).
 */
jest.mock('../../server/index.js', () => {
  const nada: any = new Proxy(function () {}, { get: () => nada, apply: () => nada });
  return { __esModule: true, socketService: nada };
});

import { sequelize } from '../../server/config/database.js';
import { frenoPorConducta } from '../../server/services/conductaDelUsuario.js';
import { ETIQUETAS_QUE_FRENAN } from '../../shared/tickets/motivoDeConducta.js';
import { crearUsuario } from '../helpers/fixtures.js';

describe('freno por conducta con tags como text[] (como en staging)', () => {
  let persona: any, otra: any;
  beforeAll(async () => {
    persona = await crearUsuario({ role: 'doer', dniVerified: true });
    otra = await crearUsuario({ role: 'client', dniVerified: true });
  });

  for (const tipo of ['text[]', 'varchar(255)[]']) {
    it(`con tags ${tipo} cuenta el reporte que frena y no tira error`, async () => {
      const t = await sequelize.transaction();
      try {
        await sequelize.query(`CREATE TEMP TABLE tickets (related_user uuid, created_by uuid, status varchar(32), tags ${tipo}) ON COMMIT DROP`, { transaction: t });
        await sequelize.query(`INSERT INTO pg_temp.tickets VALUES (:p, :o, 'open', ARRAY[:tag]::${tipo})`, { replacements: { p: persona.id, o: otra.id, tag: ETIQUETAS_QUE_FRENAN[0] }, transaction: t });
        const freno = await frenoPorConducta(String(persona.id), { transaction: t });
        expect(freno).toMatchObject({ code: 'SALDO_FRENADO_POR_CONDUCTA', reportes: 1, disputas: 0 });
      } finally {
        await t.rollback();
      }
    });
  }
});
