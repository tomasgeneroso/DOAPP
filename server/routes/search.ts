import { Router, Request, Response } from "express";
import searchService from "../services/search";
import { buscarPorEtiqueta } from "../services/etiquetas.js";

const router = Router();

/**
 * GET /api/search/jobs — CERRADA (2026-12-10, decisión del dueño: «si no se usa, cerralas»). Ninguna pantalla de la web ni de la app la llamaba: los trabajos se buscan
 * en `GET /api/jobs?query=` (con tolerancia a tildes y errores de tipeo, orden por cercanía y todo lo demás). Responde 410 para que quien la use sepa adónde ir.
 */
router.get("/jobs", (_req: Request, res: Response): void => {
  res.status(410).json({ success: false, code: 'USAR_BUSQUEDA_DE_TRABAJOS', message: 'Los trabajos se buscan con GET /api/jobs?query=…' });
});

/**
 * Todo lo público con una etiqueta, y las relacionadas.
 * GET /api/search/etiqueta/:etiqueta
 */
router.get("/etiqueta/:etiqueta", async (req: Request, res: Response): Promise<void> => {
  try {
    res.json({ success: true, data: await buscarPorEtiqueta(String(req.params.etiqueta)) });
  } catch (error: any) {
    console.error("Buscar por etiqueta:", error?.message);
    res.status(500).json({ success: false, message: "No pudimos buscar esa etiqueta" });
  }
});

/**
 * Get popular tags
 * GET /api/search/tags
 */
router.get("/tags", async (req: Request, res: Response): Promise<void> => {
  try {
    const { limit } = req.query;
    const tagLimit = limit ? parseInt(limit as string) : 20;

    const tags = await searchService.getPopularTags(tagLimit);

    res.json({
      success: true,
      data: tags,
    });
  } catch (error: any) {
    console.error("Get popular tags error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

/**
 * Get all categories with counts
 * GET /api/search/categories
 */
router.get("/categories", async (req: Request, res: Response): Promise<void> => {
  try {
    const categories = await searchService.getCategories();

    res.json({
      success: true,
      data: categories,
    });
  } catch (error: any) {
    console.error("Get categories error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

/**
 * Get search suggestions
 * GET /api/search/suggestions
 */
router.get("/suggestions", async (req: Request, res: Response): Promise<void> => {
  try {
    const { query, limit } = req.query;

    if (!query) {
      res.json({
        success: true,
        data: [],
      });
      return;
    }

    const suggestionLimit = limit ? parseInt(limit as string) : 10;
    const suggestions = await searchService.getSuggestions(
      query as string,
      suggestionLimit
    );

    res.json({
      success: true,
      data: suggestions,
    });
  } catch (error: any) {
    console.error("Get suggestions error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// (Se quitó GET /geocode, un proxy público hacia Nominatim que nadie usaba: con el IP del servidor compartido por todos se podía agotar la cuota. Auditoría 2026-11-24.)

export default router;
