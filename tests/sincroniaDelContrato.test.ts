import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Todas las tarjetas del contrato dicen lo mismo (pedido del dueño, 2026-12-05: «confirmé desde "Contrato del trabajo" pero no se actualizó "Estado del contrato".
 * ¡Verificar que todo se sincronice siempre!»). El recorrido en el navegador está en `tests/e2e-real/casos/sincronia-del-contrato.spec.ts`; acá quedan las guardas
 * que fallan en segundos si alguien rompe el cable entre la pantalla del trabajo y la tarjeta del contrato.
 */
const leer = (ruta: string) => readFileSync(join(process.cwd(), ruta), 'utf8').replace(/\r\n/g, '\n');
const trabajo = leer('client/pages/JobDetail.tsx');
const contrato = leer('client/pages/ContractDetail.tsx');

describe('la tarjeta del contrato y la pantalla del trabajo no se desincronizan', () => {
  it('la pantalla del trabajo le pasa a la tarjeta del contrato una señal que cambia con cada novedad (sondeo, confirmación, estado del trabajo y del contrato)', () => {
    const uso = trabajo.slice(trabajo.indexOf('<ContractDetail'), trabajo.indexOf('/>', trabajo.indexOf('<ContractDetail')));
    expect(uso).toMatch(/firma=\{`/);
    for (const parte of ['pollKey', 'refreshKey', 'job?.status', 'contratoDelSeguimiento.status', 'doerConfirmed', 'clientConfirmed']) {
      expect(uso.slice(uso.indexOf('firma=')).split('alVer')[0]).toContain(parte);
    }
  });

  it('la tarjeta vuelve a pedir el contrato y sus pagos cuando esa señal cambia (y no la primera vez)', () => {
    expect(contrato).toMatch(/firma\?: string/);
    const efecto = contrato.slice(contrato.indexOf('const firmaAnterior'), contrato.indexOf('Load all contracts when contract is loaded'));
    expect(efecto).toMatch(/firma === firmaAnterior\.current/);
    expect(efecto).toMatch(/loadContract\(\)/);
    expect(efecto).toMatch(/loadPayments\(\)/);
  });

  it('y al revés: lo que la tarjeta ve vuelve a la pantalla (`alVer`), una sola vez por diferencia para no pedir sin fin', () => {
    expect(contrato).toMatch(/alVerRef\.current\?\.\(/);
    expect(trabajo).toMatch(/alVer=\{\(visto\)/);
    expect(trabajo).toMatch(/diferenciaYaPedida\.current === diferencia/);
  });

  it('«Confirmar trabajo hecho» y los demás botones que confirman un contrato piden de nuevo los contratos: la tarjeta de adentro no se queda con lo viejo', () => {
    for (const nombre of ['const handleConfirmWork', 'const handleConfirmarContratoDe', 'const handleConfirmarTodos']) {
      const desde = trabajo.indexOf(nombre);
      expect(desde).toBeGreaterThan(-1);
      const cuerpo = trabajo.slice(desde, desde + 2600);
      expect(cuerpo).toMatch(/setPollKey\(\(k\) => k \+ 1\)/);
    }
  });

  it('toda confirmación de contrato que se hace desde la pantalla del trabajo pasa por uno de esos tres botones (si se suma otro, se anota acá)', () => {
    const lugares = [...trabajo.matchAll(/\/api\/contracts\/\$\{[^}]+\}\/confirm/g)].length;
    expect(lugares).toBe(3);
  });
});
