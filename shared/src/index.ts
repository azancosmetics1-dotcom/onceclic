// ==========================================
// ONCEClic Shared Types, Enums & Permissions
// ==========================================

export enum UserRole {
  OWNER = 'OWNER',
  MANAGER = 'MANAGER',
  EMPLOYEE = 'EMPLOYEE',
}

export enum SubscriptionStatus {
  TRIALING = 'TRIALING',
  ACTIVE = 'ACTIVE',
  PAUSED = 'PAUSED',
  PAST_DUE = 'PAST_DUE',
  CANCELED = 'CANCELED',
  EXPIRED = 'EXPIRED',
}

export enum ConversationChannel {
  WEB = 'WEB',
  EMAIL = 'EMAIL',
  // Extension interfaces for future channels
  WHATSAPP = 'WHATSAPP',
  FACEBOOK = 'FACEBOOK',
  INSTAGRAM = 'INSTAGRAM',
  SMS = 'SMS',
  PHONE = 'PHONE',
}

export enum ConversationStatus {
  OPEN = 'OPEN',
  HUMAN_HANDOFF = 'HUMAN_HANDOFF',
  RESOLVED = 'RESOLVED',
  ARCHIVED = 'ARCHIVED',
}

export enum MessageRole {
  CUSTOMER = 'CUSTOMER',
  AI = 'AI',
  HUMAN_AGENT = 'HUMAN_AGENT',
  SYSTEM = 'SYSTEM',
}

export enum AppointmentStatus {
  REQUESTED = 'REQUESTED',
  CONFIRMED = 'CONFIRMED',
  CANCELED = 'CANCELED',
  COMPLETED = 'COMPLETED',
  NO_SHOW = 'NO_SHOW',
}

export enum AIEmployeeStatus {
  ACTIVE = 'ACTIVE',
  DRAFT = 'DRAFT',
  INACTIVE = 'INACTIVE',
}

export enum KnowledgeSourceType {
  FAQ = 'FAQ',
  TEXT = 'TEXT',
  BUSINESS_INFO = 'BUSINESS_INFO',
}

export enum AuditAction {
  USER_REGISTERED = 'USER_REGISTERED',
  USER_LOGIN = 'USER_LOGIN',
  ORGANIZATION_CREATED = 'ORGANIZATION_CREATED',
  AI_EMPLOYEE_CREATED = 'AI_EMPLOYEE_CREATED',
  AI_EMPLOYEE_ACTIVATED = 'AI_EMPLOYEE_ACTIVATED',
  AI_EMPLOYEE_UPDATED = 'AI_EMPLOYEE_UPDATED',
  KNOWLEDGE_CREATED = 'KNOWLEDGE_CREATED',
  KNOWLEDGE_DELETED = 'KNOWLEDGE_DELETED',
  AI_RESPONSE_REQUESTED = 'AI_RESPONSE_REQUESTED',
  AI_RESPONSE_GENERATED = 'AI_RESPONSE_GENERATED',
  AI_RESPONSE_FAILED = 'AI_RESPONSE_FAILED',
  AI_HANDOFF_REQUIRED = 'AI_HANDOFF_REQUIRED',
  CONVERSATION_CREATED = 'CONVERSATION_CREATED',
  CONVERSATION_RESOLVED = 'CONVERSATION_RESOLVED',
  CONVERSATION_ARCHIVED = 'CONVERSATION_ARCHIVED',
  CONVERSATION_HANDOFF = 'CONVERSATION_HANDOFF',
  APPOINTMENT_CREATED = 'APPOINTMENT_CREATED',
  APPOINTMENT_CONFIRMED = 'APPOINTMENT_CONFIRMED',
  APPOINTMENT_CANCELED = 'APPOINTMENT_CANCELED',
  EMAIL_RECEIVED = 'EMAIL_RECEIVED',
  EMAIL_SENT = 'EMAIL_SENT',
  SUBSCRIPTION_CREATED = 'SUBSCRIPTION_CREATED',
  SUBSCRIPTION_ACTIVATED = 'SUBSCRIPTION_ACTIVATED',
  SUBSCRIPTION_UPDATED = 'SUBSCRIPTION_UPDATED',
  SUBSCRIPTION_CANCELED = 'SUBSCRIPTION_CANCELED',
  SUBSCRIPTION_EXPIRED = 'SUBSCRIPTION_EXPIRED',
  PAYMENT_FAILED = 'PAYMENT_FAILED',
  PADDLE_WEBHOOK_RECEIVED = 'PADDLE_WEBHOOK_RECEIVED',
  CREEM_WEBHOOK_RECEIVED = 'CREEM_WEBHOOK_RECEIVED',
  EMAIL_VERIFICATION_SENT = 'EMAIL_VERIFICATION_SENT',
  EMAIL_VERIFIED = 'EMAIL_VERIFIED',
  EMAIL_VERIFICATION_RESENT = 'EMAIL_VERIFICATION_RESENT',
  WEBSITE_CONNECTED = 'WEBSITE_CONNECTED',
  WEBSITE_DISCONNECTED = 'WEBSITE_DISCONNECTED',
  WEBSITE_VERIFICATION_STARTED = 'WEBSITE_VERIFICATION_STARTED',
  WEBSITE_VERIFICATION_COMPLETED = 'WEBSITE_VERIFICATION_COMPLETED',
  EMAIL_CONNECTION_STARTED = 'EMAIL_CONNECTION_STARTED',
  EMAIL_CONNECTED = 'EMAIL_CONNECTED',
  EMAIL_DISCONNECTED = 'EMAIL_DISCONNECTED',
  EMAIL_CONNECTION_FAILED = 'EMAIL_CONNECTION_FAILED',
  GOOGLE_CALENDAR_AUTH_STARTED = 'GOOGLE_CALENDAR_AUTH_STARTED',
  GOOGLE_CALENDAR_CONNECTED = 'GOOGLE_CALENDAR_CONNECTED',
  GOOGLE_CALENDAR_DISCONNECTED = 'GOOGLE_CALENDAR_DISCONNECTED',
  GOOGLE_CALENDAR_SYNCED = 'GOOGLE_CALENDAR_SYNCED',
  GOOGLE_CALENDAR_EVENT_CREATED = 'GOOGLE_CALENDAR_EVENT_CREATED',
  GOOGLE_CALENDAR_EVENT_UPDATED = 'GOOGLE_CALENDAR_EVENT_UPDATED',
  GOOGLE_CALENDAR_EVENT_DELETED = 'GOOGLE_CALENDAR_EVENT_DELETED',
  BOOKING_CONFIRMATION_EMAIL_SENT = 'BOOKING_CONFIRMATION_EMAIL_SENT',
  BOOKING_CANCELLATION_EMAIL_SENT = 'BOOKING_CANCELLATION_EMAIL_SENT',
  BOOKING_RESCHEDULED_EMAIL_SENT = 'BOOKING_RESCHEDULED_EMAIL_SENT',
  OWNER_NEW_BOOKING_EMAIL_SENT = 'OWNER_NEW_BOOKING_EMAIL_SENT',
  INSTAGRAM_CONNECTED = 'INSTAGRAM_CONNECTED',
  INSTAGRAM_DISCONNECTED = 'INSTAGRAM_DISCONNECTED',
  INSTAGRAM_MESSAGE_RECEIVED = 'INSTAGRAM_MESSAGE_RECEIVED',
  INSTAGRAM_MESSAGE_SENT = 'INSTAGRAM_MESSAGE_SENT',
  FACEBOOK_CONNECTED = 'FACEBOOK_CONNECTED',
  FACEBOOK_DISCONNECTED = 'FACEBOOK_DISCONNECTED',
  FACEBOOK_MESSAGE_RECEIVED = 'FACEBOOK_MESSAGE_RECEIVED',
  FACEBOOK_MESSAGE_SENT = 'FACEBOOK_MESSAGE_SENT',
  ANALYTICS_VIEWED = 'ANALYTICS_VIEWED',
  COMPOSIO_TRIGGER_PROVISIONED = 'COMPOSIO_TRIGGER_PROVISIONED',
  COMPOSIO_WEBHOOK_RECEIVED = 'COMPOSIO_WEBHOOK_RECEIVED',
  COMPOSIO_ACCOUNT_EXPIRED = 'COMPOSIO_ACCOUNT_EXPIRED',
  TRIAL_REDEMPTION_ATTEMPTED = 'TRIAL_REDEMPTION_ATTEMPTED',
  TRIAL_REDEMPTION_SUCCESS = 'TRIAL_REDEMPTION_SUCCESS',
  TRIAL_REDEMPTION_REJECTED = 'TRIAL_REDEMPTION_REJECTED',
  TRIAL_REMINDER_2_DAYS_SENT = 'TRIAL_REMINDER_2_DAYS_SENT',
  TRIAL_EXPIRATION_EMAIL_SENT = 'TRIAL_EXPIRATION_EMAIL_SENT',
  AI_BUDGET_EXCEEDED = 'AI_BUDGET_EXCEEDED',
  VOICE_CALL_STARTED = 'VOICE_CALL_STARTED',
  VOICE_CALL_COMPLETED = 'VOICE_CALL_COMPLETED',
  VOICE_NUMBER_CONNECTED = 'VOICE_NUMBER_CONNECTED',
  VOICE_NUMBER_DISCONNECTED = 'VOICE_NUMBER_DISCONNECTED',
  VOICE_LIMIT_REACHED = 'VOICE_LIMIT_REACHED',
  VOICE_LEAD_RECOVERY_SENT = 'VOICE_LEAD_RECOVERY_SENT',
  VOICE_LEAD_RECOVERY_FAILED = 'VOICE_LEAD_RECOVERY_FAILED',
  PASSWORD_RESET_REQUESTED = 'PASSWORD_RESET_REQUESTED',
  PASSWORD_RESET_COMPLETED = 'PASSWORD_RESET_COMPLETED',
}

// ------------------------------------------
// Centralized RBAC Permission Matrix
// ------------------------------------------

export type Permission =
  | 'org:manage'
  | 'org:read'
  | 'billing:manage'
  | 'billing:read'
  | 'ai:manage'
  | 'ai:read'
  | 'knowledge:manage'
  | 'knowledge:read'
  | 'appointments:manage'
  | 'appointments:read'
  | 'conversations:manage'
  | 'conversations:read'
  | 'email:manage'
  | 'email:read'
  | 'settings:manage'
  | 'settings:read'
  | 'analytics:read'
  | 'integrations:manage'
  | 'integrations:read'
  | 'voice:manage'
  | 'voice:read';

export const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  [UserRole.OWNER]: [
    'org:manage',
    'org:read',
    'billing:manage',
    'billing:read',
    'ai:manage',
    'ai:read',
    'knowledge:manage',
    'knowledge:read',
    'appointments:manage',
    'appointments:read',
    'conversations:manage',
    'conversations:read',
    'email:manage',
    'email:read',
    'settings:manage',
    'settings:read',
    'analytics:read',
    'integrations:manage',
    'integrations:read',
    'voice:manage',
    'voice:read',
  ],
  [UserRole.MANAGER]: [
    'org:read',
    'billing:read',
    'ai:manage',
    'ai:read',
    'knowledge:manage',
    'knowledge:read',
    'appointments:manage',
    'appointments:read',
    'conversations:manage',
    'conversations:read',
    'email:manage',
    'email:read',
    'settings:read',
    'analytics:read',
    'integrations:read',
    'voice:manage',
    'voice:read',
  ],
  [UserRole.EMPLOYEE]: [
    'org:read',
    'ai:read',
    'knowledge:read',
    'appointments:manage',
    'appointments:read',
    'conversations:manage',
    'conversations:read',
    'settings:read',
    'voice:read',
  ],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  const permissions = ROLE_PERMISSIONS[role] || [];
  return permissions.includes(permission);
}

// ------------------------------------------
// Core Entity Interfaces
// ------------------------------------------

export interface User {
  id: string;
  email: string;
  fullName: string;
  isEmailVerified: boolean;
  isPlatformAdmin?: boolean;
  googleId?: string;
  avatarUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export type AdminTrialStatus = 'ACTIVE' | 'EXPIRED' | 'CONSUMED' | 'CONVERTED' | 'NOT_STARTED';

export interface AdminTrialRecord {
  userId: string;
  email: string;
  organizationId: string;
  organizationName: string;
  signupDate: string;
  trialStartDate: string | null;
  trialExpiryDate: string | null;
  trialStatus: AdminTrialStatus;
  trialMinutesUsed: number;
  trialMinutesRemaining: number;
  trialAllowanceMinutes: number;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  businessType: string;
  phone?: string;
  email?: string;
  website?: string;
  address?: string;
  timezone: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationMembership {
  id: string;
  organizationId: string;
  userId: string;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
  user?: User;
  organization?: Organization;
}

export interface Subscription {
  id: string;
  organizationId: string;
  // Creem fields
  creemCustomerId?: string;
  creemSubscriptionId?: string;
  creemCheckoutId?: string;
  creemProductId?: string;
  // Preserved Paddle historical fields
  paddleCustomerId?: string;
  paddleSubscriptionId?: string;
  paddleTransactionId?: string;
  priceId?: string;
  planTier?: PlanTier;
  status: SubscriptionStatus;
  trialStartedAt: string;
  trialEndsAt: string;
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceItem {
  id: string;
  name: string;
  durationMinutes: number;
  price: number;
  description?: string;
  isActive?: boolean;
  pricingType?: 'fixed' | 'free' | 'deposit' | 'minimum_spend' | 'contact';
  depositAmount?: number;
}

export interface RestaurantReservationSettings {
  pricingType: 'free' | 'deposit' | 'minimum_spend' | 'reservation_fee';
  feeAmount?: number;
  depositAmount?: number;
  minimumSpendAmount?: number;
  maxPartySize?: number;
  minPartySize?: number;
  seatingOptions?: string[]; // e.g. ['Standard Table', 'Outdoor / Patio', 'Bar / High Top', 'Booth']
  specialInstructions?: string;
}

export interface DayBusinessHours {
  dayOfWeek: number; // 0 = Sunday, 1 = Monday, ... 6 = Saturday
  openTime: string; // "09:00"
  closeTime: string; // "17:00"
  isClosed: boolean;
}

export type WidgetPosition = 'bottom-right' | 'bottom-left';
export type WidgetLauncherShape = 'circle' | 'rounded' | 'pill';

export interface WidgetSettings {
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  textColor: string;
  buttonColor: string;
  accentColor: string;
  logoUrl?: string;
  welcomeMessage?: string;
  widgetTitle?: string;
  position: WidgetPosition;
  launcherShape?: WidgetLauncherShape;
  buttonLabel?: string;
  showPoweredBy?: boolean;
  websiteChatEnabled?: boolean;
}

export interface BusinessSettings {
  id: string;
  organizationId: string;
  businessHours: DayBusinessHours[];
  services: ServiceItem[];
  reservationSettings?: RestaurantReservationSettings;
  widgetSettings?: WidgetSettings;
  notificationEmail?: string | null;
  cancellationPolicy?: string;
  contactInstructions?: string;
  websiteChatEnabled: boolean;
  emailAnsweringEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

// ------------------------------------------
// Business Data Completeness Types
// ------------------------------------------

export type FieldCompletenessStatus = 'configured' | 'missing';
export type FieldCompletenessTier = 'required' | 'optional';

export interface BusinessFieldStatus {
  field: string;
  category: 'general' | 'services' | 'clinic' | 'restaurant' | 'salon';
  status: FieldCompletenessStatus;
  tier: FieldCompletenessTier;
  valueSummary?: string;
  notes?: string;
}

export interface BusinessDataCompletenessReport {
  organizationId: string;
  businessName: string;
  industry: string;
  isReadyForAI: boolean;
  scorePercent: number;
  fields: BusinessFieldStatus[];
  summary: {
    totalFields: number;
    configuredCount: number;
    missingCount: number;
    requiredMissingCount: number;
  };
}

export interface AIEmployee {
  id: string;
  organizationId: string;
  name: string;
  roleTitle: string;
  description: string;
  personality: string;
  tone: string;
  instructions: string;
  businessContext: string;
  greetingMessage: string;
  fallbackMessage: string;
  operatingHours?: string;
  appointmentRules?: string;
  handoffRules?: string;
  status: AIEmployeeStatus;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeSource {
  id: string;
  organizationId: string;
  sourceType: KnowledgeSourceType;
  title: string;
  rawContent: string;
  chunkCount: number;
  status: 'PROCESSED' | 'PENDING' | 'FAILED';
  vapiFileId?: string | null;
  vapiSyncStatus?: 'PENDING' | 'SYNCED' | 'FAILED' | string;
  vapiSyncedAt?: string | null;
  fileUrl?: string | null;
  fileType?: string | null;
  fileSize?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeChunk {
  id: string;
  organizationId: string;
  sourceId: string;
  chunkContent: string;
  chunkIndex: number;
  embedding?: number[];
  metadata?: Record<string, any>;
  createdAt: string;
}

export interface AvailabilityRule {
  id: string;
  organizationId: string;
  dayOfWeek: number;
  startTime: string; // "09:00"
  endTime: string; // "17:00"
  slotDurationMinutes: number;
  bufferMinutes: number;
  isAvailable: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AppointmentSource = 'AI' | 'MANUAL' | 'UNKNOWN';

export type CalendarBlockType = 'BUSINESS_BLOCK' | 'HOLIDAY' | 'STAFF_TIME_OFF';

export interface CalendarBlock {
  id: string;
  organizationId: string;
  staffId?: string | null;
  blockType: CalendarBlockType;
  title: string;
  notes?: string;
  startTime: string; // ISO String
  endTime: string; // ISO String
  isAllDay: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Appointment {
  id: string;
  organizationId: string;
  staffId?: string;
  serviceId?: string;
  serviceName: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  startTime: string; // ISO String
  endTime: string; // ISO String
  durationMinutes?: number;
  partySize?: number;
  status: AppointmentStatus;
  source?: AppointmentSource | null;
  notes?: string;
  conversationId?: string;
  googleCalendarEventId?: string;
  calendarSyncStatus?: 'SYNCED' | 'NOT_SYNCED' | 'FAILED';
  calendarSyncError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Conversation {
  id: string;
  organizationId: string;
  aiEmployeeId?: string;
  channel: ConversationChannel;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  status: ConversationStatus;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
  archivedAt?: string;
  lastMessage?: ConversationMessage;
  unreadCount?: number;
}

export interface ConversationMessage {
  id: string;
  conversationId: string;
  organizationId: string;
  role: MessageRole;
  content: string;
  clientMessageId?: string;
  status: 'SENT' | 'DELIVERED' | 'FAILED';
  grounded: boolean;
  handoffRequired: boolean;
  sourceReferences?: Array<{ sourceId: string; title: string }>;
  aiEmployeeId?: string;
  createdAt: string;
}

export interface EmailConnection {
  id: string;
  organizationId: string;
  providerType: 'WEBHOOK' | 'SMTP_IMAP';
  inboundAddress: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  imapHost?: string;
  imapPort?: number;
  imapUser?: string;
  webhookToken: string;
  isActive: boolean;
  lastSyncedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  organizationId: string;
  userId?: string;
  action: AuditAction;
  entityType: string;
  entityId?: string;
  metadata?: Record<string, any>;
  ipAddress?: string;
  createdAt: string;
}

export interface AIUsageRecord {
  id: string;
  organizationId: string;
  aiEmployeeId?: string;
  conversationId?: string;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  success: boolean;
  errorMessage?: string;
  createdAt: string;
}

// ------------------------------------------
// API Request & Response DTOs
// ------------------------------------------

export interface AuthResponse {
  user: User;
  token: string;
  organization?: Organization;
  membership?: OrganizationMembership;
}

export interface RegisterRequest {
  email: string;
  password: string;
  fullName: string;
  businessName?: string;
  industry?: string;
  businessKnowledge?: string;
  timezone?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  token: string;
  password: string;
}

export interface CompleteOnboardingRequest {
  industry: 'CLINIC' | 'RESTAURANT' | 'SALON' | string;
  businessName?: string;
  businessKnowledge: string;
  address?: string;
  timezone?: string;
  services?: ServiceItem[];
  reservationSettings?: RestaurantReservationSettings;
  businessHours?: DayBusinessHours[];
  openingHoursStr?: string;
  serviceName?: string;
  servicePrice?: number;
  serviceDuration?: number;
}

export interface OnboardingStepRequest {
  step: number;
  data: Record<string, any>;
}

export interface PublicChatSession {
  conversationId: string;
  sessionToken: string;
  organization: {
    name: string;
    slug: string;
    greeting: string;
    aiName: string;
  };
}

export interface SendChatMessageRequest {
  content: string;
  clientMessageId: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
}

export interface BookAppointmentRequest {
  serviceId?: string;
  serviceName: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  startTime: string;
  endTime?: string;
  notes?: string;
  conversationId?: string;
}

export interface AvailableSlot {
  startTime: string; // ISO 8601
  endTime: string;   // ISO 8601
  available: boolean;
}

// ------------------------------------------
// Email Verification Interfaces
// ------------------------------------------

export interface EmailVerification {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt?: string;
  createdAt: string;
}

export interface VerifyEmailRequest {
  token: string;
}

export interface ResendVerificationRequest {
  email: string;
}

// ------------------------------------------
// Analytics Interfaces
// ------------------------------------------

export interface AnalyticsOverviewKPIs {
  totalConversations: number;
  conversationsToday: number;
  conversationsThisWeek: number;
  conversationsThisMonth: number;
  aiResponses: number;
  humanHandoffs: number;
  appointmentsRequested: number;
  appointmentsBooked: number;
  appointmentsCompleted: number;
  appointmentsCancelled: number;
  aiResolutionRate: number; // Percentage 0 - 100
  averageResponseTimeSeconds: number;
  unansweredOrFailedAiRequests: number;
  websiteConversations: number;
  emailConversations: number;
}

export interface AnalyticsTimeSeriesPoint {
  date: string;
  conversations: number;
  appointments: number;
  aiHandled: number;
  humanHandled: number;
  webConversations: number;
  emailConversations: number;
}

export interface ChannelBreakdown {
  channel: ConversationChannel;
  count: number;
  percentage: number;
}

export interface AppointmentStatusBreakdown {
  status: AppointmentStatus;
  count: number;
  percentage: number;
}

export interface AIUsageAnalytics {
  totalRequests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  successfulRequests: number;
  failedRequests: number;
}

export interface AnalyticsResponse {
  period: string;
  startDate: string;
  endDate: string;
  kpis: AnalyticsOverviewKPIs;
  timeSeries: AnalyticsTimeSeriesPoint[];
  channelBreakdown: ChannelBreakdown[];
  appointmentStatusBreakdown: AppointmentStatusBreakdown[];
  aiUsage: AIUsageAnalytics;
  hasData: boolean;
}

// ------------------------------------------
// Website & Integration Interfaces
// ------------------------------------------

export enum IntegrationStatus {
  NOT_CONNECTED = 'NOT_CONNECTED',
  PENDING = 'PENDING',
  CONNECTED = 'CONNECTED',
  ERROR = 'ERROR',
  DISCONNECTED = 'DISCONNECTED',
}

export interface WebsiteConnectionConfig {
  orgSlug: string;
  orgName: string;
  status: IntegrationStatus;
  embedScriptSnippet: string;
  publicChatUrl: string;
  lastActivityAt?: string;
  isVerified: boolean;
}

export interface EmailIntegrationConfig {
  status: IntegrationStatus;
  connectedEmail?: string;
  inboundWebhookAddress: string;
  providerType: 'OAUTH' | 'WEBHOOK';
  isOAuthConfigured: boolean;
  lastSyncedAt?: string;
  errorMessage?: string;
}

export interface GoogleCalendarConfig {
  status: IntegrationStatus;
  connectedEmail?: string;
  calendarId?: string;
  calendarSummary?: string;
  isConfigured: boolean;
  lastSyncedAt?: string;
  errorMessage?: string;
}

export interface CalendarConnection {
  id: string;
  organizationId: string;
  provider: string;
  calendarId?: string;
  calendarSummary?: string;
  accessToken?: string;
  refreshToken?: string;
  tokenExpiry?: string;
  isActive: boolean;
  lastSyncedAt?: string;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InstagramIntegrationConfig {
  status: IntegrationStatus;
  username?: string;
  instagramUserId?: string;
  accountType?: string;
  isConfigured: boolean;
  lastSyncedAt?: string;
  errorMessage?: string;
}

export interface InstagramConnection {
  id: string;
  organizationId: string;
  instagramUserId?: string;
  username?: string;
  accountType?: string;
  isActive: boolean;
  status: string;
  errorMessage?: string;
  lastSyncedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FacebookIntegrationConfig {
  status: IntegrationStatus;
  pageName?: string;
  pageId?: string;
  isConfigured: boolean;
  lastSyncedAt?: string;
  errorMessage?: string;
}

export interface FacebookConnection {
  id: string;
  organizationId: string;
  pageId?: string;
  pageName?: string;
  isActive: boolean;
  status: string;
  errorMessage?: string;
  lastSyncedAt?: string;
  createdAt: string;
  updatedAt: string;
}

// ------------------------------------------
// Trial & Plan Eligibility Interfaces
// ------------------------------------------

export interface TrialRedemption {
  id: string;
  normalizedEmail: string;
  userId: string;
  organizationId?: string;
  trialStartedAt: string;
  trialEndsAt: string;
  createdAt: string;
}

export interface TrialEligibilityResponse {
  eligible: boolean;
  normalizedEmail: string;
  hasUsedTrial: boolean;
  message?: string;
  pricePerMonthUsd: number;
}

export type AIUsageStatus = 'AVAILABLE' | 'LIMITED' | 'LIMIT_REACHED';

export type UnifiedPlanTier = 'FREE' | 'STARTER' | 'PRO' | 'BUSINESS';
export type PlanTier = 'TRIAL' | UnifiedPlanTier;
export type PaidPlanTier = 'STARTER' | 'PRO' | 'BUSINESS';

export interface UnifiedPlanEntitlements {
  tier: UnifiedPlanTier;
  name: string;
  priceUsd: number;
  billingPeriod: 'month';
  voiceMinutes: number;
  maxWebsites: number;
  maxPagesPerSite: number;
  dailyAiGenerations: number;
  monthlyAiGenerations: number;
  maxStorageBytes: number;
  maxUploadBytes: number;
  customDomainAllowed: boolean;
  maxCustomDomains: number;
  removeBrandingAllowed: boolean;
  advancedEditorAllowed: boolean;
  aiReceptionistIncluded: boolean;
  aiChatIncluded: boolean;
  bookingIncluded: boolean;
  googleCalendarIncluded: boolean;
  seoLevel: 'basic' | 'advanced';
  analyticsIncluded: boolean;
  supportLevel: 'community' | 'standard' | 'priority' | 'dedicated_priority';
  highlight?: boolean;
  badge?: string;
  features: string[];
}

export const UNIFIED_PLANS: Record<UnifiedPlanTier, UnifiedPlanEntitlements> = {
  FREE: {
    tier: 'FREE',
    name: 'Free',
    priceUsd: 0,
    billingPeriod: 'month',
    voiceMinutes: 0,
    maxWebsites: 1,
    maxPagesPerSite: 3,
    dailyAiGenerations: 10,
    monthlyAiGenerations: 30,
    maxStorageBytes: 25 * 1024 * 1024, // 25 MB
    maxUploadBytes: 2 * 1024 * 1024, // 2 MB
    customDomainAllowed: false,
    maxCustomDomains: 0,
    removeBrandingAllowed: false,
    advancedEditorAllowed: true,
    aiReceptionistIncluded: true,
    aiChatIncluded: true,
    bookingIncluded: true,
    googleCalendarIncluded: false,
    seoLevel: 'basic',
    analyticsIncluded: false,
    supportLevel: 'community',
    features: [
      'Permanent Monthly Free Plan',
      '1 AI-Powered Business Website',
      'Up to 3 Pages & 30 AI Generations / month',
      'Visual Website Editor & Responsive Preview',
      'Free ONCEClic Subdomain (*.onceclic.com)',
      '25 MB Media Storage',
      'AI Receptionist Chat Widget & Lead Capture',
      'Basic Appointment Booking',
      'Includes ONCEClic Branding',
    ],
  },
  STARTER: {
    tier: 'STARTER',
    name: 'Starter',
    priceUsd: 19,
    billingPeriod: 'month',
    voiceMinutes: 199,
    maxWebsites: 2,
    maxPagesPerSite: 10,
    dailyAiGenerations: 15,
    monthlyAiGenerations: 100,
    maxStorageBytes: 250 * 1024 * 1024, // 250 MB
    maxUploadBytes: 5 * 1024 * 1024, // 5 MB
    customDomainAllowed: true,
    maxCustomDomains: 1,
    removeBrandingAllowed: true,
    advancedEditorAllowed: true,
    aiReceptionistIncluded: true,
    aiChatIncluded: true,
    bookingIncluded: true,
    googleCalendarIncluded: true,
    seoLevel: 'basic',
    analyticsIncluded: true,
    supportLevel: 'standard',
    features: [
      '2 AI-Powered Business Websites',
      'Up to 10 Pages / site & 100 AI Generations / mo',
      '1 Custom Domain Connection',
      'Remove ONCEClic Branding',
      '250 MB Media Storage',
      '199 AI Voice Minutes / month',
      'Website AI Voice & Chat Receptionist',
      'Appointment Booking & Lead Capture',
      'Owner Email Notifications & Basic SEO',
    ],
  },
  PRO: {
    tier: 'PRO',
    name: 'Pro',
    priceUsd: 49,
    billingPeriod: 'month',
    voiceMinutes: 399,
    maxWebsites: 5,
    maxPagesPerSite: 20,
    dailyAiGenerations: 30,
    monthlyAiGenerations: 250,
    maxStorageBytes: 500 * 1024 * 1024, // 500 MB
    maxUploadBytes: 5 * 1024 * 1024, // 5 MB
    customDomainAllowed: true,
    maxCustomDomains: 5,
    removeBrandingAllowed: true,
    advancedEditorAllowed: true,
    aiReceptionistIncluded: true,
    aiChatIncluded: true,
    bookingIncluded: true,
    googleCalendarIncluded: true,
    seoLevel: 'advanced',
    analyticsIncluded: true,
    supportLevel: 'priority',
    highlight: true,
    badge: 'Most Popular',
    features: [
      '5 AI-Powered Business Websites',
      'Up to 20 Pages / site & 250 AI Generations / mo',
      'Up to 5 Custom Domain Connections',
      '500 MB Media Storage',
      '399 AI Voice Minutes / month',
      'Advanced AI Receptionist & Hosted Chat',
      'Appointment Booking & Lead Management',
      'Google Calendar Sync & Website Analytics',
      'Advanced SEO & Priority Support',
    ],
  },
  BUSINESS: {
    tier: 'BUSINESS',
    name: 'Business',
    priceUsd: 99,
    billingPeriod: 'month',
    voiceMinutes: 699,
    maxWebsites: 15,
    maxPagesPerSite: 50,
    dailyAiGenerations: 60,
    monthlyAiGenerations: 600,
    maxStorageBytes: 2 * 1024 * 1024 * 1024, // 2 GB
    maxUploadBytes: 10 * 1024 * 1024, // 10 MB
    customDomainAllowed: true,
    maxCustomDomains: 15,
    removeBrandingAllowed: true,
    advancedEditorAllowed: true,
    aiReceptionistIncluded: true,
    aiChatIncluded: true,
    bookingIncluded: true,
    googleCalendarIncluded: true,
    seoLevel: 'advanced',
    analyticsIncluded: true,
    supportLevel: 'dedicated_priority',
    features: [
      '15 AI-Powered Business Websites',
      'Up to 50 Pages / site & 600 AI Generations / mo',
      'Up to 15 Custom Domain Connections',
      '2 GB Media Storage',
      '699 AI Voice Minutes / month',
      'Advanced Receptionist & Booking Configuration',
      'Google Calendar Sync & Advanced Analytics',
      'Advanced SEO & Dedicated Priority Support',
    ],
  },
};

export const PUBLIC_PLAN_TIERS: readonly UnifiedPlanTier[] = ['FREE', 'STARTER', 'PRO', 'BUSINESS'] as const;

export interface PlanDetails {
  id: PlanTier;
  name: string;
  priceUsd: number;
  billingPeriod: 'month';
  voiceMinutes: number;
  /** Maximum active phone numbers allowed for this plan */
  maxPhoneNumbers: number;
  /** Maximum inbound AI calls allowed per billing cycle */
  maxMonthlyCalls: number;
  features: string[];
  highlight?: boolean;
  badge?: string;
}

export const SUBSCRIPTION_PLANS: Record<PlanTier, PlanDetails> = {
  FREE: {
    id: 'FREE',
    name: UNIFIED_PLANS.FREE.name,
    priceUsd: UNIFIED_PLANS.FREE.priceUsd,
    billingPeriod: 'month',
    voiceMinutes: UNIFIED_PLANS.FREE.voiceMinutes,
    maxPhoneNumbers: 0,
    maxMonthlyCalls: 0,
    features: UNIFIED_PLANS.FREE.features,
  },
  TRIAL: {
    id: 'TRIAL',
    name: '14-Day Free Trial',
    priceUsd: 0,
    billingPeriod: 'month',
    voiceMinutes: 199,
    maxPhoneNumbers: 0,
    maxMonthlyCalls: 5,
    features: [
      '199 AI Voice Minutes (14-day trial pool)',
      'AI Website Builder & Subdomain Publishing',
      'Website AI Voice & Chat Receptionist',
      'Business Knowledge Base & Native Calendar',
      'No Credit Card Required',
    ],
  },
  STARTER: {
    id: 'STARTER',
    name: UNIFIED_PLANS.STARTER.name,
    priceUsd: UNIFIED_PLANS.STARTER.priceUsd,
    billingPeriod: 'month',
    voiceMinutes: UNIFIED_PLANS.STARTER.voiceMinutes,
    maxPhoneNumbers: 0,
    maxMonthlyCalls: 20,
    features: UNIFIED_PLANS.STARTER.features,
  },
  PRO: {
    id: 'PRO',
    name: UNIFIED_PLANS.PRO.name,
    priceUsd: UNIFIED_PLANS.PRO.priceUsd,
    billingPeriod: 'month',
    voiceMinutes: UNIFIED_PLANS.PRO.voiceMinutes,
    maxPhoneNumbers: 0,
    maxMonthlyCalls: 50,
    highlight: true,
    badge: 'Most Popular',
    features: UNIFIED_PLANS.PRO.features,
  },
  BUSINESS: {
    id: 'BUSINESS',
    name: UNIFIED_PLANS.BUSINESS.name,
    priceUsd: UNIFIED_PLANS.BUSINESS.priceUsd,
    billingPeriod: 'month',
    voiceMinutes: UNIFIED_PLANS.BUSINESS.voiceMinutes,
    maxPhoneNumbers: 0,
    maxMonthlyCalls: 100,
    features: UNIFIED_PLANS.BUSINESS.features,
  },
};

/**
 * Authoritative phone number limits per plan tier.
 * Single source of truth — used by both backend enforcement and frontend display.
 */
export const PLAN_PHONE_NUMBER_LIMITS: Record<PlanTier, number> = {
  FREE: 0,
  TRIAL: 1,
  STARTER: 1,
  PRO: 3,
  BUSINESS: 5,
};

/**
 * Authoritative monthly call count limits per plan tier.
 * These are CALL COUNT limits, not minute limits.
 * Single source of truth — used by both backend enforcement and frontend display.
 */
export const PLAN_MONTHLY_CALL_LIMITS: Record<PlanTier, number> = {
  FREE: 0,
  TRIAL: 5,
  STARTER: 20,
  PRO: 50,
  BUSINESS: 100,
};

/**
 * Maximum duration for a single AI phone call, in seconds.
 * Enforced at the platform level on both server (VoiceService) and Vapi provider.
 */
export const MAX_CALL_DURATION_SECONDS = 420;
export const CONVERSATION_MAX_DURATION_SECONDS = 420;
export const APPOINTMENT_REMINDER_SECONDS = 120;
export const DEFAULT_TRIAL_VOICE_MINUTES = 199;
export const DEFAULT_TRIAL_PERIOD_DAYS = 14;

export interface CustomerPlanConfig {
  id: PaidPlanTier;
  name: string;
  priceUsd: number;
  productId?: string | null;
  priceId: string | null;
  isConfigured: boolean;
  voiceMinutes: number;
  features: string[];
  highlight?: boolean;
  badge?: string;
}

export interface CustomerSubscription {
  id: string;
  organizationId: string;
  status: SubscriptionStatus;
  planTier?: PlanTier;
  priceId?: string | null;
  creemProductId?: string | null;
  creemCustomerId?: string | null;
  creemSubscriptionId?: string | null;
  trialStartedAt?: string | null;
  trialEndsAt?: string | null;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  cancelAtPeriodEnd?: boolean;
}

export interface CustomerBillingStatus {
  subscription: CustomerSubscription | null;
  isPro: boolean;
  planTier: PlanTier;
  daysRemainingInTrial: number;
  billingConfigured: boolean;
  aiUsageStatus: AIUsageStatus;
}

export interface CustomerBillingConfig {
  provider: 'creem' | 'paddle';
  clientToken: string;
  priceId: string;
  environment: 'sandbox' | 'production' | 'test';
  isConfigured: boolean;
  creemConfigured?: boolean;
  creemWebhookConfigured?: boolean;
  paddleConfigured?: boolean;
  planName: string;
  monthlyPriceUsd: number;
  trialPeriodDays: number;
  trialPriceUsd: number;
  plans: Record<PaidPlanTier, CustomerPlanConfig>;
}

export interface CustomerAIStatus {
  allowed: boolean;
  isExpired?: boolean;
  isExceeded?: boolean;
  plan: 'TRIAL' | 'PRO' | 'FREE' | 'INACTIVE';
  aiUsageStatus: AIUsageStatus;
  reason?: string;
}

export interface PricingPlanInfo {
  planName: string;
  pricePerMonthUsd: number;
  trialDays: number;
  trialPriceUsd: number;
  features: string[];
}

/**
 * Canonical email normalization function
 */
export function normalizeEmail(email: string | null | undefined): string {
  if (!email || typeof email !== 'string') {
    return '';
  }
  return email.trim().toLowerCase();
}

// ------------------------------------------
// AI Phone Receptionist & Voice Interfaces
// ------------------------------------------

export enum VoiceConnectionMethod {
  EXISTING_FORWARDING = 'EXISTING_FORWARDING',
  EXISTING_SIP = 'EXISTING_SIP',
  EXISTING_PORT = 'EXISTING_PORT',
  NEW_PROVIDER_NUMBER = 'NEW_PROVIDER_NUMBER',
}

export enum VoicePhoneNumberType {
  EXISTING = 'EXISTING',
  NEW = 'NEW',
  LOCAL = 'local',
  TOLL_FREE = 'toll_free',
  NATIONAL = 'national',
  MOBILE = 'mobile',
}

export enum VoiceCallStatus {
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  MISSED = 'MISSED',
  NO_ANSWER = 'NO_ANSWER',
}

export enum VoiceCallOutcome {
  GENERAL_INQUIRY = 'GENERAL_INQUIRY',
  APPOINTMENT_BOOKED = 'APPOINTMENT_BOOKED',
  APPOINTMENT_RESCHEDULED = 'APPOINTMENT_RESCHEDULED',
  APPOINTMENT_CANCELED = 'APPOINTMENT_CANCELED',
  HUMAN_TRANSFER = 'HUMAN_TRANSFER',
  SPAM_OR_SILENCE = 'SPAM_OR_SILENCE',
  OTHER = 'OTHER',
}

export enum VoiceProvisioningStatus {
  NOT_CONFIGURED = 'NOT_CONFIGURED',
  PENDING = 'PENDING',
  ORDERED = 'ORDERED',
  CONFIGURING = 'CONFIGURING',
  CHECKING_AVAILABILITY = 'CHECKING_AVAILABILITY',
  ACTION_REQUIRED = 'ACTION_REQUIRED',
  PROVISIONING = 'PROVISIONING',
  CONNECTING = 'CONNECTING',
  TEST_REQUIRED = 'TEST_REQUIRED',
  ACTIVE = 'ACTIVE',
  FAILED = 'FAILED',
  // Granular lifecycle statuses
  PAYMENT_PENDING = 'payment_pending',
  PAYMENT_VERIFIED = 'payment_verified',
  PURCHASING_NUMBER = 'purchasing_number',
  NUMBER_PURCHASED = 'number_purchased',
  CREATING_ASSISTANT = 'creating_assistant',
  PROVISIONING_KNOWLEDGE = 'provisioning_knowledge',
  CONNECTING_PHONE = 'connecting_phone',
  TESTING_CONNECTION = 'testing_connection',
  REFUND_PENDING = 'refund_pending',
  REFUNDED = 'refunded',
  RELEASING = 'releasing',
}

export interface CarrierForwardingGuide {
  carrierName: string;
  enableCode: string;
  disableCode: string;
  instructions: string;
}

export interface TelephonyCountryInfo {
  countryCode: string;
  countryName: string;
  dialCode: string;
  supportedNumberTypes: ('local' | 'toll_free' | 'national' | 'mobile')[];
  supportedConnectionMethods: VoiceConnectionMethod[];
  monthlyCostUsd: Record<string, number>;
  setupCostUsd: Record<string, number>;
  regulatoryLevel: 'NONE' | 'ADDRESS_REQUIRED' | 'IDENTITY_PROOF_REQUIRED' | 'MANUAL_APPROVAL_REQUIRED';
  requiredDocuments: string[];
  instantProvisioning: boolean;
  regulatoryNotice: string;
  carrierForwardingGuides: CarrierForwardingGuide[];
}

export const SUPPORTED_TELEPHONY_COUNTRIES: Record<string, TelephonyCountryInfo> = {
  US: {
    countryCode: 'US',
    countryName: 'United States',
    dialCode: '+1',
    supportedNumberTypes: ['local', 'toll_free'],
    supportedConnectionMethods: [
      VoiceConnectionMethod.EXISTING_FORWARDING,
      VoiceConnectionMethod.EXISTING_SIP,
      VoiceConnectionMethod.EXISTING_PORT,
      VoiceConnectionMethod.NEW_PROVIDER_NUMBER,
    ],
    monthlyCostUsd: {
      local: 1.50,
      toll_free: 2.50,
    },
    setupCostUsd: {
      local: 0.00,
      toll_free: 0.00,
    },
    regulatoryLevel: 'NONE',
    requiredDocuments: [],
    instantProvisioning: true,
    regulatoryNotice: 'FCC regulations apply. Emergency 911 calls are not routed by this receptionist. No regulatory documents required for local or toll-free provisioning.',
    carrierForwardingGuides: [
      {
        carrierName: 'AT&T Wireless / Business',
        enableCode: '*21*{FORWARDING_NUMBER}#',
        disableCode: '#21#',
        instructions: 'Dial *21* followed by your ONCEClic routing number and press Call. Dial #21# to disable.',
      },
      {
        carrierName: 'Verizon Wireless / Business',
        enableCode: '*72{FORWARDING_NUMBER}',
        disableCode: '*73',
        instructions: 'Dial *72 followed by your ONCEClic routing number and press Call. Dial *73 to turn off forwarding.',
      },
      {
        carrierName: 'T-Mobile',
        enableCode: '**21*{FORWARDING_NUMBER}#',
        disableCode: '##21#',
        instructions: 'Dial **21* followed by your ONCEClic routing number and #, then Call. Dial ##21# to cancel.',
      },
    ],
  },
  CA: {
    countryCode: 'CA',
    countryName: 'Canada',
    dialCode: '+1',
    supportedNumberTypes: ['local', 'toll_free'],
    supportedConnectionMethods: [
      VoiceConnectionMethod.EXISTING_FORWARDING,
      VoiceConnectionMethod.EXISTING_SIP,
      VoiceConnectionMethod.EXISTING_PORT,
      VoiceConnectionMethod.NEW_PROVIDER_NUMBER,
    ],
    monthlyCostUsd: {
      local: 1.75,
      toll_free: 2.50,
    },
    setupCostUsd: {
      local: 0.00,
      toll_free: 0.00,
    },
    regulatoryLevel: 'NONE',
    requiredDocuments: [],
    instantProvisioning: true,
    regulatoryNotice: 'CRTC guidelines apply. No regulatory identity documents required for Canadian local numbers.',
    carrierForwardingGuides: [
      {
        carrierName: 'Rogers Wireless',
        enableCode: '*21*{FORWARDING_NUMBER}#',
        disableCode: '#21#',
        instructions: 'Dial *21* followed by routing number, then send. Dial #21# to disable.',
      },
      {
        carrierName: 'Bell Mobility',
        enableCode: '*72{FORWARDING_NUMBER}',
        disableCode: '*720',
        instructions: 'Dial *72 followed by routing number. Dial *720 to cancel.',
      },
      {
        carrierName: 'Telus Mobility',
        enableCode: '*72{FORWARDING_NUMBER}',
        disableCode: '*73',
        instructions: 'Dial *72 followed by routing number. Dial *73 to deactivate.',
      },
    ],
  },
  GB: {
    countryCode: 'GB',
    countryName: 'United Kingdom',
    dialCode: '+44',
    supportedNumberTypes: ['local', 'national'],
    supportedConnectionMethods: [
      VoiceConnectionMethod.EXISTING_FORWARDING,
      VoiceConnectionMethod.EXISTING_SIP,
      VoiceConnectionMethod.EXISTING_PORT,
      VoiceConnectionMethod.NEW_PROVIDER_NUMBER,
    ],
    monthlyCostUsd: {
      local: 2.50,
      national: 2.50,
    },
    setupCostUsd: {
      local: 0.00,
      national: 0.00,
    },
    regulatoryLevel: 'ADDRESS_REQUIRED',
    requiredDocuments: ['UK Business or Residential Address Proof'],
    instantProvisioning: true,
    regulatoryNotice: 'Ofcom telecom regulations require a valid UK business or physical address registered on file. Emergency services not supported.',
    carrierForwardingGuides: [
      {
        carrierName: 'Vodafone UK',
        enableCode: '**21*{FORWARDING_NUMBER}#',
        disableCode: '##21#',
        instructions: 'Dial **21* followed by the destination number and #. Dial ##21# to cancel.',
      },
      {
        carrierName: 'EE / BT Mobile',
        enableCode: '*21*{FORWARDING_NUMBER}#',
        disableCode: '#21#',
        instructions: 'Dial *21* followed by destination number, then call. Dial #21# to disable.',
      },
      {
        carrierName: 'O2 UK',
        enableCode: '*21*{FORWARDING_NUMBER}#',
        disableCode: '#21#',
        instructions: 'Dial *21* followed by destination number. Dial #21# to cancel.',
      },
    ],
  },
  AU: {
    countryCode: 'AU',
    countryName: 'Australia',
    dialCode: '+61',
    supportedNumberTypes: ['local', 'toll_free'],
    supportedConnectionMethods: [
      VoiceConnectionMethod.EXISTING_FORWARDING,
      VoiceConnectionMethod.EXISTING_SIP,
      VoiceConnectionMethod.EXISTING_PORT,
      VoiceConnectionMethod.NEW_PROVIDER_NUMBER,
    ],
    monthlyCostUsd: {
      local: 3.00,
      toll_free: 3.50,
    },
    setupCostUsd: {
      local: 0.00,
      toll_free: 0.00,
    },
    regulatoryLevel: 'IDENTITY_PROOF_REQUIRED',
    requiredDocuments: ['Australian Business Number (ABN) or Local Address Proof'],
    instantProvisioning: false,
    regulatoryNotice: 'ACMA regulations require identity and address proof before local Australian numbers can route calls. Verification typically takes 1 business hour.',
    carrierForwardingGuides: [
      {
        carrierName: 'Telstra',
        enableCode: '*21*{FORWARDING_NUMBER}#',
        disableCode: '#21#',
        instructions: 'Dial *21* followed by destination number and #. Dial #21# to deactivate.',
      },
      {
        carrierName: 'Optus',
        enableCode: '**21*{FORWARDING_NUMBER}#',
        disableCode: '##21#',
        instructions: 'Dial **21* followed by number and #. Dial ##21# to cancel.',
      },
    ],
  },
  DE: {
    countryCode: 'DE',
    countryName: 'Germany',
    dialCode: '+49',
    supportedNumberTypes: ['local', 'national'],
    supportedConnectionMethods: [
      VoiceConnectionMethod.EXISTING_FORWARDING,
      VoiceConnectionMethod.EXISTING_SIP,
      VoiceConnectionMethod.EXISTING_PORT,
      VoiceConnectionMethod.NEW_PROVIDER_NUMBER,
    ],
    monthlyCostUsd: {
      local: 3.00,
      national: 3.00,
    },
    setupCostUsd: {
      local: 1.00,
      national: 1.00,
    },
    regulatoryLevel: 'MANUAL_APPROVAL_REQUIRED',
    requiredDocuments: ['German Local Address Verification (Meldebescheinigung or Gewerbeanmeldung)'],
    instantProvisioning: false,
    regulatoryNotice: 'BNetzA (Federal Network Agency) requires proof of address in the exact geographical area code for local numbers. Approval requires document review before number is activated.',
    carrierForwardingGuides: [
      {
        carrierName: 'Telekom Deutschland',
        enableCode: '*21*{FORWARDING_NUMBER}#',
        disableCode: '#21#',
        instructions: 'Wähle *21* gefolgt von der Weiterleitungsnummer und #. Deaktivieren mit #21#.',
      },
      {
        carrierName: 'Vodafone Deutschland',
        enableCode: '**21*{FORWARDING_NUMBER}#',
        disableCode: '##21#',
        instructions: 'Wähle **21* gefolgt von der Weiterleitungsnummer und #. Deaktivieren mit ##21#.',
      },
    ],
  },
  FR: {
    countryCode: 'FR',
    countryName: 'France',
    dialCode: '+33',
    supportedNumberTypes: ['local', 'national'],
    supportedConnectionMethods: [
      VoiceConnectionMethod.EXISTING_FORWARDING,
      VoiceConnectionMethod.EXISTING_SIP,
      VoiceConnectionMethod.EXISTING_PORT,
      VoiceConnectionMethod.NEW_PROVIDER_NUMBER,
    ],
    monthlyCostUsd: {
      local: 2.75,
      national: 2.75,
    },
    setupCostUsd: {
      local: 0.50,
      national: 0.50,
    },
    regulatoryLevel: 'ADDRESS_REQUIRED',
    requiredDocuments: ['French Business Registration (Extrait Kbis) or Local Address Proof'],
    instantProvisioning: false,
    regulatoryNotice: 'ARCEP requires proof of presence or registration in France for geographic numbers.',
    carrierForwardingGuides: [
      {
        carrierName: 'Orange France',
        enableCode: '*21*{FORWARDING_NUMBER}#',
        disableCode: '#21#',
        instructions: 'Composez *21* suivi du numéro et terminez par #. Pour annuler : composez #21#.',
      },
      {
        carrierName: 'SFR',
        enableCode: '*21*{FORWARDING_NUMBER}#',
        disableCode: '#21#',
        instructions: 'Composez *21* suivi du numéro. Pour désactiver : #21#.',
      },
    ],
  },
};

export interface AvailablePhoneNumber {
  phoneNumber: string;
  nationalFormat: string;
  countryCode: string;
  numberType: 'local' | 'toll_free' | 'national' | 'mobile';
  region?: string;
  monthlyCostUsd: number;
  setupCostUsd: number;
  providerCostUsd?: number;
  markupUsd?: number;
  customerMonthlyCostUsd?: number;
  proMonthlyCostUsd?: number;
  combinedMonthlyTotalUsd?: number;
  pricingPolicyVersion?: string;
  regulatoryRequirement: string;
  requiresDocuments: boolean;
  requiredDocuments: string[];
}

export interface PhoneNumberQuote {
  phoneNumber: string;
  countryCode: string;
  numberType: string;
  providerCostUsd: number;
  markupUsd: number;
  customerMonthlyPriceUsd: number;
  setupCostUsd: number;
  currency: string;
  billingPeriod: string;
  proSubscriptionUsd: number;
  combinedMonthlyTotalUsd: number;
  policyVersion: string;
  separateFromProNotice: string;
  taxNotice: string;
}

export interface PhoneNumberCheckoutSession {
  id: string;
  organizationId: string;
  phoneNumber: string;
  countryCode: string;
  numberType: string;
  providerCostUsd: number;
  markupUsd: number;
  customerMonthlyCostUsd: number;
  setupCostUsd: number;
  currency: string;
  pricingPolicyVersion: string;
  status: 'PENDING' | 'AUTHORIZED' | 'PAID' | 'COMPLETED' | 'CANCELLED' | 'FAILED';
  paddleTransactionId?: string;
  paddleSubscriptionId?: string;
  creemCheckoutId?: string;
  creemSubscriptionId?: string;
  creemCustomerId?: string;
  creemProductId?: string;
  reservationId?: string;
  checkoutType?: 'RECURRING' | 'TRIAL_ONE_TIME' | 'RENEWAL';
  targetPhoneNumberId?: string;
  checkoutUrl?: string;
  expiresAt: string;
  createdAt: string;
}

export interface VoicePhoneNumber {
  id: string;
  organizationId: string;
  provider: string;
  phoneNumber: string;
  countryCode?: string;
  phoneNumberType: VoicePhoneNumberType | string;
  connectionMethod: VoiceConnectionMethod;
  providerPhoneNumberId?: string;
  vapiAssistantId?: string;
  vapiPhoneNumberId?: string;
  telnyxPhoneNumberId?: string;
  telnyxOrderId?: string;
  signalwireNumberSid?: string;
  signalwireOrderId?: string;
  forwardingTarget?: string;
  sipEndpoint?: string;
  status: 'ACTIVE' | 'PENDING_VERIFICATION' | 'INACTIVE' | VoiceProvisioningStatus | string;
  provisioningStatus: VoiceProvisioningStatus;
  monthlyCostUsd?: number;
  setupCostUsd?: number;
  providerCostUsd?: number;
  markupUsd?: number;
  customerMonthlyCostUsd?: number;
  paddleSubscriptionId?: string;
  paddleTransactionId?: string;
  paddlePriceId?: string;
  creemSubscriptionId?: string;
  creemCustomerId?: string;
  creemCheckoutId?: string;
  billingInterval?: 'monthly' | string;
  billingStatus?: 'UNPAID' | 'AUTHORIZED' | 'PAID' | 'PAYMENT_FAILED' | 'PAST_DUE' | 'CANCELED' | 'ACTIVE' | string;
  billingCurrency?: string;
  pricingPolicyVersion?: string;
  cancelAtPeriodEnd?: boolean;
  canceledAt?: string;
  releaseStatus?: 'NOT_RELEASED' | 'RELEASE_PENDING' | 'RELEASE_IN_PROGRESS' | 'RELEASED' | 'RELEASE_FAILED' | 'RELEASE_FAILED_MANUAL_ATTENTION' | string;
  releasedAt?: string;
  releaseAttempts?: number;
  nextReleaseAttemptAt?: string;
  releaseError?: string;
  releaseWorkerId?: string | null;
  releaseLockedUntil?: string | null;
  cancellationStatus?: 'NONE' | 'SCHEDULED' | 'CANCELED' | 'FAILED' | string;
  cancellationError?: string;
  refundStatus?: string;
  refundAmountUsd?: number;
  refundedAt?: string;
  isTrialNumber?: boolean;
  rentalStartedAt?: string | null;
  rentalEndsAt?: string | null;
  retentionEndsAt?: string | null;
  isRetained?: boolean;
  renewedToSubscriptionId?: string | null;
  retentionWarningSentAt?: string | null;
  regulatoryStatus?: 'NOT_REQUIRED' | 'PENDING_DOCUMENTATION' | 'APPROVED' | 'REJECTED';
  requiredDocuments?: string[];
  actionRequiredReason?: string;
  lastError?: string;
  syncStatus?: PhoneSyncStatus | string;
  syncedAt?: string | null;
  syncError?: string | null;
  idempotencyKey?: string;
  verificationCode?: string;
  verificationStatus?: 'UNVERIFIED' | 'VERIFIED' | 'FAILED';
  verificationAttempts?: number;
  verificationExpiresAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VoiceCallRecord {
  id: string;
  organizationId: string;
  provider: string;
  providerCallId: string;
  phoneNumberId?: string;
  callerPhone?: string;
  direction: 'INBOUND' | 'OUTBOUND';
  startedAt: string;
  endedAt?: string;
  durationSeconds: number;
  durationMinutes: number;
  status: VoiceCallStatus;
  outcome?: VoiceCallOutcome;
  bookedAppointmentId?: string;
  conversationId?: string;
  transcript?: string;
  recordingUrl?: string;
  recordingSyncStatus?: RecordingSyncStatus | string;
  recordingClaimToken?: string | null;
  recordingLeaseUntil?: string | null;
  recordingAttempts?: number;
  recordingNextRetryAt?: string | null;
  recordingLastError?: string | null;
  metadata?: Record<string, any>;
  createdAt: string;
}

export interface VoicePlanLimit {
  planTier: PlanTier;
  includedMinutes: number;
  overageAllowed: boolean;
  overageRatePerMinuteUsd?: number;
}

export const DEFAULT_VOICE_PLAN_LIMITS: Record<PlanTier, number> = {
  FREE: 0,
  TRIAL: 199,
  STARTER: 199,
  PRO: 399,
  BUSINESS: 699,
};

export interface CustomerVoiceUsage {
  planTier: PlanTier;
  // Minute-based usage (legacy — kept for backward compatibility)
  includedMinutes: number;
  usedMinutes: number;
  remainingMinutes: number;
  percentageUsed: number;
  minuteLimitReached?: boolean;
  // Call-count–based usage (new authoritative limit)
  maxMonthlyCalls: number;
  usedCalls: number;
  remainingCalls: number;
  callPercentageUsed: number;
  callLimitReached: boolean;
  // Phone number usage
  maxPhoneNumbers: number;
  activePhoneNumbers: number;
  phoneNumberLimitReached: boolean;
  // Combined limit flag (true if either call limit OR minute limit reached)
  limitReached: boolean;
  billingPeriodStart: string;
  billingPeriodEnd: string;
}

export type VoiceSetupState =
  | 'NOT_CONFIGURED'
  | 'SETUP_REQUIRED'
  | 'READY'
  | 'ACTIVE'
  | 'PAUSED'
  | 'EXPIRED';

export type VoiceConnectionTestStatus =
  | 'NOT_TESTED'
  | 'TESTING'
  | 'CONNECTED'
  | 'FAILED';

export enum OrganizationAssistantStatus {
  IDLE = 'IDLE',
  CLAIMED = 'CLAIMED',
  READY = 'READY',
  RECONCILIATION_REQUIRED = 'RECONCILIATION_REQUIRED',
  FAILED = 'FAILED',
}

export enum PhoneSyncStatus {
  PENDING = 'PENDING',
  SYNCHRONIZED = 'SYNCHRONIZED',
  FAILED = 'FAILED',
}

export enum RecordingSyncStatus {
  PENDING = 'PENDING',
  CLAIMED = 'CLAIMED',
  COMPLETED = 'COMPLETED',
  NOT_AVAILABLE = 'NOT_AVAILABLE',
  FAILED = 'FAILED',
}

export interface OrganizationVoiceAssistant {
  organizationId: string;
  vapiAssistantId?: string | null;
  provisioningStatus: OrganizationAssistantStatus | string;
  claimToken?: string | null;
  claimExpiresAt?: string | null;
  lastReconciledAt?: string | null;
  errorMessage?: string | null;
  vapiFileIds?: string[] | null;
  vapiKnowledgeToolId?: string | null;
  knowledgeSyncStatus?: 'IDLE' | 'SYNCING' | 'READY' | 'FAILED' | string;
  knowledgeSyncedAt?: string | null;
  knowledgeSyncError?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CustomerVoiceConfig {
  receptionistActive: boolean;
  phoneNumbers: VoicePhoneNumber[];
  activeNumber?: string;
  connectionMethod?: VoiceConnectionMethod;
  setupState: VoiceSetupState;
  provisioningStatus?: VoiceProvisioningStatus;
  connectionTestStatus: VoiceConnectionTestStatus;
  voiceUsage: CustomerVoiceUsage;
  isConfigured: boolean;
  assistantId?: string | null;
  vapiPublicKey?: string | null;
  browserVoiceMinutes?: number;
  embedSnippet?: string;
  isVoiceReceptionistReady?: boolean;
  voiceEngine?: string;
  deepgramConfigured?: boolean;
}

export interface VoiceAnalyticsSummary {
  totalCalls: number;
  answeredCalls: number;
  totalDurationSeconds: number;
  totalMinutes: number;
  averageDurationSeconds: number;
  appointmentsBooked: number;
  appointmentsRescheduled: number;
  appointmentsCanceled: number;
  generalInquiries: number;
}

// ------------------------------------------
// Pre-Call Voice Intake & Lead Recovery
// ------------------------------------------

export interface PreCallIntakeInput {
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  serviceId: string;
  serviceName?: string;
  preferredDate?: string;
  preferredTime?: string;
  consentAccepted: boolean;
}

export interface ValidatedPreCallIntake {
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  serviceId: string;
  serviceName: string;
  servicePrice?: number;
  durationMinutes: number;
  preferredDate?: string;
  preferredTimeHhmm?: string;
  preferredTimeDisplay?: string;
  consentAccepted: true;
  consentAcceptedAt: string;
}

export type VoiceLeadNotificationStatus =
  | 'SENT'
  | 'SIMULATED'
  | 'FAILED'
  | 'SKIPPED_BOOKED'
  | 'SKIPPED_NO_RECIPIENT';

export interface VoiceLeadNotificationRecord {
  id: string;
  organizationId: string;
  callId: string;
  recipientEmail?: string | null;
  status: VoiceLeadNotificationStatus;
  customerName?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  serviceId?: string | null;
  serviceName?: string | null;
  preferredDate?: string | null;
  preferredTime?: string | null;
  sessionTimestamp: string;
  bookingAttempted: boolean;
  bookingStatus?: string | null;
  failureReason?: string | null;
  providerMessageId?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IntakeFieldValidationResult<T = string> {
  valid: boolean;
  value?: T;
  error?: string;
}

const STRICT_EMAIL_RE = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;

export function validateAndNormalizeCustomerName(raw: unknown): IntakeFieldValidationResult<string> {
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Please enter your full name.' };
  }
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (normalized.length < 2) {
    return { valid: false, error: 'Full name must be at least 2 characters.' };
  }
  if (normalized.length > 120) {
    return { valid: false, error: 'Full name must be 120 characters or fewer.' };
  }
  if (/\d/.test(normalized) || !/[A-Za-zÀ-ÖØ-öø-ÿ]{2,}/.test(normalized)) {
    return { valid: false, error: 'Please enter a valid full name without numbers.' };
  }
  if (/[^\p{L}\s'\-.]/u.test(normalized)) {
    return { valid: false, error: 'Full name contains invalid characters.' };
  }
  return { valid: true, value: normalized };
}

export function validateAndNormalizeEmailAddress(raw: unknown): IntakeFieldValidationResult<string> {
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    return { valid: true, value: undefined };
  }
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Please enter a valid email address.' };
  }
  const normalized = normalizeEmail(raw);
  if (normalized.length > 254 || normalized.includes('..') || !STRICT_EMAIL_RE.test(normalized)) {
    return { valid: false, error: 'Please enter a valid email address (e.g. name@example.com).' };
  }
  const [, domain = ''] = normalized.split('@');
  const domainParts = domain.split('.');
  if (domainParts.some((p) => !p || p.length === 0) || (domainParts[domainParts.length - 1] || '').length < 2) {
    return { valid: false, error: 'Please enter a valid email address domain.' };
  }
  return { valid: true, value: normalized };
}

export function validateAndNormalizePhoneNumber(raw: unknown): IntakeFieldValidationResult<string> {
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    return { valid: true, value: undefined };
  }
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Please enter a valid phone number.' };
  }
  const trimmed = raw.trim();
  if (/[A-Za-z]/.test(trimmed)) {
    return { valid: false, error: 'Phone number cannot contain letters.' };
  }
  if (!/^[+\d\s\-().]+$/.test(trimmed)) {
    return { valid: false, error: 'Phone number contains invalid characters.' };
  }
  const plusCount = (trimmed.match(/\+/g) || []).length;
  if (plusCount > 1 || (plusCount === 1 && !trimmed.startsWith('+'))) {
    return { valid: false, error: 'Plus sign (+) may only appear at the start of a phone number.' };
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) {
    return { valid: false, error: 'Please enter a valid phone number (7 to 15 digits).' };
  }
  if (/^(\d)\1+$/.test(digits)) {
    return { valid: false, error: 'Please enter a real phone number.' };
  }
  const normalized = trimmed.startsWith('+') ? `+${digits}` : digits;
  return { valid: true, value: normalized };
}

export function normalizePreferredTimeInput(
  raw: unknown
): IntakeFieldValidationResult<{ hhmm: string; displayTime: string }> {
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    return { valid: true, value: undefined };
  }
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Please choose a valid preferred appointment time.' };
  }
  const trimmed = raw.trim();
  let h24 = -1;
  let min = -1;

  const ampmMatch = trimmed.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)$/i);
  if (ampmMatch) {
    const h12 = parseInt(ampmMatch[1], 10);
    min = ampmMatch[2] ? parseInt(ampmMatch[2], 10) : 0;
    const mer = ampmMatch[3].toLowerCase().replace(/\./g, '');
    if (h12 >= 1 && h12 <= 12 && min >= 0 && min <= 59) {
      h24 = mer === 'pm' ? (h12 < 12 ? h12 + 12 : 12) : h12 === 12 ? 0 : h12;
    }
  } else {
    const hmMatch = trimmed.match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
    if (hmMatch) {
      h24 = parseInt(hmMatch[1], 10);
      min = parseInt(hmMatch[2], 10);
    }
  }

  if (h24 < 0 || h24 > 23 || min < 0 || min > 59) {
    return { valid: false, error: 'Preferred time must be a valid clock time (e.g. 14:30 or 2:30 PM).' };
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  const hhmm = `${pad(h24)}:${pad(min)}`;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const period = h24 >= 12 ? 'PM' : 'AM';
  return {
    valid: true,
    value: {
      hhmm,
      displayTime: `${h12}:${pad(min)} ${period}`,
    },
  };
}

export function isValidIntakeCalendarDateStr(dateStr: unknown): dateStr is string {
  if (typeof dateStr !== 'string') return false;
  const trimmed = dateStr.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export interface ClientIntakeValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  normalized?: PreCallIntakeInput;
}

export function validatePreCallIntakeForm(
  input: Partial<PreCallIntakeInput>,
  options?: { todayIso?: string }
): ClientIntakeValidationResult {
  const errors: Record<string, string> = {};

  const nameRes = validateAndNormalizeCustomerName(input.customerName);
  if (!nameRes.valid || !nameRes.value) {
    errors.customerName = nameRes.error || 'Full name is required.';
  }

  const phoneRes = validateAndNormalizePhoneNumber(input.customerPhone);
  if (!phoneRes.valid) {
    errors.customerPhone = phoneRes.error || 'Invalid phone number.';
  }

  const emailRes = validateAndNormalizeEmailAddress(input.customerEmail);
  if (!emailRes.valid) {
    errors.customerEmail = emailRes.error || 'Invalid email address.';
  }

  if (phoneRes.valid && emailRes.valid && !phoneRes.value && !emailRes.value) {
    errors.contact = 'Please provide at least a valid phone number or email address.';
  }

  const serviceId = typeof input.serviceId === 'string' ? input.serviceId.trim() : '';
  if (!serviceId || /^cfg_/i.test(serviceId)) {
    errors.serviceId = 'Please select a desired service before starting.';
  }

  const rawDate = typeof input.preferredDate === 'string' ? input.preferredDate.trim() : '';
  if (rawDate) {
    if (!isValidIntakeCalendarDateStr(rawDate)) {
      errors.preferredDate = 'Please select a valid preferred appointment date.';
    } else if (options?.todayIso && rawDate < options.todayIso) {
      errors.preferredDate = `Preferred date cannot be in the past (earliest ${options.todayIso}).`;
    }
  }

  const timeRes = normalizePreferredTimeInput(input.preferredTime);
  if (!timeRes.valid) {
    errors.preferredTime = timeRes.error || 'Invalid preferred appointment time.';
  }

  if (input.consentAccepted !== true) {
    errors.consentAccepted =
      'Please agree to share your contact details with the business for appointment handling and follow-up.';
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: {},
    normalized: {
      customerName: nameRes.value!,
      customerPhone: phoneRes.value,
      customerEmail: emailRes.value,
      serviceId,
      serviceName: typeof input.serviceName === 'string' ? input.serviceName.trim() : undefined,
      preferredDate: rawDate || undefined,
      preferredTime: timeRes.value?.hhmm,
      consentAccepted: true,
    },
  };
}

export * from './websiteBuilder';
