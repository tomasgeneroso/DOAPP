import type { Response, NextFunction } from 'express';
import type { AuthRequest } from '../types/index.js';
import { Contract } from '../models/sql/Contract.model.js';

export const CONTRATO_TERMINADO = 'CONTRATO_TERMINADO';
export const MENSAJE_CONTRATO_TERMINADO =
  'Este contrato ya terminó y no se puede modificar. Si algo no salió bien, podés abrir un reclamo dentro del plazo.';

/**
 * Spec 009, T4 (R3): un contrato terminado no se modifica. Va en cada ruta que cambia el contenido de un contrato (`/:id/...`), antes de
 * leer archivos subidos. Lo que no edita —abrir un reclamo, calificar, leer— no lo usa. Si el contrato no existe deja seguir: la ruta
 * responde su propio 404.
 */
export async function contratoAbierto(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const contrato = await Contract.findByPk(String(req.params.id), { attributes: ['id', 'status'] });
    if (contrato && String(contrato.status) === 'completed') {
      res.status(409).json({ success: false, code: CONTRATO_TERMINADO, message: MENSAJE_CONTRATO_TERMINADO });
      return;
    }
    next();
  } catch (error) {
    next(error);
  }
}
