import { Job } from '../models/sql/Job.model.js';
import { JobChange } from '../models/sql/JobChange.model.js';
import { JobTaskChange } from '../models/sql/JobTaskChange.model.js';
import { conSistema } from '../db/contextoRls.js';
import { retirarPedidosSinSentido } from './cambiosDeTareas.js';
import { retirarPedidosDelTrabajoSinSentido } from './cambiosDelTrabajo.js';
import { Op } from 'sequelize';

/**
 * Un pedido de cambio (de una tarea o del trabajo) que nadie respondió vence cuando termina el contrato (pedido del dueño, 2026-12-03). Esto lo hace valer aunque nadie abra la pantalla:
 * se corre en el ciclo del contrato (cada 5 minutos) y retira o vence todo pedido pendiente que ya no tenga sentido (contrato terminado, trabajo cerrado, sin personas elegidas) y le
 * avisa a quien lo pidió. Devuelve cuántos trabajos tenían pedidos pendientes.
 */
export async function vencerPedidosDeCambiosDelTrabajo(): Promise<number> {
  const deTareas: any[] = await conSistema(() => JobTaskChange.findAll({ where: { status: 'pending' } as any, attributes: ['jobId'], raw: true }));
  const deTrabajo: any[] = await conSistema(() => JobChange.findAll({ where: { status: 'pending' } as any, attributes: ['jobId'], raw: true }));
  const ids = [...new Set([...deTareas, ...deTrabajo].map((f) => String(f.jobId)))];
  if (ids.length === 0) return 0;
  const trabajos: any[] = await conSistema(() => Job.findAll({ where: { id: { [Op.in]: ids } } as any, paranoid: false }));
  for (const trabajo of trabajos) {
    await retirarPedidosSinSentido(trabajo);
    await retirarPedidosDelTrabajoSinSentido(trabajo);
  }
  return trabajos.length;
}
