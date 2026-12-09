import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { User } from '../models/sql/User.model.js';
import { CV_BYTES_MAXIMOS, CV_MEGAS_MAXIMOS } from '../../shared/perfil/experiencia.js';

/**
 * El currículum del perfil (pedido del dueño, 2026-12-08). Un solo PDF por persona, de hasta 5 MB.
 *
 *  - Se recibe EN MEMORIA y se comprueba por su contenido (empieza con «%PDF-»): el tipo que manda el navegador se puede inventar.
 *  - Se guarda en `uploads/cv` con un nombre al azar. Esa carpeta es PRIVADA (middleware/archivosPrivados.ts): por dirección no la abre nadie, ni siquiera
 *    quien lo subió; se descarga solo por `GET /api/users/:id/curriculum`, que decide quién puede (la persona, o cualquiera con sesión si la sección está a la vista).
 *  - Subir uno nuevo borra el anterior; quitarlo borra el archivo. Política de privacidad 1.7.
 */
export const CARPETA_DEL_CURRICULUM = path.join(process.cwd(), 'uploads', 'cv');
const NOMBRE_VALIDO = /^cv-[0-9a-f]{32}\.pdf$/;

export const subirCurriculum = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') cb(null, true);
    else cb(new Error('SOLO_PDF'));
  },
  limits: { fileSize: CV_BYTES_MAXIMOS, files: 1 },
}).single('curriculum');

/** El texto para la persona según por qué no se aceptó el archivo. */
export function motivoDelRechazo(error: unknown): string {
  const e = error as { code?: string; message?: string };
  if (e?.code === 'LIMIT_FILE_SIZE') return `El currículum puede pesar hasta ${CV_MEGAS_MAXIMOS} MB.`;
  if (e?.message === 'SOLO_PDF') return 'El currículum tiene que ser un PDF.';
  return 'No pudimos recibir el archivo. Probá de nuevo.';
}

export const esUnPdf = (contenido: Buffer): boolean => contenido.length > 5 && contenido.subarray(0, 5).toString('latin1') === '%PDF-';

/** La ruta en disco de un currículum guardado, o null si el nombre no es uno de los que genera DOAPP (nada de rutas armadas desde afuera). */
export function rutaDelCurriculum(nombre: string | null | undefined): string | null {
  if (!nombre || !NOMBRE_VALIDO.test(nombre)) return null;
  return path.join(CARPETA_DEL_CURRICULUM, nombre);
}

function borrarArchivo(nombre: string | null | undefined): void {
  const ruta = rutaDelCurriculum(nombre);
  if (!ruta) return;
  try {
    fs.unlinkSync(ruta);
  } catch {
    /* ya no estaba: no hay nada que borrar */
  }
}

/** Guarda el PDF y lo anota en la cuenta; borra el anterior recién después de anotar el nuevo. */
export async function guardarCurriculum(userId: string, contenido: Buffer): Promise<{ ok: true; subidoEl: Date } | { ok: false; mensaje: string }> {
  if (!esUnPdf(contenido)) return { ok: false, mensaje: 'El archivo no es un PDF.' };
  if (contenido.length > CV_BYTES_MAXIMOS) return { ok: false, mensaje: `El currículum puede pesar hasta ${CV_MEGAS_MAXIMOS} MB.` };
  const user = await User.findByPk(userId, { attributes: ['id', 'cvFile', 'cvUploadedAt'] });
  if (!user) return { ok: false, mensaje: 'No encontramos tu cuenta.' };
  fs.mkdirSync(CARPETA_DEL_CURRICULUM, { recursive: true });
  const nombre = `cv-${crypto.randomBytes(16).toString('hex')}.pdf`;
  fs.writeFileSync(path.join(CARPETA_DEL_CURRICULUM, nombre), contenido, { mode: 0o600 });
  const anterior = user.cvFile;
  const subidoEl = new Date();
  try {
    await User.update({ cvFile: nombre, cvUploadedAt: subidoEl } as any, { where: { id: userId } });
  } catch (error) {
    borrarArchivo(nombre);
    throw error;
  }
  if (anterior && anterior !== nombre) borrarArchivo(anterior);
  return { ok: true, subidoEl };
}

export async function borrarCurriculum(userId: string): Promise<void> {
  const user = await User.findByPk(userId, { attributes: ['id', 'cvFile'] });
  if (!user?.cvFile) return;
  const anterior = user.cvFile;
  await User.update({ cvFile: null, cvUploadedAt: null } as any, { where: { id: userId } });
  borrarArchivo(anterior);
}

/** «curriculum-ana-perez.pdf»: solo letras sin tildes, números y guiones (el nombre de la persona no rompe la cabecera de la descarga). */
export function nombreDeLaDescarga(nombre: string | null | undefined): string {
  const limpio = String(nombre ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `curriculum${limpio ? `-${limpio}` : ''}.pdf`;
}
