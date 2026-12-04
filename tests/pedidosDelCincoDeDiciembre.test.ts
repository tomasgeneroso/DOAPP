import { describe, it, expect, jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { textoDelPrecio } from '../shared/pagos/precioDePublicacion.js';
import { contarMisTrabajos, grupoDeMiTrabajo } from '../shared/jobs/gruposDeMisTrabajos.js';
import { estadosDelFiltro, resumenDeTickets, ticketTerminado } from '../shared/tickets/estadosDelTicket.js';
import { reclamoResuelto } from '../shared/disputes/estadoDeCierre.js';
import { presentacionDelRemitente, ETIQUETA_DE_ADMIN, ETIQUETA_DE_SOPORTE } from '../shared/chat/remitente.js';
import { esPedidoDeComprobante, queOfrecerEnElPedido } from '../shared/chat/pedidoDeArchivo.js';
import { pagoAdmiteComprobante, NO_SE_PUBLICA_HASTA_QUE_LLEGUE_EL_PAGO } from '../shared/pagos/transferencia.js';
import { AVISO_DEL_COBRO_PARA_QUIEN_TRABAJA } from '../shared/pagos/cobroEnEspera.js';
import { POLITICAS } from '../shared/constants/policies.js';
import { politicaDeContenidoDelSitio } from '../shared/seguridad/csp.js';
import { cbuEnClaro } from '../server/utils/encryption.js';
import { encryptCBU } from '../server/utils/encryption.js';

/** Pedidos del dueño del 2026-12-05 (tercera tanda): tarjetas que contaban mal, avisos, chat del equipo, CBU, pago adelantado y CSP. */
const leer = (f: string) => readFileSync(f, 'utf8');

describe('el precio de una publicación se escribe una sola vez', () => {
  it('no repite el símbolo y distingue pesos de dólares', () => {
    expect(textoDelPrecio(10000)).toBe('$10.000');
    expect(textoDelPrecio('10000', 'ARS')).toBe('$10.000');
    expect(textoDelPrecio(10000, 'USD')).toBe('US$ 10.000');
    for (const vacio of [null, undefined, '', 0, -5, 'abc']) expect(textoDelPrecio(vacio as any)).toBeNull();
  });

  it('las pantallas no suman un ícono de dinero al lado del texto', () => {
    for (const f of ['client/components/user/PostCard.tsx', 'client/pages/PostDetail.tsx']) {
      expect(leer(f)).toContain('textoDelPrecio');
    }
  });
});

describe('«Mis trabajos»: las tarjetas suman el total', () => {
  const trabajos = [
    { status: 'draft', publicationPaid: false },
    { status: 'draft', publicationPaid: true },
    { status: 'pending_payment' },
    { status: 'pending_approval' },
    { status: 'open' },
    { status: 'in_progress' },
    { status: 'paused' },
    { status: 'completed' },
    { status: 'cancelled' },
    { status: 'disputed' },
    { status: 'algo-que-no-conocemos' },
  ];

  it('cada trabajo cae en UN solo grupo y la suma de los grupos es el total', () => {
    const { total, ...grupos } = contarMisTrabajos(trabajos);
    expect(total).toBe(trabajos.length);
    expect(Object.values(grupos).reduce((a, b) => a + b, 0)).toBe(total);
  });

  it('un borrador sin pagar cuenta como «pago pendiente» y uno pagado como «borrador»', () => {
    expect(grupoDeMiTrabajo({ status: 'draft', publicationPaid: false })).toBe('pending_payment');
    expect(grupoDeMiTrabajo({ status: 'draft', publicationPaid: true })).toBe('draft');
    expect(grupoDeMiTrabajo({ status: 'algo-que-no-conocemos' })).toBe('draft');
  });

  it('la pantalla cuenta con la misma función que filtra la lista', () => {
    const f = leer('client/pages/MyJobsScreen.tsx');
    expect(f).toContain('contarMisTrabajos');
    expect(f).toContain('grupoDeMiTrabajo');
  });
});

describe('tickets y reclamos: «resueltos» cuenta lo cerrado', () => {
  it('un ticket cerrado también es un ticket terminado', () => {
    expect(ticketTerminado('closed')).toBe(true);
    expect(ticketTerminado('resolved')).toBe(true);
    expect(ticketTerminado('open')).toBe(false);
    expect(estadosDelFiltro('terminados').sort()).toEqual(['closed', 'resolved']);
    expect(estadosDelFiltro('open')).toEqual(['open']);
    expect(resumenDeTickets({ open: 2, closed: 1, resolved: 1, assigned: 1, in_progress: 1, waiting_user: 3 })).toEqual({ abiertos: 2, enCurso: 2, esperando: 3, resueltos: 2, total: 9 });
  });

  it('un reclamo cancelado por acuerdo o retiro está resuelto; el cerrado sin decidir, no', () => {
    expect(reclamoResuelto('resolved_released')).toBe(true);
    expect(reclamoResuelto('cancelled', 'Acuerdo directo entre las partes: rehacer el trabajo')).toBe(true);
    expect(reclamoResuelto('cancelled', 'Reclamo retirado por quien lo abrió')).toBe(true);
    expect(reclamoResuelto('cancelled', 'Cerrado por el equipo sin medidas')).toBe(false);
    expect(reclamoResuelto('open')).toBe(false);
  });

  it('el servidor cuenta y filtra con la misma regla que las tarjetas', () => {
    expect(leer('server/routes/admin/tickets.ts')).toContain('estadosDelFiltro(String(status))');
    const disputas = leer('server/routes/admin/disputes.ts');
    expect(disputas).toContain('condicionDeReclamosResueltos()');
    expect(leer('server/services/disputeAnalytics.ts')).toContain('reclamoResuelto(');
  });
});

describe('el chat marca los mensajes del equipo', () => {
  it('una persona común no lleva etiqueta; soporte y administración sí, solo con el nombre de pila', () => {
    expect(presentacionDelRemitente({ name: 'Ana Pérez' })).toEqual({ esEquipo: false, nombre: 'Ana Pérez', etiqueta: null });
    expect(presentacionDelRemitente({ name: 'Tomas Generoso', adminRole: 'owner' })).toEqual({ esEquipo: true, nombre: 'Tomas', etiqueta: ETIQUETA_DE_ADMIN });
    expect(presentacionDelRemitente({ name: 'Lucía Gómez', adminRole: 'support' }).etiqueta).toBe(ETIQUETA_DE_SOPORTE);
    expect(presentacionDelRemitente(null)).toEqual({ esEquipo: false, nombre: '', etiqueta: null });
  });

  it('las tres pantallas de chat leen la misma función', () => {
    for (const f of ['client/pages/ChatScreen.tsx', 'client/pages/MessagesScreen.tsx', 'mobile/app/chat/[id].tsx']) {
      expect(leer(f)).toContain('presentacionDelRemitente');
    }
  });
});

describe('el pedido de un comprobante por el chat', () => {
  it('solo es un pedido si el servidor lo marcó y trae el pago', () => {
    expect(esPedidoDeComprobante({ action: 'pedido_de_comprobante', paymentId: 'abc' })).toBe(true);
    expect(esPedidoDeComprobante({ action: 'pedido_de_comprobante' })).toBe(false);
    expect(esPedidoDeComprobante({ action: 'quote', paymentId: 'abc' })).toBe(false);
    expect(esPedidoDeComprobante(null)).toBe(false);
  });

  it('ofrece subir solo si el pago lo admite AHORA y explica en los demás casos', () => {
    expect(queOfrecerEnElPedido({ status: 'pending_verification', proofSubmitted: true, puedeSubir: true }).modo).toBe('subir');
    expect(queOfrecerEnElPedido({ status: 'completed', proofSubmitted: true, puedeSubir: false }).modo).toBe('cerrado');
    expect(queOfrecerEnElPedido({ status: 'disputed', proofSubmitted: true, puedeSubir: false }).modo).toBe('enviado');
    expect(queOfrecerEnElPedido({ status: 'cancelled', proofSubmitted: false, puedeSubir: false }).modo).toBe('cerrado');
    expect(queOfrecerEnElPedido(null).modo).toBe('cerrado');
  });

  it('la regla de qué pagos admiten comprobante es una sola', () => {
    expect(pagoAdmiteComprobante('bank_transfer', 'pending')).toBe(true);
    expect(pagoAdmiteComprobante('binance', 'pending_verification')).toBe(true);
    expect(pagoAdmiteComprobante('bank_transfer', 'completed')).toBe(false);
    expect(pagoAdmiteComprobante('mercadopago', 'pending')).toBe(false);
    expect(leer('server/routes/payments.ts')).toContain('pagoAdmiteComprobante(payment.paymentMethod, payment.status)');
    expect(leer('server/services/pedidoDeComprobanteEnElChat.ts')).toContain('pagoAdmiteComprobante(');
  });

  it('el chat acepta el pedido solo del servidor: el cliente manda el pago y no el cuadro', () => {
    const chat = leer('server/routes/chat.ts');
    expect(chat).toContain('validarPedidoDeComprobante');
    // el metadata del cuadro sale del resultado del servicio, no del cuerpo del pedido
    expect(chat).toContain('...(metadataDelPedido ?? {})');
    const panel = leer('client/pages/admin/PendingPayments.tsx');
    expect(panel).toContain('pedidoDeComprobante: { paymentId: proofViewer.paymentId }');
  });

  it('las dos pantallas de chat de la web dibujan el cuadro para adjuntar', () => {
    for (const f of ['client/pages/ChatScreen.tsx', 'client/pages/MessagesScreen.tsx']) {
      const src = leer(f);
      expect(src).toContain('esPedidoDeComprobante');
      expect(src).toContain('<PedidoDeComprobante');
    }
    expect(leer('client/components/chat/PedidoDeComprobante.tsx')).toContain("cuerpo.append('reutilizarDatos', 'true')");
  });

  it('subir un comprobante con los datos de antes reutiliza lo ya cargado y frena los pagos ya procesados', () => {
    const ruta = leer('server/routes/payments.ts');
    expect(ruta).toContain("String(req.body.reutilizarDatos) === 'true'");
    expect(ruta).toContain("code: 'PAGO_YA_PROCESADO'");
  });
});

describe('pagos a trabajadores', () => {
  it('el CBU del panel sale en claro, cifrado nunca, y los ya pagados solo con los últimos 4', () => {
    const cbu = '0140999801234567890123';
    expect(cbuEnClaro(cbu)).toBe(cbu);
    expect(cbuEnClaro(encryptCBU(cbu))).toBe(cbu);
    const ruido = jest.spyOn(console, 'error').mockImplementation(() => {}); // el descifrado fallido deja su aviso en la consola: acá es lo esperado
    expect(cbuEnClaro('ENC:esto-no-se-puede-descifrar')).toBeNull();
    ruido.mockRestore();
    for (const vacio of [null, undefined, '', '   ', 12]) expect(cbuEnClaro(vacio)).toBeNull();
    const ruta = leer('server/routes/admin/pendingPayments.ts');
    expect(ruta).not.toMatch(/cbu: doer\??\.bankingInfo\??\.cbu \|\| /);
    expect(ruta.match(/cbuEnClaro\(/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it('un pago dentro del plazo de reclamo se puede adelantar desde la pantalla con un motivo escrito', () => {
    const f = leer('client/pages/admin/PendingPayments.tsx');
    expect(f).toContain("data.code === 'PAYOUT_EN_RETENCION'");
    expect(f).toContain('forzar: true, justificacion: adelanto.justificacion.trim()');
    expect(f).toContain('justificacionDelAdelanto.trim().length < 15');
    // el mensaje del servidor ya no manda a «mandar forzar» a quien usa el panel
    expect(leer('server/routes/admin/pendingPayments.ts')).toContain('«Adelantar igual»');
  });

  it('hay una consulta que explica por qué un contrato no está en la lista y la pantalla la ofrece', () => {
    expect(leer('server/routes/admin/pendingPayments.ts')).toContain('explicarPagoAlTrabajador(');
    expect(leer('client/pages/admin/PendingPayments.tsx')).toContain('<PorQueNoEstaEnPagos />');
  });

  it('antes de aceptar, quien va a trabajar lee que el pago no llega al instante y por qué, con los plazos de la política', () => {
    expect(AVISO_DEL_COBRO_PARA_QUIEN_TRABAJA).toContain(`${POLITICAS.DIAS_LIBERACION_PAGO} días`);
    expect(AVISO_DEL_COBRO_PARA_QUIEN_TRABAJA).toContain(`${POLITICAS.DIAS_PARA_DISPUTAR} días`);
    expect(AVISO_DEL_COBRO_PARA_QUIEN_TRABAJA).toMatch(/no llega en el momento/);
    for (const f of ['client/pages/JobApplicationSummary.tsx', 'client/pages/ContractDetail.tsx', 'mobile/app/job/apply/[id].tsx']) {
      expect(leer(f)).toContain('AVISO_DEL_COBRO_PARA_QUIEN_TRABAJA');
    }
  });
});

describe('transferencia: el aviso de que no se publica hasta que llegue el pago', () => {
  it('el texto existe y la pantalla de pago lo muestra en su lugar (no solo en un cartel que se esconde)', () => {
    expect(NO_SE_PUBLICA_HASTA_QUE_LLEGUE_EL_PAGO).toMatch(/NO se publica hasta que el pago llegue a DOAPP/);
    expect(leer('client/pages/JobPayment.tsx')).toContain('NO_SE_PUBLICA_HASTA_QUE_LLEGUE_EL_PAGO');
  });
});

describe('la política de contenido deja hablar con Photon', () => {
  it('el buscador de lugares está permitido en connect-src (si Firefox lo bloquea, falta copiar nginx/seguridad.conf al servidor)', () => {
    expect(politicaDeContenidoDelSitio([])).toMatch(/connect-src[^;]*https:\/\/photon\.komoot\.io/);
    expect(leer('nginx/seguridad.conf')).toContain('https://photon.komoot.io');
  });
});
