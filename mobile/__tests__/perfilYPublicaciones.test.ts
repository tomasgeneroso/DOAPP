import { readFileSync } from 'fs';
import { join } from 'path';

jest.mock('../services/api', () => ({
  __esModule: true,
  get: jest.fn(),
  getImageUrl: (p?: string | null) => (p ? (/^https?:/.test(p) ? p : `https://doapp.test${p.startsWith('/') ? '' : '/'}${p}`) : undefined),
}));
import { get } from '../services/api';
import { rendimientoDe } from '../../shared/promocion/rendimiento';
import {
  cuentaDePublicaciones,
  cuentaDeTrabajos,
  interpretarEtiquetado,
  textoSinEtiquetas,
  tituloDelEtiquetado,
  traerEtiquetado,
  trabajosDeLasPublicaciones,
} from '../services/etiquetado';
import { estadoDelTrabajo, leerTrabajoRealizado, rotuloDelRol } from '../services/trabajoDeLaPublicacion';
import { datosDelResumen, detalleDelDia, estadoDelDia, interpretarMisPromociones, NOTA_DE_MEDICION, traerMisPromociones } from '../services/promocionDePerfil';

const mockGet = get as jest.Mock;
const fuente = (...partes: string[]) => readFileSync(join(__dirname, '..', ...partes), 'utf8');

describe('Etiquetado en el perfil (app)', () => {
  beforeEach(() => mockGet.mockReset());

  it('lee la lista del servidor y arma la dirección completa de la foto', () => {
    const lista = interpretarEtiquetado({
      success: true,
      posts: [
        { id: 'p1', title: 'Arreglo', description: 'Quedó bien', image: '/uploads/a.jpg', createdAt: '2026-12-01T10:00:00.000Z', author: { id: 'u1', name: 'Ana' }, trabajo: { id: 'j1', title: 'Pintura', status: 'completed' } },
        { id: 'p2', title: 'Otro', description: '', image: null, createdAt: '2026-12-02T10:00:00.000Z', author: null, trabajo: null },
      ],
    });
    expect(lista).toHaveLength(2);
    expect(lista![0]).toMatchObject({ id: 'p1', image: 'https://doapp.test/uploads/a.jpg', autor: { id: 'u1', name: 'Ana' }, trabajo: { id: 'j1', status: 'completed' } });
    expect(lista![1].image).toBeUndefined();
    expect(lista![1].autor).toBeUndefined();
    expect(lista![1].trabajo).toBeUndefined();
  });

  it('una respuesta que no es una lista es una FALLA (null), no «todavía no hay nada»', () => {
    expect(interpretarEtiquetado({ success: false, message: 'Error de conexión' })).toBeNull();
    expect(interpretarEtiquetado({ success: true })).toBeNull();
    expect(interpretarEtiquetado(undefined)).toBeNull();
    // Una lista vacía SÍ es «todavía no hay nada» (también lo que devuelve el servidor a quien apagó «que me etiqueten»).
    expect(interpretarEtiquetado({ success: true, posts: [] })).toEqual([]);
  });

  it('descarta renglones sin id y no se rompe con datos raros', () => {
    expect(interpretarEtiquetado({ success: true, posts: [null, {}, { id: 7, title: 5 }] })).toHaveLength(1);
  });

  it('pide la lista pública (sin sesión) y escapa el id', async () => {
    mockGet.mockResolvedValue({ success: true, posts: [] });
    expect(await traerEtiquetado('a/b c')).toEqual([]);
    expect(mockGet).toHaveBeenCalledWith('/posts/etiquetado/a%2Fb%20c', false);
  });

  it('los trabajos salen sin repetir y con la primera publicación que los nombra', () => {
    const lista = interpretarEtiquetado({
      success: true,
      posts: [
        { id: 'p1', title: 'Primera', trabajo: { id: 'j1', title: 'Pintura', status: 'completed' } },
        { id: 'p2', title: 'Segunda', trabajo: { id: 'j1', title: 'Pintura', status: 'completed' } },
        { id: 'p3', title: 'Tercera', trabajo: { id: 'j2', title: 'Plomería', status: 'open' } },
        { id: 'p4', title: 'Sin trabajo' },
      ],
    })!;
    expect(trabajosDeLasPublicaciones(lista)).toEqual([
      { id: 'j1', title: 'Pintura', status: 'completed', enLaPublicacion: 'Primera' },
      { id: 'j2', title: 'Plomería', status: 'open', enLaPublicacion: 'Tercera' },
    ]);
  });

  it('los textos hablan en segunda persona solo de uno mismo y no usan pronombres para los demás', () => {
    expect(tituloDelEtiquetado(true, 'Ana')).toBe('Publicaciones en las que te etiquetaron');
    expect(tituloDelEtiquetado(false, 'Ana')).toBe('Publicaciones donde aparece Ana');
    expect(tituloDelEtiquetado(false)).toBe('Publicaciones donde aparece esta persona');
    expect(textoSinEtiquetas(true)).toContain('Todavía no te etiquetaron');
    expect(textoSinEtiquetas(false, 'Ana')).toBe('Todavía no hay publicaciones donde aparezca Ana.');
    expect(cuentaDePublicaciones(1)).toBe('1 publicación');
    expect(cuentaDePublicaciones(3)).toBe('3 publicaciones');
    expect(cuentaDeTrabajos(1)).toBe('1 trabajo');
    expect(cuentaDeTrabajos(2)).toBe('2 trabajos');
  });
});

describe('trabajo de una publicación compartida (app)', () => {
  it('una publicación que no es de un trabajo no muestra nada', () => {
    expect(leerTrabajoRealizado({})).toBeNull();
    expect(leerTrabajoRealizado({ trabajoRealizado: null })).toBeNull();
    expect(leerTrabajoRealizado({ trabajoRealizado: 'x' })).toBeNull();
    expect(leerTrabajoRealizado({ trabajoRealizado: { title: 'sin id' } })).toBeNull();
    expect(leerTrabajoRealizado(null)).toBeNull();
  });

  it('lee el trabajo, el rol de quien publicó y las fotos del pedido con su pie', () => {
    const t = leerTrabajoRealizado({
      trabajoRealizado: {
        id: 'j1',
        title: 'Arreglar la canilla',
        status: 'completed',
        rolDelAutor: 'trabajador',
        fotosDelPedido: [{ url: '/uploads/a.jpg', caption: '  La pérdida  ' }, { url: '/uploads/b.jpg' }, { caption: 'sin dirección' }, null],
      },
    });
    expect(t).toMatchObject({ id: 'j1', title: 'Arreglar la canilla', status: 'completed', rolDelAutor: 'trabajador' });
    expect(t!.fotosDelPedido).toEqual([{ url: 'https://doapp.test/uploads/a.jpg', caption: 'La pérdida' }, { url: 'https://doapp.test/uploads/b.jpg' }]);
    expect(rotuloDelRol('trabajador')).toBe('Trabajo realizado');
    expect(rotuloDelRol('cliente')).toBe('Trabajo contratado');
    expect(estadoDelTrabajo('completed')).toBe('Terminado');
    expect(estadoDelTrabajo('algo_nuevo')).toBe('algo_nuevo');
  });

  it('sin rol claro se lo trata como «contratado» y sin fotos queda la lista vacía', () => {
    const t = leerTrabajoRealizado({ trabajoRealizado: { id: 'j2', title: 'X', status: 'open', rolDelAutor: 'otro' } });
    expect(t!.rolDelAutor).toBe('cliente');
    expect(t!.fotosDelPedido).toEqual([]);
  });
});

describe('«Cómo te va» de la promoción (app)', () => {
  beforeEach(() => mockGet.mockReset());

  const dia = (extra: Record<string, unknown> = {}) => ({
    id: 'd1',
    startDate: '2026-12-01',
    endDate: '2026-12-02',
    status: 'active',
    paymentStatus: 'paid',
    totalPrice: 1000,
    impressions: 200,
    clicks: 20,
    ctr: 10,
    visits: 10,
    bounces: 3,
    visitSeconds: 300,
    contacts: 2,
    ...extra,
  });

  it('lee los días y el resumen que calculó el servidor; sin resumen queda null', () => {
    const total = rendimientoDe({ impressions: 200, clicks: 20, visits: 10, bounces: 3, visitSeconds: 300, contacts: 2, totalPrice: 1000 });
    const r = interpretarMisPromociones({ success: true, data: [dia(), null, {}], resumen: { total, referencia: null, lectura: [{ tono: 'bien', texto: 'Va bien' }], diasContados: 1 } });
    expect(r!.dias).toHaveLength(1);
    expect(r!.resumen).toMatchObject({ diasContados: 1, referencia: null, lectura: [{ tono: 'bien', texto: 'Va bien' }] });
    expect(interpretarMisPromociones({ success: true, data: [] })!.resumen).toBeNull();
  });

  it('una respuesta mala es una falla (null), no «todavía no promocionaste»', () => {
    expect(interpretarMisPromociones({ success: false, status: 401 })).toBeNull();
    expect(interpretarMisPromociones({ success: true })).toBeNull();
  });

  it('pide los días propios con la sesión', async () => {
    mockGet.mockResolvedValue({ success: true, data: [] });
    await traerMisPromociones();
    expect(mockGet).toHaveBeenCalledWith('/profile-promotion/mine');
  });

  it('los ocho números llevan las mismas palabras que la web y salen de la misma cuenta', () => {
    const total = rendimientoDe({ impressions: 200, clicks: 20, visits: 10, bounces: 3, visitSeconds: 300, contacts: 2, totalPrice: 1000 });
    const ref = rendimientoDe({ impressions: 1000, clicks: 50 });
    const datos = datosDelResumen({ total, referencia: ref, lectura: [], diasContados: 2 });
    expect(datos.map((d) => d.clave)).toEqual(['vistas', 'clics', 'visitas', 'tiempo', 'rebote', 'contactos', 'costoPorClic', 'costoPorMensaje']);
    const por = Object.fromEntries(datos.map((d) => [d.clave, d]));
    expect(por.vistas.valor).toBe('200');
    expect(por.clics.valor).toBe('20');
    expect(por.clics.detalle).toContain('10%');
    expect(por.clics.detalle).toContain('promedio 5%');
    expect(por.visitas.valor).toBe('10');
    expect(por.tiempo.valor).toBe('30 s');
    expect(por.rebote.valor).toBe('30%');
    expect(por.contactos.valor).toBe('2');
    expect(por.costoPorClic.valor).toBe('ARS $50');
    expect(por.costoPorMensaje.valor).toBe('ARS $500');
  });

  it('un número que no se pudo calcular dice QUÉ FALTA y nunca un cero inventado', () => {
    const datos = datosDelResumen({ total: rendimientoDe({}), referencia: null, lectura: [], diasContados: 1 });
    const por = Object.fromEntries(datos.map((d) => [d.clave, d]));
    for (const clave of ['tiempo', 'rebote', 'costoPorClic', 'costoPorMensaje']) {
      expect(por[clave].valor).toBe('—');
      expect((por[clave].detalle || '').length).toBeGreaterThan(10);
    }
    expect(por.tiempo.detalle).toBe('Todavía nadie tocó la tarjeta.');
    expect(por.costoPorMensaje.detalle).toBe('Todavía nadie escribió desde la tarjeta.');
  });

  it('el renglón de un día: lo que pasó después del clic solo si se midió alguna visita, y «falta pagar» si no está pago', () => {
    const d = interpretarMisPromociones({ success: true, data: [dia()] })!.dias[0];
    expect(detalleDelDia(d)).toBe('10 visitas · 30% se fue enseguida · 30 s · 2 mensajes');
    expect(detalleDelDia({ ...d, visits: 0 })).toBeNull();
    expect(detalleDelDia({ ...d, visits: 1, contacts: 1, bounces: 0, visitSeconds: 40 })).toBe('1 visita · 0% se fue enseguida · 40 s · 1 mensaje');
    expect(estadoDelDia(d)).toBe('active');
    expect(estadoDelDia({ ...d, paymentStatus: 'pending' })).toBe('falta pagar');
  });

  it('la nota de medición dice que no se sabe quién es cada persona y que la propia tarjeta no suma', () => {
    expect(NOTA_DE_MEDICION).toContain('sin saber quién es cada persona');
    expect(NOTA_DE_MEDICION).toContain('Mirar o tocar tu propia tarjeta no suma');
  });
});

describe('las pantallas de la app usan lo nuevo (guardas de fuente)', () => {
  it('el perfil público muestra el Etiquetado y el horario con la regla compartida, y ya no arma el horario a mano', () => {
    const perfil = fuente('app', 'user', '[id].tsx');
    expect(perfil).toContain('<EtiquetadoEnElPerfil');
    expect(perfil).toContain('<HorarioDisponible');
    expect(perfil).not.toContain('availabilitySlotChip');
    expect(fuente('components', 'HorarioDisponible.tsx')).toContain('horarioPorDia');
  });

  it('la publicación muestra el trabajo compartido y las fotos del pedido aparte de las del trabajo terminado', () => {
    const publicacion = fuente('app', 'blog', '[id].tsx');
    expect(publicacion).toContain('leerTrabajoRealizado');
    expect(publicacion).toContain('<TrabajoDeLaPublicacion');
    expect(publicacion).toContain('Fotos del trabajo terminado');
    expect(fuente('components', 'TrabajoDeLaPublicacion.tsx')).toContain('Fotos del pedido');
  });

  it('«Promoción de mi perfil» tiene su pantalla y su entrada en el menú del perfil', () => {
    expect(fuente('app', '(tabs)', 'profile.tsx')).toContain("'/promocion'");
    const pantalla = fuente('app', 'promocion.tsx');
    expect(pantalla).toContain('traerMisPromociones');
    expect(pantalla).toContain('<ComoTeVa');
    expect(pantalla).toContain('NOTA_PARA_CONTRATAR');
  });

  it('el Etiquetado distingue «no se pudo cargar» de «todavía no hay nada» y deja reintentar', () => {
    const c = fuente('components', 'EtiquetadoEnElPerfil.tsx');
    expect(c).toContain('No pudimos cargar las etiquetas');
    expect(c).toContain('Reintentar');
    expect(c).toContain('etiquetado-vacio');
  });
});
