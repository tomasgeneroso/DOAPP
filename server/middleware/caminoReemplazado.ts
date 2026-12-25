import type { Request, Response } from 'express';

/**
 * Spec 009, T9 (R6): una ruta de un camino de plata que ya no existe. Responde 410 con un código fijo y no toca nada, con cualquier rol y aunque
 * se pida forzar. Los cobros se acreditan en el saldo al terminar el contrato y se retiran desde Retiros.
 */
export const CAMINO_REEMPLAZADO = 'CAMINO_REEMPLAZADO';
export const MENSAJE_CAMINO_REEMPLAZADO = 'Los cobros se acreditan en el saldo y se retiran desde Retiros.';

export function caminoReemplazado(_req: Request, res: Response): void {
  res.status(410).json({ success: false, code: CAMINO_REEMPLAZADO, message: MENSAJE_CAMINO_REEMPLAZADO });
}
