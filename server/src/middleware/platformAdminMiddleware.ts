import { Request, Response, NextFunction } from 'express';
import { db } from '../db';
import { config } from '../config';
import { normalizeEmail } from '../utils/emailNormalizer';

/**
 * Backend authorization guard restricting platform-level admin routes strictly to
 * verified platform administrators (DB `users.is_platform_admin = TRUE` or configured
 * `PLATFORM_ADMIN_EMAILS`). Ordinary business owners / members receive 403 Forbidden.
 */
export const requirePlatformAdmin = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required.',
      });
    }

    const userRow = await db.getOne<{
      id: string;
      email: string;
      is_platform_admin?: boolean;
    }>(
      'SELECT id, email, is_platform_admin FROM users WHERE id = $1',
      [req.user.id]
    );

    if (!userRow) {
      return res.status(401).json({
        success: false,
        error: 'Account no longer exists.',
      });
    }

    const normalizedEmail = normalizeEmail(userRow.email || req.user.email || '');
    const isAdmin =
      userRow.is_platform_admin === true ||
      (normalizedEmail !== '' && config.admin.emails.includes(normalizedEmail));

    if (!isAdmin) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Platform administrator privileges required.',
      });
    }

    next();
  } catch (err) {
    next(err);
  }
};
