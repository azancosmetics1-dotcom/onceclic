import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { db } from '../db';
import { config } from '../config';
import {
  User,
  Organization,
  OrganizationMembership,
  UserRole,
  AuthResponse,
  RegisterRequest,
  LoginRequest,
  AuditAction,
  KnowledgeSourceType,
  DayBusinessHours,
} from '@onceclic/shared';
import { PaddleBillingService } from './PaddleBillingService';
import { CreemBillingService } from './CreemBillingService';
import { AppointmentService, isGenuineServiceId } from './AppointmentService';
import { isValidIanaTimezone, normalizeTimezone } from '../utils/timezone';
import { KnowledgeService } from './KnowledgeService';
import { AuditService } from './AuditService';
import { ResendEmailService } from './ResendEmailService';
import { TrialService } from './TrialService';
import { VoiceAssistantProvisioningService } from './voice/VoiceAssistantProvisioningService';
import { normalizeEmail } from '../utils/emailNormalizer';
import { v4 as uuidv4 } from 'uuid';

export interface ExtendedAuthResponse extends AuthResponse {
  verificationToken?: string;
  emailVerificationRequired?: boolean;
}

export class AuthService {
  private static isPlatformAdminUser(userRecord?: { email?: string; is_platform_admin?: boolean } | null): boolean {
    if (!userRecord) return false;
    if (userRecord.is_platform_admin === true) return true;
    const norm = normalizeEmail(userRecord.email || '');
    return Boolean(norm && config.admin.emails.includes(norm));
  }

  /**
   * Register a new user, create default business workspace, AI receptionist, and settings atomically.
   */
  static async register(params: RegisterRequest, ipAddress?: string): Promise<ExtendedAuthResponse> {
    const email = normalizeEmail(params.email);
    if (!email || !params.password || params.password.length < 6) {
      const err: any = new Error('Valid email and password (minimum 6 characters) are required.');
      err.status = 400;
      err.statusCode = 400;
      err.code = 'INVALID_SIGNUP_INPUT';
      throw err;
    }

    // Check if user already exists (case-insensitive)
    const existing = await db.getOne('SELECT id FROM users WHERE LOWER(TRIM(email)) = $1', [email]);
    if (existing) {
      const err: any = new Error('An account with this email address already exists.');
      err.status = 409;
      err.statusCode = 409;
      err.code = 'ACCOUNT_ALREADY_EXISTS';
      throw err;
    }

    const passwordHash = await bcrypt.hash(params.password, 10);
    const userId = uuidv4();
    const fullName = params.fullName || 'Business Owner';
    const hasOnboardingData = Boolean(
      params.industry && params.businessKnowledge && params.businessKnowledge.trim().length >= 15
    );
    const rawVerificationToken = crypto.randomBytes(32).toString('hex');
    const verificationTokenHash = crypto.createHash('sha256').update(rawVerificationToken).digest('hex');
    const verificationExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const isAdmin = this.isPlatformAdminUser({ email, is_platform_admin: false });

    // Execute user creation + default workspace + verification token atomically so failures never orphan a user row
    let workspace: { organization: Organization; membership: OrganizationMembership };
    try {
      workspace = await db.withTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO users (id, email, password_hash, full_name, is_email_verified, created_at, updated_at)
           VALUES ($1, $2, $3, $4, FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          [userId, email, passwordHash, fullName]
        );

        const ws = await this.setupDefaultWorkspace(
          userId,
          fullName,
          params.businessName,
          email,
          params.industry,
          params.businessKnowledge,
          tx,
          true,
          params.timezone
        );

        await tx.execute(
          `INSERT INTO email_verifications (id, user_id, token_hash, expires_at, created_at)
           VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)`,
          [uuidv4(), userId, verificationTokenHash, verificationExpiresAt.toISOString()]
        );

        return ws;
      });
    } catch (err: any) {
      const errMsg = String(err?.message || '');
      if (
        err?.code === 'ACCOUNT_ALREADY_EXISTS' ||
        (err?.code === '23505' && /users_email/i.test(errMsg)) ||
        /users_email_key/i.test(errMsg)
      ) {
        const dupErr: any = new Error('An account with this email address already exists.');
        dupErr.status = 409;
        dupErr.statusCode = 409;
        dupErr.code = 'ACCOUNT_ALREADY_EXISTS';
        throw dupErr;
      }
      throw err;
    }

    const orgId = workspace.organization.id;
    const businessName = workspace.organization.name;
    const slug = workspace.organization.slug;

    // Provision permanent FREE subscription on signup
    await CreemBillingService.createFreeSubscription(orgId).catch((err: any) => {
      console.warn(`[AuthService] Deferred Free subscription creation for org ${orgId}:`, err?.message || err);
    });

    // If onboarding data was provided inline during registration, initialize knowledge post-commit
    if (hasOnboardingData && email) {
      try {
        await KnowledgeService.addSource({
          organizationId: orgId,
          sourceType: KnowledgeSourceType.BUSINESS_INFO,
          title: `${businessName} - Core Business Knowledge`,
          rawContent: params.businessKnowledge!.trim(),
          userId,
        });
      } catch (postErr) {
        // Compensate if optional inline onboarding fails so user isn't left in broken state
        await db.execute('DELETE FROM organizations WHERE id = $1', [orgId]).catch(() => {});
        await db.execute('DELETE FROM users WHERE id = $1', [userId]).catch(() => {});
        throw postErr;
      }
    }

    // 4. Send transactional verification email via Resend
    try {
      await ResendEmailService.sendVerificationEmail({
        toEmail: email,
        token: rawVerificationToken,
        fullName: params.fullName,
        organizationId: orgId,
        userId,
      });
    } catch (err: any) {
      console.error('[AuthService] Failed to dispatch verification email via Resend:', err?.message || err);
    }

    // 5. Audit logs
    await AuditService.log({
      organizationId: orgId,
      userId,
      action: AuditAction.USER_REGISTERED,
      entityType: 'USER',
      entityId: userId,
      metadata: { email },
      ipAddress,
    });

    await AuditService.log({
      organizationId: orgId,
      userId,
      action: AuditAction.EMAIL_VERIFICATION_SENT,
      entityType: 'USER',
      entityId: userId,
      metadata: { email, expiresAt: verificationExpiresAt.toISOString() },
      ipAddress,
    });

    await AuditService.log({
      organizationId: orgId,
      userId,
      action: AuditAction.ORGANIZATION_CREATED,
      entityType: 'ORGANIZATION',
      entityId: orgId,
      metadata: { name: businessName, slug },
      ipAddress,
    });

    // Generate JWT Token
    const token = jwt.sign({ userId, email, tokenVersion: 0 }, config.jwtSecret, { expiresIn: '7d' });

    const user: User = {
      id: userId,
      email,
      fullName,
      isEmailVerified: false,
      isPlatformAdmin: isAdmin,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    return {
      user,
      token,
      organization: workspace.organization,
      membership: workspace.membership,
      verificationToken: rawVerificationToken,
      emailVerificationRequired: true,
    };
  }

  /**
   * Helper to normalize and validate industry type.
   */
  static normalizeIndustry(industry: string): 'Clinic' | 'Restaurant' | 'Salon' {
    if (!industry || typeof industry !== 'string') {
      throw new Error('Please select a valid industry: Clinic, Restaurant, or Salon.');
    }
    const clean = industry.trim().toLowerCase();
    if (clean.includes('clinic') || clean.includes('health') || clean.includes('medical') || clean.includes('dental')) {
      return 'Clinic';
    }
    if (clean.includes('restaurant') || clean.includes('cafe') || clean.includes('dining') || clean.includes('hospitality')) {
      return 'Restaurant';
    }
    if (clean.includes('salon') || clean.includes('spa') || clean.includes('beauty') || clean.includes('barber')) {
      return 'Salon';
    }
    throw new Error('Please select a valid industry: Clinic, Restaurant, or Salon.');
  }

  /**
   * Helper to validate meaningful business knowledge.
   */
  static validateBusinessKnowledge(knowledge: string): string {
    if (!knowledge || typeof knowledge !== 'string') {
      throw new Error('Business knowledge is required (minimum 15 characters).');
    }
    const trimmed = knowledge.trim();
    if (trimmed.length < 15) {
      throw new Error('Please provide meaningful business information of at least 15 characters.');
    }
    // Block meaningless filler
    const lower = trimmed.toLowerCase();
    const fillers = ['hello', 'test', 'abc', '123', 'whitespace', 'asdf', 'qwerty', 'aaaa', 'xxxx'];
    if (fillers.includes(lower) || /^(.)\1+$/.test(lower) || /^[0-9\s!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]+$/.test(lower)) {
      throw new Error('Please provide meaningful business details (opening hours, services, prices, or policies).');
    }
    return trimmed;
  }

  /**
   * Complete business onboarding: validate industry + knowledge, save business settings, create knowledge chunks, and start 14-day trial.
   */
  static async completeOnboarding(params: {
    userId: string;
    organizationId: string;
    industry: string;
    businessKnowledge: string;
    businessName?: string;
    address?: string;
    timezone?: string;
    services?: any[];
    reservationSettings?: any;
    businessHours?: DayBusinessHours[];
    openingHoursStr?: string;
  }): Promise<{ organization: Organization; trial: any }> {
    const normalizedIndustry = this.normalizeIndustry(params.industry);
    const industrySlug = normalizedIndustry.toLowerCase();
    const validKnowledge = this.validateBusinessKnowledge(params.businessKnowledge);
    const validTimezone =
      params.timezone && isValidIanaTimezone(params.timezone) ? params.timezone.trim() : null;

    const userRecord = await db.getOne('SELECT email FROM users WHERE id = $1', [params.userId]);
    const email = userRecord?.email;

    // 1. Update organization details
    if (params.businessName || params.address || validTimezone) {
      await db.execute(
        `UPDATE organizations
         SET business_type = $1,
             name = COALESCE($2, name),
             address = COALESCE($3, address),
             timezone = COALESCE($4, timezone),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $5`,
        [normalizedIndustry, params.businessName || null, params.address || null, validTimezone, params.organizationId]
      );
    } else {
      await db.execute(
        `UPDATE organizations
         SET business_type = $1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2`,
        [normalizedIndustry, params.organizationId]
      );
    }

    // 2. Normalize onboarding services & update business settings
    const normalizedServices = Array.isArray(params.services)
      ? params.services
          .filter((s) => s && typeof s.name === 'string' && s.name.trim())
          .map((s) => ({
            ...s,
            id: isGenuineServiceId(s.id) ? String(s.id).trim() : `srv_${uuidv4().slice(0, 8)}`,
            name: String(s.name).trim(),
            durationMinutes:
              typeof s.durationMinutes === 'number' && Number.isFinite(s.durationMinutes) && s.durationMinutes > 0
                ? Math.round(s.durationMinutes)
                : 30,
            price: typeof s.price === 'number' && Number.isFinite(s.price) ? s.price : Number(s.price) || 0,
            isActive: s.isActive !== false,
          }))
      : null;

    await db.execute(
      `UPDATE business_settings
       SET industry_type = $1,
           services = COALESCE($2, services),
           reservation_settings = COALESCE($3, reservation_settings),
           updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $4`,
      [
        industrySlug,
        normalizedServices && normalizedServices.length > 0 ? JSON.stringify(normalizedServices) : null,
        params.reservationSettings ? (typeof params.reservationSettings === 'string' ? params.reservationSettings : JSON.stringify(params.reservationSettings)) : null,
        params.organizationId,
      ]
    );

    // Sync onboarding services into salon_services for Salon organizations so IDs always align
    if (industrySlug === 'salon' && normalizedServices && normalizedServices.length > 0) {
      for (const srv of normalizedServices) {
        const existingSalonSrv = await db.getOne<{ id: string }>(
          'SELECT id FROM salon_services WHERE organization_id = $1 AND id = $2',
          [params.organizationId, srv.id]
        );
        if (!existingSalonSrv) {
          await db.execute(
            `INSERT INTO salon_services (
               id, organization_id, name, description, price, duration_minutes, is_active, created_at, updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
            [
              srv.id,
              params.organizationId,
              srv.name,
              srv.description || null,
              srv.price,
              srv.durationMinutes,
              srv.isActive,
            ]
          );
        }
      }
    }

    // 2b. Synchronize structured businessHours / openingHoursStr -> availability_rules + business_settings.business_hours
    if (Array.isArray(params.businessHours) && params.businessHours.length > 0) {
      await AppointmentService.syncAvailabilityAndBusinessHours(params.organizationId, {
        businessHours: params.businessHours,
        seedMissingDays: true,
      });
    } else if (typeof params.openingHoursStr === 'string' && params.openingHoursStr.trim()) {
      const parsedHours = AppointmentService.parseOpeningHoursToBusinessHours(params.openingHoursStr);
      await AppointmentService.syncAvailabilityAndBusinessHours(params.organizationId, {
        businessHours: parsedHours,
        seedMissingDays: true,
      });
    } else {
      await AppointmentService.syncAvailabilityAndBusinessHours(params.organizationId, {
        seedMissingDays: true,
      });
    }

    // 3. Update AI Employee instructions
    const orgRecord = await db.getOne('SELECT name, address FROM organizations WHERE id = $1', [params.organizationId]);
    const bName = orgRecord?.name || 'My Business';
    const bAddr = orgRecord?.address || params.address || 'Configured online';
    const bHours = params.openingHoursStr || 'Monday-Friday 9:00 AM - 5:00 PM';

    const aiRole =
      normalizedIndustry === 'Clinic'
        ? 'Medical & Clinic Receptionist'
        : normalizedIndustry === 'Restaurant'
        ? 'Restaurant Host & Receptionist'
        : 'Salon & Spa Receptionist';

    const aiInstructions =
      normalizedIndustry === 'Clinic'
        ? `You are the AI receptionist for ${bName}. Help patients understand available treatments, consultation fees, and clinic hours. Guide them to schedule appointments. Never provide medical diagnoses.`
        : normalizedIndustry === 'Restaurant'
        ? `You are the AI host for ${bName}. Help guests with table reservations, party sizes, dining hours, and menu inquiries.`
        : `You are the AI receptionist for ${bName}. Help clients book styling, hair, and beauty appointments, and explain service pricing and opening hours.`;

    await db.execute(
      `UPDATE ai_employees
       SET role_title = $1,
           instructions = $2,
           business_context = $3,
           updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $4`,
      [
        aiRole,
        aiInstructions,
        `Business: ${bName}. Industry: ${normalizedIndustry}. Address: ${bAddr}. Hours: ${bHours}.`,
        params.organizationId,
      ]
    );

    // 4. Save Knowledge Source & Chunks
    const knowledgeSource = await KnowledgeService.addSource({
      organizationId: params.organizationId,
      sourceType: KnowledgeSourceType.BUSINESS_INFO,
      title: `${bName} - Verified Business Knowledge`,
      rawContent: validKnowledge,
      userId: params.userId,
    });

    // 5. Verify knowledge exists before starting trial
    const chunksRes = await db.query(
      'SELECT id FROM knowledge_chunks WHERE organization_id = $1',
      [params.organizationId]
    );

    if (!chunksRes.rows || chunksRes.rows.length === 0) {
      throw new Error('Failed to index business knowledge. Please try submitting again.');
    }

    // 6. Ensure permanent FREE subscription is active (preserve existing TRIAL or paid subscription if present)
    let trialResult: any = null;
    const existingSub = await db.getOne<{ id: string; status: string; plan_tier: string | null; trial_ends_at: string }>(
      'SELECT id, status, plan_tier, trial_ends_at FROM subscriptions WHERE organization_id = $1',
      [params.organizationId]
    );
    if (!existingSub) {
      const freeSub = await CreemBillingService.createFreeSubscription(params.organizationId);
      trialResult = {
        success: true,
        trialEndsAt: new Date(freeSub.trialEndsAt),
        message: 'Permanent Free plan is active for this workspace.',
      };
    } else {
      trialResult = {
        success: true,
        trialEndsAt: existingSub.trial_ends_at ? new Date(existingSub.trial_ends_at) : new Date(),
        message: 'Subscription is active for this workspace.',
      };
    }

    // 7. Auto-provision AI voice receptionist (Gemini Live — no external assistant required)
    try {
      await VoiceAssistantProvisioningService.getOrCreateOrganizationAssistant(params.organizationId);
    } catch (vapiErr) {
      console.warn(`[Onboarding] Deferred voice AI provisioning for org ${params.organizationId}:`, vapiErr);
    }

    const updatedOrg = await db.getOne<Organization>(
      `SELECT id, name, slug, business_type as "businessType", phone, email, website, address, timezone, is_active as "isActive", created_at as "createdAt", updated_at as "updatedAt"
       FROM organizations WHERE id = $1`,
      [params.organizationId]
    );

    await AuditService.log({
      organizationId: params.organizationId,
      userId: params.userId,
      action: AuditAction.AI_EMPLOYEE_UPDATED,
      entityType: 'ORGANIZATION',
      entityId: params.organizationId,
      metadata: { industry: normalizedIndustry, knowledgeSourceId: knowledgeSource.id, trialActivated: true },
    });

    return { organization: updatedOrg!, trial: trialResult };
  }

  /**
   * Helper to initialize default organization, AI receptionist, business settings, availability, and knowledge base.
   */
  private static async setupDefaultWorkspace(
    userId: string,
    fullName: string,
    businessNameParam?: string,
    userEmail?: string,
    industryParam?: string,
    businessKnowledgeParam?: string,
    txDb: { query: typeof db.query; getOne: typeof db.getOne; execute: typeof db.execute } = db,
    skipPostOnboardingSync: boolean = false,
    timezoneParam?: string
  ): Promise<{ organization: Organization; membership: OrganizationMembership }> {
    const orgId = uuidv4();
    const businessName = businessNameParam || `${fullName || 'My'} Business`;
    const cleanBase =
      businessName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'business';
    const slug = `${cleanBase}-${crypto.randomBytes(4).toString('hex')}`;

    const hasOnboardingData = industryParam && businessKnowledgeParam && businessKnowledgeParam.trim().length >= 15;
    const initialBusinessType = hasOnboardingData ? this.normalizeIndustry(industryParam) : 'ONBOARDING_REQUIRED';
    const initialTimezone = normalizeTimezone(timezoneParam);

    // 1. Create Organization
    await txDb.execute(
      `INSERT INTO organizations (id, name, slug, business_type, timezone, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [orgId, businessName, slug, initialBusinessType, initialTimezone]
    );

    // 2. Create Membership (Owner)
    const membershipId = uuidv4();
    await txDb.execute(
      `INSERT INTO organization_memberships (id, organization_id, user_id, role, created_at, updated_at)
       VALUES ($1, $2, $3, 'OWNER', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [membershipId, orgId, userId]
    );

    // 3. Create Default AI Receptionist
    const aiEmployeeId = uuidv4();
    await txDb.execute(
      `INSERT INTO ai_employees (
         id, organization_id, name, role_title, description, personality, tone,
         instructions, business_context, greeting_message, fallback_message, status, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [
        aiEmployeeId,
        orgId,
        'Luna',
        'AI Receptionist & Assistant',
        'Handles customer questions, books appointments, and routes urgent inquiries.',
        'Friendly, professional, helpful, and concise.',
        'warm, polished, and courteous',
        'Always verify customer needs politely. Guide them to schedule an appointment when appropriate. If you lack information, be honest and offer human assistance.',
        `Business: ${businessName}. Operating hours: Monday-Friday 9:00 AM - 5:00 PM.`,
        `Hi there! Welcome to ${businessName}. I am Luna, your AI receptionist. How can I help you today?`,
        "I'm sorry, I don't have enough details on that yet. Would you like to speak with a member of our team?",
      ]
    );

    // 4. Create Default Business Settings
    const defaultHours = [
      { dayOfWeek: 0, openTime: '09:00', closeTime: '17:00', isClosed: true },
      { dayOfWeek: 1, openTime: '09:00', closeTime: '17:00', isClosed: false },
      { dayOfWeek: 2, openTime: '09:00', closeTime: '17:00', isClosed: false },
      { dayOfWeek: 3, openTime: '09:00', closeTime: '17:00', isClosed: false },
      { dayOfWeek: 4, openTime: '09:00', closeTime: '17:00', isClosed: false },
      { dayOfWeek: 5, openTime: '09:00', closeTime: '17:00', isClosed: false },
      { dayOfWeek: 6, openTime: '09:00', closeTime: '17:00', isClosed: true },
    ];

    const defaultServices = [
      { id: 'srv_1', name: 'General Consultation', durationMinutes: 30, price: 0, description: 'Initial consultation and inquiry.' },
      { id: 'srv_2', name: 'Standard Service Session', durationMinutes: 60, price: 100, description: 'Standard client appointment session.' },
    ];

    await txDb.execute(
      `INSERT INTO business_settings (
         id, organization_id, business_hours, services, cancellation_policy,
         contact_instructions, website_chat_enabled, email_answering_enabled, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, TRUE, FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [
        uuidv4(),
        orgId,
        JSON.stringify(defaultHours),
        JSON.stringify(defaultServices),
        'Please give at least 24 hours notice for appointment cancellations or rescheduling.',
        'You can reach us directly via this chat or our business email.',
      ]
    );

    // 5. Create Explicit 7-Day Availability Rules (Mon-Fri open 09:00-17:00, Sun/Sat closed)
    for (const dayRule of defaultHours) {
      await txDb.execute(
        `INSERT INTO availability_rules (
           id, organization_id, day_of_week, start_time, end_time, slot_duration_minutes, buffer_minutes, is_available, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [uuidv4(), orgId, dayRule.dayOfWeek, dayRule.openTime, dayRule.closeTime, 30, 10, !dayRule.isClosed]
      );
    }

    // 6. If onboarding data was provided during registration (non-tx call), initialize knowledge and start trial
    if (!skipPostOnboardingSync && hasOnboardingData && userEmail) {
      await KnowledgeService.addSource({
        organizationId: orgId,
        sourceType: KnowledgeSourceType.BUSINESS_INFO,
        title: `${businessName} - Core Business Knowledge`,
        rawContent: businessKnowledgeParam!.trim(),
        userId,
      });

      const eligibility = await TrialService.checkEligibility(userEmail);
      if (eligibility.eligible) {
        await TrialService.redeemTrial({ userId, organizationId: orgId, email: userEmail });
      }
    }

    const organization: Organization = {
      id: orgId,
      name: businessName,
      slug,
      businessType: initialBusinessType,
      timezone: initialTimezone,
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const membership: OrganizationMembership = {
      id: membershipId,
      organizationId: orgId,
      userId,
      role: UserRole.OWNER,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    return { organization, membership };
  }

  /**
   * Log in an existing user and retrieve their organization membership.
   */
  static async login(params: LoginRequest, ipAddress?: string): Promise<AuthResponse> {
    const email = normalizeEmail(params.email);
    if (!email || !params.password) {
      throw new Error('Email and password are required.');
    }

    const userRecord = await db.getOne(
      'SELECT id, email, password_hash, full_name, is_email_verified, is_platform_admin, token_version, created_at, updated_at FROM users WHERE LOWER(TRIM(email)) = $1',
      [email]
    );

    if (!userRecord) {
      throw new Error('Invalid email or password.');
    }

    const isMatch = await bcrypt.compare(params.password, userRecord.password_hash);
    if (!isMatch) {
      throw new Error('Invalid email or password.');
    }

    // Require account email verification
    if (!userRecord.is_email_verified) {
      const err: any = new Error('Please verify your email before accessing ONCEClic.');
      err.code = 'EMAIL_NOT_VERIFIED';
      err.status = 403;
      err.email = email;
      throw err;
    }

    // Retrieve primary membership and organization
    const membershipRecord = await db.getOne(
      `SELECT om.id as membership_id, om.role, om.created_at as membership_created_at,
              o.id as org_id, o.name as org_name, o.slug as org_slug, o.business_type,
              o.phone, o.email as org_email, o.website, o.address, o.timezone, o.is_active
       FROM organization_memberships om
       JOIN organizations o ON om.organization_id = o.id
       WHERE om.user_id = $1
       ORDER BY om.created_at ASC LIMIT 1`,
      [userRecord.id]
    );

    const tokenVersion = userRecord.token_version || 0;
    const token = jwt.sign({ userId: userRecord.id, email: userRecord.email, tokenVersion }, config.jwtSecret, {
      expiresIn: '7d',
    });

    const user: User = {
      id: userRecord.id,
      email: userRecord.email,
      fullName: userRecord.full_name,
      isEmailVerified: !!userRecord.is_email_verified,
      isPlatformAdmin: this.isPlatformAdminUser(userRecord),
      createdAt: userRecord.created_at,
      updatedAt: userRecord.updated_at,
    };

    let organization: Organization | undefined;
    let membership: OrganizationMembership | undefined;

    if (membershipRecord) {
      organization = {
        id: membershipRecord.org_id,
        name: membershipRecord.org_name,
        slug: membershipRecord.org_slug,
        businessType: membershipRecord.business_type,
        phone: membershipRecord.phone,
        email: membershipRecord.org_email,
        website: membershipRecord.website,
        address: membershipRecord.address,
        timezone: membershipRecord.timezone,
        isActive: !!membershipRecord.is_active,
        createdAt: userRecord.created_at,
        updatedAt: userRecord.updated_at,
      };

      membership = {
        id: membershipRecord.membership_id,
        organizationId: membershipRecord.org_id,
        userId: userRecord.id,
        role: membershipRecord.role as UserRole,
        createdAt: membershipRecord.membership_created_at,
        updatedAt: membershipRecord.membership_created_at,
      };

      await AuditService.log({
        organizationId: membershipRecord.org_id,
        userId: userRecord.id,
        action: AuditAction.USER_LOGIN,
        entityType: 'USER',
        entityId: userRecord.id,
        ipAddress,
      });
    }

    return { user, token, organization, membership };
  }

  /**
   * Get user session profile and organizations.
   */
  static async getProfile(userId: string): Promise<{
    user: User;
    organizations: Array<{ organization: Organization; membership: OrganizationMembership }>;
  }> {
    const userRecord = await db.getOne(
      'SELECT id, email, full_name, is_email_verified, is_platform_admin, created_at, updated_at FROM users WHERE id = $1',
      [userId]
    );

    if (!userRecord) {
      throw new Error('User not found.');
    }

    const membershipsRes = await db.query(
      `SELECT om.id as membership_id, om.role, om.created_at as membership_created_at,
              o.id as org_id, o.name as org_name, o.slug as org_slug, o.business_type,
              o.phone, o.email as org_email, o.website, o.address, o.timezone, o.is_active
       FROM organization_memberships om
       JOIN organizations o ON om.organization_id = o.id
       WHERE om.user_id = $1`,
      [userId]
    );

    const user: User = {
      id: userRecord.id,
      email: userRecord.email,
      fullName: userRecord.full_name,
      isEmailVerified: !!userRecord.is_email_verified,
      isPlatformAdmin: this.isPlatformAdminUser(userRecord),
      createdAt: userRecord.created_at,
      updatedAt: userRecord.updated_at,
    };

    const organizations = membershipsRes.rows.map((row) => ({
      organization: {
        id: row.org_id,
        name: row.org_name,
        slug: row.org_slug,
        businessType: row.business_type,
        phone: row.phone,
        email: row.org_email,
        website: row.website,
        address: row.address,
        timezone: row.timezone,
        isActive: !!row.is_active,
        createdAt: row.membership_created_at,
        updatedAt: row.membership_created_at,
      },
      membership: {
        id: row.membership_id,
        organizationId: row.org_id,
        userId: userRecord.id,
        role: row.role as UserRole,
        createdAt: row.membership_created_at,
        updatedAt: row.membership_created_at,
      },
    }));

    return { user, organizations };
  }

  /**
   * Verify an email address with a single-use, time-limited cryptographic token.
   */
  static async verifyEmail(
    token: string,
    ipAddress?: string
  ): Promise<{ success: boolean; message: string; user?: User }> {
    if (!token || typeof token !== 'string') {
      const err: any = new Error('This verification link is invalid or has already been used.');
      err.code = 'INVALID_TOKEN';
      err.status = 400;
      throw err;
    }

    const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');
    const verification = await db.getOne(
      'SELECT id, user_id, token_hash, expires_at, used_at FROM email_verifications WHERE token_hash = $1',
      [tokenHash]
    );

    if (!verification) {
      const err: any = new Error('This verification link is invalid or has already been used.');
      err.code = 'INVALID_TOKEN';
      err.status = 400;
      throw err;
    }

    if (verification.used_at) {
      const err: any = new Error('This verification link is invalid or has already been used.');
      err.code = 'ALREADY_USED';
      err.status = 400;
      throw err;
    }

    const expiresAt = new Date(verification.expires_at).getTime();
    if (Date.now() > expiresAt) {
      const err: any = new Error('This verification link has expired.');
      err.code = 'TOKEN_EXPIRED';
      err.status = 400;
      throw err;
    }

    // Mark verification token as used
    await db.execute('UPDATE email_verifications SET used_at = CURRENT_TIMESTAMP WHERE id = $1', [
      verification.id,
    ]);

    // Mark user as verified
    await db.execute(
      'UPDATE users SET is_email_verified = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = $1',
      [verification.user_id]
    );

    const userRecord = await db.getOne(
      'SELECT id, email, full_name, is_email_verified, is_platform_admin, created_at, updated_at FROM users WHERE id = $1',
      [verification.user_id]
    );

    // Retrieve organization for audit logging
    const membership = await db.getOne(
      'SELECT organization_id FROM organization_memberships WHERE user_id = $1 LIMIT 1',
      [verification.user_id]
    );

    if (membership) {
      await AuditService.log({
        organizationId: membership.organization_id,
        userId: verification.user_id,
        action: AuditAction.EMAIL_VERIFIED,
        entityType: 'USER',
        entityId: verification.user_id,
        metadata: { email: userRecord?.email },
        ipAddress,
      });
    }

    const user: User | undefined = userRecord
      ? {
          id: userRecord.id,
          email: userRecord.email,
          fullName: userRecord.full_name,
          isEmailVerified: true,
          isPlatformAdmin: this.isPlatformAdminUser(userRecord),
          createdAt: userRecord.created_at,
          updatedAt: userRecord.updated_at,
        }
      : undefined;

    return { success: true, message: 'Email verified successfully.', user };
  }

  /**
   * Resend a verification email link to the user.
   */
  static async resendVerification(
    email: string,
    ipAddress?: string
  ): Promise<{ success: boolean; message: string; verificationToken?: string }> {
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail) {
      throw new Error('Email address is required.');
    }

    const user = await db.getOne(
      'SELECT id, email, is_email_verified FROM users WHERE email = $1',
      [cleanEmail]
    );

    if (!user) {
      // Uniform response prevents user enumeration
      return {
        success: true,
        message: 'If an account exists with this email address, a verification link has been sent.',
      };
    }

    if (user.is_email_verified) {
      return {
        success: true,
        message: 'This email address is already verified. You can log in directly.',
      };
    }

    // Invalidate previous active verification tokens
    await db.execute(
      'UPDATE email_verifications SET used_at = CURRENT_TIMESTAMP WHERE user_id = $1 AND used_at IS NULL',
      [user.id]
    );

    // Generate new secure random token
    const rawVerificationToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawVerificationToken).digest('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await db.execute(
      `INSERT INTO email_verifications (id, user_id, token_hash, expires_at, created_at)
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)`,
      [uuidv4(), user.id, tokenHash, expiresAt.toISOString()]
    );

    const membership = await db.getOne(
      'SELECT organization_id FROM organization_memberships WHERE user_id = $1 LIMIT 1',
      [user.id]
    );

    if (membership) {
      await AuditService.log({
        organizationId: membership.organization_id,
        userId: user.id,
        action: AuditAction.EMAIL_VERIFICATION_RESENT,
        entityType: 'USER',
        entityId: user.id,
        metadata: { email: cleanEmail, expiresAt: expiresAt.toISOString() },
        ipAddress,
      });
    }

    // Dispatch transactional verification email via Resend
    try {
      await ResendEmailService.sendVerificationEmail({
        toEmail: cleanEmail,
        token: rawVerificationToken,
        organizationId: membership?.organization_id,
        userId: user.id,
      });
    } catch (err: any) {
      console.error('[AuthService] Failed to dispatch verification email via Resend:', err?.message || err);
    }

    return {
      success: true,
      message: 'A new verification link has been sent to your email address.',
      verificationToken: rawVerificationToken,
    };
  }

  // ----------------------------------------------------
  // Password Recovery & Secure Token Implementation
  // ----------------------------------------------------

  private static resetRateLimitMap = new Map<string, { count: number; resetAt: number }>();

  /**
   * Helper to clear rate limits in test environments.
   */
  static resetPasswordResetRateLimitsForTesting(): void {
    this.resetRateLimitMap.clear();
  }

  /**
   * Enforce rate limits by IP and normalized email.
   */
  private static checkPasswordResetRateLimit(ip: string, email: string): void {
    const now = Date.now();
    const windowMs = 15 * 60 * 1000; // 15 minutes
    const maxPerIp = 5;
    const maxPerEmail = 3;

    // 1. IP Rate Limiting
    const ipKey = `ip:${ip}`;
    const ipRecord = this.resetRateLimitMap.get(ipKey);
    if (ipRecord && now < ipRecord.resetAt) {
      if (ipRecord.count >= maxPerIp) {
        const err: any = new Error('Too many password reset requests from this network. Please try again later.');
        err.status = 429;
        throw err;
      }
      ipRecord.count++;
    } else {
      this.resetRateLimitMap.set(ipKey, { count: 1, resetAt: now + windowMs });
    }

    // 2. Email Rate Limiting
    const emailKey = `email:${email}`;
    const emailRecord = this.resetRateLimitMap.get(emailKey);
    if (emailRecord && now < emailRecord.resetAt) {
      if (emailRecord.count >= maxPerEmail) {
        const err: any = new Error('Too many password reset requests for this email address. Please try again later.');
        err.status = 429;
        throw err;
      }
      emailRecord.count++;
    } else {
      this.resetRateLimitMap.set(emailKey, { count: 1, resetAt: now + windowMs });
    }
  }

  /**
   * Request a single-use password reset link.
   * Always returns the identical generic success message to prevent account enumeration.
   */
  static async requestPasswordReset(
    emailParam: string,
    ipAddress?: string
  ): Promise<{ success: boolean; message: string }> {
    const GENERIC_SUCCESS_MESSAGE =
      "If an account exists for that email, we've sent a password reset link. Please check your inbox.";

    if (!emailParam || typeof emailParam !== 'string') {
      throw new Error('Please enter a valid email address.');
    }

    const rawTrimmed = emailParam.trim();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(rawTrimmed)) {
      throw new Error('Please enter a valid email address.');
    }

    const email = normalizeEmail(rawTrimmed);
    const ip = ipAddress || 'unknown-ip';

    // Rate-limit check by IP and normalized email
    this.checkPasswordResetRateLimit(ip, email);

    // Look up user
    const user = await db.getOne<{ id: string; email: string; full_name: string }>(
      'SELECT id, email, full_name FROM users WHERE email = $1',
      [email]
    );

    if (!user) {
      // Prevent account enumeration: return identical generic message
      return { success: true, message: GENERIC_SUCCESS_MESSAGE };
    }

    // Invalidate prior outstanding reset tokens for this user
    await db.execute(
      'UPDATE password_resets SET used_at = CURRENT_TIMESTAMP WHERE user_id = $1 AND used_at IS NULL',
      [user.id]
    );

    // Generate cryptographically secure random token (32 bytes / 64 hex characters)
    const rawResetToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawResetToken).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes

    const resetId = uuidv4();
    await db.execute(
      `INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_at)
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)`,
      [resetId, user.id, tokenHash, expiresAt.toISOString()]
    );

    const membership = await db.getOne<{ organization_id: string }>(
      'SELECT organization_id FROM organization_memberships WHERE user_id = $1 LIMIT 1',
      [user.id]
    );

    if (membership?.organization_id) {
      await AuditService.log({
        organizationId: membership.organization_id,
        userId: user.id,
        action: AuditAction.PASSWORD_RESET_REQUESTED,
        entityType: 'USER',
        entityId: user.id,
        metadata: { email },
        ipAddress,
      });
    }

    // Dispatch transactional password reset email via Resend
    try {
      await ResendEmailService.sendPasswordResetEmail({
        toEmail: user.email,
        token: rawResetToken,
        fullName: user.full_name,
      });
    } catch (err: any) {
      // Sanitize server-side error: NEVER log the reset token
      console.error('[AuthService] Failed to dispatch password reset email via Resend:', err?.message || err);
    }

    return {
      success: true,
      message: GENERIC_SUCCESS_MESSAGE,
    };
  }

  /**
   * Reset user password using single-use cryptographic token.
   */
  static async resetPassword(params: {
    token: string;
    password: string;
    ipAddress?: string;
  }): Promise<{ success: boolean; message: string }> {
    const { token, password, ipAddress } = params;

    if (!token || typeof token !== 'string' || !token.trim()) {
      const err: any = new Error('This password reset link is invalid or has already been used.');
      err.status = 400;
      throw err;
    }

    if (!password || typeof password !== 'string' || password.length < 6) {
      const err: any = new Error('Password must be at least 6 characters long.');
      err.status = 400;
      throw err;
    }

    const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');

    const resetRecord = await db.getOne<{
      id: string;
      user_id: string;
      token_hash: string;
      expires_at: string;
      used_at: string | null;
    }>(
      'SELECT id, user_id, token_hash, expires_at, used_at FROM password_resets WHERE token_hash = $1',
      [tokenHash]
    );

    if (!resetRecord) {
      const err: any = new Error('This password reset link is invalid or has already been used.');
      err.status = 400;
      throw err;
    }

    if (resetRecord.used_at) {
      const err: any = new Error('This password reset link is invalid or has already been used.');
      err.status = 400;
      throw err;
    }

    const expiresAt = new Date(resetRecord.expires_at).getTime();
    if (Date.now() > expiresAt) {
      const err: any = new Error('This password reset link has expired.');
      err.status = 400;
      throw err;
    }

    // Atomic consumption: update used_at WHERE id = $1 AND used_at IS NULL to prevent race condition
    const updated = await db.execute(
      'UPDATE password_resets SET used_at = CURRENT_TIMESTAMP WHERE id = $1 AND used_at IS NULL',
      [resetRecord.id]
    );

    if (updated === 0) {
      const err: any = new Error('This password reset link is invalid or has already been used.');
      err.status = 400;
      throw err;
    }

    // Hash new password using bcrypt
    const passwordHash = await bcrypt.hash(password, 10);

    // Atomically update password and increment token_version to invalidate prior JWT sessions
    await db.execute(
      `UPDATE users
       SET password_hash = $1,
           token_version = COALESCE(token_version, 0) + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [passwordHash, resetRecord.user_id]
    );

    // Invalidate any other outstanding reset tokens for this user
    await db.execute(
      'UPDATE password_resets SET used_at = CURRENT_TIMESTAMP WHERE user_id = $1 AND used_at IS NULL',
      [resetRecord.user_id]
    );

    // Invalidate active session rows if sessions table is present
    await db.execute('DELETE FROM sessions WHERE user_id = $1', [resetRecord.user_id]);

    const membership = await db.getOne<{ organization_id: string }>(
      'SELECT organization_id FROM organization_memberships WHERE user_id = $1 LIMIT 1',
      [resetRecord.user_id]
    );

    if (membership?.organization_id) {
      await AuditService.log({
        organizationId: membership.organization_id,
        userId: resetRecord.user_id,
        action: AuditAction.PASSWORD_RESET_COMPLETED,
        entityType: 'USER',
        entityId: resetRecord.user_id,
        ipAddress,
      });
    }

    return {
      success: true,
      message: 'Your password has been reset successfully. Please sign in with your new password.',
    };
  }

  /**
   * Generate Google OAuth authorization URL with signed CSRF state token.
   */
  static getGoogleAuthUrl(returnUrl?: string): { url: string; state: string } {
    if (!config.google.clientId) {
      throw new Error(
        'Google OAuth is not configured on the server. Please configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the server environment.'
      );
    }

    // State contains CSRF protection nonce and target returnUrl, signed with jwtSecret
    const stateToken = jwt.sign(
      {
        csrf: crypto.randomBytes(16).toString('hex'),
        returnUrl: returnUrl || '/app',
        type: 'google_oauth_state',
      },
      config.jwtSecret,
      { expiresIn: '15m' }
    );

    const redirectUri = config.google.callbackUrl;
    const scope = 'openid email profile';

    const url = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(
      config.google.clientId
    )}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent(
      scope
    )}&access_type=offline&state=${encodeURIComponent(stateToken)}&prompt=select_account`;

    return { url, state: stateToken };
  }

  /**
   * Validate and decode OAuth state token for CSRF protection.
   */
  static verifyGoogleState(state: string): { csrf: string; returnUrl?: string } {
    if (!state || typeof state !== 'string') {
      const err: any = new Error('Invalid or missing OAuth state parameter.');
      err.code = 'INVALID_OAUTH_STATE';
      err.status = 400;
      throw err;
    }

    try {
      const decoded = jwt.verify(state, config.jwtSecret) as any;
      if (decoded.type !== 'google_oauth_state' || !decoded.csrf) {
        const err: any = new Error('Invalid OAuth state token format.');
        err.code = 'INVALID_OAUTH_STATE';
        err.status = 400;
        throw err;
      }
      return { csrf: decoded.csrf, returnUrl: decoded.returnUrl };
    } catch (err: any) {
      const error: any = new Error('OAuth state token is invalid or expired.');
      error.code = 'EXPIRED_OAUTH_STATE';
      error.status = 400;
      throw error;
    }
  }

  /**
   * Exchange OAuth authorization code for Google user profile info.
   */
  static async exchangeGoogleCode(code: string): Promise<{
    googleId: string;
    email: string;
    emailVerified: boolean;
    fullName?: string;
    avatarUrl?: string;
  }> {
    if (!code) {
      throw new Error('Authorization code is required.');
    }
    if (!config.google.clientId || !config.google.clientSecret) {
      throw new Error('Google OAuth credentials are not configured on the server.');
    }

    const tokenParams = new URLSearchParams({
      code,
      client_id: config.google.clientId,
      client_secret: config.google.clientSecret,
      redirect_uri: config.google.callbackUrl,
      grant_type: 'authorization_code',
    });

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenParams.toString(),
    });

    const tokenData = (await tokenRes.json()) as any;
    if (!tokenRes.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || 'Failed to exchange authorization code with Google.');
    }

    const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    const userData = (await userRes.json()) as any;
    if (!userRes.ok || !userData.email) {
      throw new Error('Failed to retrieve user profile from Google.');
    }

    return {
      googleId: userData.sub,
      email: userData.email,
      emailVerified: !!userData.email_verified,
      fullName: userData.name || userData.given_name || 'Business Owner',
      avatarUrl: userData.picture,
    };
  }

  /**
   * Authenticate, link, or register a user with verified Google identity.
   */
  static async processGoogleUser(
    params: {
      googleId: string;
      email: string;
      emailVerified: boolean;
      fullName?: string;
      avatarUrl?: string;
    },
    ipAddress?: string
  ): Promise<ExtendedAuthResponse & { isNewUser: boolean }> {
    const email = normalizeEmail(params.email);
    if (!email) {
      throw new Error('Google identity must have a valid email address.');
    }

    // 1. Check if user exists by google_id
    let userRecord = await db.getOne(
      'SELECT id, email, full_name, is_email_verified, is_platform_admin, google_id, avatar_url, created_at, updated_at FROM users WHERE google_id = $1',
      [params.googleId]
    );

    let isNewUser = false;

    if (userRecord) {
      // User is already linked with this Google identity
      if (params.emailVerified && !userRecord.is_email_verified) {
        await db.execute('UPDATE users SET is_email_verified = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = $1', [
          userRecord.id,
        ]);
        userRecord.is_email_verified = true;
      }
      if (params.avatarUrl && !userRecord.avatar_url) {
        await db.execute('UPDATE users SET avatar_url = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [
          params.avatarUrl,
          userRecord.id,
        ]);
        userRecord.avatar_url = params.avatarUrl;
      }
    } else {
      // 2. Check if user exists by email (account linking)
      userRecord = await db.getOne(
        'SELECT id, email, full_name, is_email_verified, is_platform_admin, google_id, avatar_url, created_at, updated_at FROM users WHERE LOWER(TRIM(email)) = $1',
        [email]
      );

      if (userRecord) {
        // Existing account with matching email
        // Security requirement: Only link if Google provides a verified email claim
        if (!params.emailVerified) {
          const err: any = new Error(
            'Google account email is not verified. For security, unverified Google accounts cannot link to existing accounts.'
          );
          err.code = 'UNVERIFIED_GOOGLE_EMAIL';
          err.status = 400;
          throw err;
        }

        // Link Google ID to existing user and mark email as verified
        await db.execute(
          'UPDATE users SET google_id = $1, is_email_verified = TRUE, avatar_url = COALESCE($2, avatar_url), updated_at = CURRENT_TIMESTAMP WHERE id = $3',
          [params.googleId, params.avatarUrl || null, userRecord.id]
        );
        userRecord.google_id = params.googleId;
        userRecord.is_email_verified = true;
        if (params.avatarUrl) userRecord.avatar_url = params.avatarUrl;
      } else {
        // 3. New User Registration via Google OAuth
        isNewUser = true;
        const userId = uuidv4();
        const fullName = params.fullName || 'Business Owner';
        const isEmailVerified = params.emailVerified === true;

        const workspace = await db.withTransaction(async (tx) => {
          await tx.execute(
            `INSERT INTO users (id, email, full_name, is_email_verified, google_id, avatar_url, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
            [userId, email, fullName, isEmailVerified, params.googleId, params.avatarUrl || null]
          );

          return this.setupDefaultWorkspace(userId, fullName, undefined, email, undefined, undefined, tx, true);
        });

        await AuditService.log({
          organizationId: workspace.organization.id,
          userId,
          action: AuditAction.USER_REGISTERED,
          entityType: 'USER',
          entityId: userId,
          metadata: { email, provider: 'google', isEmailVerified },
          ipAddress,
        });

        const token = jwt.sign({ userId, email, tokenVersion: 0 }, config.jwtSecret, { expiresIn: '7d' });

        const user: User = {
          id: userId,
          email,
          fullName,
          isEmailVerified,
          isPlatformAdmin: this.isPlatformAdminUser({ email, is_platform_admin: false }),
          googleId: params.googleId,
          avatarUrl: params.avatarUrl,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        return {
          user,
          token,
          organization: workspace.organization,
          membership: workspace.membership,
          isNewUser: true,
        };
      }
    }

    // Retrieve primary membership and organization for existing or linked user
    const membershipRecord = await db.getOne(
      `SELECT om.id as membership_id, om.role, om.created_at as membership_created_at,
              o.id as org_id, o.name as org_name, o.slug as org_slug, o.business_type,
              o.phone, o.email as org_email, o.website, o.address, o.timezone, o.is_active
       FROM organization_memberships om
       JOIN organizations o ON om.organization_id = o.id
       WHERE om.user_id = $1
       ORDER BY om.created_at ASC LIMIT 1`,
      [userRecord.id]
    );

    let organization: Organization | undefined;
    let membership: OrganizationMembership | undefined;

    if (membershipRecord) {
      organization = {
        id: membershipRecord.org_id,
        name: membershipRecord.org_name,
        slug: membershipRecord.org_slug,
        businessType: membershipRecord.business_type,
        phone: membershipRecord.phone,
        email: membershipRecord.org_email,
        website: membershipRecord.website,
        address: membershipRecord.address,
        timezone: membershipRecord.timezone,
        isActive: !!membershipRecord.is_active,
        createdAt: userRecord.created_at,
        updatedAt: userRecord.updated_at,
      };

      membership = {
        id: membershipRecord.membership_id,
        organizationId: membershipRecord.org_id,
        userId: userRecord.id,
        role: membershipRecord.role as UserRole,
        createdAt: membershipRecord.membership_created_at,
        updatedAt: membershipRecord.membership_created_at,
      };

      await AuditService.log({
        organizationId: membershipRecord.org_id,
        userId: userRecord.id,
        action: AuditAction.USER_LOGIN,
        entityType: 'USER',
        entityId: userRecord.id,
        metadata: { provider: 'google', email },
        ipAddress,
      });
    }

    const token = jwt.sign({ userId: userRecord.id, email: userRecord.email }, config.jwtSecret, {
      expiresIn: '7d',
    });

    const user: User = {
      id: userRecord.id,
      email: userRecord.email,
      fullName: userRecord.full_name,
      isEmailVerified: !!userRecord.is_email_verified,
      isPlatformAdmin: this.isPlatformAdminUser(userRecord),
      googleId: userRecord.google_id || params.googleId,
      avatarUrl: userRecord.avatar_url || params.avatarUrl,
      createdAt: userRecord.created_at,
      updatedAt: userRecord.updated_at,
    };

    return {
      user,
      token,
      organization,
      membership,
      isNewUser: false,
    };
  }

  /**
   * Complete Google OAuth authorization callback.
   */
  static async handleGoogleCallback(
    code: string,
    state: string,
    ipAddress?: string
  ): Promise<{ auth: ExtendedAuthResponse; returnUrl: string; isNewUser: boolean }> {
    const statePayload = this.verifyGoogleState(state);
    const googleProfile = await this.exchangeGoogleCode(code);
    const authResult = await this.processGoogleUser(googleProfile, ipAddress);

    return {
      auth: authResult,
      returnUrl: statePayload.returnUrl || '/app',
      isNewUser: authResult.isNewUser,
    };
  }
}

