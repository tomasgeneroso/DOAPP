import { sePuedeReanudarDesdeModeracion } from "../../../shared/jobs/rotuloDeEstadoDePublicacion.js";
import express, { Response } from 'express';
import { protect } from '../../middleware/auth.js';
import { requireAdminRole, requireRole } from '../../middleware/permissions.js';
import { ROLES_QUE_MODERAN_PUBLICACIONES } from '../../../shared/admin/rolesDeModeracion.js';
import type { AuthRequest } from '../../types/index.js';
import { Job } from '../../models/sql/Job.model.js';
import { Contract } from '../../models/sql/Contract.model.js';
import { User } from '../../models/sql/User.model.js';
import { Payment } from '../../models/sql/Payment.model.js';
import { PaymentProof } from '../../models/sql/PaymentProof.model.js';
import { detalleDelPagoDeLaPublicacion } from '../../services/detalleDelPagoDeLaPublicacion.js';
import { registroDeMercadoPago } from '../../../shared/pagos/detalleDelPagoDeLaPublicacion.js';
import { Op, literal } from 'sequelize';
import { isValidUUID } from '../../utils/sanitizer.js';
import { logAudit } from '../../utils/auditLog.js';
import { AuditLog } from '../../models/sql/AuditLog.model.js';
import { conSistema } from '../../db/contextoRls.js';

const escapeLike = (s: string) => s.replace(/[%_\\]/g, '\\$&');
import { socketService } from '../../index.js';
import { cacheService } from '../../services/cacheService.js';

const router = express.Router();

/** Estados en los que una publicación ya salió y puede quedar «sin revisar» (spec 008, D14). */
const ESTADOS_PUBLICADOS_PARA_REVISAR = ['open', 'in_progress'];
/** «Sin revisar»: publicada, pagada y sin que un administrador la haya marcado revisada. */
const DONDE_SIN_REVISAR: any = { status: { [Op.in]: ESTADOS_PUBLICADOS_PARA_REVISAR }, reviewedAt: null, publicationPaid: true, deletedAt: null };

/**
 * GET /api/admin/jobs
 * Obtener lista de trabajos con filtros
 */
router.get(
  '/',
  protect,
  requireAdminRole,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { status, search, page = 1, limit = 50 } = req.query;

      const where: any = {};

      // Filtro por estado. Los trabajos ELIMINADOS no se borran: el equipo los ve siempre (marcados «Eliminado») y los filtra con «deleted»; los demás filtros los dejan afuera.
      if (status === 'deleted') {
        where.deletedAt = { [Op.ne]: null };
      } else if (status === 'sin_revisar') {
        // Spec 008 (D14): publicadas al pagar por Mercado Pago que ningún administrador revisó todavía.
        Object.assign(where, DONDE_SIN_REVISAR);
      } else if (status && status !== 'all') {
        where.status = status;
        where.deletedAt = null;
      }

      // Búsqueda por título, descripción, ID parcial o UUID relacionado
      if (search) {
        const searchStr = search as string;
        if (/^[0-9a-f-]{4,}$/i.test(searchStr)) {
          // UUID fragment: match job ID, clientId, or resolve via related contract
          const contractsForSearch = await Contract.findAll({
            where: { [Op.or]: [literal(`CAST("Contract"."id" AS TEXT) ILIKE '%${escapeLike(searchStr)}%'`)] },
            attributes: ['jobId'],
            limit: 10,
          }).catch(() => []);

          const conditions: any[] = [
            literal(`CAST("Job"."id" AS TEXT) ILIKE '%${escapeLike(searchStr)}%'`),
            literal(`CAST("Job"."client_id" AS TEXT) ILIKE '%${escapeLike(searchStr)}%'`),
          ];
          const contractJobIds = contractsForSearch.map(c => c.jobId).filter(Boolean);
          if (contractJobIds.length > 0) {
            conditions.push({ id: { [Op.in]: contractJobIds } });
          }
          where[Op.or] = conditions;
        } else {
          where[Op.or] = [
            { title: { [Op.iLike]: `%${searchStr}%` } },
            { description: { [Op.iLike]: `%${searchStr}%` } },
            { summary: { [Op.iLike]: `%${searchStr}%` } },
          ];
        }
      }

      const offset = (Number(page) - 1) * Number(limit);

      const { count, rows: jobs } = await Job.findAndCountAll({
        where,
        paranoid: false,
        include: [
          {
            model: User,
            as: 'client',
            attributes: ['id', 'name', 'email', 'avatar'],
          },
          {
            model: User,
            as: 'reviewer',
            attributes: ['id', 'name', 'email'],
            required: false,
          },
        ],
        order: [['createdAt', 'DESC']],
        limit: Number(limit),
        offset,
      });

      // Obtener los PaymentProofs para los jobs que tienen publicationPaymentId
      const jobsWithPaymentIds = jobs.filter(job => job.publicationPaymentId);
      const paymentIds = jobsWithPaymentIds.map(job => job.publicationPaymentId);

      // Buscar PaymentProofs asociados a estos pagos
      const paymentProofs = paymentIds.length > 0 ? await PaymentProof.findAll({
        where: {
          paymentId: { [Op.in]: paymentIds },
          isActive: true,
        },
        attributes: ['id', 'paymentId', 'fileUrl', 'fileType', 'fileName', 'status', 'uploadedAt'],
      }) : [];

      // El registro de la operación de Mercado Pago de cada fila (spec 008, D9: hace de comprobante).
      const pagosDeLasFilas = paymentIds.length > 0 ? await Payment.findAll({ where: { id: { [Op.in]: paymentIds } } }) : [];
      const registroPorPago = new Map<string, ReturnType<typeof registroDeMercadoPago>>();
      for (const pg of pagosDeLasFilas as any[]) registroPorPago.set(String(pg.id), registroDeMercadoPago(pg.toJSON()));
      // Medio y estado del pago de cada fila: con transferencia o Binance esperando aprobación, «Aprobar» pide el comprobante (spec 008, T18e).
      const pagoPorId = new Map<string, { medio: string; estado: string }>();
      for (const pg of pagosDeLasFilas as any[]) pagoPorId.set(String(pg.id), { medio: String(pg.paymentMethod), estado: String(pg.status) });

      // Crear mapa de paymentId -> paymentProof
      const proofsByPaymentId = new Map();
      for (const proof of paymentProofs) {
        proofsByPaymentId.set(proof.paymentId, proof);
      }

      // Agregar paymentProof a cada job
      const jobsWithProofs = jobs.map(job => {
        const jobData = job.toJSON();
        if (job.publicationPaymentId) jobData.registroMp = registroPorPago.get(String(job.publicationPaymentId)) ?? null;
        if (job.publicationPaymentId) jobData.pagoDeLaPublicacion = pagoPorId.get(String(job.publicationPaymentId)) ?? null;
        if (job.publicationPaymentId) {
          const proof = proofsByPaymentId.get(job.publicationPaymentId);
          if (proof) {
            jobData.paymentProof = {
              id: proof.id,
              fileUrl: proof.fileUrl,
              fileType: proof.fileType,
              fileName: proof.fileName,
              status: proof.status,
              uploadedAt: proof.uploadedAt,
            };
          }
        }
        return jobData;
      });

      res.json({
        success: true,
        data: jobsWithProofs,
        pagination: {
          total: count,
          page: Number(page),
          pages: Math.ceil(count / Number(limit)),
          limit: Number(limit),
        },
      });
    } catch (error: any) {
      console.error('Error fetching jobs:', error);
      res.status(500).json({
        success: false,
        message: error.message || 'Error al obtener publicaciones',
      });
    }
  }
);

/**
 * GET /api/admin/jobs/board
 * Panel de publicaciones vivas, con el estado real de cada una.
 *
 * El listado general de trabajos ordena por fecha y muestra el status de la
 * base, que no alcanza para operar: "open" es lo mismo para una publicación de
 * ayer con seis cotizaciones que para una de hace un mes que nadie miró. Lo que
 * un administrador necesita saber es cuál está trabada y por qué.
 *
 * Los estados se calculan acá y no se guardan en una columna a propósito:
 * dependen del tiempo, así que una columna estaría desactualizada apenas se
 * escribe y habría que mantenerla con un cron que puede fallar en silencio.
 */
router.get(
  '/board',
  protect,
  requireAdminRole,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { diasHabilesDesde, DIAS_HABILES_PARA_MARCAR_TRABADA } = await import(
        '../../services/quotePayment.js'
      );
      const { Proposal } = await import('../../models/sql/Proposal.model.js');

      const filtro = String(req.query.estado || 'todos');
      const limit = Math.min(Number(req.query.limit) || 100, 300);

      const jobs = await Job.findAll({
        where: { status: { [Op.in]: ['open', 'paused', 'pending_approval'] } },
        include: [{ model: User, as: 'client', attributes: ['id', 'name', 'email'], required: false }],
        order: [['createdAt', 'ASC']],
        limit,
      });

      // Cotizaciones por trabajo en una sola consulta: una por trabajo serían
      // cientos de idas a la base para pintar una tabla.
      const ids = jobs.map((j) => j.id);
      // Las cuenta como sistema: con RLS una propuesta es de quien la hizo y del cliente del trabajo, y el panel lo mira también soporte, que no es ninguno de los dos
      // (veía 0 cotizaciones en todas y los estados salían mal). La ruta ya exige un rol de administración.
      const propuestas = ids.length
        ? await conSistema(() => Proposal.findAll({
            where: { jobId: { [Op.in]: ids } },
            attributes: ['id', 'jobId', 'status'],
          }))
        : [];

      const porJob = new Map<string, { total: number; aceptadas: number }>();
      for (const p of propuestas as any[]) {
        const e = porJob.get(p.jobId) || { total: 0, aceptadas: 0 };
        e.total++;
        if (p.status === 'approved') e.aceptadas++;
        porJob.set(p.jobId, e);
      }

      const filas = jobs.map((job: any) => {
        const c = porJob.get(job.id) || { total: 0, aceptadas: 0 };
        const desde = job.resumedAt || job.createdAt;
        const dias = diasHabilesDesde(new Date(desde));
        const vencida = dias >= DIAS_HABILES_PARA_MARCAR_TRABADA && c.aceptadas === 0;

        /**
         * Los estados distinguen DOS cosas distintas, y confundirlas fue el
         * error de la primera version:
         *
         *   el plazo    ¿superó los días hábiles de control?
         *   el cuello   ¿nadie cotizó, o cotizaron y el cliente no eligió?
         *
         * La segunda es la que dice qué hacer. Si nadie cotizó, el problema
         * está en la publicación: precio fuera de mercado, descripción pobre,
         * categoría sin trabajadores. Si cotizaron y el cliente no eligió, el
         * problema es el cliente y hay que llamarlo. Son dos llamados
         * distintos a dos personas distintas.
         */
        let estado:
          | 'pausada_inactividad'
          | 'vencida_nadie_cotizo'
          | 'vencida_sin_elegir'
          | 'sin_cotizaciones'
          | 'esperando_aprobacion'
          | 'cancelacion_pendiente'
          | 'normal';

        // El cliente pidió cancelar mientras esperaba aprobación: sale de la
        // cola de aprobar y entra a esta. Va primero porque decide sobre las
        // demás: no se aprueba lo que el dueño ya no quiere.
        if (job.cancellationRequestedAt) estado = 'cancelacion_pendiente';
        else if (job.status === 'pending_approval') estado = 'esperando_aprobacion';
        // Pausada por la regla vieja de las publicaciones sin pagar (se borró con la spec 008): solo puede quedar alguna de antes.
        else if (job.pausedForInactivityAt) estado = 'pausada_inactividad';
        // Con la spec 008 toda publicación abierta está pagada: pasado el plazo no se pausa (pagar compra permanencia), se marca para llamar.
        else if (vencida) estado = c.total === 0 ? 'vencida_nadie_cotizo' : 'vencida_sin_elegir';
        // Dentro del plazo pero ya lleva días sin que nadie cotice: es el aviso
        // temprano, cuando todavía se puede corregir el precio o el texto.
        else if (c.total === 0 && dias >= 3) estado = 'sin_cotizaciones';
        else estado = 'normal';

        return {
          id: job.id,
          titulo: job.title,
          estadoBase: job.status,
          estado,
          precio: Number(job.price) || 0,
          pagada: !!job.publicationPaid,
          diasHabiles: dias,
          cotizaciones: c.total,
          cotizacionesAceptadas: c.aceptadas,
          publicadaEl: job.createdAt,
          reanudadaEl: job.resumedAt || null,
          cancelacionPedidaEl: job.cancellationRequestedAt || null,
          motivoCancelacion: job.cancellationReason || null,
          cliente: job.client
            ? { id: job.client.id, nombre: job.client.name, email: job.client.email }
            : null,
        };
      });

      let resultado = filtro === 'todos' ? filas : filas.filter((f) => f.estado === filtro);

      /**
       * El orden se aplica acá y no en la consulta.
       *
       * Dos de las columnas por las que uno quiere ordenar -- días hábiles y
       * cantidad de cotizaciones -- no existen como campo: se calculan después
       * de traer los datos. Ordenar en SQL sólo algunas y en memoria las otras
       * daría dos comportamientos distintos según la columna, que es peor que
       * ordenar todo igual.
       */
      const ordenarPor = String(req.query.ordenarPor || 'diasHabiles');
      const direccion = String(req.query.direccion || 'desc') === 'asc' ? 1 : -1;

      const ORDENABLES = new Set([
        'diasHabiles', 'cotizaciones', 'precio', 'titulo', 'publicadaEl', 'estado',
      ]);

      if (ORDENABLES.has(ordenarPor)) {
        resultado = [...resultado].sort((a: any, b: any) => {
          const x = a[ordenarPor];
          const y = b[ordenarPor];
          if (typeof x === 'string' && typeof y === 'string') {
            return x.localeCompare(y, 'es') * direccion;
          }
          return ((x ?? 0) - (y ?? 0)) * direccion;
        });
      }

      // Los totales se cuentan sobre todo lo traído, no sobre lo filtrado: si
      // no, el contador de un estado mostraría 0 al filtrar por otra
      // cosa y no se podría navegar entre estados.
      const resumen = filas.reduce<Record<string, number>>((acc, f) => {
        acc[f.estado] = (acc[f.estado] || 0) + 1;
        return acc;
      }, {});

      res.json({
        success: true,
        data: resultado,
        resumen,
        umbralDiasHabiles: DIAS_HABILES_PARA_MARCAR_TRABADA,
        orden: { ordenarPor, direccion: direccion === 1 ? 'asc' : 'desc' },
      });
    } catch (error: any) {
      console.error('Error armando el panel de publicaciones:', error);
      res.status(500).json({ success: false, message: error.message });
    }
  },
);

/**
 * GET /api/admin/jobs/panel?q=&estado=&limite=
 * El panel de publicaciones: UNA fila por publicación con su ESTADO FINAL, su CONTRATO y su PAGO, buscable por cualquier id vinculado (trabajador, cliente, pago,
 * contrato, publicación, retiro, propuesta, movimiento, disputa, ticket), por un pedazo de id, por el título o por el nombre o correo de una persona.
 * Qué dice cada rótulo: shared/admin/resumenDePublicacion.ts. Cómo se llega de un id a una publicación: services/vinculosDeId.ts.
 */
router.get(
  '/panel',
  protect,
  requireAdminRole,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { panelDePublicaciones } = await import('../../services/panelDePublicaciones.js');
      const r = await panelDePublicaciones({
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        estado: typeof req.query.estado === 'string' ? req.query.estado : undefined,
        limite: Number(req.query.limite) || undefined,
      });
      res.json({ success: true, data: r.filas, resumen: r.resumen, total: r.total, buscado: r.buscado });
    } catch (error: any) {
      console.error('Error armando el panel de publicaciones (vista general):', error);
      res.status(500).json({ success: false, message: error.message || 'Error al armar el panel de publicaciones' });
    }
  },
);

/**
 * GET /api/admin/jobs/stats
 * Obtener estadísticas de publicaciones
 */
router.get(
  '/stats',
  protect,
  requireAdminRole,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const [total, pending, approved, rejected, sinRevisar] = await Promise.all([
        Job.count(),
        Job.count({ where: { status: 'pending_approval' } }),
        Job.count({ where: { status: 'open' } }),
        Job.count({ where: { status: 'cancelled' } }),
        Job.count({ where: DONDE_SIN_REVISAR }),
      ]);

      res.json({
        success: true,
        data: {
          total,
          pending,
          approved,
          rejected,
          sinRevisar,
        },
      });
    } catch (error: any) {
      console.error('Error fetching job stats:', error);
      res.status(500).json({
        success: false,
        message: error.message || 'Error al obtener estadísticas',
      });
    }
  }
);

/**
 * GET /api/admin/jobs/:id/expediente
 * Todo lo de una publicación y su plata en un solo lugar: quién la creó, revisó, pausó o canceló; el pago que la respalda y quién lo confirmó;
 * los movimientos de saldo que generó y quién los hizo; contratos, postulaciones y auditoría, en una cronología y con alertas de lo que no cierra.
 */
router.get(
  '/:id/expediente',
  protect,
  requireRole('admin', 'super_admin', 'owner', 'support'),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUUID(id)) {
        res.status(400).json({ success: false, message: 'ID de publicación inválido' });
        return;
      }
      const { expedienteDePublicacion } = await import('../../services/expedienteDePublicacion.js');
      const expediente = await expedienteDePublicacion(id);
      if (!expediente) {
        res.status(404).json({ success: false, message: 'Publicación no encontrada' });
        return;
      }
      res.json({ success: true, data: expediente });
    } catch (error: any) {
      console.error('Error armando el expediente de la publicación:', error);
      res.status(500).json({ success: false, message: error.message });
    }
  },
);

/**
 * Marcar una alerta del expediente como EXPLICADA (regla del dueño, 2026-11-09): «esto se registró, pero fue de esta manera». Sirve para lo que el registro dice y no pasó
 * (una prueba, una devolución que nunca movió plata de verdad). NO borra ni corrige nada: no toca saldos, pagos ni asientos. Solo deja anotado quién, cuándo y por qué lo dio
 * por explicado; la alerta sigue a la vista, atenuada, con esa explicación. Si el saldo SÍ quedó de más, se corrige aparte con ajustarSaldo.
 *
 * Se guarda en el registro de auditoría, que solo se agrega: explicar y quitar la explicación son dos asientos. Solo alertas de nivel «alta» o «media».
 * POST /api/admin/jobs/:id/expediente/alertas/:codigo/explicar          { motivo }
 * POST /api/admin/jobs/:id/expediente/alertas/:codigo/quitar-explicacion { motivo }
 */
const MOTIVO_MINIMO_DE_EXPLICACION = 15;
for (const accion of ['explicar', 'quitar-explicacion'] as const) {
  router.post(
    `/:id/expediente/alertas/:codigo/${accion}`,
    protect,
    requireRole('admin', 'super_admin', 'owner'),
    async (req: AuthRequest, res: Response): Promise<void> => {
      try {
        const { id, codigo } = req.params;
        const motivo = String(req.body?.motivo ?? '').trim().replace(/\s+/g, ' ').slice(0, 500);
        if (!isValidUUID(id)) {
          res.status(400).json({ success: false, message: 'ID de publicación inválido' });
          return;
        }
        const { expedienteDePublicacion, explicacionesVigentes, CODIGOS_DE_ALERTA, ACCION_EXPLICAR_ALERTA, ACCION_QUITAR_EXPLICACION } = await import('../../services/expedienteDePublicacion.js');
        if (!(CODIGOS_DE_ALERTA as readonly string[]).includes(codigo)) {
          res.status(400).json({ success: false, message: 'Esa alerta no existe.' });
          return;
        }
        if (motivo.length < MOTIVO_MINIMO_DE_EXPLICACION) {
          res.status(400).json({
            success: false,
            message: `Escribí el motivo (al menos ${MOTIVO_MINIMO_DE_EXPLICACION} caracteres): queda anotado con tu nombre y es lo que va a leer quien mire este expediente después.`,
          });
          return;
        }
        const expediente = await expedienteDePublicacion(id);
        if (!expediente) {
          res.status(404).json({ success: false, message: 'Publicación no encontrada' });
          return;
        }
        const alerta = expediente.alertas.find((a) => a.codigo === codigo);
        if (!alerta) {
          res.status(404).json({ success: false, message: 'Esa alerta ya no está en este expediente (cambió algo): recargá la pantalla.' });
          return;
        }
        const explicando = accion === 'explicar';
        if (explicando && alerta.nivel === 'info') {
          res.status(400).json({ success: false, message: 'Las alertas de tipo «dato» no piden nada: no hace falta explicarlas.' });
          return;
        }
        if (explicando && alerta.explicada) {
          res.status(409).json({ success: false, message: 'Esa alerta ya está explicada. Si querés cambiar la explicación, quitala y volvé a explicarla.' });
          return;
        }
        if (!explicando && !alerta.explicada) {
          res.status(409).json({ success: false, message: 'Esa alerta no tiene una explicación para quitar.' });
          return;
        }

        await logAudit({
          req,
          action: explicando ? ACCION_EXPLICAR_ALERTA : ACCION_QUITAR_EXPLICACION,
          category: 'payment',
          severity: 'high',
          description: explicando
            ? `Se marcó como explicada la alerta «${alerta.titulo}» de la publicación: ${motivo}`
            : `Se quitó la explicación de la alerta «${alerta.titulo}» de la publicación: ${motivo}`,
          targetModel: 'Job',
          targetId: id,
          // Lo que decía la alerta en ese momento queda guardado: el texto cambia con los números, y esto es lo que la persona estaba dando por explicado.
          metadata: { codigo, motivo, nivel: alerta.nivel, tituloDeLaAlerta: alerta.titulo, detalleDeLaAlerta: alerta.detalle, ...(explicando ? {} : { explicacionAnterior: alerta.explicada }) },
        });

        // `logAudit` no propaga sus errores: acá el asiento ES la explicación, así que se comprueba que quedó escrito antes de decir que se hizo.
        const vigentes = await explicacionesVigentes(id);
        if (vigentes.has(codigo) !== explicando) {
          res.status(500).json({ success: false, message: 'No se pudo anotar la explicación en el registro. No se cambió nada: probá de nuevo.' });
          return;
        }
        res.json({
          success: true,
          message: explicando ? 'Quedó anotado como explicado. La alerta sigue a la vista con tu explicación; no se tocó ningún saldo ni pago.' : 'Se quitó la explicación: la alerta vuelve a figurar como pendiente.',
        });
      } catch (error: any) {
        console.error('Error anotando la explicación de una alerta:', error);
        res.status(500).json({ success: false, message: error.message });
      }
    },
  );
}

/**
 * PUT /api/admin/jobs/:id/status
 * Actualizar estado de una publicación (aprobar/rechazar)
 */
router.put(
  '/:id/status',
  protect,
  // Aprobar, rechazar y cancelar una publicación mueve plata (liquida la cancelación): no es para
  // cualquier rol administrativo (marketing, soporte, dpo...).
  requireRole(...ROLES_QUE_MODERAN_PUBLICACIONES),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { status, rejectedReason } = req.body;

      if (!status || !['approved', 'rejected', 'cancelled'].includes(status)) {
        res.status(400).json({
          success: false,
          message: "Estado inválido. Debe ser 'approved', 'rejected' o 'cancelled' (aprobar el pedido de cancelación del cliente)",
        });
        return;
      }

      const job = await Job.findByPk(id, {
        include: [
          {
            model: User,
            as: 'client',
            attributes: ['id', 'name', 'email'],
          },
        ],
      });

      if (!job) {
        res.status(404).json({
          success: false,
          message: 'Publicación no encontrada',
        });
        return;
      }

      /**
       * Sólo se aprueba lo que está esperando aprobación. Antes se podía "aprobar" un borrador, un trabajo
       * sin pagar la publicación, uno pausado o uno ya terminado, y quedaba publicado (status 'open').
       * Rechazar no aplica a lo que ya terminó.
       */
      if (status === 'approved' && String(job.status) !== 'pending_approval') {
        res.status(409).json({
          success: false,
          code: 'JOB_NOT_PENDING_APPROVAL',
          message: `Sólo se aprueba una publicación pendiente de aprobación; ésta está en "${job.status}".`,
        });
        return;
      }
      /**
       * Spec 008, criterio 11: sin el pago confirmado no se publica. Con una transferencia, la publicación espera aprobación desde que el
       * cliente sube el comprobante, pero el dinero no está visto hasta que un administrador aprueba ese comprobante (y aprobarlo ya la
       * publica). Mercado Pago con el freno encendido y el saldo llegan acá ya pagados.
       */
      if (status === 'approved' && !(job as any).publicationPaid) {
        res.status(409).json({
          success: false,
          code: 'PAGO_SIN_APROBAR',
          message: 'El pago de esta publicación todavía no está aprobado. Revisá y aprobá el comprobante en Pagos pendientes: al aprobarlo, la publicación se publica.',
        });
        return;
      }
      if (status === 'rejected' && ['completed', 'cancelled'].includes(String(job.status))) {
        res.status(409).json({
          success: false,
          code: 'JOB_ALREADY_CLOSED',
          message: `Una publicación "${job.status}" ya no se rechaza.`,
        });
        return;
      }

      /**
       * No se aprueba lo que el dueño ya pidió cancelar. Si el admin quiere
       * publicarlo igual, primero tiene que hablar con el cliente; acá no hay
       * atajo.
       */
      if (status === 'approved' && (job as any).cancellationRequestedAt) {
        res.status(409).json({
          success: false,
          message: 'El cliente pidió cancelar esta publicación antes de que se apruebe. Aprobá la cancelación (status: "cancelled") en vez de publicarla.',
        });
        return;
      }
      if (status === 'cancelled' && !(job as any).cancellationRequestedAt) {
        res.status(400).json({
          success: false,
          message: 'Este trabajo no tiene un pedido de cancelación del cliente. Para darlo de baja usá "rejected".',
        });
        return;
      }
      // Rechazar sin decir por que deja al cliente adivinando y al equipo sin
      // registro. El motivo lo lee el cliente en la notificacion y queda en el
      // trabajo (rejectedReason) y en el libro.
      if (status === 'rejected' && String(rejectedReason || '').trim().length < 10) {
        res.status(400).json({
          success: false,
          message: 'Para rechazar una publicación hay que escribir el motivo (10 caracteres o más). El cliente lo va a leer.',
        });
        return;
      }

      const newStatus: any = status === 'approved' ? 'open' : 'cancelled';
      const previousStatus = job.status;
      const estabaAprobada = previousStatus !== 'pending_approval';

      await job.update({
        status: newStatus,
        rejectedReason: status === 'rejected' ? rejectedReason : null,
        reviewedBy: req.user.id,
        reviewedAt: new Date(),
        ...(status !== 'approved'
          ? { cancelledAt: new Date(), cancelledById: status === 'cancelled' ? job.clientId : req.user.id, cancelledByRole: status === 'cancelled' ? 'owner' : 'admin' }
          : {}),
      });

      // El muro público se guarda en memoria un minuto: sin esto, una publicación recién aprobada no aparece hasta que pasa.
      cacheService.delPattern('jobs:*');

      // D-QA-02: «No lo sé aún» se revisa ahora para este trabajo (vencida → se cancela sola; vence en menos de una hora → aviso al admin).
      let revisionDelFin: { suspendida: boolean; avisoAlAdmin: string | null } = { suspendida: false, avisoAlAdmin: null };
      if (status === 'approved') {
        const { revisarElFinAlPublicar } = await import('../../jobs/suspendFlexibleEndDateJobs.js');
        revisionDelFin = await revisarElFinAlPublicar(job);
      }

      /**
       * La plata. Rechazar una publicación pagada la dejaba en "cancelled" con
       * el dinero en escrow para siempre; aprobar la cancelación del cliente
       * no existía. Los dos casos son T&C 9.1 si nunca se aprobó: vuelve
       * precio y comisión como saldo (el procesamiento ya se fue a la
       * pasarela). Si ya estaba aprobada y el admin la da de baja, rige 9.2/9.3.
       */
      let liquidacion: any = null;
      let resultadoLiquidacion: any = null;
      let mensajeDeCancelacion: (liq: any, titulo?: string, pendienteHasta?: string | null) => string = () => '';
      if (status !== 'approved' && (job as any).publicationPaid) {
        const { liquidarCancelacionDePublicacion, mensajeDeCancelacion: mdc } = await import('../../services/jobCancellation.js');
        mensajeDeCancelacion = mdc;
        const horas = (new Date(job.startDate).getTime() - Date.now()) / 3_600_000;
        /**
         * Por dónde sale la plata. El cliente lo eligió al pedir la cancelación
         * (queda en `cancellationRefundPreference`); el admin puede forzarlo
         * mandando `salida`, por ejemplo cuando el cliente escribe pidiendo lo
         * contrario de lo que había marcado.
         */
        const salida =
          req.body?.salida === 'devolucion' || req.body?.salida === 'saldo'
            ? req.body.salida
            : (job as any).cancellationRefundPreference === 'devolucion'
              ? 'devolucion'
              : 'saldo';
        const r = await liquidarCancelacionDePublicacion(job, {
          aprobada: estabaAprobada,
          horasHastaInicio: horas,
          actor: { id: String(req.user.id), tipo: 'admin' },
          motivo: status === 'rejected' ? (rejectedReason || 'rechazada por admin') : (job.cancellationReason || 'cancelación pedida por el cliente'),
          salida,
        });
        liquidacion = r.liq;
        resultadoLiquidacion = { salida: r.salida, devueltoPorMp: r.devueltoPorMp, problemas: r.errores, plataMovida: r.plataMovida, pendienteHasta: r.pendienteHasta };
      }

      void logAudit({
        req, action: `job.${status}`, category: 'contract',
        severity: status === 'approved' ? 'low' : 'medium',
        description: `${status === 'approved' ? 'Aprobó' : status === 'rejected' ? 'Rechazó' : 'Aprobó la cancelación pedida por el cliente de'} la publicación "${job.title}"${status === 'rejected' && rejectedReason ? ` (motivo: ${rejectedReason})` : ''}`,
        targetModel: 'Job', targetId: job.id, targetIdentifier: job.title,
        metadata: { previousStatus, newStatus, rejectedReason: rejectedReason || null, liquidacion },
      });

      // Refetch job with associations for socket notification
      const updatedJob = await Job.findByPk(id, {
        include: [
          { model: User, as: 'client', attributes: ['id', 'name', 'email', 'avatar'] },
          { model: User, as: 'reviewer', attributes: ['id', 'name', 'email'], required: false },
        ],
      });

      // Send real-time notifications
      if (updatedJob) {
        // Notify job owner
        socketService.notifyJobUpdate(job.id, job.clientId, {
          // H-08: aprobada pero cancelada en el momento por falta de fecha de fin: no se anuncia como aprobada.
          action: status === 'approved' ? (revisionDelFin.suspendida ? 'suspended' : 'approved') : 'rejected',
          job: updatedJob.toJSON(),
        });

        // Notify admin panel and all job listings
        socketService.notifyJobStatusChanged(updatedJob.toJSON(), previousStatus);
      }

      // Create notification for job owner. H-08 (informe del 12/12): si al aprobarla se canceló sola por falta de fecha de fin, quien publicó ya
      // recibió ese aviso (suspenderPorFaltaDeFin); decirle además «aprobada y ya está visible» se contradice con su estado.
      const { Notification } = await import('../../models/sql/Notification.model.js');
      if (!revisionDelFin.suspendida) await Notification.create({
        recipientId: job.clientId,
        title: status === 'approved' ? 'Publicación aprobada' : status === 'rejected' ? 'Publicación rechazada' : 'Cancelación aprobada',
        message: (() => {
          if (status === 'approved') return `Tu publicación "${job.title}" ha sido aprobada y ya está visible.`;
          // Si salió por Mercado Pago, el mensaje de saldo no aplica: la plata
          // no quedó en la app, está volviendo a su medio de pago.
          // Si la plata quedó para revisión (el pago no se pudo comprobar) NO se le dice que ya la tiene.
          const plata = !liquidacion
            ? ''
            : resultadoLiquidacion?.plataMovida === false && liquidacion.aCliente > 0
              ? ' Todavía no pudimos acreditar tu dinero: administración lo está revisando y te avisamos apenas esté.'
              : resultadoLiquidacion?.salida === 'devolucion'
              ? ` Se devolvieron $${Number(resultadoLiquidacion.devueltoPorMp).toLocaleString('es-AR')} al medio con que pagaste; según el banco puede tardar unos días.`
              : ` ${mensajeDeCancelacion(liquidacion, undefined, resultadoLiquidacion?.pendienteHasta)}`;
          return status === 'rejected'
            ? `Tu publicación "${job.title}" fue rechazada y quedó cancelada. Motivo: ${rejectedReason}.${plata}`
            : `Se aprobó tu pedido de cancelar "${job.title}".${plata}`;
        })(),
        type: status === 'approved' ? 'success' : 'warning',
        category: 'jobs',
        relatedId: job.id,
        relatedModel: 'Job',
        actionText: 'Ver trabajo',
        data: { jobId: job.id },
      });

      // Send real-time notification
      // La notificación llega en vivo sola: la engancha el modelo (services/avisosPorCambios.ts).

      res.json({
        success: true,
        message: status === 'approved'
          ? revisionDelFin.suspendida
            ? 'Publicación aprobada, pero se canceló sola en el momento: no tiene fecha de fin y el plazo para cargarla ya venció.'
            : 'Publicación aprobada'
          : `${status === 'rejected' ? 'Publicación rechazada' : 'Cancelación aprobada'} y ${resultadoLiquidacion?.pendienteHasta ? 'devolución a favor del cliente, pendiente de liquidar hasta que Mercado Pago libere el pago' : 'saldo devuelto al cliente'}`,
        data: updatedJob,
        liquidacion,
        ...(resultadoLiquidacion || {}),
        // D-QA-02: el plazo de la fecha de fin, revisado en el momento de aprobar.
        avisoAlAdmin: revisionDelFin.avisoAlAdmin,
        canceladaPorFaltaDeFin: revisionDelFin.suspendida,
      });
    } catch (error: any) {
      console.error('Error updating job status:', error);
      res.status(500).json({
        success: false,
        message: error.message || 'Error al actualizar estado',
      });
    }
  }
);

/**
 * PUT /api/admin/jobs/:id/action
 * Ejecutar acción sobre una publicación (pausar/reanudar/cancelar)
 */
router.put(
  '/:id/action',
  protect,
  requireRole(...ROLES_QUE_MODERAN_PUBLICACIONES),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { action, reason, permanent } = req.body;

      if (!action || !['pause', 'resume', 'cancel'].includes(action)) {
        res.status(400).json({
          success: false,
          message: "Acción inválida. Debe ser 'pause', 'resume' o 'cancel'",
        });
        return;
      }

      const job = await Job.findByPk(id, {
        include: [
          {
            model: User,
            as: 'client',
            attributes: ['id', 'name', 'email'],
          },
        ],
      });

      if (!job) {
        res.status(404).json({
          success: false,
          message: 'Publicación no encontrada',
        });
        return;
      }

      let newStatus: string;
      let message: string;
      let notificationMessage: string;

      switch (action) {
        case 'pause':
          if (job.status === 'paused' || job.status === 'suspended') {
            res.status(400).json({ success: false, message: 'La publicación ya está pausada' });
            return;
          }
          newStatus = 'paused';
          message = 'Publicación pausada exitosamente';
          notificationMessage = reason
            ? `Tu publicación "${job.title}" ha sido pausada por el administrador. Razón: ${reason}`
            : `Tu publicación "${job.title}" ha sido pausada por el administrador.`;
          // Guardar estado anterior para poder reanudar
          await job.update({
            status: newStatus,
            pausedByAdmin: true,
            previousStatus: job.status,
            rejectedReason: reason || null,
            reviewedBy: req.user.id,
            reviewedAt: new Date(),
          });
          break;

        case 'resume':
          // Las pausadas por un administrador (y las que antes quedaban como `suspended` con estado anterior).
          if (!sePuedeReanudarDesdeModeracion(job)) {
            res.status(400).json({ success: false, message: 'Solo se pueden reanudar publicaciones pausadas por un administrador' });
            return;
          }
          newStatus = job.previousStatus || 'open';
          message = 'Publicación reanudada exitosamente';
          notificationMessage = `Tu publicación "${job.title}" ha sido reanudada por el administrador.`;
          await job.update({
            status: newStatus,
            pausedByAdmin: false,
            previousStatus: null,
            rejectedReason: null,
            reviewedBy: req.user.id,
            reviewedAt: new Date(),
          });
          break;

        case 'cancel':
          if (job.status === 'cancelled') {
            res.status(400).json({ success: false, message: 'La publicación ya está cancelada' });
            return;
          }
          if (!reason) {
            res.status(400).json({ success: false, message: 'Debe proporcionar una razón para cancelar' });
            return;
          }
          newStatus = 'cancelled';
          message = permanent
            ? 'Publicación cancelada definitivamente'
            : 'Publicación cancelada exitosamente';
          notificationMessage = permanent
            ? `Tu publicación "${job.title}" ha sido cancelada definitivamente por el administrador y no podrá ser editada. Razón: ${reason}`
            : `Tu publicación "${job.title}" ha sido cancelada por el administrador. Puedes editarla y reenviarla para aprobación. Razón: ${reason}`;
          await job.update({
            status: newStatus,
            cancellationReason: reason,
            cancelledAt: new Date(),
            permanentlyCancelled: permanent === true,
            reviewedBy: req.user.id,
            reviewedAt: new Date(),
          });
          break;

        default:
          res.status(400).json({ success: false, message: 'Acción no válida' });
          return;
      }

      void logAudit({
        req, action: `job.${action}`, category: 'contract',
        severity: action === 'cancel' ? 'medium' : 'low',
        description: `${action === 'pause' ? 'Pausó' : action === 'resume' ? 'Reanudó' : 'Canceló'} la publicación "${job.title}"${reason ? ` (motivo: ${reason})` : ''}${action === 'cancel' && permanent ? ' [definitiva]' : ''}`,
        targetModel: 'Job', targetId: job.id, targetIdentifier: job.title,
        metadata: { action, newStatus, reason: reason || null, permanent: permanent === true },
      });

      // Crear notificación para el usuario
      const { Notification } = await import('../../models/sql/Notification.model.js');
      await Notification.create({
        recipientId: job.clientId,
        title: action === 'cancel' ? 'Publicación cancelada' : action === 'pause' ? 'Publicación pausada' : 'Publicación reanudada',
        message: notificationMessage,
        type: action === 'cancel' ? 'warning' : 'info',
        category: 'system',
        relatedId: job.id,
        relatedModel: 'Job',
      });

      // Refetch job with associations for socket notification
      const updatedJob = await Job.findByPk(id, {
        include: [
          { model: User, as: 'client', attributes: ['id', 'name', 'email', 'avatar'] },
          { model: User, as: 'reviewer', attributes: ['id', 'name', 'email'], required: false },
        ],
      });

      // Send real-time notifications
      if (updatedJob) {
        const previousStatus = action === 'resume' ? 'paused' : job.status;

        // Notify job owner
        socketService.notifyJobUpdate(job.id, job.clientId, {
          action: action,
          job: updatedJob.toJSON(),
        });

        // Notify admin panel and all job listings
        socketService.notifyJobStatusChanged(updatedJob.toJSON(), previousStatus);
      }

      res.json({
        success: true,
        message,
        data: updatedJob || job,
      });
    } catch (error: any) {
      console.error('Error executing job action:', error);
      res.status(500).json({
        success: false,
        message: error.message || 'Error al ejecutar acción',
      });
    }
  }
);

/**
 * PUT /api/admin/jobs/:id/mark-reviewed
 * «Marcar revisada» (spec 008, D14): una publicación que salió sola al pagar por Mercado Pago deja la lista «sin revisar». Queda quién y cuándo
 * en la publicación y un asiento en la auditoría. Reemplaza «Marcarme como revisor», que se podía desmarcar y no dejaba rastro.
 * Si ya estaba revisada no se pisa a quien la revisó ni se repite el asiento. Si «no está bien», se pausa o se rechaza con lo que ya existe.
 */
router.put(
  '/:id/mark-reviewed',
  protect,
  requireRole(...ROLES_QUE_MODERAN_PUBLICACIONES),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUUID(id)) {
        res.status(400).json({ success: false, message: 'ID inválido' });
        return;
      }
      const job: any = await Job.findByPk(id);
      if (!job) {
        res.status(404).json({ success: false, message: 'Publicación no encontrada' });
        return;
      }
      if (job.reviewedAt) {
        res.json({ success: true, yaEstabaRevisada: true, reviewedAt: job.reviewedAt, reviewedBy: job.reviewedBy });
        return;
      }
      if (!ESTADOS_PUBLICADOS_PARA_REVISAR.includes(String(job.status))) {
        res.status(409).json({
          success: false,
          code: 'NO_ESTA_PUBLICADA',
          message: 'Solo se marca revisada una publicación que ya salió. Una que espera aprobación se aprueba o se rechaza.',
        });
        return;
      }
      const ahora = new Date();
      const [cambiados] = await Job.update(
        { reviewedAt: ahora, reviewedBy: req.user.id } as any,
        { where: { id, reviewedAt: null } as any },
      );
      if (cambiados === 0) {
        await job.reload();
        res.json({ success: true, yaEstabaRevisada: true, reviewedAt: job.reviewedAt, reviewedBy: job.reviewedBy });
        return;
      }
      await logAudit({
        req, action: 'job.reviewed', category: 'contract', severity: 'low',
        description: `Marcó revisada la publicación "${job.title}"`,
        targetModel: 'Job', targetId: String(job.id), targetIdentifier: job.title,
        metadata: { status: job.status, publicationPaymentId: job.publicationPaymentId ?? null },
      });
      res.json({ success: true, yaEstabaRevisada: false, reviewedAt: ahora, reviewedBy: req.user.id, reviewer: { id: req.user.id, name: req.user.name } });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }
);

/**
 * GET /api/admin/jobs/:id/payment
 * Publication payment + proof details for a job (admin view on the publication page)
 */
router.get(
  '/:id/payment',
  protect,
  requireRole('admin', 'super_admin', 'owner', 'support'),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUUID(id)) {
        res.status(400).json({ success: false, message: 'ID inválido' });
        return;
      }

      const job = await Job.findByPk(id, {
        include: [{ model: User, as: 'client', attributes: ['id', 'name', 'email', 'avatar'] }],
      });
      if (!job) {
        res.status(404).json({ success: false, message: 'Trabajo no encontrado' });
        return;
      }

      let payment: any = null;
      let proof: any = null;
      if (job.publicationPaymentId) {
        const p = await Payment.findByPk(job.publicationPaymentId);
        if (p) {
          payment = {
            id: p.id,
            status: p.status,
            amount: Number((p as any).amount) || 0,
            platformFee: Number((p as any).platformFee) || 0,
            platformFeePercentage: Number((p as any).platformFeePercentage) || 0,
            paymentType: (p as any).paymentType,
            paymentMethod: (p as any).paymentMethod,
            mercadopagoPaymentId: (p as any).mercadopagoPaymentId,
            description: (p as any).description,
            createdAt: p.createdAt,
          };
          const pr = await PaymentProof.findOne({
            where: { paymentId: p.id, isActive: true },
            order: [['uploadedAt', 'DESC']],
          });
          if (pr) {
            proof = {
              id: pr.id,
              fileUrl: pr.fileUrl,
              fileType: pr.fileType,
              fileName: pr.fileName,
              status: pr.status,
              uploadedAt: pr.uploadedAt,
            };
          }
        }
      }

      // Cuándo y cómo se aprobó el pago y el trabajo (automático o por un administrador), con nombres: es la vista del equipo.
      const { detalle } = await detalleDelPagoDeLaPublicacion(job, { verNombres: true });

      res.json({
        success: true,
        data: {
          detalle,
          jobId: job.id,
          status: job.status,
          price: Number(job.price) || 0,
          publicationPaid: job.publicationPaid,
          publicationPaymentId: job.publicationPaymentId || null,
          client: (job as any).client || null,
          payment,
          proof,
        },
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }
);

/**
 * DELETE /api/admin/jobs/:id/permanent
 * Borrar de verdad un trabajo que su dueño ya eliminó (pedido del dueño, 2026-11-23: «nunca borrarse a menos que admin elimine ingresando el nombre del contrato y razón de
 * eliminación»). Pide el nombre exacto del trabajo y un motivo, y deja el asiento en el registro ANTES de borrar con una foto de lo que se borra.
 */
router.delete(
  '/:id/permanent',
  protect,
  requireRole('owner', 'super_admin', 'admin'),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUUID(id)) {
        res.status(400).json({ success: false, message: 'ID de trabajo inválido' });
        return;
      }
      const job = await Job.findByPk(id, { paranoid: false });
      if (!job) {
        res.status(404).json({ success: false, message: 'Trabajo no encontrado' });
        return;
      }
      if (!job.deletedAt) {
        res.status(409).json({ success: false, code: 'NO_ESTA_ELIMINADO', message: 'Solo se borra de verdad un trabajo que su dueño ya eliminó.' });
        return;
      }
      const nombre = String(req.body?.nombre ?? '').trim();
      const motivo = String(req.body?.motivo ?? '').trim();
      if (nombre !== String(job.title).trim()) {
        res.status(400).json({ success: false, code: 'NOMBRE_NO_COINCIDE', message: 'Para confirmar, escribí el nombre del trabajo tal cual está.' });
        return;
      }
      if (motivo.length < 15) {
        res.status(400).json({ success: false, code: 'MOTIVO_CORTO', message: 'Escribí el motivo de la eliminación definitiva (15 caracteres o más).' });
        return;
      }

      // El asiento va primero y se comprueba que quedó escrito: lo que se borra de verdad no se puede reconstruir.
      await logAudit({
        req,
        action: 'job.permanent_delete',
        category: 'system',
        severity: 'critical',
        description: `Se eliminó definitivamente el trabajo «${job.title}» (lo había eliminado su dueño). Motivo: ${motivo}`,
        targetModel: 'Job',
        targetId: String(job.id),
        targetIdentifier: job.title,
        metadata: { motivo, nombre, foto: job.toJSON(), eliminadoEl: job.deletedAt, eliminadoPor: job.deletedBy ?? null },
      });
      const anotado = await AuditLog.count({ where: { action: 'job.permanent_delete', targetId: String(job.id) } as any });
      if (anotado === 0) {
        res.status(500).json({ success: false, message: 'No se pudo anotar la eliminación en el registro. No se borró nada: probá de nuevo.' });
        return;
      }

      try {
        await job.destroy({ force: true });
      } catch (error: any) {
        res.status(409).json({ success: false, code: 'TIENE_DATOS_VINCULADOS', message: 'El trabajo tiene pagos o movimientos vinculados y no se puede borrar de verdad. Queda guardado como eliminado.', detalle: error?.message });
        return;
      }
      cacheService.delPattern('jobs:*');
      res.json({ success: true, message: 'Trabajo eliminado definitivamente. Quedó anotado en el registro.' });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || 'Error del servidor' });
    }
  },
);

/**
 * Registrar la transferencia de una publicación que no tiene ningún pago (QA de staging, caso 7; pedido del dueño, 2026-12-21).
 * GET: el costo que se registraría (el mismo que le cobra la pantalla de pago al cliente), sin crear nada.
 * POST: crea el pago por transferencia esperando el comprobante; después se aprueba con «Aprobar con comprobante» (T18e).
 * Los mismos roles que aprueban pagos. Queda en la historia de la publicación quién lo registró.
 */
router.get('/:id/transferencia', protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!isValidUUID(req.params.id)) { res.status(400).json({ success: false, message: 'ID de publicación inválido' }); return; }
    const { verCostoParaRegistrar } = await import('../../services/transferenciaRegistradaPorElPanel.js');
    res.json({ success: true, data: await verCostoParaRegistrar(String(req.params.id)) });
  } catch (e: any) {
    res.status(e?.estado || 500).json({ success: false, ...(e?.code ? { code: e.code } : {}), message: e?.message || 'No se pudo calcular el costo' });
  }
});

router.post('/:id/transferencia', protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!isValidUUID(req.params.id)) { res.status(400).json({ success: false, message: 'ID de publicación inválido' }); return; }
    const { registrarTransferencia } = await import('../../services/transferenciaRegistradaPorElPanel.js');
    const r = await registrarTransferencia(String(req.params.id), String(req.user!.id));
    await logAudit({
      req, action: 'payment.transfer_registered', category: 'payment', severity: 'medium',
      description: `Registró la transferencia de "${r.titulo}" por $${r.costo.total.toLocaleString('es-AR')} (pago ${r.paymentId})`,
      targetModel: 'Job', targetId: String(req.params.id), targetIdentifier: r.titulo,
      metadata: { paymentId: r.paymentId, ...r.costo },
    });
    res.status(201).json({ success: true, data: { paymentId: r.paymentId, ...r.costo } });
  } catch (e: any) {
    res.status(e?.estado || 500).json({ success: false, ...(e?.code ? { code: e.code } : {}), message: e?.message || 'No se pudo registrar la transferencia' });
  }
});

export default router;
