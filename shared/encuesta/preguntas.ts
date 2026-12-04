/**
 * La encuesta de mercado de DOAPP (pedido del dueño, 2026-12-05): UNA sola definición para la web (que arma las pantallas) y el servidor (que valida lo que llega).
 *
 * Qué se cambió respecto de la versión borrador (21 preguntas, 19 a la vista):
 *  - Se sacaron las que se podían deducir de otras o que pedían datos innecesarios: fecha de nacimiento (alcanza el rango de edad), nivel educativo, ingreso en cinco monedas
 *    (los rangos en pesos se desactualizan con la inflación y es un dato sensible), «¿cuánto pagarías?» (lo cubre la modalidad de pago) y «changas» (lo cubren los oficios y los canales).
 *  - País, provincia y ciudad escritos a mano pasaron a una lista de provincias (se pueden contar) y una localidad opcional.
 *  - Quedan 14 preguntas para quien ofrece o contrata (17 para quien hace las dos cosas): unos tres minutos.
 *  - El último paso pide el correo (opcional) para mandar el regalo: NO forma parte de las respuestas y no se guarda junto a ellas.
 *
 * Cambiar una pregunta o una opción es subir `VERSION_DE_LA_ENCUESTA`: las respuestas ya guardadas conservan la versión con la que se contestaron.
 */
export const VERSION_DE_LA_ENCUESTA = '3.0';

export type TipoDePregunta = 'radio' | 'check' | 'select' | 'text' | 'textarea';
/** A quién le toca: a todos, o solo a quien ofrece servicios (trabajador) o a quien los contrata (cliente). */
export type AmbitoDeLaPregunta = 'todos' | 'trabajador' | 'cliente';

export interface Pregunta {
  id: string;
  titulo: string;
  tipo: TipoDePregunta;
  opciones?: readonly string[];
  obligatoria: boolean;
  /** Opciones que no se pueden combinar con otras («Ninguno»). */
  excluyentes?: readonly string[];
  /** Largo máximo de lo escrito (texto libre). */
  maximo?: number;
  ayuda?: string;
}

export interface Seccion {
  id: string;
  titulo: string;
  ambito: AmbitoDeLaPregunta;
  preguntas: readonly Pregunta[];
}

const OFICIOS = [
  'Electricidad',
  'Plomería / gas',
  'Construcción / albañilería',
  'Pintura',
  'Carpintería / herrería',
  'Limpieza',
  'Jardinería',
  'Reparaciones / mantenimiento',
  'Transporte / mudanzas',
  'Gastronomía / eventos',
  'Cuidado de personas',
  'Cuidado de mascotas',
  'Clases particulares',
  'Informática / tecnología',
  'Diseño / marketing',
  'Belleza / estética',
  'Administración',
  'Otros',
  'Ninguno',
] as const;

export const PROVINCIAS = [
  'Buenos Aires',
  'Ciudad Autónoma de Buenos Aires',
  'Catamarca',
  'Chaco',
  'Chubut',
  'Córdoba',
  'Corrientes',
  'Entre Ríos',
  'Formosa',
  'Jujuy',
  'La Pampa',
  'La Rioja',
  'Mendoza',
  'Misiones',
  'Neuquén',
  'Río Negro',
  'Salta',
  'San Juan',
  'San Luis',
  'Santa Cruz',
  'Santa Fe',
  'Santiago del Estero',
  'Tierra del Fuego',
  'Tucumán',
  'Vivo fuera de Argentina',
] as const;

export const ROL_OFRECE = 'Ofrecer servicios';
export const ROL_CONTRATA = 'Contratar servicios';
export const ROL_AMBOS = 'Ambas cosas';
export const ROL_NINGUNO = 'Ninguna por ahora';

export const SECCIONES: readonly Seccion[] = [
  {
    id: 'vos',
    titulo: 'Sobre vos',
    ambito: 'todos',
    preguntas: [
      { id: 'edad', titulo: '¿En qué rango de edad estás?', tipo: 'select', opciones: ['18 a 24', '25 a 34', '35 a 44', '45 a 54', '55 a 64', '65 o más'], obligatoria: true },
      { id: 'provincia', titulo: '¿Dónde vivís?', tipo: 'select', opciones: PROVINCIAS, obligatoria: true },
      { id: 'localidad', titulo: 'Localidad', tipo: 'text', obligatoria: false, maximo: 80, ayuda: 'Opcional. Por ejemplo: Corrientes capital.' },
      {
        id: 'situacion',
        titulo: '¿Cuál es tu situación actual?',
        tipo: 'check',
        opciones: [
          'Estudio',
          'Trabajo en relación de dependencia',
          'Trabajo por cuenta propia o hago changas',
          'Busco trabajo',
          'Realizo tareas de cuidado o del hogar',
          'Estoy jubilado/a',
          'Otra',
        ],
        obligatoria: true,
      },
      { id: 'rol', titulo: '¿Qué actividades realizás o considerarías realizar?', tipo: 'radio', opciones: [ROL_OFRECE, ROL_CONTRATA, ROL_AMBOS, ROL_NINGUNO], obligatoria: true },
    ],
  },
  {
    id: 'ofrecer',
    titulo: 'Ofrecer servicios',
    ambito: 'trabajador',
    preguntas: [
      { id: 'oficios', titulo: '¿Qué oficios realizás o podrías ofrecer?', tipo: 'check', opciones: OFICIOS, obligatoria: true, excluyentes: ['Ninguno'] },
      {
        id: 'matricula',
        titulo: '¿Estás matriculado/a, o te matricularías si tu oficio lo requiere?',
        tipo: 'radio',
        opciones: [
          'Sí, tengo matrícula vigente',
          'Tengo matrícula vencida',
          'No, pero estaría dispuesto/a',
          'No, no estaría dispuesto/a',
          'Mi oficio no requiere matrícula',
          'No sé si la requiere',
        ],
        obligatoria: true,
      },
      {
        id: 'problemas_trabajador',
        titulo: '¿Qué inconvenientes encontrás al ofrecer servicios?',
        tipo: 'check',
        opciones: [
          'Encontrar clientes',
          'Falta de continuidad laboral',
          'Falta de pago o demoras',
          'Cambios en lo acordado',
          'Precios difíciles de acordar',
          'Cancelaciones',
          'Seguridad personal',
          'Falta de herramientas o transporte',
          'Requisitos de formalización',
          'Otros',
          'Ninguno',
        ],
        obligatoria: true,
        excluyentes: ['Ninguno'],
      },
    ],
  },
  {
    id: 'contratar',
    titulo: 'Contratar servicios',
    ambito: 'cliente',
    preguntas: [
      { id: 'servicios', titulo: '¿Qué servicios contratás o podrías necesitar?', tipo: 'check', opciones: OFICIOS, obligatoria: true, excluyentes: ['Ninguno'] },
      {
        id: 'frecuencia',
        titulo: '¿Cuántas veces contrataste servicios en los últimos tres meses?',
        tipo: 'radio',
        opciones: ['Ninguna', 'Una vez', '2 o 3 veces', '4 a 6 veces', '7 veces o más'],
        obligatoria: true,
      },
      {
        id: 'problemas_cliente',
        titulo: '¿Qué inconvenientes encontrás al contratar servicios?',
        tipo: 'check',
        opciones: [
          'Encontrar trabajadores disponibles',
          'Desconfianza o seguridad',
          'Precios poco claros',
          'Incumplimiento de plazos',
          'Trabajos mal realizados',
          'Abandono del trabajo',
          'Falta de matrícula cuando corresponde',
          'Dificultad para reclamar o recuperar dinero',
          'Otros',
          'Ninguno',
        ],
        obligatoria: true,
        excluyentes: ['Ninguno'],
      },
    ],
  },
  {
    id: 'opinion',
    titulo: 'Tu opinión',
    ambito: 'todos',
    preguntas: [
      {
        id: 'canales',
        titulo: '¿Cómo encontrás trabajos o trabajadores hoy?',
        tipo: 'check',
        opciones: ['Recomendaciones personales', 'WhatsApp', 'Facebook / Instagram', 'Plataformas de servicios', 'Google / buscadores', 'Agencias o comercios', 'Otros', 'No busco actualmente'],
        obligatoria: true,
        excluyentes: ['No busco actualmente'],
      },
      {
        id: 'funciones',
        titulo: '¿Qué funciones valorarías en una plataforma de trabajos y servicios?',
        tipo: 'check',
        opciones: [
          'Identidad verificada',
          'Matrícula verificada cuando corresponde',
          'Consignas y precio acordados por escrito',
          'Protección del pago al trabajador',
          'Protección ante trabajos incompletos',
          'Calificaciones y referencias',
          'Mediación de conflictos',
          'Trabajadores cercanos',
          'Oportunidades espontáneas',
          'Ninguna',
        ],
        obligatoria: true,
        excluyentes: ['Ninguna'],
      },
      {
        id: 'intencion',
        titulo: '¿Usarías una aplicación para ofrecer o contratar servicios?',
        tipo: 'radio',
        opciones: ['Definitivamente sí', 'Probablemente sí', 'No estoy seguro/a', 'Probablemente no', 'Definitivamente no'],
        obligatoria: true,
      },
      {
        id: 'modalidad',
        titulo: '¿Qué modalidad de pago preferirías para una herramienta así?',
        tipo: 'radio',
        opciones: ['Pago fijo por trabajo', 'Comisión sobre el trabajo', 'Suscripción mensual', 'Gratis con funciones pagas opcionales', 'Solo usaría una opción gratuita', 'No sé'],
        obligatoria: true,
      },
      { id: 'precio_maximo', titulo: '¿Cuánto pagarías como máximo con esa modalidad?', tipo: 'text', obligatoria: false, maximo: 120, ayuda: 'Opcional. Escribí el importe con su moneda, o el porcentaje.' },
      { id: 'comentario', titulo: '¿Qué otra necesidad debería resolver una aplicación como esta?', tipo: 'textarea', obligatoria: false, maximo: 1000, ayuda: 'Opcional. No incluyas documentos ni datos bancarios.' },
    ],
  },
];

/** Las secciones que le tocan a una persona según lo que contestó en «¿Qué actividades realizás?». Sin responder todavía, solo las de todos. */
export function seccionesActivas(rol: unknown): Seccion[] {
  const ofrece = rol === ROL_OFRECE || rol === ROL_AMBOS;
  const contrata = rol === ROL_CONTRATA || rol === ROL_AMBOS;
  return SECCIONES.filter((s) => s.ambito === 'todos' || (s.ambito === 'trabajador' && ofrece) || (s.ambito === 'cliente' && contrata));
}

export type Respuestas = Record<string, string | string[]>;

export type ResultadoDeValidar = { ok: true; respuestas: Respuestas } | { ok: false; motivo: string };

const esTexto = (v: unknown): v is string => typeof v === 'string';

/** `valor` queda vacío cuando la pregunta no era obligatoria y no se contestó: no se guarda nada. */
export type ResultadoDeUnaPregunta = { ok: true; valor?: string | string[] } | { ok: false; motivo: string };

/**
 * Valida UNA pregunta. La usan el servidor (para todas las que le tocaban a la persona) y la pantalla (para avisar en cada paso, con las mismas reglas y las mismas palabras):
 * una opción que no existe, una obligatoria vacía, un «Ninguno» combinado con otras o un texto demasiado largo se rechazan; el texto se recorta.
 */
export function validarPregunta(p: Pregunta, valor: unknown): ResultadoDeUnaPregunta {
  if (p.tipo === 'check') {
    const lista = Array.isArray(valor) ? valor : [];
    if (lista.some((v) => !esTexto(v) || !p.opciones?.includes(v))) return { ok: false, motivo: `Una de las opciones de «${p.titulo}» no es válida.` };
    const unicas = [...new Set(lista as string[])];
    if (p.obligatoria && unicas.length === 0) return { ok: false, motivo: `Respondé: ${p.titulo}` };
    if (unicas.length > 1 && unicas.some((v) => p.excluyentes?.includes(v))) return { ok: false, motivo: `En «${p.titulo}» no combines «${p.excluyentes?.join('» ni «')}» con otras respuestas.` };
    return { ok: true, valor: unicas.length > 0 ? unicas : undefined };
  }
  const texto = esTexto(valor) ? valor.trim() : '';
  if (texto === '') return p.obligatoria ? { ok: false, motivo: `Respondé: ${p.titulo}` } : { ok: true };
  if (p.tipo === 'radio' || p.tipo === 'select') {
    if (!p.opciones?.includes(texto)) return { ok: false, motivo: `La opción elegida en «${p.titulo}» no es válida.` };
  } else if (texto.length > (p.maximo ?? 200)) {
    return { ok: false, motivo: `«${p.titulo}» admite hasta ${p.maximo ?? 200} caracteres.` };
  }
  return { ok: true, valor: texto };
}

/** Valida las preguntas de UNA sección (un paso de la pantalla) y dice cuál es la primera que está mal, para llevar ahí a la persona. */
export function validarSeccion(seccion: Seccion, dato: Record<string, unknown>): { ok: true } | { ok: false; motivo: string; preguntaId: string } {
  for (const p of seccion.preguntas) {
    const r = validarPregunta(p, dato[p.id]);
    if (r.ok === false) return { ok: false, motivo: r.motivo, preguntaId: p.id };
  }
  return { ok: true };
}

/**
 * Valida lo que llegó contra la definición (el servidor es quien decide: la pantalla solo avisa antes de mandar) y devuelve SOLO las respuestas de las preguntas que le tocaban
 * a la persona, con el texto recortado.
 */
export function validarRespuestas(crudo: unknown): ResultadoDeValidar {
  if (!crudo || typeof crudo !== 'object' || Array.isArray(crudo)) return { ok: false, motivo: 'Faltan las respuestas.' };
  const dato = crudo as Record<string, unknown>;
  const respuestas: Respuestas = {};
  for (const seccion of seccionesActivas(dato.rol)) {
    for (const p of seccion.preguntas) {
      const r = validarPregunta(p, dato[p.id]);
      if (r.ok === false) return { ok: false, motivo: r.motivo };
      if (r.valor !== undefined) respuestas[p.id] = r.valor;
    }
  }
  return { ok: true, respuestas };
}

// ------------------------------------------------------------------ el regalo y el correo

/** Qué se regala al terminar (lo dice la pantalla, el correo y la política de privacidad). */
export const TEXTO_DEL_REGALO = 'una publicación libre de comisión';

/** La dirección de la encuesta pública (no pide cuenta). Una sola vez: el pie de la web, el panel de marketing y la invitación la usan. */
export const RUTA_DE_LA_ENCUESTA = '/encuesta';

/**
 * El mensaje listo para mandar por WhatsApp, redes o correo invitando a contestar la encuesta (pedido del dueño, 2026-12-05: «un enlace visible de la invitación y de la
 * encuesta»). Dice lo mismo que la pantalla: son unos minutos, es anónima y al final se manda el regalo por correo. `enlace` es la dirección completa de la encuesta.
 */
export const textoDeLaInvitacion = (enlace: string): string =>
  `Te invito a contestar una encuesta de DOAPP, la plataforma argentina para contratar y ofrecer trabajos. Son unos minutos y es anónima. Al terminar, si dejás tu correo, te mandamos ${TEXTO_DEL_REGALO} de regalo: ${enlace}`;

/**
 * El correo con el que se pide el regalo, normalizado para que una misma persona no lo pida varias veces con variantes: en minúsculas, sin la parte «+etiqueta» y, en Gmail,
 * sin los puntos (juan.perez@gmail.com y juanperez+x@gmail.com son la misma casilla). Devuelve null si no parece un correo.
 */
export function normalizarCorreoDeLaEncuesta(crudo: unknown): { correo: string; clave: string } | null {
  if (!esTexto(crudo)) return null;
  const correo = crudo.trim().toLowerCase();
  if (correo.length > 254 || !/^[^\s@<>"',;()[\]\\]+@[^\s@<>"',;()[\]\\]+\.[^\s@<>"',;()[\]\\]{2,}$/.test(correo)) return null;
  const arroba = correo.lastIndexOf('@');
  let local = correo.slice(0, arroba);
  let dominio = correo.slice(arroba + 1);
  if (local.length === 0 || dominio.length < 4) return null;
  if (dominio === 'googlemail.com') dominio = 'gmail.com';
  local = local.split('+')[0];
  if (dominio === 'gmail.com') local = local.replace(/\./g, '');
  if (local.length === 0) return null;
  return { correo, clave: `${local}@${dominio}` };
}

/** El código del regalo se escribe a mano: mayúsculas, sin espacios ni guiones y con o sin el prefijo «ENC». */
export function normalizarCodigoDeRegalo(crudo: unknown): string | null {
  if (!esTexto(crudo)) return null;
  const limpio = crudo.toUpperCase().replace(/[\s-]/g, '');
  const cuerpo = limpio.startsWith('ENC') ? limpio.slice(3) : limpio;
  return /^[A-Z2-9]{8}$/.test(cuerpo) ? cuerpo : null;
}

/** «ENC-K7M2-9QXP»: como se muestra y se manda. */
export const formatearCodigoDeRegalo = (cuerpo: string): string => `ENC-${cuerpo.slice(0, 4)}-${cuerpo.slice(4)}`;
