import { describe, it, expect } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import { JOB_CATEGORIES } from '../shared/constants/categories.js';
import { rubroDeLaIlustracion, primeraFotoDelTrabajo, ilustracionWebDelRubro } from '../shared/jobs/imagenDelTrabajo.js';
import { puedeCorrer, planParaPoner, planParaQuitar, esFotoDeEjemplo, direccionDeEjemplo, PIE_DE_EJEMPLO } from '../server/utils/fotosDeEjemplo.js';

const raiz = process.cwd();

describe('imagen de un trabajo sin fotos: la ilustración de su rubro', () => {
  it('reconoce el id nuevo, el nombre viejo, tildes y mayúsculas', () => {
    expect(rubroDeLaIlustracion('limpieza')).toBe('limpieza');
    expect(rubroDeLaIlustracion('Limpieza')).toBe('limpieza');
    expect(rubroDeLaIlustracion(' PLOMERÍA ')).toBe('plomeria');
    expect(rubroDeLaIlustracion('Armado de Muebles')).toBe('armado_muebles');
    expect(rubroDeLaIlustracion('Cuidado de Mascotas')).toBe('mascotas');
    expect(rubroDeLaIlustracion('Jardín')).toBe('jardineria');
  });

  it('lo que no se reconoce (o no hay) usa la de «otros»', () => {
    for (const v of [undefined, null, '', '   ', 'Astronomía', 42]) expect(rubroDeLaIlustracion(v)).toBe('otros');
  });

  it('la primera foto subida gana; vacíos y basura no cuentan', () => {
    expect(primeraFotoDelTrabajo({ images: ['', '  ', '/uploads/job-images/a.jpg', '/uploads/job-images/b.jpg'] })).toBe('/uploads/job-images/a.jpg');
    expect(primeraFotoDelTrabajo({ images: [] })).toBeNull();
    expect(primeraFotoDelTrabajo({ images: null })).toBeNull();
    expect(primeraFotoDelTrabajo({ images: [null, 3] as any })).toBeNull();
    expect(primeraFotoDelTrabajo(undefined)).toBeNull();
  });

  it('hay ilustración de cada rubro: SVG de la web, PNG de la app y la escena de ejemplo de staging', () => {
    const app = fs.readFileSync(path.join(raiz, 'mobile/components/ImagenDelTrabajo.tsx'), 'utf8');
    for (const { id } of JOB_CATEGORIES) {
      expect(ilustracionWebDelRubro(id)).toBe(`/ilustraciones/trabajos/${id}.svg`);
      expect(fs.existsSync(path.join(raiz, 'public/ilustraciones/trabajos', `${id}.svg`))).toBe(true);
      expect(fs.existsSync(path.join(raiz, 'mobile/assets/trabajos', `${id}.png`))).toBe(true);
      expect(fs.existsSync(path.join(raiz, 'server/assets/trabajosDeEjemplo', `${id}.jpg`))).toBe(true);
      expect(app).toContain(`${id}: require('../assets/trabajos/${id}.png')`);
    }
  });
});

describe('fotos de ejemplo en staging', () => {
  it('nunca contra la base de producción; sí en staging o en una base de desarrollo o de pruebas', () => {
    expect(puedeCorrer({ APP_ENV: 'staging', DB_NAME: 'doapp' }).ok).toBe(false);
    expect(puedeCorrer({ APP_ENV: 'staging' }).ok).toBe(false); // sin DB_NAME la app usa «doapp»
    expect(puedeCorrer({ DB_NAME: 'otra_base' }).ok).toBe(false);
    expect(puedeCorrer({ APP_ENV: 'staging', DB_NAME: 'doapp_staging' }).ok).toBe(true);
    expect(puedeCorrer({ DB_NAME: 'doapp_dev' }).ok).toBe(true);
    expect(puedeCorrer({ DB_NAME: 'doapp_test' }).ok).toBe(true);
  });

  it('solo a los trabajos sin fotos, con la imagen de su rubro y el pie que dice que es de ejemplo', () => {
    const plan = planParaPoner([
      { id: '1', category: 'Limpieza', images: [] },
      { id: '2', category: 'plomeria', images: ['/uploads/job-images/real.jpg'] },
      { id: '3', category: 'Astronomía', images: null },
    ]);
    expect(plan.map((c) => c.id)).toEqual(['1', '3']);
    expect(plan[0].images).toEqual([direccionDeEjemplo('limpieza')]);
    expect(plan[0].imageCaptions).toEqual({ [direccionDeEjemplo('limpieza')]: PIE_DE_EJEMPLO });
    expect(plan[1].rubro).toBe('otros');
  });

  it('se repite sin cambiar nada: un trabajo que ya tiene la de ejemplo no vuelve a entrar', () => {
    const [cambio] = planParaPoner([{ id: '1', category: 'pintura', images: [] }]);
    expect(planParaPoner([{ id: '1', category: 'pintura', images: cambio.images }])).toEqual([]);
  });

  it('quitar saca solo las de ejemplo y deja las fotos reales con sus pies', () => {
    const ejemplo = direccionDeEjemplo('pintura');
    const plan = planParaQuitar([
      { id: '1', category: 'pintura', images: [ejemplo, '/uploads/job-images/real.jpg'], imageCaptions: { [ejemplo]: PIE_DE_EJEMPLO, '/uploads/job-images/real.jpg': 'La pared' } },
      { id: '2', category: 'pintura', images: ['/uploads/job-images/real.jpg'] },
    ]);
    expect(plan).toEqual([{ id: '1', rubro: 'pintura', images: ['/uploads/job-images/real.jpg'], imageCaptions: { '/uploads/job-images/real.jpg': 'La pared' } }]);
    expect(esFotoDeEjemplo('/api/uploads/job-images/ejemplo-pintura.jpg')).toBe(true);
    expect(esFotoDeEjemplo('/uploads/job-images/ejemplo.jpg')).toBe(false);
  });
});
