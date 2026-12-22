import { Router, Request, Response } from 'express';
import { authMiddleware } from '../middleware/authMiddleware';
import { tenantIsolationMiddleware } from '../middleware/tenantIsolationMiddleware';
import { requirePermission } from '../middleware/rbacMiddleware';
import { rateLimit } from '../middleware/rateLimitMiddleware';
import { WebsiteService } from '../services/WebsiteService';
import { WebsiteGenerationService } from '../services/WebsiteGenerationService';
import { WebsiteAssetService } from '../services/WebsiteAssetService';
import { WebsiteDomainService } from '../services/WebsiteDomainService';
import { WebsiteEntitlementService } from '../services/WebsiteEntitlementService';

const router = Router();

router.use(authMiddleware);
router.use(tenantIsolationMiddleware);

const generationRateLimit = rateLimit({ windowMs: 60 * 1000, maxRequests: 6 });
const uploadRateLimit = rateLimit({ windowMs: 60 * 1000, maxRequests: 20 });

const safeClientError = (err: any, fallback: string) => {
  const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
  const msg = String(err?.message || fallback);
  if (/relation|constraint|syntax error|pg_|sql/i.test(msg)) {
    return { status: status >= 500 ? status : 500, message: fallback };
  }
  return { status, message: msg };
};

// ─── Static / Org-Level Endpoints (must precede /:id) ────────────────────────

router.get('/prefill', requirePermission('settings:read'), async (req: Request, res: Response, next) => {
  try {
    const prefill = await WebsiteService.getPrefillFromOrganization(req.organizationId!);
    const quota = await WebsiteGenerationService.checkGenerationQuota(req.organizationId!);
    res.json({ success: true, data: { prefill, quota } });
  } catch (err) {
    next(err);
  }
});

router.get('/usage', requirePermission('settings:read'), async (req: Request, res: Response, next) => {
  try {
    const summary = await WebsiteEntitlementService.getUsageSummary(req.organizationId!);
    res.json({ success: true, data: summary });
  } catch (err) {
    next(err);
  }
});

router.get('/receptionist-status', requirePermission('settings:read'), async (req: Request, res: Response, next) => {
  try {
    const status = await WebsiteService.getReceptionistIntegrationStatus(req.organizationId!);
    res.json({ success: true, data: status });
  } catch (err) {
    next(err);
  }
});

router.get('/assets', requirePermission('settings:read'), async (req: Request, res: Response, next) => {
  try {
    const assets = await WebsiteAssetService.listAssets(req.organizationId!);
    res.json({ success: true, data: assets });
  } catch (err) {
    next(err);
  }
});

router.post('/assets', requirePermission('settings:manage'), uploadRateLimit, async (req: Request, res: Response) => {
  try {
    const asset = await WebsiteAssetService.uploadBase64Image(req.organizationId!, req.body || {}, req.user?.id);
    res.status(201).json({ success: true, data: asset });
  } catch (err: any) {
    const { status, message } = safeClientError(err, 'Failed to upload image asset.');
    res.status(status).json({ success: false, error: message });
  }
});

router.delete('/assets/:assetId', requirePermission('settings:manage'), async (req: Request, res: Response, next) => {
  try {
    const deleted = await WebsiteAssetService.deleteAsset(req.organizationId!, req.params.assetId);
    if (!deleted) {
      return res.status(404).json({ success: false, error: 'Asset not found.' });
    }
    res.json({ success: true, message: 'Asset deleted.' });
  } catch (err) {
    next(err);
  }
});

// ─── Website CRUD & Generation ───────────────────────────────────────────────

router.get('/', requirePermission('settings:read'), async (req: Request, res: Response, next) => {
  try {
    const websites = await WebsiteService.listWebsites(req.organizationId!);
    res.json({ success: true, data: websites });
  } catch (err) {
    next(err);
  }
});

router.post('/', requirePermission('settings:manage'), async (req: Request, res: Response) => {
  try {
    const created = await WebsiteService.createWebsite(req.organizationId!, req.body || {});
    res.status(201).json({ success: true, data: created });
  } catch (err: any) {
    const { status, message } = safeClientError(err, 'Failed to create website draft.');
    res.status(status).json({ success: false, error: message });
  }
});

router.get('/:id', requirePermission('settings:read'), async (req: Request, res: Response, next) => {
  try {
    const website = await WebsiteService.getWebsiteById(req.organizationId!, req.params.id);
    if (!website) {
      return res.status(404).json({ success: false, error: 'Website not found.' });
    }
    const [jobs, pages, revisions, domains] = await Promise.all([
      WebsiteGenerationService.listJobsForWebsite(req.organizationId!, req.params.id),
      WebsiteService.listPages(req.organizationId!, req.params.id),
      WebsiteService.listRevisions(req.organizationId!, req.params.id),
      WebsiteDomainService.listDomains(req.organizationId!, req.params.id),
    ]);
    res.json({ success: true, data: { ...website, jobs, pages, revisions, domains } });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', requirePermission('settings:manage'), async (req: Request, res: Response) => {
  try {
    const updated = await WebsiteService.updateWebsite(req.organizationId!, req.params.id, req.body || {});
    if (!updated) {
      return res.status(404).json({ success: false, error: 'Website not found.' });
    }
    res.json({ success: true, data: updated });
  } catch (err: any) {
    const { status, message } = safeClientError(err, 'Failed to update website draft.');
    res.status(status).json({ success: false, error: message });
  }
});

router.post('/:id/generate', requirePermission('settings:manage'), generationRateLimit, async (req: Request, res: Response) => {
  try {
    const result = await WebsiteGenerationService.generateForWebsite(
      req.organizationId!,
      req.params.id,
      req.body?.businessInput ?? req.body,
      req.user?.id
    );
    res.json({ success: true, data: result });
  } catch (err: any) {
    const { status, message } = safeClientError(err, 'Website generation failed.');
    res.status(status).json({ success: false, error: message });
  }
});

router.delete('/:id', requirePermission('settings:manage'), async (req: Request, res: Response, next) => {
  try {
    const result = await WebsiteService.deleteWebsite(req.organizationId!, req.params.id);
    if (!result.deleted) {
      if (result.reason === 'ONLY_DRAFTS_DELETABLE') {
        return res.status(400).json({ success: false, error: 'Unpublish the website before deleting it.' });
      }
      return res.status(404).json({ success: false, error: 'Website not found.' });
    }
    res.json({ success: true, message: 'Website draft deleted successfully.' });
  } catch (err) {
    next(err);
  }
});

// ─── Multi-Page Management (Phase 4) ─────────────────────────────────────────

router.get('/:id/pages', requirePermission('settings:read'), async (req: Request, res: Response, next) => {
  try {
    const pages = await WebsiteService.listPages(req.organizationId!, req.params.id);
    res.json({ success: true, data: pages });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/pages', requirePermission('settings:manage'), async (req: Request, res: Response) => {
  try {
    const page = await WebsiteService.createPage(req.organizationId!, req.params.id, req.body || {});
    res.status(201).json({ success: true, data: page });
  } catch (err: any) {
    const { status, message } = safeClientError(err, 'Failed to create page.');
    res.status(status).json({ success: false, error: message });
  }
});

router.put('/:id/pages/:pageId', requirePermission('settings:manage'), async (req: Request, res: Response) => {
  try {
    const page = await WebsiteService.updatePage(req.organizationId!, req.params.id, req.params.pageId, req.body || {});
    if (!page) return res.status(404).json({ success: false, error: 'Page not found.' });
    res.json({ success: true, data: page });
  } catch (err: any) {
    const { status, message } = safeClientError(err, 'Failed to update page.');
    res.status(status).json({ success: false, error: message });
  }
});

router.post('/:id/pages/:pageId/set-home', requirePermission('settings:manage'), async (req: Request, res: Response) => {
  try {
    const pages = await WebsiteService.setHomePage(req.organizationId!, req.params.id, req.params.pageId);
    res.json({ success: true, data: pages });
  } catch (err: any) {
    const { status, message } = safeClientError(err, 'Failed to set homepage.');
    res.status(status).json({ success: false, error: message });
  }
});

router.delete('/:id/pages/:pageId', requirePermission('settings:manage'), async (req: Request, res: Response) => {
  try {
    const deleted = await WebsiteService.deletePage(req.organizationId!, req.params.id, req.params.pageId);
    if (!deleted) return res.status(404).json({ success: false, error: 'Page not found.' });
    res.json({ success: true, message: 'Page deleted.' });
  } catch (err: any) {
    const { status, message } = safeClientError(err, 'Failed to delete page.');
    res.status(status).json({ success: false, error: message });
  }
});

// ─── Revisions & Publishing (Phase 3 + 5A) ────────────────────────────────────

router.get('/:id/revisions', requirePermission('settings:read'), async (req: Request, res: Response, next) => {
  try {
    const revisions = await WebsiteService.listRevisions(req.organizationId!, req.params.id);
    res.json({ success: true, data: revisions });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/revisions', requirePermission('settings:manage'), async (req: Request, res: Response) => {
  try {
    const rev = await WebsiteService.createRevision(
      req.organizationId!,
      req.params.id,
      req.body?.kind === 'AUTO' ? 'AUTO' : 'MANUAL',
      req.user?.id
    );
    res.status(201).json({ success: true, data: rev });
  } catch (err: any) {
    const { status, message } = safeClientError(err, 'Failed to create revision.');
    res.status(status).json({ success: false, error: message });
  }
});

router.post('/:id/revisions/:revisionId/restore', requirePermission('settings:manage'), async (req: Request, res: Response) => {
  try {
    const website = await WebsiteService.restoreRevision(
      req.organizationId!,
      req.params.id,
      req.params.revisionId,
      req.user?.id
    );
    res.json({ success: true, data: website });
  } catch (err: any) {
    const { status, message } = safeClientError(err, 'Failed to restore revision.');
    res.status(status).json({ success: false, error: message });
  }
});

router.post('/:id/publish', requirePermission('settings:manage'), async (req: Request, res: Response) => {
  try {
    const result = await WebsiteService.publishWebsite(req.organizationId!, req.params.id, req.user?.id);
    res.json({ success: true, data: result });
  } catch (err: any) {
    const { status, message } = safeClientError(err, 'Failed to publish website.');
    res.status(status).json({ success: false, error: message });
  }
});

router.post('/:id/unpublish', requirePermission('settings:manage'), async (req: Request, res: Response) => {
  try {
    const website = await WebsiteService.unpublishWebsite(req.organizationId!, req.params.id);
    if (!website) return res.status(404).json({ success: false, error: 'Website not found.' });
    res.json({ success: true, data: website });
  } catch (err: any) {
    const { status, message } = safeClientError(err, 'Failed to unpublish website.');
    res.status(status).json({ success: false, error: message });
  }
});

// ─── Custom Domains (Phase 5B) ───────────────────────────────────────────────

router.get('/:id/domains', requirePermission('settings:read'), async (req: Request, res: Response, next) => {
  try {
    const domains = await WebsiteDomainService.listDomains(req.organizationId!, req.params.id);
    res.json({ success: true, data: domains });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/domains', requirePermission('settings:manage'), async (req: Request, res: Response) => {
  try {
    const dom = await WebsiteDomainService.addCustomDomain(req.organizationId!, req.params.id, req.body?.domain);
    res.status(201).json({ success: true, data: dom });
  } catch (err: any) {
    const { status, message } = safeClientError(err, 'Failed to add custom domain.');
    res.status(status).json({ success: false, error: message });
  }
});

router.post('/:id/domains/:domainId/verify', requirePermission('settings:manage'), async (req: Request, res: Response) => {
  try {
    const dom = await WebsiteDomainService.verifyCustomDomain(
      req.organizationId!,
      req.params.id,
      req.params.domainId
    );
    res.json({ success: true, data: dom });
  } catch (err: any) {
    const { status, message } = safeClientError(err, 'Failed to verify custom domain.');
    res.status(status).json({ success: false, error: message });
  }
});

router.post('/:id/domains/:domainId/primary', requirePermission('settings:manage'), async (req: Request, res: Response) => {
  try {
    const domains = await WebsiteDomainService.setPrimaryDomain(
      req.organizationId!,
      req.params.id,
      req.params.domainId
    );
    res.json({ success: true, data: domains });
  } catch (err: any) {
    const { status, message } = safeClientError(err, 'Failed to update primary domain.');
    res.status(status).json({ success: false, error: message });
  }
});

router.delete('/:id/domains/:domainId', requirePermission('settings:manage'), async (req: Request, res: Response) => {
  try {
    const deleted = await WebsiteDomainService.removeDomain(req.organizationId!, req.params.id, req.params.domainId);
    if (!deleted) return res.status(404).json({ success: false, error: 'Domain not found.' });
    res.json({ success: true, message: 'Domain removed.' });
  } catch (err: any) {
    const { status, message } = safeClientError(err, 'Failed to remove domain.');
    res.status(status).json({ success: false, error: message });
  }
});

export default router;
