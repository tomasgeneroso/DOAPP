jest.mock('../services/api', () => ({ __esModule: true, get: jest.fn(), post: jest.fn() }));
import { get, post } from '../services/api';
import { consultaDeTrabajosSugeridos, invitarAPostularse, meInvitaronAEsteTrabajo, pedirTrabajadoresSugeridos, pedirTrabajosSugeridos } from '../services/sugerencias';

const mockGet = get as jest.Mock;
const mockPost = post as jest.Mock;
const ID = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
});

describe('sugerencias en la app (servicio)', () => {
  it('«Trabajos para vos» pide la página y, si hay ubicación, desde dónde medir; sin ella no manda nada (el servidor usa la dirección del perfil)', () => {
    expect(consultaDeTrabajosSugeridos(1)).toBe('pagina=1');
    expect(consultaDeTrabajosSugeridos(3, null)).toBe('pagina=3');
    expect(consultaDeTrabajosSugeridos(2, { lat: -27.47, lng: -58.83 })).toBe('pagina=2&lat=-27.47&lng=-58.83');
    // Una página mal escrita vuelve a la primera; un punto roto no se manda.
    expect(consultaDeTrabajosSugeridos(0)).toBe('pagina=1');
    expect(consultaDeTrabajosSugeridos(NaN as any)).toBe('pagina=1');
    expect(consultaDeTrabajosSugeridos(1, { lat: NaN, lng: 1 })).toBe('pagina=1');
  });

  it('personas sugeridas: lee la página, y una falla vuelve como mensaje (el cliente de la API nunca lanza)', async () => {
    mockGet.mockResolvedValueOnce({ success: true, puedeInvitar: true, sugeridos: [{ id: 'a', name: 'Ana' }], hayMas: true, sinUbicacion: false });
    const r = await pedirTrabajadoresSugeridos(ID, 2);
    expect(mockGet).toHaveBeenCalledWith(`/jobs/${ID}/trabajadores-sugeridos?pagina=2`);
    expect(r).toEqual({ ok: true, items: [{ id: 'a', name: 'Ana' }], hayMas: true, extra: { puedeInvitar: true, sinUbicacion: false } });

    mockGet.mockResolvedValueOnce({ success: false, message: 'Solo quien publicó el trabajo ve las personas sugeridas.', status: 403 });
    expect(await pedirTrabajadoresSugeridos(ID, 1)).toEqual({ ok: false, mensaje: 'Solo quien publicó el trabajo ve las personas sugeridas.' });

    // Sin mensaje del servidor se dice algo igual (nunca una pantalla muda).
    mockGet.mockResolvedValueOnce({ success: false });
    const sinMensaje = await pedirTrabajadoresSugeridos(ID, 1);
    expect(sinMensaje.ok).toBe(false);
    expect((sinMensaje as any).mensaje).toMatch(/No pudimos cargar/);
  });

  it('un trabajo que ya no admite invitar llega como `puedeInvitar: false` (la pantalla no dibuja el carrusel)', async () => {
    mockGet.mockResolvedValueOnce({ success: true, puedeInvitar: false, codigo: 'SIN_LUGAR', motivo: 'Ya completaste…', sugeridos: [], hayMas: false });
    const r = await pedirTrabajadoresSugeridos(ID, 1);
    expect(r.ok && r.extra.puedeInvitar).toBe(false);
  });

  it('trabajos sugeridos: dice desde dónde se midió (elegida, perfil o ninguno) y un origen raro cuenta como ninguno', async () => {
    mockGet.mockResolvedValueOnce({ success: true, trabajos: [{ id: 'j1', title: 'Canilla', price: 1000, startDate: '2027-01-01T10:00:00Z' }], hayMas: false, origen: 'perfil' });
    const r = await pedirTrabajosSugeridos(1, null);
    expect(mockGet).toHaveBeenCalledWith('/jobs/sugeridos?pagina=1');
    expect(r.ok && r.extra).toBe('perfil');

    mockGet.mockResolvedValueOnce({ success: true, trabajos: [], hayMas: false, origen: 'otra-cosa' });
    const rara = await pedirTrabajosSugeridos(2, { lat: -27.47, lng: -58.83 });
    expect(mockGet).toHaveBeenLastCalledWith('/jobs/sugeridos?pagina=2&lat=-27.47&lng=-58.83');
    expect(rara.ok && rara.extra).toBe('ninguno');

    mockGet.mockResolvedValueOnce({ success: false, message: 'Error del servidor' });
    expect(await pedirTrabajosSugeridos(1)).toEqual({ ok: false, mensaje: 'Error del servidor' });
  });

  it('invitar: éxito y «ya estaba invitada» son invitada; cualquier otra falla trae su mensaje', async () => {
    mockPost.mockResolvedValueOnce({ success: true, invitacionId: 'x' });
    expect(await invitarAPostularse(ID, 'p1')).toEqual({ ok: true });
    expect(mockPost).toHaveBeenCalledWith(`/jobs/${ID}/invitaciones`, { trabajadorId: 'p1' });

    mockPost.mockResolvedValueOnce({ success: false, code: 'YA_INVITADO', message: 'Ya invitaste a esta persona a este trabajo.' });
    expect(await invitarAPostularse(ID, 'p1')).toEqual({ ok: true });

    mockPost.mockResolvedValueOnce({ success: false, code: 'TOPE_DEL_DIA', message: 'Llegaste al tope de invitaciones de hoy.' });
    expect(await invitarAPostularse(ID, 'p2')).toEqual({ ok: false, mensaje: 'Llegaste al tope de invitaciones de hoy.' });

    mockPost.mockResolvedValueOnce({ success: false });
    const sinMensaje = await invitarAPostularse(ID, 'p3');
    expect(sinMensaje.ok).toBe(false);
    expect((sinMensaje as any).mensaje).toMatch(/No pudimos mandar la invitación/);
  });

  it('«te invitaron»: solo es verdad si el servidor lo dice; si la consulta falla, no hay aviso', async () => {
    mockGet.mockResolvedValueOnce({ success: true, hasApplied: false, invitada: true });
    expect(await meInvitaronAEsteTrabajo(ID)).toBe(true);
    expect(mockGet).toHaveBeenCalledWith(`/proposals/check/${ID}`);
    mockGet.mockResolvedValueOnce({ success: true, hasApplied: false, invitada: false });
    expect(await meInvitaronAEsteTrabajo(ID)).toBe(false);
    mockGet.mockResolvedValueOnce({ success: true, hasApplied: false });
    expect(await meInvitaronAEsteTrabajo(ID)).toBe(false);
    mockGet.mockResolvedValueOnce({ success: false, message: 'Error del servidor' });
    expect(await meInvitaronAEsteTrabajo(ID)).toBe(false);
  });
});
