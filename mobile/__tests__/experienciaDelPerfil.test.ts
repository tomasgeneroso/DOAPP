import { readFileSync } from 'fs';
import { join } from 'path';
import { Linking } from 'react-native';

jest.mock('../services/api', () => ({
  __esModule: true,
  API_URL: 'https://doapp.test/api',
  getToken: jest.fn(async () => null),
  get: jest.fn(),
  put: jest.fn(),
  del: jest.fn(),
}));
import { get, put, del } from '../services/api';
import {
  NOTA_PARA_SUBIR_EL_PDF,
  descargarCurriculum,
  erroresAntesDeGuardar,
  guardarMiExperiencia,
  interpretarExperienciaPropia,
  mesEscrito,
  pedirEnlaceDelCurriculum,
  puestoNuevo,
  puestosParaGuardar,
  quitarMiCurriculum,
  traerMiExperiencia,
} from '../services/experienciaDelPerfil';

const mockGet = get as jest.Mock;
const mockPut = put as jest.Mock;
const mockDel = del as jest.Mock;
const fuente = (...partes: string[]) => readFileSync(join(__dirname, '..', ...partes), 'utf8');

const PUESTO = { id: 'p1', puesto: 'Desarrolladora backend', lugar: 'Acme', desde: '2021-03', hasta: null, actual: true, descripcion: 'Node y Postgres' };

describe('experiencia y currículum del perfil (app)', () => {
  beforeEach(() => {
    mockGet.mockReset();
    mockPut.mockReset();
    mockDel.mockReset();
  });

  describe('lo que contesta el servidor', () => {
    it('lee si se muestra, los puestos y el currículum', () => {
      const r = interpretarExperienciaPropia({ success: true, data: { mostrar: true, experiencia: [PUESTO], curriculum: { subidoEl: '2026-12-08T10:00:00.000Z' } } });
      expect(r).toEqual({ mostrar: true, experiencia: [expect.objectContaining({ puesto: 'Desarrolladora backend', actual: true })], curriculum: { subidoEl: '2026-12-08T10:00:00.000Z' } });
    });

    it('una respuesta que no es buena es null (se dice «no pudimos cargar», nunca una lista vacía inventada)', () => {
      expect(interpretarExperienciaPropia(null)).toBeNull();
      expect(interpretarExperienciaPropia({ success: false, message: 'Error' })).toBeNull();
      expect(interpretarExperienciaPropia({ success: true, data: { mostrar: true } })).toBeNull();
    });

    it('sin currículum es null y lo que no tiene forma de puesto no se dibuja', () => {
      const r = interpretarExperienciaPropia({ success: true, data: { mostrar: false, experiencia: [PUESTO, { puesto: '' }, 'texto'], curriculum: null } });
      expect(r?.curriculum).toBeNull();
      expect(r?.mostrar).toBe(false);
      expect(r?.experiencia).toHaveLength(1);
    });

    it('trae lo propio de /users/me/experiencia', async () => {
      mockGet.mockResolvedValue({ success: true, data: { mostrar: false, experiencia: [], curriculum: null } });
      expect(await traerMiExperiencia()).toEqual({ mostrar: false, experiencia: [], curriculum: null });
      expect(mockGet).toHaveBeenCalledWith('/users/me/experiencia');
      mockGet.mockResolvedValue({ success: false, message: 'Error de conexión' });
      expect(await traerMiExperiencia()).toBeNull();
    });
  });

  describe('guardar y quitar', () => {
    it('guarda el interruptor o la lista por PUT y devuelve lo guardado', async () => {
      mockPut.mockResolvedValue({ success: true, data: { mostrar: true, experiencia: [PUESTO], curriculum: null } });
      const r = await guardarMiExperiencia({ mostrar: true });
      expect(r).toEqual({ ok: true, datos: expect.objectContaining({ mostrar: true }) });
      expect(mockPut).toHaveBeenCalledWith('/users/me/experiencia', { mostrar: true });
    });

    it('si el servidor no la guarda, devuelve su motivo (qué corregir) y, sin motivo, uno propio', async () => {
      mockPut.mockResolvedValue({ success: false, code: 'EXPERIENCIA_INVALIDA', message: 'Puesto 1: falta qué hacías.' });
      expect(await guardarMiExperiencia({ experiencia: [] })).toEqual({ ok: false, mensaje: 'Puesto 1: falta qué hacías.' });
      mockPut.mockResolvedValue({ success: false });
      const sin = await guardarMiExperiencia({ mostrar: false });
      expect(sin.ok).toBe(false);
      expect((sin as { mensaje: string }).mensaje).toMatch(/No pudimos guardar/);
    });

    it('quitar el currículum es un DELETE y dice si no se pudo', async () => {
      mockDel.mockResolvedValue({ success: true });
      expect(await quitarMiCurriculum()).toEqual({ ok: true });
      expect(mockDel).toHaveBeenCalledWith('/users/me/curriculum');
      mockDel.mockResolvedValue({ success: false, message: 'No pudimos quitar el currículum.' });
      expect(await quitarMiCurriculum()).toEqual({ ok: false, mensaje: 'No pudimos quitar el currículum.' });
    });
  });

  describe('descargar el currículum de una persona', () => {
    it('pide el enlace firmado y lo arma con la dirección completa del sitio', async () => {
      mockGet.mockResolvedValue({ success: true, url: '/api/archivo?ruta=cv%2Fcv-a.pdf&firma=abc&vence=123', venceEnSegundos: 600 });
      const r = await pedirEnlaceDelCurriculum('u-1');
      expect(r).toEqual({ ok: true, url: 'https://doapp.test/api/archivo?ruta=cv%2Fcv-a.pdf&firma=abc&vence=123' });
      expect(mockGet).toHaveBeenCalledWith('/users/u-1/curriculum/enlace');
    });

    it('distingue «no tiene currículum» de «no se pudo»', async () => {
      mockGet.mockResolvedValue({ success: false, status: 404, code: 'SIN_CURRICULUM', message: 'x' });
      expect(await pedirEnlaceDelCurriculum('u-1')).toMatchObject({ ok: false, sinCurriculum: true, mensaje: 'Esta persona no tiene un currículum para descargar.' });
      mockGet.mockResolvedValue({ success: false, error: 'NETWORK_ERROR', message: 'Error de conexión' });
      expect(await pedirEnlaceDelCurriculum('u-1')).toMatchObject({ ok: false, sinCurriculum: false, mensaje: expect.stringMatching(/No pudimos preparar la descarga/) });
    });

    it('lo abre con el navegador del teléfono y devuelve null; si falla, devuelve el motivo para mostrar', async () => {
      const abrir = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
      mockGet.mockResolvedValue({ success: true, url: '/api/archivo?ruta=cv%2Fcv-a.pdf&firma=abc&vence=123' });
      expect(await descargarCurriculum('u-1')).toBeNull();
      expect(abrir).toHaveBeenCalledWith('https://doapp.test/api/archivo?ruta=cv%2Fcv-a.pdf&firma=abc&vence=123');

      abrir.mockRejectedValue(new Error('sin navegador'));
      expect(await descargarCurriculum('u-1')).toMatch(/No pudimos abrir/);

      mockGet.mockResolvedValue({ success: false, status: 404, code: 'SIN_CURRICULUM' });
      abrir.mockClear();
      expect(await descargarCurriculum('u-1')).toBe('Esta persona no tiene un currículum para descargar.');
      expect(abrir).not.toHaveBeenCalled();
      abrir.mockRestore();
    });
  });

  describe('el editor', () => {
    it('entiende el mes escrito de varias maneras y no inventa lo que no entiende', () => {
      expect(mesEscrito('2021-3')).toBe('2021-03');
      expect(mesEscrito('2021/03')).toBe('2021-03');
      expect(mesEscrito('03/2021')).toBe('2021-03');
      expect(mesEscrito('3-2021')).toBe('2021-03');
      expect(mesEscrito(' 3 2021 ')).toBe('2021-03');
      expect(mesEscrito('13/2021')).toBe('13/2021');
      expect(mesEscrito('marzo')).toBe('marzo');
      expect(mesEscrito('')).toBe('');
    });

    it('manda sin los renglones que quedaron vacíos y con los meses en AAAA-MM (y sin «hasta» si trabaja ahí)', () => {
      const lista = puestosParaGuardar([
        puestoNuevo(0),
        { ...PUESTO, desde: '03/2021', hasta: '08/2023', actual: false },
        { ...PUESTO, id: 'p2', desde: '1/2024', hasta: '08/2023', actual: true },
      ]);
      expect(lista).toHaveLength(2);
      expect(lista[0]).toMatchObject({ desde: '2021-03', hasta: '2023-08', actual: false });
      expect(lista[1]).toMatchObject({ desde: '2024-01', hasta: null, actual: true });
    });

    it('usa la misma regla que el servidor para avisar qué corregir antes de mandar', () => {
      const hoy = '2026-12';
      expect(erroresAntesDeGuardar([{ ...PUESTO, desde: '03/2021' }], hoy)).toEqual([]);
      expect(erroresAntesDeGuardar([{ ...PUESTO, puesto: '' }], hoy)[0]).toMatch(/falta qué hacías/);
      expect(erroresAntesDeGuardar([{ ...PUESTO, actual: false, hasta: '' }], hoy)[0]).toMatch(/falta hasta cuándo/);
      expect(erroresAntesDeGuardar([{ ...PUESTO, actual: false, desde: '08/2023', hasta: '03/2021' }], hoy)[0]).toMatch(/anterior a la de inicio/);
      expect(erroresAntesDeGuardar([{ ...PUESTO, desde: '01/2031' }], hoy)[0]).toMatch(/fecha de inicio/);
      expect(erroresAntesDeGuardar([puestoNuevo(0)], hoy)).toEqual([]);
    });
  });

  describe('cableado', () => {
    it('el menú del perfil lleva a la pantalla y el perfil de otra persona la muestra', () => {
      expect(fuente('app', '(tabs)', 'profile.tsx')).toContain('label="Experiencia y currículum"');
      expect(fuente('app', '(tabs)', 'profile.tsx')).toContain("router.push('/experiencia' as any)");
      const perfil = fuente('app', 'user', '[id].tsx');
      expect(perfil).toContain('<ExperienciaEnElPerfil');
      expect(perfil).toMatch(/experiencia\?: PuestoDeExperiencia\[\]/);
      expect(perfil).toMatch(/tieneCurriculum\?: boolean/);
    });

    it('la pantalla dice que el PDF se sube desde la web: la app no trae selector de archivos ni dependencias nuevas', () => {
      expect(NOTA_PARA_SUBIR_EL_PDF).toMatch(/doapparg\.com/);
      expect(fuente('app', 'experiencia.tsx')).toContain('NOTA_PARA_SUBIR_EL_PDF');
      const paquete = JSON.parse(fuente('package.json'));
      expect(Object.keys({ ...paquete.dependencies })).not.toContain('expo-document-picker');
      expect(fuente('services', 'experienciaDelPerfil.ts')).not.toMatch(/\bupload\b/);
    });

    it('el servidor manda la experiencia por la ruta que lee la app (/users/:id/profile)', () => {
      const rutas = readFileSync(join(__dirname, '..', '..', 'server', 'routes', 'users.ts'), 'utf8');
      const perfil = rutas.slice(rutas.indexOf('router.get("/:id/profile"'));
      expect(perfil.slice(0, perfil.indexOf('router.get("/:id/license-document'))).toContain('experienciaParaElPerfilPublico');
    });
  });
});
