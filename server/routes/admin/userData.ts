import { Router, Response } from 'express';
import { celdaCsv } from '../../utils/csvSeguro.js';
import { Op } from 'sequelize';
import { protect, authorize, AuthRequest } from '../../middleware/auth.js';
import { User } from '../../models/sql/User.model.js';
import { telefonoCuentaParaLaCredibilidad } from '../../services/verificacionDeTelefono.js';
import { diaArgentino } from '../../../shared/fechas/zonaArgentina.js';
import { SECRETOS_DE_USUARIO } from "../../utils/secretosDeUsuario.js";
import { huellaDeDni } from '../../utils/dniCifrado.js';

/**
 * Detailed user "registry" for admins: the full data profile of each user
 * (identity, KYC, professional, account, activity), searchable + CSV export.
 * Separate from /admin/users which is the operational management view.
 */
const router = Router();
router.use(protect, authorize('admin', 'super_admin', 'owner'));

function buildWhere(search?: string, status?: string): any {
  const where: any = {};
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    where[Op.or] = [
      { name: { [Op.iLike]: q } },
      { username: { [Op.iLike]: q } },
      { email: { [Op.iLike]: q } },
      { phone: { [Op.iLike]: q } },
      // El DNI va cifrado: se encuentra escribiéndolo entero (su huella), no por pedazos (spec 001, H2).
      ...(huellaDeDni(search) ? [{ dniHash: huellaDeDni(search) }] : []),
    ];
  }
  // Three disjoint states, so the tabs add up to the total:
  //   verified   → identidad aprobada.
  //   incomplete → empezó el KYC y todavía no está aprobada.
  //   unverified → nunca lo empezó: sin sesión de Didit ni estado.
  // "unverified" existía sólo dentro de "Todos", que es justo el grupo que un
  // admin necesita aislar para saber a quién le falta arrancar.
  if (status === 'incomplete') {
    where.dniVerified = false;
    // Anything that started and is not approved — not a hardcoded list of
    // statuses. Listing only Declined/In Review left users sitting in
    // "In Progress" or "Not Started" invisible in every tab, so the three
    // filters did not add up to the total and nobody could see them.
    where.kycStatus = { [Op.and]: [{ [Op.ne]: null }, { [Op.ne]: '' }] };
  } else if (status === 'unverified') {
    where.dniVerified = false;
    // Op.and, not Op.or: the search filter above already owns where[Op.or], and
    // merging into it would turn "matches the search AND never started" into
    // "matches the search OR never started".
    where[Op.and] = [
      ...(where[Op.and] || []),
      { [Op.or]: [{ kycStatus: null }, { kycStatus: '' }] },
    ];
  } else if (status === 'verified') {
    where.dniVerified = true;
  }
  return where;
}

function toRecord(u: any, exigeTelefono = true) {
  const cred = u.getCredibilityInfo?.({ exigeTelefono }) || { score: 0, max: 2 };
  const kyc = u.kycData || {};
  const idv = kyc.id_verifications?.[0] || kyc.id_verification || {};
  return {
    id: u.id,
    name: u.name,
    username: u.username || '',
    email: u.email,
    phone: u.phone || '',
    phoneVerified: !!u.phoneVerified,
    emailVerified: !!u.isVerified,
    dni: u.dni || '',
    dniVerified: !!u.dniVerified,
    kycStatus: u.kycStatus || '',
    credibility: `${cred.score}/${cred.max}`,
    role: u.adminRole || u.role || 'user',
    membershipTier: u.membershipTier || 'free',
    profession: u.profession || '',
    licenseNumber: u.licenseNumber || '',
    licenseVerified: !!u.licenseVerified,
    insuranceVerified: !!u.insuranceVerified,
    city: u.city || '',
    state: u.state || '',
    balanceArs: Number(u.balanceArs || 0),
    completedJobs: u.completedJobs || 0,
    rating: Number(u.rating || 0),
    reviewsCount: u.reviewsCount || 0,
    kycName: [idv.first_name, idv.last_name].filter(Boolean).join(' '),
    kycDocument: idv.document_number || '',
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt || null,
  };
}

// GET /api/admin/user-data  — paginated, searchable
router.get('/', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { page = 1, limit = 25, search = '', status = '' } = req.query;
    const exigeTelefono = await telefonoCuentaParaLaCredibilidad();
    const { rows, count } = await User.findAndCountAll({
      where: buildWhere(search as string, status as string),
      attributes: { exclude: SECRETOS_DE_USUARIO },
      order: [['createdAt', 'DESC']],
      limit: Number(limit),
      offset: (Number(page) - 1) * Number(limit),
    });
    res.json({
      success: true,
      data: rows.map((u) => toRecord(u, exigeTelefono)),
      pagination: { total: count, page: Number(page), limit: Number(limit), totalPages: Math.ceil(count / Number(limit)) },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || 'Error del servidor' });
  }
});

const CSV_COLUMNS: Array<{ key: keyof ReturnType<typeof toRecord>; label: string }> = [
  { key: 'name', label: 'Nombre' },
  { key: 'username', label: 'Usuario' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Teléfono' },
  { key: 'phoneVerified', label: 'Tel. verificado' },
  { key: 'emailVerified', label: 'Email verificado' },
  { key: 'dni', label: 'DNI' },
  { key: 'dniVerified', label: 'DNI verificado' },
  { key: 'kycStatus', label: 'Estado KYC' },
  { key: 'kycName', label: 'Nombre (KYC)' },
  { key: 'kycDocument', label: 'Documento (KYC)' },
  { key: 'credibility', label: 'Credibilidad' },
  { key: 'role', label: 'Rol' },
  { key: 'membershipTier', label: 'Membresía' },
  { key: 'profession', label: 'Profesión' },
  { key: 'licenseNumber', label: 'Matrícula' },
  { key: 'licenseVerified', label: 'Matrícula verif.' },
  { key: 'insuranceVerified', label: 'Seguro verif.' },
  { key: 'city', label: 'Ciudad' },
  { key: 'state', label: 'Provincia' },
  { key: 'balanceArs', label: 'Balance ARS' },
  { key: 'completedJobs', label: 'Trabajos' },
  { key: 'rating', label: 'Rating' },
  { key: 'reviewsCount', label: 'Reseñas' },
  { key: 'createdAt', label: 'Registro' },
  { key: 'lastLoginAt', label: 'Último acceso' },
];

function csvCell(v: any): string {
  return celdaCsv(v);
}
// (celdaCsv neutraliza las fórmulas de Excel y entrecomilla lo que mueve columnas: utils/csvSeguro.ts)

// GET /api/admin/user-data/export.csv  — all rows matching the search
router.get('/export.csv', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { search = '', status = '' } = req.query;
    const users = await User.findAll({
      where: buildWhere(search as string, status as string),
      attributes: { exclude: SECRETOS_DE_USUARIO },
      order: [['createdAt', 'DESC']],
    });
    const header = CSV_COLUMNS.map((c) => c.label).join(',');
    const exigeTelefono = await telefonoCuentaParaLaCredibilidad();
    const lines = users.map((u) => {
      const rec = toRecord(u, exigeTelefono) as any;
      return CSV_COLUMNS.map((c) => csvCell(rec[c.key])).join(',');
    });
    const csv = [header, ...lines].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=usuarios-${diaArgentino()}.csv`);
    res.send('﻿' + csv); // BOM so Excel reads UTF-8
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || 'Error del servidor' });
  }
});

export default router;
