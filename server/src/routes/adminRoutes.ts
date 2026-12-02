import { Router, Request, Response } from 'express';
import { authMiddleware } from '../middleware/authMiddleware';
import { requirePlatformAdmin } from '../middleware/platformAdminMiddleware';
import { AdminService } from '../services/AdminService';

const router = Router();

router.use(authMiddleware);
router.use(requirePlatformAdmin);

router.get('/trials', async (req: Request, res: Response, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;

    const result = await AdminService.listTrialAccounts({ status, search });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

export default router;
