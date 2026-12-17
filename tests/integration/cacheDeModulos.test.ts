import { describe, it, expect, afterEach, jest } from '@jest/globals';

/**
 * La caché de módulos (`server/services/moduleFlags.ts`) y un cambio que llega mientras se está leyendo.
 *
 * Lo que pasaba: una lectura arrancaba con el freno de publicaciones apagado, el panel lo encendía (y borraba la caché), y la lectura
 * vieja terminaba DESPUÉS y guardaba «apagado» por medio minuto. El panel decía «encendido» y el servidor seguía publicando sin
 * aprobación. Se vio en la corrida completa del navegador (A14), donde hay muchas lecturas del freno.
 */
import { ModuleConfig } from '../../server/models/sql/ModuleConfig.model.js';
import { moduloActivo, olvidarModulos } from '../../server/services/moduleFlags.js';

const MODULO = 'feature:prueba_de_cache';

describe('caché de módulos', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    olvidarModulos();
  });

  it('una lectura que estaba en camino cuando se cambió el módulo no deja guardado el valor viejo', async () => {
    let responder!: (fila: any) => void;
    const lectura = jest.spyOn(ModuleConfig, 'findByPk')
      .mockImplementationOnce(() => new Promise((r) => { responder = r; }) as any) // la vieja: tarda
      .mockImplementation(async () => ({ isActive: true }) as any); // después del cambio: encendido

    const enCamino = moduloActivo(MODULO);
    olvidarModulos(MODULO); // el panel lo enciende mientras la lectura vieja sigue en camino
    responder({ isActive: false }); // la lectura vieja trae «apagado»

    expect(await enCamino).toBe(false); // a quien preguntó antes del cambio se le contesta lo que había
    expect(await moduloActivo(MODULO)).toBe(true); // pero no quedó guardado: la próxima pregunta lee de nuevo
    expect(lectura).toHaveBeenCalledTimes(2);
  });

  it('sin cambios en el medio, lo leído se guarda y no se vuelve a ir a la base', async () => {
    const lectura = jest.spyOn(ModuleConfig, 'findByPk').mockImplementation(async () => ({ isActive: true }) as any);

    expect(await moduloActivo(MODULO)).toBe(true);
    expect(await moduloActivo(MODULO)).toBe(true);
    expect(lectura).toHaveBeenCalledTimes(1);
  });
});
