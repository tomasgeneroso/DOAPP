import { describe, it, expect } from '@jest/globals';
import {
  generarClaveFuerte, motivoDeClaveDebil, LARGO_DE_UNA_CLAVE_GENERADA, claveDePanelVencida, diasQueLeQuedanALaClave, venceLaClaveDePanel,
} from '../shared/seguridad/clave.js';
import { ESPERAS_ENTRE_REINTENTOS_DE_SMTP_MS, TIEMPO_MAXIMO_PARA_REINTENTAR_SMTP_MS, esFallaPasajeraDeSmtp, motivoDeSmtp, textoDelCorreo } from '../server/services/email.js';

/** «La contraseña segura debe ser extremadamente segura» (pedido del dueño, 2026-11-26). */
describe('clave generada por el sistema', () => {
  it('32 caracteres con los cuatro grupos, sin los que se confunden, y distinta cada vez', () => {
    const muchas = Array.from({ length: 300 }, () => generarClaveFuerte());
    for (const c of muchas) {
      expect(c).toHaveLength(LARGO_DE_UNA_CLAVE_GENERADA);
      for (const grupo of [/[A-Z]/, /[a-z]/, /[2-9]/, /[!#$%*+\-=?@_]/]) expect(c).toMatch(grupo);
      expect(c).not.toMatch(/[0O1lI\s]/);
      expect(motivoDeClaveDebil(c)).toBeNull(); // sirve también donde se pide una contraseña común
    }
    expect(new Set(muchas).size).toBe(300);
    // Usa todo el abecedario: no hay caracteres que nunca salen.
    expect(new Set(muchas.join('')).size).toBeGreaterThanOrEqual(65);
  });
});

describe('la clave de panel vence cada mes (pedido del dueño, 2026-12-05)', () => {
  const creada = new Date('2026-11-26T12:00:00-03:00');
  it('vence 30 días después de generada; hasta el último minuto le queda 1 día', () => {
    expect(venceLaClaveDePanel(creada)?.toISOString()).toBe(new Date('2026-12-26T12:00:00-03:00').toISOString());
    expect(diasQueLeQuedanALaClave(creada, new Date('2026-12-26T11:59:00-03:00'))).toBe(1);
    expect(claveDePanelVencida(creada, new Date('2026-12-26T11:59:00-03:00'))).toBe(false);
    expect(claveDePanelVencida(creada, new Date('2026-12-26T12:00:00-03:00'))).toBe(true);
    expect(diasQueLeQuedanALaClave(creada, new Date('2027-01-10T00:00:00-03:00'))).toBe(0);
  });
  it('sin fecha no se inventa un vencimiento', () => {
    expect(venceLaClaveDePanel(null)).toBeNull();
    expect(venceLaClaveDePanel('no es una fecha')).toBeNull();
    expect(claveDePanelVencida(undefined)).toBe(false);
  });
});

describe('la versión en texto del correo', () => {
  it('cada párrafo en su línea: el código no queda pegado a la palabra siguiente (2026-12-07)', () => {
    const html = '<p>Tu código para la clave de panel es:</p><p style="font-size:24px">7A5C237C6F</p><p>Vence en 30 minutos.</p>';
    expect(textoDelCorreo(html)).toBe('Tu código para la clave de panel es:\n7A5C237C6F\nVence en 30 minutos.');
  });
  it('los enlaces conservan su dirección, los saltos y las listas se respetan, y no quedan estilos ni entidades', () => {
    const html = '<head><style>p{color:red}</style></head><h1>Hola&nbsp;Ana</h1>Línea 1<br>Línea 2<ul><li>uno</li><li>dos</li></ul><a href="https://doapparg.com/x?t=1&amp;y=2">Confirmar</a> &amp; listo';
    const texto = textoDelCorreo(html);
    expect(texto).toContain('Hola Ana\nLínea 1\nLínea 2');
    expect(texto).toContain('- uno\n');
    expect(texto).toContain('- dos');
    expect(texto).toContain('Confirmar (https://doapparg.com/x?t=1&y=2) & listo');
    expect(texto).not.toMatch(/color:red|<|&nbsp;/);
  });
});

describe('por qué no salió un correo', () => {
  it('lo dice en palabras y nunca repite lo que contestó el servidor (puede traer direcciones)', () => {
    expect(motivoDeSmtp({ code: 'EAUTH' })).toMatch(/usuario o la contraseña/);
    expect(motivoDeSmtp({ code: 'ETIMEDOUT' })).toMatch(/No se pudo conectar/);
    expect(motivoDeSmtp({ responseCode: 550, response: '550 persona@ejemplo.com rechazada' } as never)).toMatch(/código 550/);
    expect(motivoDeSmtp({ responseCode: 550, message: 'persona@ejemplo.com' } as never)).not.toContain('@');
    expect(motivoDeSmtp(null)).toMatch(/registro del servidor/);
  });

  it('se vuelve a probar lo pasajero (también «Connection timeout», que no dice ETIMEDOUT en el texto) y no lo que no cambia solo', () => {
    // Lo que manda nodemailer cuando el servidor de correo no contesta un momento (2026-12-05: el correo estuvo caído un minuto).
    expect(esFallaPasajeraDeSmtp({ code: 'ETIMEDOUT', message: 'Connection timeout' })).toBe(true);
    expect(esFallaPasajeraDeSmtp({ code: 'ECONNECTION', message: 'Connection closed unexpectedly' })).toBe(true);
    expect(esFallaPasajeraDeSmtp({ code: 'ESOCKET', message: 'read ECONNRESET' })).toBe(true);
    expect(esFallaPasajeraDeSmtp({ code: 'EAI_AGAIN' })).toBe(true);
    expect(esFallaPasajeraDeSmtp({ responseCode: 421, message: '421 Service not available' })).toBe(true);
    expect(esFallaPasajeraDeSmtp({ message: 'Greeting never received' })).toBe(true);
    // Usuario o contraseña rechazados, o un rechazo definitivo: reintentar no lo arregla.
    expect(esFallaPasajeraDeSmtp({ code: 'EAUTH', responseCode: 535 })).toBe(false);
    expect(esFallaPasajeraDeSmtp({ code: 'EENVELOPE', responseCode: 550 })).toBe(false);
    expect(esFallaPasajeraDeSmtp(null)).toBe(false);
    // Los reintentos entran en el tiempo que espera una pantalla.
    expect(ESPERAS_ENTRE_REINTENTOS_DE_SMTP_MS.reduce((a, b) => a + b, 0)).toBeLessThan(TIEMPO_MAXIMO_PARA_REINTENTAR_SMTP_MS);
  });
});
