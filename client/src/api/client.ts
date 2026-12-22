import {
  AuthResponse,
  LoginRequest,
  RegisterRequest,
  User,
  Organization,
  OrganizationMembership,
  AIEmployee,
  BusinessSettings,
  KnowledgeSource,
  Appointment,
  AvailableSlot,
  AvailabilityRule,
  CalendarBlock,
  CalendarBlockType,
  DayBusinessHours,
  Conversation,
  ConversationMessage,
  EmailConnection,
  Subscription,
  AnalyticsResponse,
  WebsiteConnectionConfig,
  EmailIntegrationConfig,
  GoogleCalendarConfig,
  InstagramIntegrationConfig,
  FacebookIntegrationConfig,
  CustomerBillingStatus,
  CustomerBillingConfig,
  CustomerAIStatus,
  TrialEligibilityResponse,
  CustomerVoiceConfig,
  VoicePhoneNumber,
  VoiceCallRecord,
  VoiceAnalyticsSummary,
  TelephonyCountryInfo,
  AvailablePhoneNumber,
  PaidPlanTier,
  WidgetSettings,
  AdminTrialRecord,
  PreCallIntakeInput,
  VoiceLeadNotificationRecord,
  WebsiteRecord,
  WebsiteBusinessInput,
  WebsiteTheme,
  GeneratedWebsiteData,
  WebsiteGenerationJob,
  WebsitePageRecord,
  WebsiteRevisionRecord,
  WebsiteAssetRecord,
  WebsiteDomainRecord,
  WebsiteUsageSummary,
  PublishedWebsiteSnapshot,
  WebsiteSection,
} from '@onceclic/shared';


const getApiBase = (): string => {
  const envUrl = (import.meta as any).env?.VITE_API_URL || (import.meta as any).env?.VITE_BACKEND_URL;
  if (envUrl) {
    const clean = envUrl.replace(/\/+$/, '');
    return clean.endsWith('/api') ? clean : `${clean}/api`;
  }

  // In production browser environments (onceclic.com / netlify), route directly to Railway backend API
  if (typeof window !== 'undefined' && window.location) {
    const host = window.location.hostname;
    if (host === 'onceclic.com' || host.endsWith('.onceclic.com') || host.endsWith('.netlify.app')) {
      return 'https://api.onceclic.com/api';
    }
  }

  return '/api';
};

const API_BASE = getApiBase();


class ApiClient {
  private getToken(): string | null {
    return localStorage.getItem('onceclic_token');
  }

  private getOrgId(): string | null {
    return localStorage.getItem('onceclic_org_id');
  }

  public setToken(token: string) {
    localStorage.setItem('onceclic_token', token);
  }

  public setOrgId(orgId: string) {
    localStorage.setItem('onceclic_org_id', orgId);
  }

  public clearAuth() {
    localStorage.removeItem('onceclic_token');
    localStorage.removeItem('onceclic_org_id');
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string>),
    };

    const token = this.getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const orgId = this.getOrgId();
    if (orgId) {
      headers['x-organization-id'] = orgId;
    }

    const finalUrl = `${API_BASE}${endpoint}`;
    const response = await fetch(finalUrl, {
      ...options,
      headers,
    });

    const contentType = response.headers.get('content-type') || '';
    console.log('[ApiClient Diagnostic]', {
      url: finalUrl,
      status: response.status,
      contentType,
      hasAuthorization: !!headers['Authorization'],
      hasOrgId: !!headers['x-organization-id'],
    });

    let data: any;

    if (contentType.includes('application/json')) {
      try {
        data = await response.json();
      } catch {
        throw new Error(`Failed to parse JSON response from ${endpoint} (HTTP ${response.status})`);
      }
    } else {
      const text = await response.text();
      const preview = text.substring(0, 100).replace(/\s+/g, ' ');
      const err = new Error(`API endpoint ${endpoint} returned unexpected response (${response.status}): ${preview}`);
      (err as any).status = response.status;
      throw err;
    }

    if (!response.ok || !data.success) {
      const errorMsg = data.error || `Request failed with status ${response.status}`;
      const err = new Error(errorMsg);
      (err as any).status = response.status;
      (err as any).code = data.code;
      throw err;
    }

    return data.data;
  }

  // Auth
  async register(data: RegisterRequest): Promise<AuthResponse & { verificationToken?: string; emailVerificationRequired?: boolean }> {
    const res = await this.request<AuthResponse & { verificationToken?: string; emailVerificationRequired?: boolean }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    if (res.token) this.setToken(res.token);
    if (res.organization?.id) this.setOrgId(res.organization.id);
    return res;
  }

  async login(data: LoginRequest): Promise<AuthResponse> {
    const res = await this.request<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    if (res.token) this.setToken(res.token);
    if (res.organization?.id) this.setOrgId(res.organization.id);
    return res;
  }

  async verifyEmail(token: string): Promise<{ success: boolean; message: string; user?: User }> {
    return this.request('/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  }

  async resendVerification(email: string): Promise<{ success: boolean; message: string; verificationToken?: string }> {
    return this.request('/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  async forgotPassword(email: string): Promise<{ success: boolean; message: string }> {
    return this.request('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  async resetPassword(token: string, password: string): Promise<{ success: boolean; message: string }> {
    return this.request('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    });
  }

  async getGoogleAuthUrl(returnUrl?: string): Promise<{ url: string; state: string }> {
    return this.request(`/auth/google/url${returnUrl ? `?returnUrl=${encodeURIComponent(returnUrl)}` : ''}`);
  }

  async exchangeGoogleAuth(code: string, state: string): Promise<any> {
    const res = await this.request<any>('/auth/google/exchange', {
      method: 'POST',
      body: JSON.stringify({ code, state }),
    });
    if (res?.auth?.token) this.setToken(res.auth.token);
    if (res?.auth?.organization?.id) this.setOrgId(res.auth.organization.id);
    return res;
  }

  async getProfile(): Promise<{
    user: User;
    organizations: Array<{ organization: Organization; membership: OrganizationMembership }>;
  }> {
    return this.request('/auth/me');
  }

  // Organization & Settings
  async getOrgCurrent(): Promise<{
    organization: Organization;
    settings: BusinessSettings;
    role: string;
  }> {
    return this.request('/orgs/current');
  }

  async updateOrgCurrent(data: any): Promise<{ success: boolean; message: string }> {
    return this.request('/orgs/current', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async getWidgetSettings(): Promise<WidgetSettings> {
    return this.request('/orgs/widget-settings');
  }

  async updateWidgetSettings(data: Partial<WidgetSettings>): Promise<WidgetSettings> {
    return this.request('/orgs/widget-settings', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async completeOnboarding(data: {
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
    return this.request('/orgs/onboarding', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getMembers(): Promise<Array<{ id: string; role: string; userId: string; email: string; fullName: string }>> {
    return this.request('/orgs/members');
  }

  async addMember(data: { email: string; role: string }): Promise<any> {
    return this.request('/orgs/members', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // AI Employee
  async getAIEmployee(): Promise<AIEmployee> {
    return this.request('/ai/employee');
  }

  async updateAIEmployee(data: Partial<AIEmployee>): Promise<{ success: boolean; message: string }> {
    return this.request('/ai/employee', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async getAIHealth(): Promise<{ available: boolean; provider: string; model: string; error?: string }> {
    return this.request('/ai/health');
  }

  async getAIUsage(): Promise<{ records: any[]; summary: { totalTokens: number; totalCostUsd: number; totalRequests: number } }> {
    return this.request('/ai/usage');
  }

  // Knowledge Base
  async getKnowledgeSources(): Promise<KnowledgeSource[]> {
    return this.request('/knowledge/sources');
  }

  async addKnowledgeSource(data: { sourceType: string; title: string; rawContent: string }): Promise<KnowledgeSource> {
    return this.request('/knowledge/sources', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async deleteKnowledgeSource(id: string): Promise<any> {
    return this.request(`/knowledge/sources/${id}`, {
      method: 'DELETE',
    });
  }

  async syncKnowledgeToVapi(): Promise<{ success: boolean; data: any; message?: string }> {
    return this.request('/knowledge/sync-vapi', {
      method: 'POST',
    });
  }

  // Appointments
  async getAppointments(status?: string, startDate?: string, endDate?: string): Promise<Appointment[]> {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    const query = params.toString() ? `?${params.toString()}` : '';
    return this.request(`/appointments${query}`);
  }

  async getAppointmentSlots(
    date: string,
    duration?: number,
    serviceName?: string,
    serviceId?: string,
    partySize?: number
  ): Promise<AvailableSlot[]> {
    const params = new URLSearchParams({ date });
    if (duration) params.set('duration', String(duration));
    if (serviceName) params.set('serviceName', serviceName);
    if (serviceId) params.set('serviceId', serviceId);
    if (partySize !== undefined) params.set('partySize', String(partySize));
    return this.request(`/appointments/slots?${params.toString()}`);
  }

  async bookAppointment(data: any): Promise<Appointment> {
    return this.request('/appointments', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateAppointmentStatus(id: string, status: string): Promise<Appointment> {
    return this.request(`/appointments/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  }

  async rescheduleAppointment(id: string, startTime: string, endTime?: string): Promise<Appointment> {
    return this.request(`/appointments/${id}/reschedule`, {
      method: 'PATCH',
      body: JSON.stringify({ startTime, endTime }),
    });
  }

  async cancelAppointment(id: string): Promise<Appointment> {
    return this.request(`/appointments/${id}/cancel`, {
      method: 'POST',
    });
  }

  async getAvailabilityRules(): Promise<AvailabilityRule[]> {
    return this.request('/appointments/rules');
  }

  async updateAvailabilityRules(rules: AvailabilityRule[]): Promise<any> {
    return this.request('/appointments/rules', {
      method: 'PUT',
      body: JSON.stringify({ rules }),
    });
  }

  async getCalendarBlocks(params?: { startDate?: string; endDate?: string; staffId?: string }): Promise<CalendarBlock[]> {
    const qs = new URLSearchParams();
    if (params?.startDate) qs.set('startDate', params.startDate);
    if (params?.endDate) qs.set('endDate', params.endDate);
    if (params?.staffId) qs.set('staffId', params.staffId);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request(`/appointments/blocks${query}`);
  }

  async createCalendarBlock(data: {
    title: string;
    blockType?: CalendarBlockType;
    startTime: string;
    endTime: string;
    staffId?: string;
    isAllDay?: boolean;
    notes?: string;
  }): Promise<CalendarBlock> {
    return this.request('/appointments/blocks', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async deleteCalendarBlock(id: string): Promise<any> {
    return this.request(`/appointments/blocks/${id}`, {
      method: 'DELETE',
    });
  }

  // Conversations
  async getConversations(channel?: string, status?: string): Promise<Conversation[]> {
    const params = new URLSearchParams();
    if (channel) params.append('channel', channel);
    if (status) params.append('status', status);
    const query = params.toString() ? `?${params.toString()}` : '';
    return this.request(`/conversations${query}`);
  }

  async getConversationMessages(id: string): Promise<ConversationMessage[]> {
    return this.request(`/conversations/${id}/messages`);
  }

  async sendHumanReply(conversationId: string, content: string): Promise<ConversationMessage> {
    return this.request(`/conversations/${conversationId}/reply`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
  }

  async updateConversationStatus(id: string, status: string): Promise<Conversation> {
    return this.request(`/conversations/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  }

  // Email
  async getEmailConnection(): Promise<EmailConnection> {
    return this.request('/email/connection');
  }

  async updateEmailConnection(data: Partial<EmailConnection>): Promise<EmailConnection> {
    return this.request('/email/connection', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  // Billing & Trial
  async getBillingStatus(): Promise<CustomerBillingStatus> {
    return this.request('/billing/status');
  }

  async getBillingConfig(): Promise<CustomerBillingConfig> {
    return this.request('/billing/config');
  }

  async checkTrialEligibility(email?: string): Promise<TrialEligibilityResponse> {
    const query = email ? `?email=${encodeURIComponent(email)}` : '';
    return this.request(`/billing/trial-eligibility${query}`);
  }

  async startTrial(): Promise<{ success: boolean; trialEndsAt: string; message: string }> {
    return this.request('/billing/start-trial', {
      method: 'POST',
    });
  }

  async getAIBudgetStatus(): Promise<CustomerAIStatus> {
    return this.request('/billing/budget');
  }

  async createCustomerPortalSession(): Promise<{ url: string }> {
    return this.request('/billing/portal-session', {
      method: 'POST',
    });
  }

  async cancelSubscription(): Promise<{ success: boolean; status: string; scheduledChange?: string }> {
    return this.request('/billing/cancel', {
      method: 'POST',
    });
  }

  async createCheckoutSession(planTier: PaidPlanTier): Promise<{ checkoutUrl: string; checkoutId: string }> {
    return this.request('/billing/checkout', {
      method: 'POST',
      body: JSON.stringify({ planTier }),
    });
  }

  // Public Chat (Customer Facing)
  async getPublicOrg(slug: string): Promise<any> {
    return this.request(`/public/chat/org/${slug}`);
  }

  async startPublicChatSession(data: {
    orgSlug: string;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
    conversationId?: string;
  }): Promise<{ conversationId: string; sessionToken: string; organizationId: string; messages: ConversationMessage[] }> {
    return this.request('/public/chat/session', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async sendPublicChatMessage(data: {
    sessionToken: string;
    content: string;
    clientMessageId: string;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
  }): Promise<{ userMessage: ConversationMessage; aiMessage?: ConversationMessage }> {
    return this.request('/public/chat/message', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getPublicAppointmentSlots(
    orgSlug: string,
    date: string,
    durationOrOptions?:
      | number
      | { duration?: number; serviceName?: string; serviceId?: string; partySize?: number }
  ): Promise<AvailableSlot[]> {
    const params = new URLSearchParams({ orgSlug, date });
    if (typeof durationOrOptions === 'number') {
      if (durationOrOptions > 0) params.set('duration', String(durationOrOptions));
    } else if (durationOrOptions) {
      if (durationOrOptions.duration) params.set('duration', String(durationOrOptions.duration));
      if (durationOrOptions.serviceName) params.set('serviceName', durationOrOptions.serviceName);
      if (durationOrOptions.serviceId) params.set('serviceId', durationOrOptions.serviceId);
      if (durationOrOptions.partySize !== undefined) params.set('partySize', String(durationOrOptions.partySize));
    }
    return this.request(`/public/chat/slots?${params.toString()}`);
  }

  async bookPublicAppointment(data: any): Promise<Appointment> {
    return this.request('/public/chat/book', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // Analytics
  async getAnalytics(params?: {
    period?: string;
    startDate?: string;
    endDate?: string;
    channel?: string;
  }): Promise<AnalyticsResponse> {
    const query = new URLSearchParams();
    if (params?.period) query.append('period', params.period);
    if (params?.startDate) query.append('startDate', params.startDate);
    if (params?.endDate) query.append('endDate', params.endDate);
    if (params?.channel) query.append('channel', params.channel);
    const qs = query.toString();
    return this.request(`/analytics${qs ? `?${qs}` : ''}`);
  }

  // Integrations (Website & Email)
  async getWebsiteIntegration(): Promise<WebsiteConnectionConfig> {
    return this.request('/integrations/website');
  }

  async verifyWebsiteIntegration(): Promise<WebsiteConnectionConfig> {
    return this.request('/integrations/website/verify', { method: 'POST' });
  }

  async disconnectWebsiteIntegration(): Promise<WebsiteConnectionConfig> {
    return this.request('/integrations/website/disconnect', { method: 'POST' });
  }

  async getEmailIntegration(): Promise<EmailIntegrationConfig> {
    return this.request('/integrations/email');
  }

  async getGoogleEmailAuthUrl(returnUrl?: string): Promise<{ url: string; state: string }> {
    const query = returnUrl ? `?returnUrl=${encodeURIComponent(returnUrl)}` : '';
    return this.request(`/integrations/google-email/auth-url${query}`);
  }

  async disconnectEmailIntegration(): Promise<EmailIntegrationConfig> {
    return this.request('/integrations/email/disconnect', { method: 'POST' });
  }

  // Google Calendar Integration
  async getGoogleCalendarIntegration(): Promise<GoogleCalendarConfig> {
    return this.request('/integrations/google-calendar');
  }

  async getGoogleCalendarAuthUrl(returnUrl?: string): Promise<{ url: string; state: string }> {
    const query = returnUrl ? `?returnUrl=${encodeURIComponent(returnUrl)}` : '';
    try {
      return await this.request(`/integrations/google-calendar/auth-url${query}`);
    } catch (err: any) {
      if (err?.status === 404 || err?.message?.includes('404')) {
        return await this.request(`/integrations/calendar/auth-url${query}`);
      }
      throw err;
    }
  }

  async disconnectGoogleCalendarIntegration(): Promise<GoogleCalendarConfig> {
    return this.request('/integrations/google-calendar/disconnect', { method: 'POST' });
  }

  // Instagram Integration (Composio)
  async getInstagramIntegration(): Promise<InstagramIntegrationConfig> {
    return this.request('/integrations/instagram');
  }

  async getInstagramAuthUrl(returnUrl?: string): Promise<{ url: string; state: string }> {
    const query = returnUrl ? `?returnUrl=${encodeURIComponent(returnUrl)}` : '';
    return this.request(`/integrations/instagram/auth-url${query}`);
  }

  async disconnectInstagramIntegration(): Promise<InstagramIntegrationConfig> {
    return this.request('/integrations/instagram/disconnect', { method: 'POST' });
  }

  // Facebook Page Integration (Composio)
  async getFacebookIntegration(): Promise<FacebookIntegrationConfig> {
    return this.request('/integrations/facebook');
  }

  async getFacebookAuthUrl(returnUrl?: string): Promise<{ url: string; state: string }> {
    const query = returnUrl ? `?returnUrl=${encodeURIComponent(returnUrl)}` : '';
    return this.request(`/integrations/facebook/auth-url${query}`);
  }

  async disconnectFacebookIntegration(): Promise<FacebookIntegrationConfig> {
    return this.request('/integrations/facebook/disconnect', { method: 'POST' });
  }

  // AI Voice Receptionist & Voice
  async getVoiceStatus(): Promise<CustomerVoiceConfig> {
    return this.request('/voice/status');
  }

  async getVoiceAssistant(): Promise<{
    assistantId: string;
    vapiPublicKey: string | null;
    isVoiceReceptionistReady: boolean;
    embedSnippet: string;
    browserVoiceMinutes: number;
  }> {
    return this.request('/voice/assistant');
  }

  async startBrowserVoiceSession(): Promise<{
    allowed: boolean;
    reason?: string;
    provider?: 'deepgram_voice_agent' | 'gemini_live' | 'vapi' | 'modular_voice';
    sessionTicket?: string;
    deepgramToken?: string;
    deepgramWsUrl?: string;
    sttWsUrl?: string;
    fallbackSttWsUrl?: string;
    voiceTurnUrl?: string;
    pipeline?: string;
    greetingText?: string;
    greetingAudioBase64?: string;
    greetingSampleRate?: number;
    greetingResponseId?: string;
    settings?: any;
    wsUrl?: string;
    callId?: string;
    assistantId?: string;
    vapiPublicKey?: string;
    remainingMinutes?: number;
    maxDurationSeconds?: number;
    maxConversationSeconds?: number;
    appointmentReminderSeconds?: number;
    voiceEngine?: string;
    intelligenceEngine?: string;
  }> {
    return this.request('/voice/browser/session', { method: 'POST' });
  }

  async getPublicVoiceSession(
    orgSlug: string,
    intake: PreCallIntakeInput
  ): Promise<{
    allowed: boolean;
    reason?: string;
    provider?: 'deepgram_voice_agent' | 'gemini_live' | 'vapi' | 'modular_voice';
    sessionTicket?: string;
    deepgramToken?: string;
    deepgramWsUrl?: string;
    sttWsUrl?: string;
    fallbackSttWsUrl?: string;
    voiceTurnUrl?: string;
    pipeline?: string;
    greetingText?: string;
    greetingAudioBase64?: string;
    greetingSampleRate?: number;
    greetingResponseId?: string;
    settings?: any;
    wsUrl?: string;
    callId?: string;
    assistantId?: string;
    vapiPublicKey?: string;
    remainingMinutes?: number;
    maxDurationSeconds?: number;
    maxConversationSeconds?: number;
    appointmentReminderSeconds?: number;
    voiceEngine?: string;
    intelligenceEngine?: string;
    intakeApplied?: boolean;
  }> {
    const slug = encodeURIComponent(orgSlug.trim());
    const init: RequestInit = {
      method: 'POST',
      body: JSON.stringify({ requireIntake: true, intake }),
    };
    try {
      return await this.request(`/public/org/${slug}/voice-session`, init);
    } catch (err: any) {
      if (err?.status === 404) {
        return await this.request(`/public/chat/org/${slug}/voice-session`, init);
      }
      throw err;
    }
  }

  async getVoiceLeadNotifications(limit: number = 30): Promise<{
    recipientEmail: string | null;
    recipientSource: string | null;
    notifications: VoiceLeadNotificationRecord[];
  }> {
    return this.request(`/voice/lead-notifications?limit=${limit}`);
  }

  async getVoiceCountries(): Promise<TelephonyCountryInfo[]> {
    return this.request('/voice/countries');
  }

  async getAvailableVoiceNumbers(params: {
    country?: string;
    type?: string;
    areaCode?: string;
    city?: string;
    state?: string;
    limit?: number;
  }): Promise<AvailablePhoneNumber[]> {
    const q = new URLSearchParams();
    if (params.country) q.set('country', params.country);
    if (params.type) q.set('type', params.type);
    if (params.areaCode) q.set('areaCode', params.areaCode);
    if (params.city) q.set('city', params.city);
    if (params.state) q.set('state', params.state);
    if (params.limit) q.set('limit', String(params.limit));
    return this.request(`/voice/available-numbers?${q.toString()}`);
  }

  async getVoiceNumbers(): Promise<VoicePhoneNumber[]> {
    return this.request('/voice/numbers');
  }

  async validateExistingVoiceNumber(data: {
    phoneNumber: string;
    countryCode?: string;
  }): Promise<any> {
    return this.request('/voice/numbers/existing/validate', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async connectExistingVoiceNumber(data: {
    phoneNumber: string;
    countryCode?: string;
    connectionMethod: string;
    forwardingTarget?: string;
    sipEndpoint?: string;
  }): Promise<VoicePhoneNumber> {
    return this.request('/voice/numbers/existing', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async verifyExistingVoiceNumber(data: {
    id: string;
    code?: string;
  }): Promise<any> {
    return this.request('/voice/numbers/existing/verify', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getVoiceNumberQuote(data: {
    countryCode?: string;
    numberType?: string;
    phoneNumber?: string;
  }): Promise<any> {
    return this.request('/voice/numbers/quote', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async createVoiceNumberCheckoutSession(data: {
    phoneNumber: string;
    countryCode?: string;
    numberType?: string;
    expectedMonthlyCostUsd?: number;
    expectedSetupCostUsd?: number;
    idempotencyKey?: string;
    checkoutType?: 'RECURRING' | 'TRIAL_ONE_TIME' | 'RENEWAL';
    targetPhoneNumberId?: string;
  }): Promise<any> {
    return this.request('/voice/numbers/checkout-session', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async orderNewVoiceNumber(data: {
    phoneNumber: string;
    countryCode?: string;
    numberType?: string;
    idempotencyKey?: string;
    confirmPurchase: boolean;
    expectedMonthlyCostUsd?: number;
    expectedSetupCostUsd?: number;
    checkoutId?: string;
  }): Promise<VoicePhoneNumber> {
    return this.request('/voice/numbers/new/order', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async cancelVoiceNumberRental(id: string): Promise<any> {
    return this.request(`/voice/numbers/${id}/cancel-rental`, {
      method: 'POST',
    });
  }

  async provisionNewVoiceNumber(data?: { areaCode?: string; country?: string }): Promise<VoicePhoneNumber> {
    return this.request('/voice/numbers/new', {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  }

  async disconnectVoiceNumber(id: string): Promise<{ success: boolean; message?: string }> {
    return this.request(`/voice/numbers/${id}`, { method: 'DELETE' });
  }

  async retryVoiceNumber(id: string): Promise<any> {
    return this.request(`/voice/numbers/${id}/retry`, { method: 'POST' });
  }

  async testVoiceCall(id: string): Promise<{
    success: boolean;
    data: {
      success: boolean;
      status: string;
      message: string;
      transcript?: string;
      durationSeconds?: number;
    };
  }> {
    return this.request(`/voice/numbers/${id}/test-call`, { method: 'POST' });
  }

  async testVoiceNumberConnection(id: string): Promise<{ success: boolean; data: { success: boolean; status: string; message: string; testedAt: string } }> {
    return this.request(`/voice/numbers/${id}/test`, { method: 'POST' });
  }

  async getVoiceCalls(limit: number = 50): Promise<VoiceCallRecord[]> {
    return this.request(`/voice/calls?limit=${limit}`);
  }

  async getVoiceAnalytics(): Promise<VoiceAnalyticsSummary> {
    return this.request('/voice/analytics');
  }

  // ─── Salon Services ───────────────────────────────────────────────────────

  async getSalonServices(): Promise<any[]> {
    return this.request('/salon/services');
  }

  async createSalonService(data: {
    name: string;
    description?: string;
    price?: number;
    durationMinutes?: number;
    category?: string;
    isActive?: boolean;
    instructions?: string;
  }): Promise<any> {
    return this.request('/salon/services', { method: 'POST', body: JSON.stringify(data) });
  }

  async updateSalonService(id: string, data: Partial<{
    name: string;
    description: string;
    price: number;
    durationMinutes: number;
    category: string;
    isActive: boolean;
    instructions: string;
  }>): Promise<any> {
    return this.request(`/salon/services/${id}`, { method: 'PUT', body: JSON.stringify(data) });
  }

  async deleteSalonService(id: string): Promise<any> {
    return this.request(`/salon/services/${id}`, { method: 'DELETE' });
  }

  // ─── Salon Staff ──────────────────────────────────────────────────────────

  async getSalonStaff(): Promise<any[]> {
    return this.request('/salon/staff');
  }

  async createSalonStaff(data: {
    name: string;
    phone?: string;
    email?: string;
    isActive?: boolean;
    workingDays?: number[];
    workingHoursStart?: string;
    workingHoursEnd?: string;
  }): Promise<any> {
    return this.request('/salon/staff', { method: 'POST', body: JSON.stringify(data) });
  }

  async updateSalonStaff(id: string, data: Partial<{
    name: string;
    phone: string;
    email: string;
    isActive: boolean;
    workingDays: number[];
    workingHoursStart: string;
    workingHoursEnd: string;
  }>): Promise<any> {
    return this.request(`/salon/staff/${id}`, { method: 'PUT', body: JSON.stringify(data) });
  }

  async deleteSalonStaff(id: string): Promise<any> {
    return this.request(`/salon/staff/${id}`, { method: 'DELETE' });
  }

  async getStaffServices(staffId: string): Promise<any[]> {
    return this.request(`/salon/staff/${staffId}/services`);
  }

  async assignStaffService(staffId: string, serviceId: string): Promise<any> {
    return this.request(`/salon/staff/${staffId}/services/${serviceId}`, { method: 'POST' });
  }

  async removeStaffService(staffId: string, serviceId: string): Promise<any> {
    return this.request(`/salon/staff/${staffId}/services/${serviceId}`, { method: 'DELETE' });
  }

  // ─── Industry Configuration ───────────────────────────────────────────────

  async getIndustryConfig(): Promise<{ industryType: string; transferPhoneNumber: string | null; salonSettings: any }> {
    return this.request('/voice/industry-config');
  }

  async updateIndustryConfig(data: {
    industryType?: string;
    transferPhoneNumber?: string | null;
    salonSettings?: any;
  }): Promise<any> {
    return this.request('/voice/industry-config', { method: 'PUT', body: JSON.stringify(data) });
  }

  // ─── Admin Platform Visibility ────────────────────────────────────────────

  async getAdminTrials(params?: { status?: string; search?: string }): Promise<{
    trials: AdminTrialRecord[];
    summary: { total: number; active: number; consumed: number; expired: number; converted: number };
  }> {
    const searchParams = new URLSearchParams();
    if (params?.status) searchParams.set('status', params.status);
    if (params?.search) searchParams.set('search', params.search);
    const qs = searchParams.toString() ? `?${searchParams.toString()}` : '';
    return this.request(`/admin/trials${qs}`);
  }

  // ─── Voice Recording Playback ─────────────────────────────────────────────

  async getRecordingSignedUrl(callRecordId: string): Promise<{
    signedUrl: string;
    expiresInSeconds: number;
    expiresAt: string;
  }> {
    return this.request(`/voice/recordings/${callRecordId}/url`);
  }

  // ─── AI Website Builder ───────────────────────────────────────────────────

  async getWebsitePrefill(): Promise<{
    prefill: Partial<WebsiteBusinessInput>;
    quota: { allowed: boolean; usedInWindow: number; limitInWindow: number; reason?: string };
  }> {
    return this.request('/websites/prefill');
  }

  async getWebsites(): Promise<WebsiteRecord[]> {
    return this.request('/websites');
  }

  async getWebsite(id: string): Promise<
    WebsiteRecord & {
      jobs?: WebsiteGenerationJob[];
      pages?: WebsitePageRecord[];
      revisions?: WebsiteRevisionRecord[];
      domains?: WebsiteDomainRecord[];
    }
  > {
    return this.request(`/websites/${id}`);
  }

  async createWebsite(data: {
    name: string;
    slug?: string;
    businessInput?: WebsiteBusinessInput;
    themeConfig?: Partial<WebsiteTheme>;
  }): Promise<WebsiteRecord> {
    return this.request('/websites', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateWebsite(
    id: string,
    data: {
      name?: string;
      slug?: string;
      businessInput?: WebsiteBusinessInput | null;
      themeConfig?: Partial<WebsiteTheme>;
      generatedSiteData?: GeneratedWebsiteData | null;
      receptionistEnabled?: boolean;
      expectedVersion?: number;
    }
  ): Promise<WebsiteRecord> {
    return this.request(`/websites/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async generateWebsite(
    id: string,
    businessInput: WebsiteBusinessInput
  ): Promise<{
    website: WebsiteRecord;
    job: WebsiteGenerationJob;
    quota: { usedInWindow: number; limitInWindow: number };
  }> {
    return this.request(`/websites/${id}/generate`, {
      method: 'POST',
      body: JSON.stringify({ businessInput }),
    });
  }

  async deleteWebsite(id: string): Promise<void> {
    return this.request(`/websites/${id}`, { method: 'DELETE' });
  }

  async getWebsiteUsage(): Promise<WebsiteUsageSummary> {
    return this.request('/websites/usage');
  }

  async getWebsiteReceptionistStatus(): Promise<{
    configured: boolean;
    aiEmployee: { id: string; name: string; roleTitle: string; status: string } | null;
    standaloneChatEnabled: boolean;
    hostedChatPath: string;
    publicBookingPath: string;
    setupPath: string;
  }> {
    return this.request('/websites/receptionist-status');
  }

  async listWebsiteAssets(): Promise<WebsiteAssetRecord[]> {
    return this.request('/websites/assets');
  }

  async uploadWebsiteAsset(data: {
    websiteId?: string;
    filename: string;
    mimeType: string;
    base64Data: string;
    altText?: string;
    width?: number;
    height?: number;
  }): Promise<WebsiteAssetRecord> {
    return this.request('/websites/assets', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async deleteWebsiteAsset(assetId: string): Promise<void> {
    return this.request(`/websites/assets/${assetId}`, { method: 'DELETE' });
  }

  async createWebsitePage(
    websiteId: string,
    data: {
      title: string;
      slug?: string;
      showInNav?: boolean;
      seoTitle?: string;
      seoDescription?: string;
      ogImageUrl?: string;
      sections?: WebsiteSection[];
    }
  ): Promise<WebsitePageRecord> {
    return this.request(`/websites/${websiteId}/pages`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateWebsitePage(
    websiteId: string,
    pageId: string,
    patch: {
      title?: string;
      slug?: string;
      showInNav?: boolean;
      pageOrder?: number;
      seoTitle?: string;
      seoDescription?: string;
      ogImageUrl?: string | null;
      sections?: WebsiteSection[];
    }
  ): Promise<WebsitePageRecord> {
    return this.request(`/websites/${websiteId}/pages/${pageId}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  }

  async setHomeWebsitePage(websiteId: string, pageId: string): Promise<WebsitePageRecord[]> {
    return this.request(`/websites/${websiteId}/pages/${pageId}/set-home`, { method: 'POST' });
  }

  async deleteWebsitePage(websiteId: string, pageId: string): Promise<void> {
    return this.request(`/websites/${websiteId}/pages/${pageId}`, { method: 'DELETE' });
  }

  async listWebsiteRevisions(websiteId: string): Promise<WebsiteRevisionRecord[]> {
    return this.request(`/websites/${websiteId}/revisions`);
  }

  async createWebsiteRevision(websiteId: string, kind: 'AUTO' | 'MANUAL' = 'MANUAL'): Promise<WebsiteRevisionRecord> {
    return this.request(`/websites/${websiteId}/revisions`, {
      method: 'POST',
      body: JSON.stringify({ kind }),
    });
  }

  async restoreWebsiteRevision(websiteId: string, revisionId: string): Promise<WebsiteRecord> {
    return this.request(`/websites/${websiteId}/revisions/${revisionId}/restore`, { method: 'POST' });
  }

  async publishWebsite(websiteId: string): Promise<{ website: WebsiteRecord; revision: WebsiteRevisionRecord }> {
    return this.request(`/websites/${websiteId}/publish`, { method: 'POST' });
  }

  async unpublishWebsite(websiteId: string): Promise<WebsiteRecord> {
    return this.request(`/websites/${websiteId}/unpublish`, { method: 'POST' });
  }

  async listWebsiteDomains(websiteId: string): Promise<WebsiteDomainRecord[]> {
    return this.request(`/websites/${websiteId}/domains`);
  }

  async addWebsiteDomain(websiteId: string, domain: string): Promise<WebsiteDomainRecord> {
    return this.request(`/websites/${websiteId}/domains`, {
      method: 'POST',
      body: JSON.stringify({ domain }),
    });
  }

  async verifyWebsiteDomain(websiteId: string, domainId: string): Promise<WebsiteDomainRecord> {
    return this.request(`/websites/${websiteId}/domains/${domainId}/verify`, { method: 'POST' });
  }

  async setPrimaryWebsiteDomain(websiteId: string, domainId: string): Promise<WebsiteDomainRecord[]> {
    return this.request(`/websites/${websiteId}/domains/${domainId}/primary`, { method: 'POST' });
  }

  async removeWebsiteDomain(websiteId: string, domainId: string): Promise<void> {
    return this.request(`/websites/${websiteId}/domains/${domainId}`, { method: 'DELETE' });
  }

  async getPublicSiteBySlug(slug: string): Promise<PublishedWebsiteSnapshot> {
    return this.request(`/public/sites/by-slug/${encodeURIComponent(slug)}`);
  }

  async getPublicSiteByHost(host?: string): Promise<PublishedWebsiteSnapshot> {
    const query = host ? `?host=${encodeURIComponent(host)}` : '';
    return this.request(`/public/sites/by-host${query}`);
  }
}

export const api = new ApiClient();
