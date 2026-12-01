import { describe, it, expect } from '@jest/globals';

/**
 * Los scripts del servidor que piden una publicación aceptan el id como lo muestra el panel (el corto). Con el corto la base contestaba
 * «invalid input syntax for type uuid» (reporte del dueño, 2026-12-01).
 */
import { idCompletoDePublicacion } from '../../server/services/vinculosDeId.js';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';

describe('id de una publicación para los scripts', () => {
  it('acepta los primeros 8 caracteres, con «#» o en mayúsculas, y el id completo', async () => {
    const cliente: any = await crearUsuario({ role: 'client' });
    const trabajo: any = await crearTrabajo(cliente.id);
    const corto = String(trabajo.id).slice(0, 8);
    for (const pedido of [corto, `#${corto.toUpperCase()}`, trabajo.id]) {
      expect(await idCompletoDePublicacion(pedido)).toBe(trabajo.id);
    }
  });

  it('una publicación eliminada (papelera) también se encuentra', async () => {
    const cliente: any = await crearUsuario({ role: 'client' });
    const trabajo: any = await crearTrabajo(cliente.id);
    await trabajo.destroy();
    expect(await idCompletoDePublicacion(String(trabajo.id).slice(0, 8))).toBe(trabajo.id);
  });

  it('lo que no existe o no es un id se contesta con palabras', async () => {
    await expect(idCompletoDePublicacion('00000000')).rejects.toThrow(/No hay ninguna publicación/);
    await expect(idCompletoDePublicacion('mudanza')).rejects.toThrow(/no es el id de una publicación/);
    await expect(idCompletoDePublicacion('ab12')).rejects.toThrow(/no es el id/);
  });
});
