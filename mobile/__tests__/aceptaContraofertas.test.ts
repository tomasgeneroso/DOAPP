import * as fs from 'fs';
import * as path from 'path';

/**
 * Spec 008, T4: la opción «Acepta contraofertas» está al crear y al editar en el celular,
 * con el mismo rótulo que la web, y se envía al servidor.
 */
const leer = (rel: string) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

describe('008 T4 · «Acepta contraofertas» en el celular', () => {
  it.each([
    ['app/create-job.tsx'],
    ['app/job/edit/[id].tsx'],
  ])('%s muestra la casilla con el rótulo común y la envía', (archivo) => {
    const fuente = leer(archivo);
    expect(fuente).toContain('ROTULO_ACEPTA_CONTRAOFERTAS');
    expect(fuente).toContain('AYUDA_ACEPTA_CONTRAOFERTAS');
    expect(fuente).toContain('testID="acepta-contraofertas"');
    expect(fuente).toMatch(/accessibilityRole="checkbox"/);
    expect(fuente).toMatch(/allowCounterOffers:/);
  });

  it('al crear, por defecto acepta contraofertas (C2)', () => {
    expect(leer('app/create-job.tsx')).toMatch(/\[aceptaContraofertas, setAceptaContraofertas\] = useState(<boolean>)?\(true\)/);
  });
});
