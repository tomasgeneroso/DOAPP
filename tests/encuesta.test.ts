import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import { POLITICAS } from '../shared/constants/policies';
import { MINIMO_DE_RESPUESTAS, PREGUNTAS_EN_ORDEN, resumirRespuestas, textoDeLaRespuesta } from '../shared/encuesta/resumen';
import {
  PROVINCIAS,
  ROL_AMBOS,
  ROL_CONTRATA,
  ROL_NINGUNO,
  ROL_OFRECE,
  SECCIONES,
  formatearCodigoDeRegalo,
  normalizarCodigoDeRegalo,
  normalizarCorreoDeLaEncuesta,
  seccionesActivas,
  validarRespuestas,
  validarSeccion,
} from '../shared/encuesta/preguntas';

/**
 * La definición de la encuesta de mercado (2026-12-05): qué preguntas le tocan a cada persona, qué se acepta como respuesta y cómo se normalizan el correo y el código del regalo.
 * Es la misma definición que arma las pantallas y que el servidor usa para validar, así que lo que se prueba acá es lo que pasa de verdad.
 */
const base = { edad: '25 a 34', provincia: 'Corrientes', situacion: ['Trabajo por cuenta propia o hago changas'] };
const opinion = { canales: ['WhatsApp'], funciones: ['Calificaciones y referencias'], intencion: 'Probablemente sí', modalidad: 'Comisión sobre el trabajo' };
const ofrece = { oficios: ['Electricidad', 'Pintura'], matricula: 'Mi oficio no requiere matrícula', problemas_trabajador: ['Encontrar clientes'] };
const contrata = { servicios: ['Limpieza'], frecuencia: 'Una vez', problemas_cliente: ['Precios poco claros'] };

describe('qué secciones le tocan a cada persona', () => {
  it('sin elegir qué hace, solo las de todos; después, las de lo que hace', () => {
    const ids = (rol: unknown) => seccionesActivas(rol).map((s) => s.id);
    expect(ids(undefined)).toEqual(['vos', 'opinion']);
    expect(ids(ROL_OFRECE)).toEqual(['vos', 'ofrecer', 'opinion']);
    expect(ids(ROL_CONTRATA)).toEqual(['vos', 'contratar', 'opinion']);
    expect(ids(ROL_AMBOS)).toEqual(['vos', 'ofrecer', 'contratar', 'opinion']);
    expect(ids(ROL_NINGUNO)).toEqual(['vos', 'opinion']);
  });

  it('la encuesta quedó corta: 14 preguntas para quien hace una cosa y 17 para quien hace las dos', () => {
    const cuantas = (rol: unknown) => seccionesActivas(rol).reduce((n, s) => n + s.preguntas.length, 0);
    expect(cuantas(ROL_OFRECE)).toBe(14);
    expect(cuantas(ROL_CONTRATA)).toBe(14);
    expect(cuantas(ROL_AMBOS)).toBe(17);
  });

  it('las provincias son las 24 de Argentina más «Vivo fuera de Argentina»', () => {
    expect(PROVINCIAS).toHaveLength(25);
    expect(PROVINCIAS).toContain('Ciudad Autónoma de Buenos Aires');
    expect(PROVINCIAS[PROVINCIAS.length - 1]).toBe('Vivo fuera de Argentina');
  });

  it('ninguna pregunta repite su id ni sus opciones', () => {
    const ids = SECCIONES.flatMap((s) => s.preguntas.map((p) => p.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of SECCIONES.flatMap((s) => s.preguntas)) {
      if (p.opciones) expect(new Set(p.opciones).size).toBe(p.opciones.length);
      for (const e of p.excluyentes ?? []) expect(p.opciones).toContain(e);
    }
  });
});

describe('validar las respuestas', () => {
  it('quien ofrece servicios: se aceptan sus respuestas y no más', () => {
    const r = validarRespuestas({ ...base, rol: ROL_OFRECE, ...ofrece, ...opinion, localidad: '  Corrientes capital ' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.respuestas.localidad).toBe('Corrientes capital'); // recortada
      expect(Object.keys(r.respuestas).sort()).toEqual(
        ['canales', 'edad', 'funciones', 'intencion', 'localidad', 'matricula', 'modalidad', 'oficios', 'problemas_trabajador', 'provincia', 'rol', 'situacion'].sort(),
      );
    }
  });

  it('las respuestas de una sección que NO le tocaba se descartan en vez de guardarse', () => {
    const r = validarRespuestas({ ...base, rol: ROL_OFRECE, ...ofrece, ...contrata, ...opinion });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.respuestas.servicios).toBeUndefined();
      expect(r.respuestas.frecuencia).toBeUndefined();
      expect(r.respuestas.oficios).toBeDefined();
    }
  });

  it('quien no hace ninguna de las dos cosas solo contesta lo común', () => {
    const r = validarRespuestas({ ...base, rol: ROL_NINGUNO, ...opinion });
    expect(r.ok).toBe(true);
  });

  it('una pregunta obligatoria sin responder se rechaza y dice cuál', () => {
    const r = validarRespuestas({ ...base, rol: ROL_OFRECE, ...ofrece, ...opinion, intencion: '' });
    expect(r).toEqual({ ok: false, motivo: expect.stringContaining('¿Usarías una aplicación') });
    const sinMarcar = validarRespuestas({ ...base, situacion: [], rol: ROL_NINGUNO, ...opinion });
    expect(sinMarcar.ok).toBe(false);
  });

  it('una opción que no existe se rechaza (nadie guarda lo que no se ofreció)', () => {
    expect(validarRespuestas({ ...base, provincia: 'Atlantis', rol: ROL_NINGUNO, ...opinion }).ok).toBe(false);
    expect(validarRespuestas({ ...base, rol: ROL_NINGUNO, ...opinion, canales: ['WhatsApp', 'Telepatía'] }).ok).toBe(false);
    expect(validarRespuestas({ ...base, rol: 'Otra cosa', ...opinion }).ok).toBe(false);
  });

  it('«Ninguno» no se combina con otras respuestas', () => {
    const mal = validarRespuestas({ ...base, rol: ROL_OFRECE, ...ofrece, oficios: ['Ninguno', 'Pintura'], ...opinion });
    expect(mal).toEqual({ ok: false, motivo: expect.stringContaining('no combines') });
    expect(validarRespuestas({ ...base, rol: ROL_OFRECE, ...ofrece, oficios: ['Ninguno'], ...opinion }).ok).toBe(true);
  });

  it('el texto libre tiene tope y lo opcional puede ir vacío', () => {
    expect(validarRespuestas({ ...base, rol: ROL_NINGUNO, ...opinion, comentario: 'x'.repeat(1001) }).ok).toBe(false);
    expect(validarRespuestas({ ...base, rol: ROL_NINGUNO, ...opinion, comentario: 'x'.repeat(1000) }).ok).toBe(true);
    const r = validarRespuestas({ ...base, rol: ROL_NINGUNO, ...opinion, comentario: '   ', precio_maximo: '' });
    expect(r.ok && r.respuestas.comentario).toBeFalsy();
  });

  it('lo que no es un objeto se rechaza', () => {
    for (const malo of [null, undefined, 'hola', 7, ['a']]) expect(validarRespuestas(malo).ok).toBe(false);
  });
});

describe('validar paso por paso (la pantalla usa las mismas reglas que el servidor)', () => {
  const seccion = (id: string) => SECCIONES.find((s) => s.id === id)!;

  it('un paso completo es válido y uno incompleto dice cuál es la primera pregunta que falta', () => {
    expect(validarSeccion(seccion('vos'), { ...base, rol: ROL_OFRECE })).toEqual({ ok: true });
    const falta = validarSeccion(seccion('vos'), { edad: '25 a 34', rol: ROL_OFRECE });
    expect(falta).toEqual({ ok: false, motivo: expect.stringContaining('¿Dónde vivís?'), preguntaId: 'provincia' });
  });

  it('un «Ninguno» combinado y una opción inventada se rechazan en el paso, con la pregunta señalada', () => {
    expect(validarSeccion(seccion('ofrecer'), { ...ofrece, oficios: ['Ninguno', 'Pintura'] })).toMatchObject({ ok: false, preguntaId: 'oficios' });
    expect(validarSeccion(seccion('opinion'), { ...opinion, intencion: 'Quizás mañana' })).toMatchObject({ ok: false, preguntaId: 'intencion' });
  });

  it('lo opcional vacío no frena el paso', () => {
    expect(validarSeccion(seccion('opinion'), { ...opinion, precio_maximo: '', comentario: '' })).toEqual({ ok: true });
  });

  it('el paso y el envío completo coinciden: lo que cada paso acepta, el servidor lo acepta', () => {
    const todo = { ...base, rol: ROL_AMBOS, ...ofrece, ...contrata, ...opinion };
    for (const s of seccionesActivas(ROL_AMBOS)) expect(validarSeccion(s, todo)).toEqual({ ok: true });
    expect(validarRespuestas(todo).ok).toBe(true);
  });
});

describe('la Política de privacidad dice lo que el código hace con la encuesta (sección 1.6)', () => {
  const leer = (f: string): string => readFileSync(join(process.cwd(), f), 'utf8');
  const ARCHIVOS = ['shared/legal/privacy.es.ts', 'shared/legal/privacy.en.ts', 'shared/legal/privacy.structure.ts', 'client/pages/legal/PrivacyPolicy.tsx'];

  it('está en español, en inglés, en la lista de lectura de la app y en la página web', () => {
    for (const f of ARCHIVOS) {
      const texto = leer(f);
      for (const clave of ['s1_6Title', 's1_6li1', 's1_6li2', 's1_6li3', 's1_6li4']) expect([f, clave, texto.includes(clave)]).toEqual([f, clave, true]);
    }
  });

  it('los plazos escritos (90 días para canjear, 400 para borrar la huella) son los de POLITICAS', () => {
    expect(POLITICAS.REGALO_DE_ENCUESTA_VENCE_DIAS).toBe(90);
    expect(POLITICAS.REGALO_DE_ENCUESTA_SE_GUARDA_DIAS).toBe(400);
    for (const f of ['shared/legal/privacy.es.ts', 'shared/legal/privacy.en.ts']) {
      const linea = leer(f).split('\n').find((l) => l.includes('"s1_6li3"')) ?? '';
      expect(linea).toContain(`${POLITICAS.REGALO_DE_ENCUESTA_VENCE_DIAS} `);
      expect(linea).toContain(`${POLITICAS.REGALO_DE_ENCUESTA_SE_GUARDA_DIAS} `);
    }
  });

  it('la medición de las promociones (1.5, cuarto punto) también se dibuja en la página web', () => {
    expect(leer('client/pages/legal/PrivacyPolicy.tsx')).toContain('s1_5li4');
  });

  it('la pantalla promete lo mismo que la política: las respuestas van sin correo ni hora', () => {
    const encuesta = leer('client/pages/Encuesta.tsx');
    expect(encuesta).toContain('sin tu correo, sin tu dirección de internet y sin la hora');
    expect(encuesta).toContain('/legal/privacidad');
  });
});

describe('leer los resultados', () => {
  const una = (extra: Record<string, string | string[]> = {}) => ({ ...base, rol: ROL_OFRECE, ...ofrece, ...opinion, ...extra });

  it('sin respuestas no hay nada para leer: se dice, no se inventa un 0 %', () => {
    const r = resumirRespuestas([]);
    expect(r).toMatchObject({ total: 0, pocosDatos: true, aviso: expect.stringContaining('Todavía no hay respuestas') });
    expect(r.preguntas.every((p) => p.contestaron === 0)).toBe(true);
  });

  it('cuenta cada opción y el porcentaje es sobre quienes contestaron esa pregunta, no sobre el total', () => {
    const r = resumirRespuestas([una(), una({ canales: ['WhatsApp', 'Google / buscadores'] }), { ...base, rol: ROL_NINGUNO, ...opinion, canales: ['Otros'] }]);
    const canales = r.preguntas.find((p) => p.id === 'canales')!;
    expect(canales.contestaron).toBe(3);
    expect(canales.opciones!.find((o) => o.opcion === 'WhatsApp')).toEqual({ opcion: 'WhatsApp', cantidad: 2, porcentaje: 66.7 });
    expect(canales.opciones!.find((o) => o.opcion === 'Facebook / Instagram')).toEqual({ opcion: 'Facebook / Instagram', cantidad: 0, porcentaje: 0 }); // las que nadie eligió también salen
    // «oficios» solo le tocaba a quien ofrece: 2 de 3 contestaron y el porcentaje es de esos 2
    const oficios = r.preguntas.find((p) => p.id === 'oficios')!;
    expect(oficios.contestaron).toBe(2);
    expect(oficios.opciones!.find((o) => o.opcion === 'Electricidad')!.porcentaje).toBe(100);
  });

  it('con menos de 30 respuestas avisa «pocos datos»; con 30 o más no', () => {
    expect(resumirRespuestas(Array.from({ length: 29 }, () => una())).aviso).toContain('Pocos datos');
    const r = resumirRespuestas(Array.from({ length: MINIMO_DE_RESPUESTAS }, () => una()));
    expect([r.pocosDatos, r.aviso]).toEqual([false, null]);
  });

  it('el texto libre se junta aparte y lo vacío no cuenta', () => {
    const r = resumirRespuestas([una({ comentario: 'Que sea simple' }), una({ comentario: '' }), una()]);
    const c = r.preguntas.find((p) => p.id === 'comentario')!;
    expect([c.contestaron, c.textos, c.opciones]).toEqual([1, ['Que sea simple'], undefined]);
  });

  it('el CSV tiene una columna por pregunta, en el orden de la encuesta, y las opciones múltiples van separadas', () => {
    expect(PREGUNTAS_EN_ORDEN.map((p) => p.id).slice(0, 5)).toEqual(['edad', 'provincia', 'localidad', 'situacion', 'rol']);
    expect(PREGUNTAS_EN_ORDEN).toHaveLength(SECCIONES.flatMap((s) => s.preguntas).length);
    expect(textoDeLaRespuesta(['A', 'B'])).toBe('A | B');
    expect(textoDeLaRespuesta(undefined)).toBe('');
  });
});

describe('el correo del regalo', () => {
  it('se normaliza: minúsculas, sin «+etiqueta» y, en Gmail, sin puntos', () => {
    expect(normalizarCorreoDeLaEncuesta('  Juan.Perez+encuesta@Gmail.com ')).toEqual({ correo: 'juan.perez+encuesta@gmail.com', clave: 'juanperez@gmail.com' });
    expect(normalizarCorreoDeLaEncuesta('juanperez@googlemail.com')?.clave).toBe('juanperez@gmail.com');
    expect(normalizarCorreoDeLaEncuesta('ana.lopez@empresa.com.ar')?.clave).toBe('ana.lopez@empresa.com.ar'); // fuera de Gmail los puntos cuentan
    expect(normalizarCorreoDeLaEncuesta('ana+a@empresa.com.ar')?.clave).toBe('ana@empresa.com.ar');
  });

  it('lo que no parece un correo se rechaza', () => {
    for (const malo of ['', 'sin-arroba', 'a@b', 'a b@c.com', '<x>@c.com', 'a@@c.com', '+solo@gmail.com', 'x'.repeat(250) + '@c.com', null, 5]) {
      expect(normalizarCorreoDeLaEncuesta(malo as unknown)).toBeNull();
    }
  });
});

describe('el código del regalo', () => {
  it('se acepta con o sin prefijo, guiones, espacios y en minúsculas', () => {
    for (const escrito of ['ENC-K7M2-9QXP', 'enc k7m2 9qxp', 'K7M29QXP', 'enc-k7m29qxp', '  ENCK7M29QXP ']) expect(normalizarCodigoDeRegalo(escrito)).toBe('K7M29QXP');
  });

  it('lo que no tiene la forma de un código se rechaza', () => {
    for (const malo of ['', 'ENC-123', 'ENC-K7M2-9QX', 'ENC-K7M2-9QXPP', 'ENC-K7M!-9QXP', null, 3]) expect(normalizarCodigoDeRegalo(malo as unknown)).toBeNull();
  });

  it('se muestra «ENC-XXXX-XXXX» y vuelve a normalizarse al mismo cuerpo', () => {
    expect(formatearCodigoDeRegalo('K7M29QXP')).toBe('ENC-K7M2-9QXP');
    expect(normalizarCodigoDeRegalo(formatearCodigoDeRegalo('K7M29QXP'))).toBe('K7M29QXP');
  });
});
