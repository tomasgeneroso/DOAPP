import express, { Request, Response } from "express";
import { avisarEnDoapp } from '../../services/avisarPorTodosLados.js';
import { User } from "../../models/sql/User.model.js";
import { config } from "../../config/env.js";
import { Contract } from "../../models/sql/Contract.model.js";
import { Job } from "../../models/sql/Job.model.js";
import { RefreshToken } from "../../models/sql/RefreshToken.model.js";
import { BannedIdentity } from "../../models/sql/BannedIdentity.model.js";
import emailService from "../../services/email.js";
import { presentarArchivosDeLaMatricula, esAdministracionQueVeMatriculas } from "../../services/matricula.js";
import { protect } from "../../middleware/auth.js";
import { requirePermission, requireRole } from "../../middleware/permissions.js";
import { verifyOwnerPassword } from "../../middleware/ownerVerification.js";
import { logAudit, getSeverityForAction, detectChanges } from "../../utils/auditLog.js";
import type { AuthRequest } from "../../types/index.js";
import { Op, literal } from 'sequelize';
import { isValidUUID } from "../../utils/sanitizer.js";
import { limpiarCampos, valoresAnteriores } from "../../utils/limpiarCampos.js";
import { isDiditConfigured, getDiditMedia } from "../../services/didit.js";
import { permisoParaAprobarAMano, RAZON_MINIMA_DE_APROBACION } from "../../services/aprobacionManualDeIdentidad.js";
import { otorgarContratosLibres } from "../../services/exencionDeComision.js";
import { fechaDelPedido } from '../../../shared/fechas/zonaArgentina.js';

const escapeLike = (s: string) => s.replace(/[%_\\]/g, '\\$&').replace(/'/g, "''");

const router = express.Router();

// Todas las rutas requieren autenticación
router.use(protect);

// @route   GET /api/admin/users/:id/kyc-media
// @desc    Freshly signed Didit media (documento, selfie, prueba de vida) for a user
// @access  Admin+ — audited, biometric data
router.get(
  "/:id/kyc-media",
  requirePermission("users:read"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const user = await User.findByPk(req.params.id);
      if (!user) { res.status(404).json({ success: false, message: "Usuario no encontrado" }); return; }

      const sessionId = (user as any).diditSessionId;
      if (!sessionId) {
        res.status(404).json({ success: false, message: "El usuario no tiene una sesión de verificación (Didit)" });
        return;
      }
      if (!isDiditConfigured()) {
        res.status(503).json({ success: false, message: "Didit no está configurado en este entorno" });
        return;
      }

      const media = await getDiditMedia(sessionId);

      // Biometric data: every read is logged, not just writes. The URLs expire
      // on their own, so the audit trail is the only lasting record of access.
      await logAudit({
        req,
        action: "view_kyc_media",
        category: "user",
        severity: getSeverityForAction("view_kyc_media"),
        description: `Consulta de documentación KYC de ${user.email}`,
        targetModel: "User",
        targetId: user.id,
        targetIdentifier: user.email,
      });

      res.json({ success: true, data: media });
    } catch (error: any) {
      res.status(502).json({ success: false, message: `No se pudo obtener la documentación desde Didit: ${error.message}` });
    }
  },
);

// @route   GET /api/admin/users
// @desc    Obtener lista de usuarios (con filtros)
// @access  Admin+
router.get(
  "/",
  requirePermission("users:read"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const {
        page = "1",
        limit = "20",
        search,
        role,
        adminRole,
        isBanned,
        verificationLevel,
        dniVerified,
        sortBy = "createdAt",
        sortOrder = "desc",
      } = req.query;

      const where: any = {};

      // Filtros
      if (search) {
        const searchStr = search as string;
        const isFullUUID = isValidUUID(searchStr);

        // Always collect user IDs that match this search
        const userIds = new Set<string>();

        // If it looks like a UUID fragment (hex chars + dashes, >= 4 chars), resolve related IDs
        if (/^[0-9a-f-]{4,}$/i.test(searchStr)) {
          // Partial/full UUID: find contracts matching this ID fragment
          const contracts = await Contract.findAll({
            where: {
              [Op.or]: [
                literal(`CAST("Contract"."id" AS TEXT) ILIKE '%${escapeLike(searchStr)}%'`),
                literal(`CAST("Contract"."job_id" AS TEXT) ILIKE '%${escapeLike(searchStr)}%'`),
              ],
            },
            attributes: ['clientId', 'doerId'],
            limit: 20,
          }).catch(() => []);
          contracts.forEach(c => {
            if (c.clientId) userIds.add(c.clientId);
            if (c.doerId) userIds.add(c.doerId);
          });

          // Find jobs matching this ID fragment
          const jobs = await Job.findAll({
            where: { [Op.or]: [literal(`CAST("Job"."id" AS TEXT) ILIKE '%${escapeLike(searchStr)}%'`)] },
            attributes: ['clientId'],
            limit: 10,
          }).catch(() => []);
          jobs.forEach(j => { if (j.clientId) userIds.add(j.clientId); });

          // Direct user ID match
          if (isFullUUID) userIds.add(searchStr);

          if (userIds.size > 0) {
            where[Op.or] = [
              { id: { [Op.in]: Array.from(userIds) } },
              { name: { [Op.iLike]: `%${escapeLike(searchStr)}%` } },
              { email: { [Op.iLike]: `%${escapeLike(searchStr)}%` } },
              literal(`CAST("User"."id" AS TEXT) ILIKE '%${escapeLike(searchStr)}%'`),
            ];
          } else {
            where[Op.or] = [
              { name: { [Op.iLike]: `%${escapeLike(searchStr)}%` } },
              { email: { [Op.iLike]: `%${escapeLike(searchStr)}%` } },
              literal(`CAST("User"."id" AS TEXT) ILIKE '%${escapeLike(searchStr)}%'`),
            ];
          }
        } else {
          where[Op.or] = [
            { name: { [Op.iLike]: `%${escapeLike(searchStr)}%` } },
            { email: { [Op.iLike]: `%${escapeLike(searchStr)}%` } },
            { username: { [Op.iLike]: `%${escapeLike(searchStr)}%` } },
          ];
        }
      }

      if (role) where.role = role;
      if (adminRole) where.adminRole = adminRole;
      if (isBanned !== undefined) where.isBanned = isBanned === "true";
      if (verificationLevel) where.verificationLevel = verificationLevel;
      if (dniVerified !== undefined) where.dniVerified = dniVerified === "true";

      const offset = (parseInt(page as string) - 1) * parseInt(limit as string);
      const order: any = [[sortBy as string, sortOrder === "desc" ? "DESC" : "ASC"]];

      const { count: total, rows: users } = await User.findAndCountAll({
        where,
        order,
        offset,
        limit: parseInt(limit as string),
        attributes: { exclude: ['password', 'twoFactorSecret', 'twoFactorBackupCodes'] },
        include: [
          {
            model: User,
            as: 'banningAdmin',
            attributes: ['id', 'name', 'email'],
            required: false,
          },
        ],
      });

      res.json({
        success: true,
        data: users,
        pagination: {
          page: parseInt(page as string),
          limit: parseInt(limit as string),
          total,
          pages: Math.ceil(total / parseInt(limit as string)),
        },
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   GET /api/admin/users/:id
// @desc    Obtener detalles de un usuario
// @access  Admin+
router.get(
  "/:id",
  requirePermission("users:read"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const user = await User.findByPk(req.params.id, {
        attributes: { exclude: ['password', 'twoFactorSecret', 'twoFactorBackupCodes'] },
      });

      if (!user) {
        res.status(404).json({
          success: false,
          message: "Usuario no encontrado",
        });
        return;
      }

      // Get login devices
      // Los dispositivos son un dato accesorio: si su tabla falla (o no existe en este entorno), el detalle del usuario sigue
      // saliendo. Antes un error acá hacía un 500 y la pantalla decía que el usuario no existía.
      let devices: any[] = [];
      try {
        const { LoginDevice } = await import('../../models/sql/LoginDevice.model.js');
        devices = await LoginDevice.findAll({
          where: { userId: user.id },
          order: [['lastLoginAt', 'DESC']],
          limit: 10,
        });
      } catch (e: any) {
        console.error('[admin/users/:id] no se pudieron leer los dispositivos:', e?.message);
      }

      res.json({
        success: true,
        data: {
          ...user.toJSON(),
          devices: devices.map((d: any) => ({
            id: d.id,
            deviceType: d.deviceType,
            browser: d.browser,
            os: d.os,
            country: d.country,
            city: d.city,
            ipAddress: d.ipAddress,
            lastLoginAt: d.lastLoginAt,
            loginCount: d.loginCount,
            isTrusted: d.isTrusted,
          })),
        },
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   PUT /api/admin/users/:id
// @desc    Actualizar usuario (Owner necesita password)
// @access  Owner only
router.put(
  "/:id",
  requireRole("owner"),
  verifyOwnerPassword,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { name, email, phone, bio, avatar, role, adminRole, permissions, verificationLevel } =
        req.body;

      const user = await User.findByPk(req.params.id);

      if (!user) {
        res.status(404).json({
          success: false,
          message: "Usuario no encontrado",
        });
        return;
      }

      const oldData = user.toJSON();

      // Update fields
      if (name) user.name = name;
      if (email) user.email = email;
      if (phone) user.phone = phone;
      if (bio) user.bio = bio;
      if (avatar) user.avatar = avatar;
      if (role) user.role = role;
      if (adminRole) user.adminRole = adminRole;
      if (permissions) user.permissions = permissions;
      if (verificationLevel) user.verificationLevel = verificationLevel;

      await user.save();

      // Detectar cambios para audit log
      const changedFields = Object.keys(req.body).filter(k => k !== 'ownerPassword');
      const changes = detectChanges(oldData, user.toJSON(), changedFields);

      await logAudit({
        req,
        action: "update_user",
        category: "user",
        severity: getSeverityForAction("update_user"),
        description: `Usuario ${user.email} actualizado`,
        targetModel: "User",
        targetId: user.id,
        targetIdentifier: user.email,
        changes,
      });

      // Return user without sensitive fields
      const userData = user.toJSON();
      delete userData.password;
      delete userData.twoFactorSecret;
      delete userData.twoFactorBackupCodes;

      res.json({
        success: true,
        message: "Usuario actualizado correctamente",
        data: userData,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   POST /api/admin/users/:id/ban
// @desc    Banear usuario
// @access  Admin+
router.post(
  "/:id/ban",
  requirePermission("users:ban"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { reason, expiresAt } = req.body;

      if (!reason) {
        res.status(400).json({
          success: false,
          message: "La razón del ban es requerida",
        });
        return;
      }

      const user = await User.findByPk(req.params.id);

      if (!user) {
        res.status(404).json({
          success: false,
          message: "Usuario no encontrado",
        });
        return;
      }

      // No se puede banear a un owner
      if (user.adminRole === "owner") {
        res.status(403).json({
          success: false,
          message: "No se puede banear al owner",
        });
        return;
      }

      user.isBanned = true;
      user.banReason = reason;
      user.bannedAt = new Date();
      user.bannedBy = req.user.id;
      user.infractions = (user.infractions || 0) + 1;

      if (expiresAt) {
        user.banExpiresAt = fechaDelPedido(expiresAt, 'final');
      }

      await user.save();

      // Persist the identity (email + DNI) for the app's history, independent of
      // the user row, so it survives account deletion and blocks re-registration.
      // A banned person who wants their account back must contact support.
      await BannedIdentity.recordBan(user, reason, req.user.id);
      await avisarEnDoapp({ userId: String(user.id), titulo: 'Tu cuenta fue suspendida', mensaje: `Motivo: ${reason}. Podés apelar desde el Centro de ayuda.`, ruta: '/help', tipo: 'error', categoria: 'user' });

      // Notify the banned user by email (best-effort).
      if (user.email) {
        emailService.sendAccountBannedEmail(user.email, user.name, reason, user.banExpiresAt).catch((e: any) =>
          console.warn('[ban] email failed:', e?.message)
        );
      }

      // Revocar todos los refresh tokens activos
      await RefreshToken.update(
        {
          isRevoked: true,
          revokedAt: new Date(),
          revokedReason: "Usuario baneado",
        },
        { where: { userId: user.id, isRevoked: false } }
      );

      await logAudit({
        req,
        action: "ban_user",
        category: "user",
        severity: getSeverityForAction("ban_user"),
        description: `Usuario ${user.email} baneado. Razón: ${reason}`,
        targetModel: "User",
        targetId: user.id,
        targetIdentifier: user.email,
        metadata: { reason, expiresAt, infractions: user.infractions },
      });

      res.json({
        success: true,
        message: "Usuario baneado correctamente",
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   POST /api/admin/users/:id/unban
// @desc    Desbanear usuario
// @access  Admin+
router.post(
  "/:id/unban",
  requirePermission("users:unban"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const user = await User.findByPk(req.params.id);

      if (!user) {
        res.status(404).json({
          success: false,
          message: "Usuario no encontrado",
        });
        return;
      }

      // El baneo que se levanta queda anotado entero (motivo, fecha, quién lo puso y hasta cuándo): al vaciar los
      // campos del usuario esos datos dejan de estar en su ficha, y el historial es lo único que los conserva.
      const baneoAnterior = valoresAnteriores(user, 'banReason', 'bannedAt', 'bannedBy', 'banExpiresAt');
      let baneadoPorNombre: string | null = null;
      if (baneoAnterior.bannedBy) {
        try {
          const quien = await User.findByPk(String(baneoAnterior.bannedBy), { attributes: ['id', 'name', 'email'] });
          baneadoPorNombre = quien ? `${quien.name || ''} <${quien.email}>`.trim() : null;
        } catch { /* el nombre es un dato de apoyo: el id ya queda anotado */ }
      }
      const motivoDelDesbaneo = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) || null : null;

      user.isBanned = false;
      limpiarCampos(user, 'banReason', 'bannedAt', 'bannedBy', 'banExpiresAt');

      await user.save();

      // Support restoring the account: deactivate the identity record so the
      // email/DNI no longer blocks login/registration. The row is kept (history).
      try {
        await BannedIdentity.update(
          { isActive: false },
          { where: { email: (user.email || '').toLowerCase().trim(), isActive: true } }
        );
      } catch (e: any) {
        console.warn('[unban] could not deactivate banned identity:', e?.message);
      }

      await logAudit({
        req,
        action: "unban_user",
        category: "user",
        severity: getSeverityForAction("unban_user"),
        description:
          `Usuario ${user.email} desbaneado` +
          (baneoAnterior.banReason ? `. Había sido baneado por: ${baneoAnterior.banReason}` : '') +
          (motivoDelDesbaneo ? `. Motivo del desbaneo: ${motivoDelDesbaneo}` : ''),
        targetModel: "User",
        targetId: user.id,
        targetIdentifier: user.email,
        changes: [
          { field: 'isBanned', oldValue: true, newValue: false },
          { field: 'banReason', oldValue: baneoAnterior.banReason, newValue: null },
          { field: 'bannedAt', oldValue: baneoAnterior.bannedAt, newValue: null },
          { field: 'bannedBy', oldValue: baneoAnterior.bannedBy, newValue: null },
          { field: 'banExpiresAt', oldValue: baneoAnterior.banExpiresAt, newValue: null },
        ],
        metadata: {
          baneoAnterior: { ...baneoAnterior, baneadoPorNombre },
          desbaneadoPor: String(req.user.id),
          motivoDelDesbaneo,
        },
      });

      res.json({
        success: true,
        message: "Usuario desbaneado correctamente",
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   POST /api/admin/users/:id/membership
// @desc    Asignar o revocar membresía (solo owner)
// @access  Owner only
router.post(
  "/:id/membership",
  requireRole("owner"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { tier, durationDays } = req.body;

      const validTiers = ['free', 'pro', 'super_pro'];
      if (!tier || !validTiers.includes(tier)) {
        res.status(400).json({ success: false, message: "Tier inválido. Debe ser 'free', 'pro' o 'super_pro'" });
        return;
      }

      const user = await User.findByPk(req.params.id);
      if (!user) {
        res.status(404).json({ success: false, message: "Usuario no encontrado" });
        return;
      }

      if (tier === 'free') {
        // Quitar el PRO a mano se respeta siempre: el barrido del mes de PRO del lanzamiento no lo devuelve (`launchProRevokedAt`).
        await user.deactivateMembership({ aMano: true });
      } else {
        const days = durationDays ? Number(durationDays) : 30;
        const endDate = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
        await user.activateMembership(tier as 'pro' | 'super_pro', undefined, endDate);
      }

      await logAudit({
        req,
        action: "update_user",
        category: "user",
        severity: getSeverityForAction("update_user"),
        description: `Membresía de ${user.email} cambiada a ${tier}`,
        targetModel: "User",
        targetId: user.id,
        targetIdentifier: user.email,
        metadata: { tier, durationDays, ...(tier === 'free' ? { proQuitadoAMano: true } : {}) },
      });

      res.json({
        success: true,
        message: `Membresía actualizada a ${tier}`,
        data: { membershipTier: user.membershipTier, membershipExpiresAt: user.membershipExpiresAt },
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || "Error del servidor" });
    }
  }
);

// @route   DELETE /api/admin/users/:id
// @desc    Eliminar usuario (solo owner después de 2+ infracciones)
// @access  Owner only
router.delete(
  "/:id",
  requireRole("owner"),
  verifyOwnerPassword,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const user = await User.findByPk(req.params.id);

      if (!user) {
        res.status(404).json({
          success: false,
          message: "Usuario no encontrado",
        });
        return;
      }

      if (user.adminRole === "owner") {
        res.status(403).json({
          success: false,
          message: "No se puede eliminar al owner",
        });
        return;
      }

      if (user.infractions < 2) {
        res.status(400).json({
          success: false,
          message: "El usuario debe tener al menos 2 infracciones para ser eliminado permanentemente",
          currentInfractions: user.infractions,
        });
        return;
      }

      const userEmail = user.email;
      const userName = user.name;
      const userId = user.id;
      const infractions = user.infractions;
      const deleteReason = (req.body?.reason as string) || user.banReason || '';

      // Record the identity permanently and notify BEFORE destroying the row.
      await BannedIdentity.recordBan(user, deleteReason || 'Cuenta eliminada por el administrador', req.user.id);
      if (userEmail) {
        emailService.sendAccountDeletedEmail(userEmail, userName, deleteReason).catch((e: any) =>
          console.warn('[delete] email failed:', e?.message)
        );
      }

      await user.destroy();

      await logAudit({
        req,
        action: "delete_user",
        category: "user",
        severity: getSeverityForAction("delete_user"),
        description: `Usuario ${userEmail} eliminado permanentemente`,
        targetModel: "User",
        targetId: userId,
        targetIdentifier: userEmail,
        metadata: { infractions },
      });

      res.json({
        success: true,
        message: "Usuario eliminado permanentemente",
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   POST /api/admin/users/:id/verify
// @desc    Verificar o revocar verificación de identidad de un usuario
// @access  Admin+
router.post(
  "/:id/verify",
  requirePermission("users:verify", "users:write"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { verified } = req.body;

      // La identidad la verifica Didit. Un administrador puede aprobarla A MANO solo si Didit falla o hay un problema (Didit sin configurar, intentos
      // agotados o verificación en revisión), con un motivo escrito y dejando rastro. Revocar una verificación mala sigue siendo siempre posible.
      if (verified) {
        const aprobada = await User.findByPk(req.params.id, {
          attributes: { exclude: ["password", "twoFactorSecret", "twoFactorBackupCodes"] },
        });
        if (!aprobada) {
          res.status(404).json({ success: false, message: "Usuario no encontrado" });
          return;
        }
        const permiso = permisoParaAprobarAMano(aprobada as any);
        if (!permiso.permitido) {
          res.status(409).json({ success: false, code: "IDENTIDAD_APROBACION_MANUAL_NO_PERMITIDA", message: permiso.descripcion });
          return;
        }
        const razon = String(req.body?.razon ?? "").trim().replace(/\s+/g, " ");
        if (razon.length < RAZON_MINIMA_DE_APROBACION) {
          res.status(400).json({
            success: false,
            code: "IDENTIDAD_APROBACION_SIN_MOTIVO",
            message: `Escribí el motivo de la aprobación manual (al menos ${RAZON_MINIMA_DE_APROBACION} caracteres): qué documento viste y por qué no alcanzó Didit.`,
          });
          return;
        }
        // Nadie aprueba su propia identidad: otra persona del equipo la mira (el dueño, único que puede, queda anotado).
        if (String(aprobada.id) === String(req.user!.id) && req.user!.adminRole !== "owner") {
          res.status(403).json({ success: false, code: "IDENTIDAD_APROBACION_PROPIA", message: "No podés aprobar tu propia identidad: lo hace otra persona del equipo." });
          return;
        }

        const quien = await User.findByPk(req.user!.id, { attributes: ["id", "name"] });
        const legalPrevia = (aprobada as any).legalInfo || {};
        const antes = { kycStatus: aprobada.kycStatus ?? null, dniVerified: !!aprobada.dniVerified, verificationLevel: (aprobada as any).verificationLevel ?? null };
        await aprobada.update({
          dniVerified: true,
          kycStatus: "Approved",
          kycVerifiedAt: new Date(),
          verificationLevel: "document",
          legalInfo: { ...legalPrevia, adminVerifiedBy: String(req.user!.id), adminVerifiedByName: quien?.name ?? null, adminVerifiedAt: new Date().toISOString() },
        } as any);

        await logAudit({
          req,
          action: "approve_user_identity_manual",
          category: "user",
          severity: "high",
          description: `Identidad aprobada a mano para ${aprobada.email} por ${quien?.name} (${permiso.motivo}): ${razon}`,
          targetModel: "User",
          targetId: aprobada.id,
          targetIdentifier: aprobada.email,
          metadata: { motivo: permiso.motivo, razon, antes },
        });

        // Quedar verificada es lo que da el beneficio de lanzamiento (primeras 2.000 personas): idempotente y sin efecto si ya se dio o no corresponde.
        try {
          await otorgarContratosLibres(String(aprobada.id));
        } catch (e: any) {
          console.error("No se pudo evaluar el beneficio de lanzamiento tras la aprobación manual:", e?.message);
        }

        res.json({ success: true, message: "Identidad aprobada a mano", data: { dniVerified: true, kycStatus: "Approved", verificationLevel: "document" } });
        return;
      }

      const user = await User.findByPk(req.params.id, {
        attributes: { exclude: ["password", "twoFactorSecret", "twoFactorBackupCodes"] },
      });
      if (!user) {
        res.status(404).json({ success: false, message: "Usuario no encontrado" });
        return;
      }

      const adminUser = await User.findByPk(req.user!.id, { attributes: ['id', 'name'] });
      const currentLegalInfo = (user as any).legalInfo || {};

      await user.update({
        dniVerified: false,
        verificationLevel: "email",
        kycStatus: user.kycStatus === 'Approved' ? 'Revoked' : user.kycStatus,
        legalInfo: { ...currentLegalInfo, adminVerifiedBy: null, adminVerifiedByName: null, adminVerifiedAt: null },
      });

      await logAudit({
        req,
        action: "revoke_user_verification",
        category: "user",
        severity: "medium",
        description: `Verificación de identidad revocada para ${user.email} por ${adminUser?.name}`,
        targetModel: "User",
        targetId: user.id,
        targetIdentifier: user.email,
      });

      res.json({ success: true, message: "Verificación revocada", data: { dniVerified: false } });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || "Error del servidor" });
    }
  }
);

// @route   GET /api/admin/users/:id/profile-detail
// @desc    Obtener detalles completos del perfil de un usuario (para verificación)
// @access  Admin+
router.get(
  "/:id/profile-detail",
  requirePermission("users:read"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const user = await User.findByPk(req.params.id, {
        attributes: { exclude: ["password", "twoFactorSecret", "twoFactorBackupCodes"] },
      });

      if (!user) {
        res.status(404).json({ success: false, message: "Usuario no encontrado" });
        return;
      }

      const [jobs, contracts] = await Promise.all([
        Job.findAll({ where: { clientId: req.params.id }, order: [["createdAt", "DESC"]], limit: 10,
          attributes: ["id", "title", "status", "price", "createdAt"] }),
        Contract.findAll({
          where: { [Op.or]: [{ clientId: req.params.id }, { doerId: req.params.id }] },
          order: [["createdAt", "DESC"]], limit: 10,
          attributes: ["id", "status", "price", "createdAt"],
        }),
      ]);

      // La referencia de los archivos de la matrícula es interna (están encriptados): se entrega la dirección que los desencripta
      // para quien tiene permiso, y si es PDF, para que la pantalla elija cómo mostrarlo.
      const datosDelUsuario: any = user.toJSON();
      Object.assign(datosDelUsuario, presentarArchivosDeLaMatricula(user as any, esAdministracionQueVeMatriculas(req.user)), {
        licenseDocumentIsPdf: /\.pdf\.enc$/.test(String((user as any).licenseDocumentUrl || '')),
        licenseDocumentBackIsPdf: /\.pdf\.enc$/.test(String((user as any).licenseDocumentBackUrl || '')),
      });

      res.json({
        success: true,
        data: {
          user: datosDelUsuario,
          // Si un administrador puede aprobar esta identidad a mano (solo si Didit falla o hay un problema) y por qué: la pantalla lo muestra, el servidor lo vuelve a decidir al aprobar.
          aprobacionManual: { ...permisoParaAprobarAMano(user as any), razonMinima: RAZON_MINIMA_DE_APROBACION },
          jobs: jobs.map((j: any) => ({ id: j.id, title: j.title, status: j.status, price: j.price, createdAt: j.createdAt })),
          contracts: contracts.map((c: any) => ({ id: c.id, status: c.status, price: c.price, createdAt: c.createdAt })),
        },
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || "Error del servidor" });
    }
  }
);

// @route   GET /api/admin/users/:id/expediente
// @desc    La ficha completa de un usuario en una sola respuesta: datos, documentos (estado), contratos, trabajos, dinero y actividad.
// @access  Admin+. No trae imágenes ni archivos: los documentos se ven con su propio visor (que deja registro de quién los abrió).
router.get(
  "/:id/expediente",
  requirePermission("users:read"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      if (!isValidUUID(id)) { res.status(400).json({ success: false, message: "Identificador de usuario inválido" }); return; }
      const user: any = await User.findByPk(id, { attributes: { exclude: ["password", "twoFactorSecret", "twoFactorBackupCodes"] } });
      if (!user) { res.status(404).json({ success: false, message: "Usuario no encontrado" }); return; }

      const { BalanceTransaction } = await import("../../models/sql/BalanceTransaction.model.js");
      const { WithdrawalRequest } = await import("../../models/sql/WithdrawalRequest.model.js");
      const { Payment } = await import("../../models/sql/Payment.model.js");
      const { AuditLog } = await import("../../models/sql/AuditLog.model.js");

      // Cada lista se pide por separado y una que falle no tira la ficha entera (devuelve vacía y lo dice en `avisos`).
      const avisos: string[] = [];
      const seguro = async <T,>(nombre: string, f: () => Promise<T>, vacio: T): Promise<T> => {
        try { return await f(); } catch (e: any) { avisos.push(`${nombre}: ${e?.message}`); return vacio; }
      };

      const [contratos, trabajos, movimientos, retiros, pagos, actividad] = await Promise.all([
        seguro("contratos", () => Contract.findAll({
          where: { [Op.or]: [{ clientId: id }, { doerId: id }] },
          include: [
            { model: Job, as: "job", attributes: ["id", "title"], required: false },
            { model: User, as: "client", attributes: ["id", "name"], required: false },
            { model: User, as: "doer", attributes: ["id", "name"], required: false },
          ],
          order: [["createdAt", "DESC"]], limit: 100,
        }), [] as any[]),
        seguro("trabajos", () => Job.findAll({
          where: { clientId: id }, order: [["createdAt", "DESC"]], limit: 100,
          attributes: ["id", "title", "status", "price", "createdAt"],
        }), [] as any[]),
        seguro("movimientos", () => BalanceTransaction.findAll({
          where: { userId: id }, order: [["createdAt", "DESC"]], limit: 100,
          attributes: ["id", "type", "amount", "status", "description", "balanceAfter", "createdAt", "metadata"],
        }), [] as any[]),
        seguro("retiros", () => WithdrawalRequest.findAll({
          where: { userId: id }, order: [["createdAt", "DESC"]], limit: 50,
          attributes: ["id", "amount", "status", "requestedAt", "completedAt", "rejectionReason"],
        }), [] as any[]),
        seguro("pagos", () => Payment.findAll({
          where: { [Op.or]: [{ payerId: id }, { recipientId: id }] }, order: [["createdAt", "DESC"]], limit: 100,
          attributes: ["id", "amount", "currency", "status", "paymentType", "payerId", "contractId", "createdAt"],
        }), [] as any[]),
        seguro("actividad", () => AuditLog.findAll({
          where: { targetModel: "User", targetId: id }, order: [["createdAt", "DESC"]], limit: 100,
          include: [{ model: User, as: "performer", attributes: ["id", "name"], required: false }],
        }), [] as any[]),
      ]);

      const nombre = (u: any) => (u ? { id: u.id, name: u.name } : null);

      // «Sin pago detrás»: una devolución de una publicación cancelada cuya publicación NO tiene ningún pago registrado. Los asientos viejos no anotan
      // el pago, así que no se juzga por el asiento sino por la publicación.
      const { esDevolucionDeLaPublicacion } = await import("../../services/creditoDePublicacion.js");
      const idsDePublicaciones = [...new Set((movimientos as any[]).filter((m) => esDevolucionDeLaPublicacion(m.metadata) && m.metadata?.jobId).map((m) => String(m.metadata.jobId)))];
      const publicacionesConPago = new Set<string>(
        idsDePublicaciones.length === 0
          ? []
          : ((await seguro("publicaciones de las devoluciones", () => Job.findAll({ where: { id: { [Op.in]: idsDePublicaciones } } as any, attributes: ["id", "publicationPaymentId"] }), [] as any[])) as any[])
              .filter((j) => j.publicationPaymentId)
              .map((j) => String(j.id)),
      );

      res.json({
        success: true,
        data: {
          usuario: {
            id: user.id, name: user.name, email: user.email, phone: user.phone ?? null, avatar: user.avatar ?? null,
            role: user.role, adminRole: user.adminRole ?? null, membershipType: user.membershipType ?? null,
            createdAt: user.createdAt,
            isBanned: !!user.isBanned, banReason: user.banReason ?? null, bannedAt: user.bannedAt ?? null,
            balanceArs: Number(user.balanceArs) || 0, rating: user.rating ?? null,
          },
          documentos: {
            correo: { verificado: !!user.isVerified },
            telefono: { verificado: !!user.phoneVerified, numero: user.phone ?? null },
            identidad: {
              verificada: !!user.dniVerified, dni: user.dni ?? null, estadoKyc: user.kycStatus ?? null,
              verificadaEl: user.kycVerifiedAt ?? null, intentos: Number(user.kycAttempts) || 0,
              tieneVerificacionDidit: !!user.diditSessionId,
              tieneFotosDelDocumento: !!(user.dniPhotoFront || user.dniPhotoBack),
              // Referencias a las fotos subidas a mano; el visor las abre dejando registro de quién las miró.
              fotosLocales: { dniPhotoFront: user.dniPhotoFront ?? undefined, dniPhotoBack: user.dniPhotoBack ?? undefined, selfieUrl: user.selfieUrl ?? undefined },
            },
            selfie: { cargada: !!user.selfieUrl },
            matricula: {
              verificada: !!user.licenseVerified, estado: user.licenseVerificationStatus ?? null,
              vence: user.licenseExpiresAt ?? null, motivoRechazo: user.licenseRejectedReason ?? null,
              cargada: !!user.licenseDocumentUrl,
            },
            seguro: {
              verificado: !!user.insuranceVerified, estado: user.insuranceVerificationStatus ?? null,
              motivoRechazo: user.insuranceRejectedReason ?? null, cargado: !!user.insuranceDocumentUrl,
            },
          },
          contratos: contratos.map((c: any) => ({
            id: c.id, estado: c.status, precio: Number(c.price) || 0, creadoEl: c.createdAt,
            rol: String(c.clientId) === id ? "cliente" : "trabajador",
            trabajo: c.job ? { id: c.job.id, title: c.job.title } : null,
            cliente: nombre(c.client), trabajador: nombre(c.doer),
          })),
          trabajos: trabajos.map((j: any) => ({ id: j.id, title: j.title, estado: j.status, precio: Number(j.price) || 0, creadoEl: j.createdAt })),
          dinero: {
            movimientos: movimientos.map((m: any) => ({
              id: m.id, tipo: m.type, monto: Number(m.amount) || 0, estado: m.status, descripcion: m.description,
              saldoDespues: Number(m.balanceAfter) || 0, fecha: m.createdAt,
              disponibleDesde: m.metadata?.disponibleDesde ?? null, fueraDelSaldo: m.metadata?.fueraDelSaldo === true,
              // De dónde salió el movimiento y quién lo hizo: para investigar un saldo que no cierra sin buscar en la base.
              origen: m.metadata?.origen ?? null,
              hechoPor: m.metadata?.actor ? { tipo: m.metadata.actor.tipo ?? null, id: m.metadata.actor.id ?? null } : null,
              trabajoId: m.metadata?.jobId ?? null,
              pagoId: m.metadata?.pagoId ?? null,
              sinPago: esDevolucionDeLaPublicacion(m.metadata) && !m.metadata?.pagoId && !publicacionesConPago.has(String(m.metadata?.jobId)),
            })),
            retiros: retiros.map((r: any) => ({ id: r.id, monto: Number(r.amount) || 0, estado: r.status, pedidoEl: r.requestedAt, completadoEl: r.completedAt, motivoRechazo: r.rejectionReason ?? null })),
            pagos: pagos.map((p: any) => ({
              id: p.id, monto: Number(p.amount) || 0, moneda: p.currency, estado: p.status, tipo: p.paymentType,
              rol: String(p.payerId) === id ? "pagó" : "cobró", contractId: p.contractId ?? null, fecha: p.createdAt,
            })),
          },
          actividad: actividad.map((a: any) => ({
            id: a.id, fecha: a.createdAt, accion: a.action, descripcion: a.description, severidad: a.severity,
            quien: a.performer ? { id: a.performer.id, name: a.performer.name } : null,
          })),
          avisos,
        },
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || "Error del servidor" });
    }
  }
);

// @route   POST /api/admin/users/:id/approve-license
// @desc    Aprobar matrícula/licencia de un usuario
// @access  Admin+
router.post(
  "/:id/approve-license",
  requirePermission("users:write"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      if (!isValidUUID(req.params.id)) {
        res.status(400).json({ success: false, message: "ID inválido" });
        return;
      }
      const user = await User.findByPk(req.params.id);
      if (!user) {
        res.status(404).json({ success: false, message: "Usuario no encontrado" });
        return;
      }
      if (!user.licenseNumber && !user.licenseDocumentUrl) {
        res.status(400).json({ success: false, message: "El usuario no tiene matrícula para aprobar" });
        return;
      }

      await user.update({
        licenseVerified: true,
        licenseVerificationStatus: 'approved',
        licenseRejectedReason: undefined,
        licenseVerifiedBy: req.user!.id,
        licenseVerifiedAt: new Date(),
      });

      await logAudit({
        req,
        action: 'license_approved',
        category: 'user',
        severity: 'medium',
        description: `Matrícula de ${user.email} aprobada`,
        targetModel: 'User',
        targetId: user.id,
        targetIdentifier: user.email,
      });

      // In-app notification
      try {
        const { Notification } = await import('../../models/sql/Notification.model.js');
        const { socketService } = await import('../../index.js');
        const notif = await Notification.create({
          recipientId: user.id,
          title: 'Matrícula aprobada',
          message: 'Tu matrícula profesional fue verificada y aprobada por el equipo de DOAPP.',
          type: 'success',
          category: 'account',
          actionText: 'Ver mi perfil',
          data: { tab: 'profession' },
        });
        // La notificación llega en vivo sola: la engancha el modelo (services/avisosPorCambios.ts).
      } catch (notifErr) {
        console.error('Error sending license approval notification:', notifErr);
      }

      res.json({ success: true, message: "Matrícula aprobada correctamente" });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || "Error del servidor" });
    }
  }
);

// @route   POST /api/admin/users/:id/approve-insurance
// @desc    Aprobar el seguro de un profesional
// @access  Admin+
router.post(
  "/:id/approve-insurance",
  requirePermission("users:write"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      if (!isValidUUID(req.params.id)) {
        res.status(400).json({ success: false, message: "ID inválido" });
        return;
      }
      const user = await User.findByPk(req.params.id);
      if (!user) {
        res.status(404).json({ success: false, message: "Usuario no encontrado" });
        return;
      }
      if (!user.insuranceDocumentUrl) {
        res.status(400).json({ success: false, message: "El usuario no subió un seguro para aprobar" });
        return;
      }

      await user.update({
        insuranceVerified: true,
        insuranceVerificationStatus: 'approved',
        insuranceRejectedReason: undefined,
        insuranceVerifiedBy: req.user!.id,
        insuranceVerifiedAt: new Date(),
      });

      await logAudit({
        req,
        action: 'insurance_approved',
        category: 'user',
        severity: 'medium',
        description: `Seguro de ${user.email} aprobado`,
        targetModel: 'User',
        targetId: user.id,
        targetIdentifier: user.email,
      });

      try {
        const { Notification } = await import('../../models/sql/Notification.model.js');
        const { socketService } = await import('../../index.js');
        const notif = await Notification.create({
          recipientId: user.id,
          title: 'Seguro aprobado',
          message: 'Tu seguro fue verificado y aprobado por el equipo de DoApp.',
          type: 'success',
          category: 'account',
          actionText: 'Ver mi perfil',
          data: { tab: 'profession' },
        });
        // La notificación llega en vivo sola: la engancha el modelo (services/avisosPorCambios.ts).
      } catch (notifErr) {
        console.error('Error sending insurance approval notification:', notifErr);
      }

      res.json({ success: true, message: "Seguro aprobado correctamente" });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || "Error del servidor" });
    }
  }
);

// @route   POST /api/admin/users/:id/reject-insurance
// @desc    Rechazar el seguro de un profesional (con motivo)
// @access  Admin+
router.post(
  "/:id/reject-insurance",
  requirePermission("users:write"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      if (!isValidUUID(req.params.id)) {
        res.status(400).json({ success: false, message: "ID inválido" });
        return;
      }
      const { reason } = req.body;
      if (!reason || typeof reason !== 'string' || !reason.trim()) {
        res.status(400).json({ success: false, message: "El motivo de rechazo es obligatorio" });
        return;
      }
      const user = await User.findByPk(req.params.id);
      if (!user) {
        res.status(404).json({ success: false, message: "Usuario no encontrado" });
        return;
      }

      await user.update({
        insuranceVerified: false,
        insuranceVerificationStatus: 'rejected',
        insuranceRejectedReason: reason.trim(),
        insuranceVerifiedBy: req.user!.id,
        insuranceVerifiedAt: new Date(),
      });

      await logAudit({
        req,
        action: 'insurance_rejected',
        category: 'user',
        severity: 'medium',
        description: `Seguro de ${user.email} rechazado. Motivo: ${reason.trim()}`,
        targetModel: 'User',
        targetId: user.id,
        targetIdentifier: user.email,
      });

      res.json({ success: true, message: "Seguro rechazado" });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || "Error del servidor" });
    }
  }
);

// @route   POST /api/admin/users/:id/reject-license
// @desc    Rechazar matrícula/licencia de un usuario (con motivo + email)
// @access  Admin+
router.post(
  "/:id/reject-license",
  requirePermission("users:write"),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      if (!isValidUUID(req.params.id)) {
        res.status(400).json({ success: false, message: "ID inválido" });
        return;
      }
      const { reason } = req.body;
      if (!reason || typeof reason !== 'string' || !reason.trim()) {
        res.status(400).json({ success: false, message: "El motivo de rechazo es obligatorio" });
        return;
      }

      const user = await User.findByPk(req.params.id);
      if (!user) {
        res.status(404).json({ success: false, message: "Usuario no encontrado" });
        return;
      }

      await user.update({
        licenseVerified: false,
        licenseVerificationStatus: 'rejected',
        licenseRejectedReason: reason.trim(),
        licenseVerifiedBy: req.user!.id,
        licenseVerifiedAt: new Date(),
      });

      await logAudit({
        req,
        action: 'license_rejected',
        category: 'user',
        severity: 'medium',
        description: `Matrícula de ${user.email} rechazada. Motivo: ${reason.trim()}`,
        targetModel: 'User',
        targetId: user.id,
        targetIdentifier: user.email,
      });

      // Send email notification
      try {
        const emailService = (await import('../../services/email.js')).default;
        await emailService.sendEmail({
          to: user.email,
          subject: 'Tu matrícula profesional fue revisada',
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
              <h2 style="color: #ef4444;">Matrícula no aprobada</h2>
              <p>Hola <strong>${user.name}</strong>,</p>
              <p>Tu matrícula/documento profesional fue revisado por nuestro equipo y lamentablemente no pudo ser aprobado.</p>
              <div style="background: #fef2f2; border-left: 4px solid #ef4444; padding: 12px; margin: 16px 0; border-radius: 4px;">
                <strong>Motivo:</strong> ${reason.trim()}
              </div>
              <p>Por favor, actualizá los documentos en tu perfil y volvé a enviarlos para revisión.</p>
              <a href="${config.clientUrl}/settings?tab=profession"
                 style="display: inline-block; background: #0ea5e9; color: white; padding: 10px 20px; border-radius: 6px; text-decoration: none; margin-top: 8px;">
                Ir a configuración de profesión
              </a>
            </div>
          `,
        });
      } catch (emailErr) {
        console.error('Error sending license rejection email:', emailErr);
      }

      // In-app notification
      try {
        const { Notification } = await import('../../models/sql/Notification.model.js');
        const { socketService } = await import('../../index.js');
        const notif = await Notification.create({
          recipientId: user.id,
          title: 'Matrícula no aprobada',
          message: `Tu matrícula profesional fue rechazada. Motivo: ${reason.trim()}`,
          type: 'warning',
          category: 'account',
          actionText: 'Actualizar documentos',
          data: { tab: 'profession' },
        });
        // La notificación llega en vivo sola: la engancha el modelo (services/avisosPorCambios.ts).
      } catch (notifErr) {
        console.error('Error sending license rejection notification:', notifErr);
      }

      res.json({ success: true, message: "Matrícula rechazada. El usuario fue notificado por email y notificación." });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || "Error del servidor" });
    }
  }
);

export default router;
