import { Router, Request, Response } from 'express';
import { authMiddleware } from '../middleware/authMiddleware';
import { tenantIsolationMiddleware } from '../middleware/tenantIsolationMiddleware';
import { requirePermission } from '../middleware/rbacMiddleware';
import { db } from '../db';
import { UserRole, validateAndNormalizeEmailAddress } from '@onceclic/shared';
import { AppointmentService } from '../services/AppointmentService';
import { isValidIanaTimezone } from '../utils/timezone';
import { validateAndNormalizeWidgetSettings } from '../utils/widgetSettings';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

router.use(authMiddleware);
router.use(tenantIsolationMiddleware);

// Get current organization details and business settings
router.get('/current', async (req: Request, res: Response, next) => {
  try {
    const org = await db.getOne(
      `SELECT id, name, slug, business_type as "businessType", phone, email, website,
              address, timezone, is_active as "isActive", created_at as "createdAt", updated_at as "updatedAt"
       FROM organizations WHERE id = $1`,
      [req.organizationId]
    );

    const settings = await db.getOne(
      `SELECT id, business_hours as "businessHours", services, cancellation_policy as "cancellationPolicy",
              contact_instructions as "contactInstructions", website_chat_enabled as "websiteChatEnabled",
              email_answering_enabled as "emailAnsweringEnabled", reservation_settings as "reservationSettings",
              widget_settings as "widgetSettings", notification_email as "notificationEmail"
       FROM business_settings WHERE organization_id = $1`,
      [req.organizationId]
    );

    if (settings) {
      settings.businessHours = typeof settings.businessHours === 'string' ? JSON.parse(settings.businessHours) : settings.businessHours;
      settings.services = typeof settings.services === 'string' ? JSON.parse(settings.services) : settings.services;
      settings.reservationSettings = typeof settings.reservationSettings === 'string' ? JSON.parse(settings.reservationSettings) : settings.reservationSettings;
      settings.widgetSettings = validateAndNormalizeWidgetSettings(settings.widgetSettings ?? settings.widget_settings, {
        orgName: org?.name,
        websiteChatEnabled: settings.websiteChatEnabled ?? settings.website_chat_enabled ?? true,
        strict: false,
      });
    }

    res.json({
      success: true,
      data: {
        organization: org,
        settings,
        role: req.membership?.role,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Get business data completeness report for current organization
router.get('/completeness', async (req: Request, res: Response, next) => {
  try {
    const { BusinessDataCompletenessService } = await import('../services/BusinessDataCompletenessService');
    const report = await BusinessDataCompletenessService.getCompletenessReport(req.organizationId!);
    res.json({ success: true, data: report });
  } catch (err) {
    next(err);
  }
});

// Update organization profile and business settings
const updateOrgHandler = async (req: Request, res: Response, next: any) => {
  try {
    const {
      name,
      businessType,
      phone,
      email,
      website,
      address,
      timezone,
      businessHours,
      services,
      cancellationPolicy,
      contactInstructions,
      websiteChatEnabled,
      emailAnsweringEnabled,
      reservationSettings,
      notificationEmail,
    } = req.body;

    let validatedNotificationEmail: string | null | undefined = undefined;
    if (notificationEmail !== undefined) {
      const check = validateAndNormalizeEmailAddress(notificationEmail);
      if (!check.valid) {
        return res.status(400).json({
          success: false,
          error: check.error || 'Invalid business owner notification email address.',
        });
      }
      validatedNotificationEmail = check.value || null;
    }

    const normalizedTimezone =
      typeof timezone === 'string' && timezone.trim()
        ? isValidIanaTimezone(timezone)
          ? timezone.trim()
          : undefined
        : undefined;
    if (typeof timezone === 'string' && timezone.trim() && !normalizedTimezone) {
      return res.status(400).json({ success: false, error: `Invalid IANA timezone "${timezone}".` });
    }

    // Update organization
    await db.execute(
      `UPDATE organizations
       SET name = COALESCE($1, name),
           business_type = COALESCE($2, business_type),
           phone = COALESCE($3, phone),
           email = COALESCE($4, email),
           website = COALESCE($5, website),
           address = COALESCE($6, address),
           timezone = COALESCE($7, timezone),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $8`,
      [name, businessType, phone, email, website, address, normalizedTimezone ?? null, req.organizationId]
    );

    // Update settings
    await db.execute(
      `UPDATE business_settings
       SET business_hours = COALESCE($1, business_hours),
           services = COALESCE($2, services),
           cancellation_policy = COALESCE($3, cancellation_policy),
           contact_instructions = COALESCE($4, contact_instructions),
           website_chat_enabled = COALESCE($5, website_chat_enabled),
           email_answering_enabled = COALESCE($6, email_answering_enabled),
           reservation_settings = COALESCE($7, reservation_settings),
           updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $8`,
      [
        businessHours ? JSON.stringify(businessHours) : null,
        services ? JSON.stringify(services) : null,
        cancellationPolicy,
        contactInstructions,
        websiteChatEnabled !== undefined ? websiteChatEnabled : null,
        emailAnsweringEnabled !== undefined ? emailAnsweringEnabled : null,
        reservationSettings ? (typeof reservationSettings === 'string' ? reservationSettings : JSON.stringify(reservationSettings)) : null,
        req.organizationId,
      ]
    );

    if (validatedNotificationEmail !== undefined) {
      await db.execute(
        `UPDATE business_settings
         SET notification_email = $1,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $2`,
        [validatedNotificationEmail, req.organizationId]
      );
    }

    if (Array.isArray(businessHours) && businessHours.length > 0) {
      await AppointmentService.syncAvailabilityAndBusinessHours(req.organizationId!, {
        businessHours,
      });
    }

    res.json({ success: true, message: 'Business profile updated successfully.' });
  } catch (err) {
    next(err);
  }
};

router.put('/current', requirePermission('settings:manage'), updateOrgHandler);
router.patch('/current', requirePermission('settings:manage'), updateOrgHandler);

// Get widget customization settings for authenticated organization
router.get('/widget-settings', requirePermission('settings:read'), async (req: Request, res: Response, next) => {
  try {
    const org = await db.getOne<{ name?: string; slug?: string }>(
      'SELECT name, slug FROM organizations WHERE id = $1',
      [req.organizationId]
    );
    const settings = await db.getOne<{ widget_settings?: any; website_chat_enabled?: boolean }>(
      'SELECT widget_settings, website_chat_enabled FROM business_settings WHERE organization_id = $1',
      [req.organizationId]
    );
    const aiEmployee = await db.getOne<{ greeting_message?: string }>(
      "SELECT greeting_message FROM ai_employees WHERE organization_id = $1 AND status = 'ACTIVE' ORDER BY created_at ASC LIMIT 1",
      [req.organizationId]
    );

    const normalized = validateAndNormalizeWidgetSettings(settings?.widget_settings, {
      orgName: org?.name,
      defaultGreeting: aiEmployee?.greeting_message,
      websiteChatEnabled: settings?.website_chat_enabled ?? true,
      strict: false,
    });

    res.json({ success: true, data: normalized });
  } catch (err) {
    next(err);
  }
});

// Update widget customization settings for authenticated organization
const updateWidgetSettingsHandler = async (req: Request, res: Response, next: any) => {
  try {
    const org = await db.getOne<{ name?: string }>(
      'SELECT name FROM organizations WHERE id = $1',
      [req.organizationId]
    );
    const existingSettings = await db.getOne<{ widget_settings?: any; website_chat_enabled?: boolean }>(
      'SELECT widget_settings, website_chat_enabled FROM business_settings WHERE organization_id = $1',
      [req.organizationId]
    );

    const normalized = validateAndNormalizeWidgetSettings(req.body, {
      existingRaw: existingSettings?.widget_settings,
      orgName: org?.name,
      websiteChatEnabled: existingSettings?.website_chat_enabled ?? true,
      strict: true,
    });

    await db.execute(
      `UPDATE business_settings
       SET widget_settings = $1,
           website_chat_enabled = COALESCE($2, website_chat_enabled),
           updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $3`,
      [
        JSON.stringify(normalized),
        typeof normalized.websiteChatEnabled === 'boolean' ? normalized.websiteChatEnabled : null,
        req.organizationId,
      ]
    );

    res.json({
      success: true,
      message: 'Widget customization saved successfully.',
      data: normalized,
    });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (/invalid|must be|too large|only png|expected/i.test(msg)) {
      return res.status(400).json({ success: false, error: msg });
    }
    next(err);
  }
};

router.put('/widget-settings', requirePermission('settings:manage'), updateWidgetSettingsHandler);
router.patch('/widget-settings', requirePermission('settings:manage'), updateWidgetSettingsHandler);

// Get members
router.get('/members', requirePermission('org:read'), async (req: Request, res: Response, next) => {
  try {
    const membersRes = await db.query(
      `SELECT om.id, om.role, om.created_at as "createdAt",
              u.id as "userId", u.email, u.full_name as "fullName"
       FROM organization_memberships om
       JOIN users u ON om.user_id = u.id
       WHERE om.organization_id = $1
       ORDER BY om.created_at ASC`,
      [req.organizationId]
    );

    res.json({ success: true, data: membersRes.rows });
  } catch (err) {
    next(err);
  }
});

// Invite / Add a member
router.post('/members', requirePermission('org:manage'), async (req: Request, res: Response, next) => {
  try {
    const { email, role } = req.body;
    if (!email || !role) {
      return res.status(400).json({ success: false, error: 'Email and role are required.' });
    }

    let user = await db.getOne('SELECT id, email, full_name FROM users WHERE email = $1', [email.toLowerCase().trim()]);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User with this email not found. Please have them register first.' });
    }

    // Check existing membership
    const existing = await db.getOne(
      'SELECT id FROM organization_memberships WHERE organization_id = $1 AND user_id = $2',
      [req.organizationId, user.id]
    );

    if (existing) {
      return res.status(400).json({ success: false, error: 'User is already a member of this organization.' });
    }

    await db.execute(
      `INSERT INTO organization_memberships (id, organization_id, user_id, role, created_at, updated_at)
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [uuidv4(), req.organizationId, user.id, role as UserRole]
    );

    res.status(201).json({ success: true, message: 'Member added successfully.' });
  } catch (err) {
    next(err);
  }
});

// Complete Onboarding: Save industry, settings, knowledge chunks, and start 14-day free trial
const completeOnboardingHandler = async (req: Request, res: Response, next: any) => {
  try {
    const { AuthService } = await import('../services/AuthService');
    const {
      industry,
      businessKnowledge,
      businessName,
      address,
      timezone,
      services,
      reservationSettings,
      businessHours,
      openingHoursStr,
    } = req.body;

    const result = await AuthService.completeOnboarding({
      userId: req.user!.id,
      organizationId: req.organizationId!,
      industry,
      businessKnowledge,
      businessName,
      address,
      timezone,
      services,
      reservationSettings,
      businessHours,
      openingHoursStr,
    });

    res.json({
      success: true,
      message: 'Onboarding completed successfully. 14-Day Free Trial activated.',
      data: result,
    });
  } catch (err) {
    next(err);
  }
};

router.post('/onboarding', requirePermission('settings:manage'), completeOnboardingHandler);
router.post('/complete-onboarding', requirePermission('settings:manage'), completeOnboardingHandler);

export default router;

