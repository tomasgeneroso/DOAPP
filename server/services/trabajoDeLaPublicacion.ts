import { Contract } from '../models/sql/Contract.model.js';
import { Job } from '../models/sql/Job.model.js';
import { conSistema } from '../db/contextoRls.js';
import { esDireccionDeArchivoPropia } from '../utils/direccionDeArchivo.js';

/**
 * El trabajo al que pertenece la publicación de un trabajo compartido (pedido del dueño, 2026-12-02): desde la publicación se puede abrir el trabajo, y las fotos del
 * PEDIDO (lo que había que arreglar, las que puso quien publicó el trabajo) se ven aparte de las del TRABAJO TERMINADO (las que sumó quien compartió: `gallery`).
 *
 * Las fotos del pedido salen solo si el contrato tiene el consentimiento de las dos partes para publicarlas (cláusula 6.8 de los Términos, `contracts.photo_consent_at`):
 * los contratos anteriores o cargados a mano no lo tienen y ahí la publicación muestra el enlace al trabajo, no sus fotos. Un trabajo en la papelera no se enlaza.
 */
export interface FotoDelPedido {
  url: string;
  caption?: string;
}

export interface TrabajoDeLaPublicacion {
  id: string;
  title: string;
  status: string;
  /** `trabajador`: quien publicó hizo el trabajo («Trabajo realizado»). `cliente`: lo contrató («Trabajo contratado»). */
  rolDelAutor: 'trabajador' | 'cliente';
  fotosDelPedido: FotoDelPedido[];
}

const MAXIMO_DE_FOTOS_DEL_PEDIDO = 10;

const idDelAutor = (autor: unknown): string => (autor && typeof autor === 'object' ? String((autor as { id?: unknown }).id ?? '') : String(autor ?? ''));

/** A cada publicación le agrega `trabajoRealizado` (o null si no es de un trabajo, o el trabajo ya no está). Una consulta de contratos y una de trabajos para todas. */
export async function presentarTrabajos<T extends { linkedContract?: unknown; author?: unknown }>(publicaciones: T[]): Promise<Array<T & { trabajoRealizado: TrabajoDeLaPublicacion | null }>> {
  const contratoIds = Array.from(new Set(publicaciones.map((p) => p.linkedContract).filter(Boolean).map(String)));
  const contratos: any[] = contratoIds.length
    ? await conSistema(() => Contract.findAll({ where: { id: contratoIds } as any, attributes: ['id', 'jobId', 'clientId', 'doerId', 'photoConsentAt'] }))
    : [];
  const trabajoIds = Array.from(new Set(contratos.map((c) => String(c.jobId)).filter(Boolean)));
  const trabajos: any[] = trabajoIds.length
    ? await conSistema(() => Job.findAll({ where: { id: trabajoIds } as any, attributes: ['id', 'title', 'status', 'images', 'imageCaptions'] }))
    : [];
  const contratoPorId = new Map(contratos.map((c) => [String(c.id), c]));
  const trabajoPorId = new Map(trabajos.map((j) => [String(j.id), j]));

  return publicaciones.map((p) => {
    const contrato = p.linkedContract ? contratoPorId.get(String(p.linkedContract)) : undefined;
    const trabajo = contrato ? trabajoPorId.get(String(contrato.jobId)) : undefined;
    if (!contrato || !trabajo) return { ...p, trabajoRealizado: null };
    const pies: Record<string, string> = trabajo.imageCaptions && typeof trabajo.imageCaptions === 'object' ? trabajo.imageCaptions : {};
    const fotos: FotoDelPedido[] = contrato.photoConsentAt
      ? (Array.isArray(trabajo.images) ? trabajo.images : [])
          .filter((url: unknown): url is string => typeof url === 'string' && esDireccionDeArchivoPropia(url))
          .slice(0, MAXIMO_DE_FOTOS_DEL_PEDIDO)
          .map((url: string) => (pies[url] ? { url, caption: String(pies[url]) } : { url }))
      : [];
    return {
      ...p,
      trabajoRealizado: {
        id: String(trabajo.id),
        title: trabajo.title,
        status: trabajo.status,
        rolDelAutor: String(contrato.doerId) === idDelAutor(p.author) ? 'trabajador' : 'cliente',
        fotosDelPedido: fotos,
      },
    };
  });
}
