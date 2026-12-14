import { normalizarIdDeBusqueda, codigoDelTrabajo } from "../../../shared/chat/avisosDelContrato.js";
import { rotuloDeEstadoDePublicacion } from "../../../shared/jobs/rotuloDeEstadoDePublicacion.js";
import express, { Response } from "express";
import { protect, AuthRequest } from "../../middleware/auth.js";
import { requireRole } from "../../middleware/permissions.js";
import { Job } from "../../models/sql/Job.model.js";
import { Contract } from "../../models/sql/Contract.model.js";
import { Payment } from "../../models/sql/Payment.model.js";
import { WithdrawalRequest } from "../../models/sql/WithdrawalRequest.model.js";
import { User } from "../../models/sql/User.model.js";
import { Op, literal } from "sequelize";
import { isValidUUID } from "../../utils/sanitizer.js";

const router = express.Router();

// Escape special LIKE characters to avoid SQL injection via ILIKE
// También se duplican las comillas simples: sin eso, un texto con «'» salía de la cadena SQL (inyección, auditoría 2026-11-24).
const escapeLike = (s: string) => s.replace(/[%_\\]/g, '\\$&').replace(/'/g, "''");

// Build a condition that matches UUID column partially (case-insensitive)
const uuidLike = (colName: string, search: string) =>
  literal(`CAST(${colName} AS TEXT) ILIKE '%${escapeLike(search)}%'`);

/**
 * Global admin search by ID (full UUID or partial)
 * GET /api/admin/search?id=<query>
 * Returns all matching records across Job, Contract, Payment, WithdrawalRequest, User
 */
router.get("/", protect, requireRole('admin', 'super_admin', 'owner'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.query;

    if (!id || typeof id !== 'string' || !id.trim()) {
      res.status(400).json({ success: false, message: "Se requiere un ID para buscar" });
      return;
    }

    const searchStr = normalizarIdDeBusqueda(id);

    if (searchStr.length < 4) {
      res.status(400).json({ success: false, message: "El ID debe tener al menos 4 caracteres" });
      return;
    }
    // Un id (o un pedazo de id) son solo letras de la a a la f, números y guiones: cualquier otra cosa no es un id y no llega a la consulta.
    if (!/^[0-9a-f-]{4,36}$/i.test(searchStr)) {
      res.status(400).json({ success: false, message: "Escribí un id: solo números, letras de la A a la F y guiones" });
      return;
    }

    const isFullUUID = isValidUUID(searchStr);

    const results: any = {
      job: null,
      contracts: [],
      payments: [],
      withdrawal: null,
      users: [],
    };

    // Helper to dedupe by id
    const addUnique = (arr: any[], item: any) => {
      if (item && !arr.find((r: any) => r.id === item.id)) arr.push(item);
    };

    const contractIncludes = [
      { model: User, as: 'client', attributes: ['id', 'name', 'email'] },
      { model: User, as: 'doer', attributes: ['id', 'name', 'email'] },
      { model: Job, as: 'job', attributes: ['id', 'title', 'status'] },
    ];

    const paymentIncludes = [
      { model: User, as: 'payer', attributes: ['id', 'name', 'email'] },
      { model: User, as: 'recipient', attributes: ['id', 'name', 'email'] },
    ];

    // ── JOB ──────────────────────────────────────────────
    let jobs = await Job.findAll({
      where: {
        [Op.or]: [
          uuidLike('"Job"."id"', searchStr),
          ...(isFullUUID ? [{ publicationPaymentId: searchStr }] : []),
        ],
      },
      include: [{ model: User, as: 'client', attributes: ['id', 'name', 'email'] }],
      limit: 5,
    }).catch((e: any) => { console.error('[búsqueda global] una de las búsquedas falló:', e?.message); return []; });
    if (/^[0-9a-f]{8}$/.test(searchStr)) {
      const prefijos = await Job.findAll({
        where: literal(`CAST("Job"."id" AS TEXT) ILIKE '${escapeLike(searchStr)}%'`),
        include: [{ model: User, as: 'client', attributes: ['id', 'name', 'email'] }],
        limit: 2,
      });
      if (prefijos.length) jobs = prefijos;
    }
    if (jobs.length > 0) {
      const matchingCode = jobs.filter(j => codigoDelTrabajo(j.id).toLowerCase() === searchStr);
      if (matchingCode.length > 1) {
        res.status(409).json({ success: false, message: 'Más de una publicación coincide con ese código. Usá el UUID completo.' });
        return;
      }
      const job = matchingCode[0] || jobs[0];
      results.job = { ...job.toJSON(), statusLabel: rotuloDeEstadoDePublicacion(job) };
    }

    // ── CONTRACT ─────────────────────────────────────────
    const contracts = await Contract.findAll({
      where: {
        [Op.or]: [
          uuidLike('"Contract"."id"', searchStr),
          uuidLike('"Contract"."job_id"', searchStr),
          uuidLike('"Contract"."client_id"', searchStr),
          uuidLike('"Contract"."doer_id"', searchStr),
        ],
      },
      include: contractIncludes,
      limit: 10,
    }).catch((e: any) => { console.error('[búsqueda global] una de las búsquedas falló:', e?.message); return []; });
    contracts.forEach(c => addUnique(results.contracts, c));

    // If we found a job, also get its contracts
    if (results.job) {
      const byJob = await Contract.findAll({
        where: { jobId: results.job.id },
        include: contractIncludes,
        limit: 10,
      }).catch((e: any) => { console.error('[búsqueda global] una de las búsquedas falló:', e?.message); return []; });
      byJob.forEach(c => addUnique(results.contracts, c));
    }

    // ── PAYMENT ───────────────────────────────────────────
    const payments = await Payment.findAll({
      where: {
        [Op.or]: [
          uuidLike('"Payment"."id"', searchStr),
          uuidLike('"Payment"."contract_id"', searchStr),
          uuidLike('"Payment"."payer_id"', searchStr),
        ],
      },
      include: paymentIncludes,
      limit: 10,
    }).catch((e: any) => { console.error('[búsqueda global] una de las búsquedas falló:', e?.message); return []; });
    payments.forEach(p => addUnique(results.payments, p));

    // Payments for found contracts
    for (const c of results.contracts) {
      const cp = await Payment.findAll({
        where: { contractId: c.id },
        include: paymentIncludes,
        limit: 5,
      }).catch((e: any) => { console.error('[búsqueda global] una de las búsquedas falló:', e?.message); return []; });
      cp.forEach(p => addUnique(results.payments, p));
    }

    // ── WITHDRAWAL ────────────────────────────────────────
    const withdrawals = await WithdrawalRequest.findAll({
      where: { [Op.or]: [uuidLike('"WithdrawalRequest"."id"', searchStr)] },
      // `as: 'user'`: un retiro tiene dos relaciones con User (quien lo pide y quien lo procesa) y sin alias Sequelize no sabe cuál usar.
      include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email'] }],
      limit: 5,
    }).catch((e: any) => { console.error('[búsqueda global] una de las búsquedas falló:', e?.message); return []; });
    if (withdrawals.length > 0) results.withdrawal = withdrawals[0];

    // ── USER ──────────────────────────────────────────────
    const users = await User.findAll({
      where: {
        [Op.or]: [
          uuidLike('"User"."id"', searchStr),
          { name: { [Op.iLike]: `%${escapeLike(searchStr)}%` } },
          { email: { [Op.iLike]: `%${escapeLike(searchStr)}%` } },
        ],
      },
      attributes: ['id', 'name', 'email', 'membershipTier', 'balanceArs', 'createdAt'],
      limit: 5,
    }).catch((e: any) => { console.error('[búsqueda global] una de las búsquedas falló:', e?.message); return []; });
    results.users = users;

    const found = results.job || results.contracts.length > 0 || results.payments.length > 0 || results.withdrawal || results.users.length > 0;

    res.json({ success: true, data: results, found });
  } catch (error: any) {
    console.error("Admin search error:", error);
    res.status(500).json({ success: false, message: error.message || "Error en la búsqueda" });
  }
});

export default router;
