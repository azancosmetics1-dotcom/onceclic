import { Router, Request, Response } from 'express';
import { WebsiteService } from '../services/WebsiteService';
import { rateLimit } from '../middleware/rateLimitMiddleware';

const router = Router();
router.use(rateLimit({ windowMs: 60 * 1000, maxRequests: 120 }));

// Resolve published website snapshot by subdomain slug (never returns DRAFT sites)
router.get('/by-slug/:slug', async (req: Request, res: Response, next) => {
  try {
    const snapshot = await WebsiteService.getPublishedSnapshot({ slug: req.params.slug });
    if (!snapshot) {
      return res.status(404).json({ success: false, error: 'Published website not found.' });
    }
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.json({ success: true, data: snapshot });
  } catch (err) {
    next(err);
  }
});

// Resolve published website snapshot by verified hostname (subdomain or custom domain)
router.get('/by-host', async (req: Request, res: Response, next) => {
  try {
    const rawHost = String(req.query.host || req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    if (!rawHost) {
      return res.status(400).json({ success: false, error: 'Hostname is required.' });
    }
    const snapshot = await WebsiteService.getPublishedSnapshot({ host: rawHost });
    if (!snapshot) {
      return res.status(404).json({ success: false, error: 'Published website not found for host.' });
    }
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.json({ success: true, data: snapshot });
  } catch (err) {
    next(err);
  }
});

// Dynamic sitemap.xml for a published site (prefers verified primary custom domain)
router.get('/by-slug/:slug/sitemap.xml', async (req: Request, res: Response, next) => {
  try {
    const snapshot = await WebsiteService.getPublishedSnapshot({ slug: req.params.slug });
    if (!snapshot) {
      return res.status(404).send('Not found');
    }
    const baseUrl = (
      snapshot.canonicalBaseUrl ||
      (snapshot.primaryDomain ? `https://${snapshot.primaryDomain}` : `https://${snapshot.slug}.onceclic.com`)
    ).replace(/\/$/, '');

    const seen = new Set<string>();
    const urls = snapshot.pages
      .map((p) => (p.isHome ? `${baseUrl}/` : `${baseUrl}/${p.slug.replace(/^\/+/, '')}`))
      .filter((loc) => {
        if (seen.has(loc)) return false;
        seen.add(loc);
        return true;
      })
      .map((loc) => `  <url><loc>${loc.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</loc></url>`)
      .join('\n');

    res.setHeader('Content-Type', 'application/xml');
    res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`);
  } catch (err) {
    next(err);
  }
});

export default router;
