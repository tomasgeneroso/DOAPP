import express, { Response } from "express";
import { protect, authorize } from "../../middleware/auth.js";
import { AuthRequest } from "../../types/index.js";
import { User } from "../../models/sql/User.model.js";
import { Contract } from "../../models/sql/Contract.model.js";
import { Job } from "../../models/sql/Job.model.js";
import { Promoter } from "../../models/sql/Promoter.model.js";
import { Advertisement } from "../../models/sql/Advertisement.model.js";
import { Membership } from "../../models/sql/Membership.model.js";
import { Op } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { logAudit } from '../../utils/auditLog.js';

const router = express.Router();

// ============= PROMOTER MANAGEMENT =============

// Get all promoters
router.get(
  "/promoters",
  protect,
  authorize("owner", "super_admin", "admin"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { status, page = 1, limit = 20 } = req.query;
      const query: any = {};

      if (status) query.status = status;

      const { rows: promoters, count: total } = await Promoter.findAndCountAll({
        where: query,
        limit: Number(limit),
        offset: (Number(page) - 1) * Number(limit),
        order: [['createdAt', 'DESC']],
        include: [
          { model: User, as: 'user', attributes: ['name', 'email', 'avatar'] },
          { model: Advertisement, as: 'advertisement' },
          { model: User, as: 'creator', attributes: ['id', 'name'] }
        ]
      });

      res.json({
        promoters,
        pagination: {
          total,
          page: Number(page),
          pages: Math.ceil(total / Number(limit)),
        },
      });
    } catch (error) {
      console.error("Error fetching promoters:", error);
      res.status(500).json({ message: "Error al obtener promotores" });
    }
  }
);

// Create promoter
router.post(
  "/promoters",
  protect,
  authorize("owner", "super_admin", "admin"),
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        userId,
        advertisementId,
        companyName,
        contactName,
        contactEmail,
        contactPhone,
        startDate,
        endDate,
        adType,
        paymentPlan,
        basePrice,
        currency,
        notes,
      } = req.body;

      // Verify user exists
      const user = await User.findByPk(userId);
      if (!user) {
        return res.status(404).json({ message: "Usuario no encontrado" });
      }

      // Verify advertisement exists
      const advertisement = await Advertisement.findByPk(advertisementId);
      if (!advertisement) {
        return res.status(404).json({ message: "Anuncio no encontrado" });
      }

      const promoter = await Promoter.create({
        userId,
        advertisementId,
        companyName,
        contactName,
        contactEmail,
        contactPhone,
        startDate,
        endDate,
        adType,
        paymentPlan,
        pricing: {
          basePrice,
          totalPaid: 0,
          currency: currency || "ARS",
        },
        status: "pending",
        isEnabled: true,
        analytics: {
          totalImpressions: 0,
          totalClicks: 0,
          totalCost: 0,
          averageCTR: 0,
          averageCPM: 0,
          averageCPC: 0,
        },
        createdBy: req.user.id,
      });

      await promoter.reload({
        include: [
          { model: User, as: 'user', attributes: ['name', 'email', 'avatar'] },
          { model: Advertisement, as: 'advertisement' },
          { model: User, as: 'creator', attributes: ['id', 'name'] }
        ]
      });

      void logAudit({ req: req as any, action: 'promoter.create', category: 'system', severity: 'low', description: `Dio de alta el promotor ${promoter.companyName}`, targetModel: 'Promoter', targetId: String(promoter.id) });
      res.status(201).json(promoter);
    } catch (error: any) {
      console.error("Error creating promoter:", error);
      if (error?.name === 'SequelizeValidationError') {
        return res.status(400).json({ message: "Faltan datos del promotor o hay alguno mal escrito." });
      }
      res.status(500).json({ message: "Error al crear promotor" });
    }
  }
);

// Update promoter
router.put(
  "/promoters/:id",
  protect,
  authorize("owner", "super_admin", "admin"),
  async (req: AuthRequest, res: Response) => {
    try {
      const promoter = await Promoter.findByPk(req.params.id);

      if (!promoter) {
        return res.status(404).json({ message: "Promotor no encontrado" });
      }

      const {
        companyName,
        contactName,
        contactEmail,
        contactPhone,
        startDate,
        endDate,
        adType,
        paymentPlan,
        basePrice,
        totalPaid,
        nextPaymentDate,
        lastPaymentDate,
        currency,
        status,
        isEnabled,
        notes,
      } = req.body;

      if (companyName !== undefined) promoter.companyName = companyName;
      if (contactName !== undefined) promoter.contactName = contactName;
      if (contactEmail !== undefined) promoter.contactEmail = contactEmail;
      if (contactPhone !== undefined) promoter.contactPhone = contactPhone;
      if (startDate !== undefined) promoter.startDate = startDate;
      if (endDate !== undefined) promoter.endDate = endDate;
      if (adType !== undefined) promoter.adType = adType;
      if (paymentPlan !== undefined) promoter.paymentPlan = paymentPlan;
      const precios = Object.entries({ basePrice, totalPaid, nextPaymentDate, lastPaymentDate, currency }).filter(([, v]) => v !== undefined);
      if (precios.length) promoter.pricing = { ...promoter.pricing, ...Object.fromEntries(precios) };
      if (status !== undefined) promoter.status = status;
      if (isEnabled !== undefined) promoter.isEnabled = isEnabled;
      if (notes !== undefined) promoter.notes = notes;

      await promoter.save();

      await promoter.reload({
        include: [
          { model: User, as: 'user', attributes: ['name', 'email', 'avatar'] },
          { model: Advertisement, as: 'advertisement' },
          { model: User, as: 'creator', attributes: ['id', 'name'] }
        ]
      });

      res.json(promoter);
    } catch (error) {
      console.error("Error updating promoter:", error);
      res.status(500).json({ message: "Error al actualizar promotor" });
    }
  }
);

// Delete promoter
router.delete(
  "/promoters/:id",
  protect,
  authorize("owner", "super_admin", "admin"),
  async (req: AuthRequest, res: Response) => {
    try {
      const promoter = await Promoter.findByPk(req.params.id);

      if (!promoter) {
        return res.status(404).json({ message: "Promotor no encontrado" });
      }

      const borrado = { empresa: promoter.companyName, estado: promoter.status, totalPagado: promoter.pricing?.totalPaid ?? 0 };
      await promoter.destroy();
      void logAudit({ req: req as any, action: 'promoter.delete', category: 'system', severity: 'medium', description: `Eliminó el promotor ${borrado.empresa} (${borrado.estado})`, targetModel: 'Promoter', targetId: String(req.params.id), metadata: borrado });

      res.json({ message: "Promotor eliminado exitosamente" });
    } catch (error) {
      console.error("Error deleting promoter:", error);
      res.status(500).json({ message: "Error al eliminar promotor" });
    }
  }
);

// Update promoter payment
router.post(
  "/promoters/:id/payment",
  protect,
  authorize("owner", "super_admin", "admin"),
  async (req: AuthRequest, res: Response) => {
    try {
      const promoter = await Promoter.findByPk(req.params.id);

      if (!promoter) {
        return res.status(404).json({ message: "Promotor no encontrado" });
      }

      const { amount, paymentDate, nextPaymentDate } = req.body;

      const monto = Number(amount);
      if (!Number.isFinite(monto) || monto <= 0) {
        return res.status(400).json({ message: "El monto tiene que ser un número mayor que cero" });
      }
      promoter.pricing = {
        ...promoter.pricing,
        totalPaid: (Number(promoter.pricing?.totalPaid) || 0) + monto,
        lastPaymentDate: paymentDate || new Date(),
        ...(nextPaymentDate ? { nextPaymentDate } : {}),
      };

      await promoter.save();
      void logAudit({ req: req as any, action: 'promoter.payment', category: 'system', severity: 'medium', description: `Registró un pago de $${monto} del promotor ${promoter.companyName}`, targetModel: 'Promoter', targetId: String(promoter.id) });

      res.json(promoter);
    } catch (error) {
      console.error("Error updating promoter payment:", error);
      res.status(500).json({ message: "Error al actualizar pago" });
    }
  }
);

// ============= APP STATISTICS =============

// Get general app statistics
router.get(
  "/stats",
  protect,
  authorize("owner", "super_admin", "admin"),
  async (req: AuthRequest, res: Response) => {
    try {
      const now = new Date();
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

      // User statistics
      const totalUsers = await User.count({ where: { role: "user" } });
      const newUsersThisMonth = await User.count({
        where: {
          role: "user",
          createdAt: { [Op.gte]: new Date(now.getFullYear(), now.getMonth(), 1) },
        }
      });

      const usersWithPro = await Membership.count({
        where: {
          status: "active",
          plan: "PRO",
        }
      });

      const usersWithSuperPro = await Membership.count({
        where: {
          status: "active",
          plan: "SUPER_PRO",
        }
      });

      // Age demographics (assuming we have birthDate in User model)
      const users = await User.findAll({
        where: { role: "user" },
        attributes: ["birthDate"]
      });
      const ageGroups = {
        "18-24": 0,
        "25-34": 0,
        "35-44": 0,
        "45-54": 0,
        "55+": 0,
        unknown: 0,
      };

      users.forEach((user: any) => {
        if (!user.birthDate) {
          ageGroups.unknown++;
          return;
        }

        const age = Math.floor(
          (now.getTime() - new Date(user.birthDate).getTime()) / (365.25 * 24 * 60 * 60 * 1000)
        );

        if (age >= 18 && age <= 24) ageGroups["18-24"]++;
        else if (age >= 25 && age <= 34) ageGroups["25-34"]++;
        else if (age >= 35 && age <= 44) ageGroups["35-44"]++;
        else if (age >= 45 && age <= 54) ageGroups["45-54"]++;
        else if (age >= 55) ageGroups["55+"]++;
        else ageGroups.unknown++;
      });

      // Contract statistics
      const totalContracts = await Contract.count();
      const completedContracts = await Contract.count({ where: { status: "completed" } });
      const activeContracts = await Contract.count({ where: { status: "active" } });

      // Jobs statistics
      const totalJobs = await Job.count();
      const activeJobs = await Job.count({ where: { status: "open" } });

      // Revenue statistics
      const completedContractsData = await Contract.findAll({
        where: { status: "completed" },
        attributes: ["commission", "currency"]
      });

      let totalRevenueARS = 0;

      completedContractsData.forEach((contract) => {
        totalRevenueARS += Number(contract.commission) || 0;
      });

      // Conversion rates (visitors to registrations)
      // Note: You'd need to implement visitor tracking for accurate bounce rate
      const registrationRate = {
        totalUsers,
        newUsersThisMonth,
        withPro: usersWithPro,
        withSuperPro: usersWithSuperPro,
        proConversionRate: totalUsers > 0 ? (usersWithPro / totalUsers) * 100 : 0,
        superProConversionRate: totalUsers > 0 ? (usersWithSuperPro / totalUsers) * 100 : 0,
      };

      res.json({
        users: {
          total: totalUsers,
          newThisMonth: newUsersThisMonth,
          withPro: usersWithPro,
          withSuperPro: usersWithSuperPro,
          ageGroups,
        },
        contracts: {
          total: totalContracts,
          completed: completedContracts,
          active: activeContracts,
          completionRate: totalContracts > 0 ? (completedContracts / totalContracts) * 100 : 0,
        },
        jobs: {
          total: totalJobs,
          active: activeJobs,
        },
        revenue: {
          totalARS: totalRevenueARS,
        },
        registrationRate,
      });
    } catch (error) {
      console.error("Error fetching app statistics:", error);
      res.status(500).json({ message: "Error al obtener estadísticas" });
    }
  }
);

// Get user growth trends
router.get(
  "/stats/user-growth",
  protect,
  authorize("owner", "super_admin", "admin"),
  async (req: AuthRequest, res: Response) => {
    try {
      const { months = 12 } = req.query;

      const monthsAgo = new Date();
      monthsAgo.setMonth(monthsAgo.getMonth() - Number(months));

      const userGrowth = await User.findAll({
        where: {
          role: "user",
          createdAt: { [Op.gte]: monthsAgo },
        },
        attributes: [
          [sequelize.fn('YEAR', sequelize.col('createdAt')), 'year'],
          [sequelize.fn('MONTH', sequelize.col('createdAt')), 'month'],
          [sequelize.fn('COUNT', sequelize.col('id')), 'count']
        ],
        group: [
          sequelize.fn('YEAR', sequelize.col('createdAt')),
          sequelize.fn('MONTH', sequelize.col('createdAt'))
        ],
        order: [
          [sequelize.fn('YEAR', sequelize.col('createdAt')), 'ASC'],
          [sequelize.fn('MONTH', sequelize.col('createdAt')), 'ASC']
        ],
        raw: true
      }).then((results: any[]) =>
        results.map(r => ({
          clave: { year: r.year, month: r.month },
          count: parseInt(r.count)
        }))
      );

      res.json({ userGrowth });
    } catch (error) {
      console.error("Error fetching user growth:", error);
      res.status(500).json({ message: "Error al obtener crecimiento de usuarios" });
    }
  }
);

// Get revenue by source
router.get(
  "/stats/revenue-sources",
  protect,
  authorize("owner", "super_admin", "admin"),
  async (req: AuthRequest, res: Response) => {
    try {
      // Commission revenue
      const contractRevenue = await Contract.findAll({
        where: { status: "completed" },
        attributes: [
          'currency',
          [sequelize.fn('SUM', sequelize.col('commission')), 'total'],
          [sequelize.fn('COUNT', sequelize.col('id')), 'count']
        ],
        group: ['currency'],
        raw: true
      }).then((results: any[]) =>
        results.map(r => ({
          clave: r.currency,
          total: parseFloat(r.total) || 0,
          count: parseInt(r.count)
        }))
      );

      // Membership revenue
      const membershipCount = await Membership.count({ where: { status: "active" } });
      const proCount = await Membership.count({ where: { status: "active", plan: "PRO" } });
      const superProCount = await Membership.count({ where: { status: "active", plan: "SUPER_PRO" } });

      // Estimated monthly membership revenue: sum of the ARS price each active
      // membership actually pays (locked at its purchase-day dólar blue rate).
      const estimatedMonthlyMembershipRevenue =
        (await Membership.sum('priceARS', { where: { status: 'active' } })) || 0;

      // Advertisement revenue - Note: This assumes pricing.totalPaid is stored as JSON
      const adRevenueData = await Promoter.findAll({
        where: { status: { [Op.in]: ["active", "ended"] } },
        attributes: ['pricing']
      });

      const adRevenue = adRevenueData.reduce((acc: any[], promoter: any) => {
        const currency = promoter.pricing?.currency || 'ARS';
        const totalPaid = promoter.pricing?.totalPaid || 0;

        const existing = acc.find(r => r.clave === currency);
        if (existing) {
          existing.total += totalPaid;
          existing.count += 1;
        } else {
          acc.push({ clave: currency, total: totalPaid, count: 1 });
        }
        return acc;
      }, []);

      res.json({
        commissions: contractRevenue,
        memberships: {
          active: membershipCount,
          pro: proCount,
          superPro: superProCount,
          estimatedMonthlyRevenue: estimatedMonthlyMembershipRevenue,
        },
        advertisements: adRevenue,
      });
    } catch (error) {
      console.error("Error fetching revenue sources:", error);
      res.status(500).json({ message: "Error al obtener fuentes de ingresos" });
    }
  }
);

export default router;
