// ==========================================
// ONCEClic AI Website Builder Types & Validators
// Phase 1 + Phase 2 Shared Contracts
// ==========================================

export type WebsiteStatus = 'DRAFT' | 'PUBLISHED';

export type WebsiteStylePreset =
  | 'modern_minimal'
  | 'warm_editorial'
  | 'bold_studio'
  | 'clinical_trust';

export type WebsiteSectionType =
  | 'hero'
  | 'about'
  | 'services'
  | 'features'
  | 'gallery'
  | 'testimonials_placeholder'
  | 'faq'
  | 'hours'
  | 'contact'
  | 'cta'
  | 'footer';

export const WEBSITE_SECTION_TYPES: readonly WebsiteSectionType[] = [
  'hero',
  'about',
  'services',
  'features',
  'gallery',
  'testimonials_placeholder',
  'faq',
  'hours',
  'contact',
  'cta',
  'footer',
] as const;

export const WEBSITE_STYLE_PRESETS: readonly WebsiteStylePreset[] = [
  'modern_minimal',
  'warm_editorial',
  'bold_studio',
  'clinical_trust',
] as const;

export interface WebsiteTheme {
  stylePreset: WebsiteStylePreset;
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
  mutedTextColor: string;
  headingFont: 'Plus Jakarta Sans' | 'Inter' | 'Georgia';
  bodyFont: 'Inter' | 'Plus Jakarta Sans' | 'system-ui';
  borderRadius: 'sharp' | 'rounded' | 'pill';
}

export interface WebsiteLink {
  label: string;
  href: string;
}

export interface WebsiteSection {
  id: string;
  type: WebsiteSectionType;
  visible: boolean;
  title?: string;
  subtitle?: string;
  body?: string;
  ctaLabel?: string;
  ctaHref?: string;
  secondaryCtaLabel?: string;
  secondaryCtaHref?: string;
  badge?: string;
  align?: 'left' | 'center';
  padding?: 'compact' | 'normal' | 'spacious';
  layout?: 'grid' | 'stacked' | 'split';
  backgroundColor?: string;
  textColor?: string;
  imageUrl?: string;
  imageAlt?: string;
  imagePosition?: 'right' | 'left' | 'top';
  imageAspect?: '4/3' | '16/9' | '1/1';
  items?: Array<{
    title: string;
    description?: string;
    price?: string;
    duration?: string;
    meta?: string;
    imageUrl?: string;
    imageAlt?: string;
  }>;
  hours?: Array<{
    day: string;
    hours: string;
  }>;
  contact?: {
    phone?: string;
    email?: string;
    address?: string;
    serviceArea?: string;
  };
  placeholders?: string[];
  isPlaceholder?: boolean;
  links?: WebsiteLink[];
}

export interface WebsiteNavigationConfig {
  logoUrl?: string;
  businessName?: string;
  ctaLabel?: string;
  ctaHref?: string;
}

export interface WebsiteFooterConfig {
  copyrightText?: string;
  socialLinks?: WebsiteLink[];
}

export interface GeneratedWebsiteData {
  schemaVersion: 1;
  siteTitle: string;
  tagline: string;
  seo: {
    title: string;
    description: string;
    ogImageUrl?: string;
    robotsIndex?: boolean;
  };
  navigation: WebsiteLink[];
  navConfig?: WebsiteNavigationConfig;
  footerConfig?: WebsiteFooterConfig;
  sections: WebsiteSection[];
  generatedAt: string;
  factualNotes?: string[];
}

export interface WebsiteBusinessInput {
  businessName: string;
  businessCategory: string;
  shortDescription: string;
  locationAndServiceArea: string;
  services: Array<{
    name: string;
    description?: string;
    price?: string;
  }>;
  contact: {
    phone?: string;
    email?: string;
    address?: string;
    website?: string;
  };
  businessHoursSummary: string;
  targetCustomers: string;
  preferredStyle: WebsiteStylePreset;
  preferredColors?: {
    primaryColor?: string;
    accentColor?: string;
  };
  additionalInstructions?: string;
}

export interface WebsiteRecord {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  status: WebsiteStatus;
  version: number;
  receptionistEnabled: boolean;
  publishedRevisionId: string | null;
  publishedAt: string | null;
  publishedUrl: string | null;
  businessInput: WebsiteBusinessInput | null;
  generatedSiteData: GeneratedWebsiteData | null;
  themeConfig: WebsiteTheme;
  lastGeneratedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WebsitePageRecord {
  id: string;
  websiteId: string;
  organizationId: string;
  title: string;
  slug: string;
  isHome: boolean;
  showInNav: boolean;
  pageOrder: number;
  seoTitle: string | null;
  seoDescription: string | null;
  ogImageUrl: string | null;
  sections: WebsiteSection[];
  createdAt: string;
  updatedAt: string;
}

export type WebsiteRevisionKind = 'AUTO' | 'MANUAL' | 'PUBLISHED' | 'RESTORED';

export interface PublishedWebsiteSnapshot {
  websiteId: string;
  organizationId: string;
  organizationSlug?: string;
  name: string;
  slug: string;
  primaryDomain?: string | null;
  canonicalBaseUrl?: string;
  receptionistEnabled: boolean;
  showBranding: boolean;
  themeConfig: WebsiteTheme;
  siteData: GeneratedWebsiteData;
  pages: Array<{
    id: string;
    title: string;
    slug: string;
    isHome: boolean;
    showInNav: boolean;
    pageOrder: number;
    seoTitle: string | null;
    seoDescription: string | null;
    ogImageUrl: string | null;
    sections: WebsiteSection[];
  }>;
  publishedAt: string;
}

export interface WebsiteRevisionRecord {
  id: string;
  websiteId: string;
  organizationId: string;
  revisionNumber: number;
  kind: WebsiteRevisionKind;
  snapshot: PublishedWebsiteSnapshot;
  createdBy: string | null;
  createdAt: string;
}

export interface WebsiteAssetRecord {
  id: string;
  organizationId: string;
  websiteId: string | null;
  storageBucket: string;
  storagePath: string;
  publicUrl: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  altText: string | null;
  createdBy: string | null;
  createdAt: string;
}

export type DomainVerificationStatus =
  | 'PENDING_VERIFICATION'
  | 'VERIFIED'
  | 'TLS_PROVISIONING'
  | 'ACTIVE'
  | 'FAILED'
  | 'REMOVED';

export interface WebsiteDomainRecord {
  id: string;
  websiteId: string;
  organizationId: string;
  domain: string;
  domainType: 'SUBDOMAIN' | 'CUSTOM';
  isPrimary: boolean;
  verificationStatus: DomainVerificationStatus;
  tlsStatus: string;
  verificationToken: string;
  provider: string;
  providerHostnameId: string | null;
  lastError: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ProductFamily = 'UNIFIED' | 'RECEPTIONIST_ONLY' | 'WEBSITE_ONLY' | 'COMBINED';
export type WebsitePlanTier = 'FREE' | 'STARTER' | 'PRO' | 'BUSINESS' | 'WEBSITE_FREE' | 'WEBSITE_PAID' | 'COMBINED';

export interface WebsitePlanEntitlements {
  tier: WebsitePlanTier;
  productFamily: ProductFamily;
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
}

export const WEBSITE_PLAN_ENTITLEMENTS: Record<WebsitePlanTier, WebsitePlanEntitlements> = {
  FREE: {
    tier: 'FREE',
    productFamily: 'UNIFIED',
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
  },
  STARTER: {
    tier: 'STARTER',
    productFamily: 'UNIFIED',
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
  },
  PRO: {
    tier: 'PRO',
    productFamily: 'UNIFIED',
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
  },
  BUSINESS: {
    tier: 'BUSINESS',
    productFamily: 'UNIFIED',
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
  },
  // Legacy aliases retained for DB/test backward compatibility
  WEBSITE_FREE: {
    tier: 'FREE',
    productFamily: 'UNIFIED',
    maxWebsites: 1,
    maxPagesPerSite: 3,
    dailyAiGenerations: 10,
    monthlyAiGenerations: 30,
    maxStorageBytes: 25 * 1024 * 1024,
    maxUploadBytes: 2 * 1024 * 1024,
    customDomainAllowed: false,
    maxCustomDomains: 0,
    removeBrandingAllowed: false,
    advancedEditorAllowed: true,
  },
  WEBSITE_PAID: {
    tier: 'PRO',
    productFamily: 'UNIFIED',
    maxWebsites: 5,
    maxPagesPerSite: 20,
    dailyAiGenerations: 30,
    monthlyAiGenerations: 250,
    maxStorageBytes: 500 * 1024 * 1024,
    maxUploadBytes: 5 * 1024 * 1024,
    customDomainAllowed: true,
    maxCustomDomains: 5,
    removeBrandingAllowed: true,
    advancedEditorAllowed: true,
  },
  COMBINED: {
    tier: 'PRO',
    productFamily: 'UNIFIED',
    maxWebsites: 5,
    maxPagesPerSite: 20,
    dailyAiGenerations: 30,
    monthlyAiGenerations: 250,
    maxStorageBytes: 500 * 1024 * 1024,
    maxUploadBytes: 5 * 1024 * 1024,
    customDomainAllowed: true,
    maxCustomDomains: 5,
    removeBrandingAllowed: true,
    advancedEditorAllowed: true,
  },
};

export interface WebsiteUsageSummary {
  entitlements: WebsitePlanEntitlements;
  usage: {
    websites: number;
    totalPages: number;
    dailyGenerations: number;
    monthlyGenerations: number;
    storageBytes: number;
    customDomains: number;
  };
}

export interface WebsiteGenerationJob {
  id: string;
  websiteId: string;
  organizationId: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
}

export const DEFAULT_WEBSITE_THEME: WebsiteTheme = {
  stylePreset: 'modern_minimal',
  primaryColor: '#6657F5',
  secondaryColor: '#080D1B',
  backgroundColor: '#FFFFFF',
  surfaceColor: '#F8FAFC',
  textColor: '#080D1B',
  mutedTextColor: '#64748B',
  headingFont: 'Plus Jakarta Sans',
  bodyFont: 'Inter',
  borderRadius: 'rounded',
};

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const UNSAFE_HTML_OR_SCRIPT_RE = /<\s*script|<\s*iframe|<\s*object|<\s*embed|javascript:|vbscript:|data:text\/html|\bon\w+\s*=/i;

export function containsUnsafeMarkup(value: string): boolean {
  return UNSAFE_HTML_OR_SCRIPT_RE.test(value);
}

export function sanitizeWebsiteText(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  if (containsUnsafeMarkup(value)) {
    throw new Error('Unsafe markup or script pattern detected in website content.');
  }
  const cleaned = value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim();
  return cleaned.slice(0, maxLen);
}

export function sanitizeSafeUrl(value: unknown, fallback = '#contact'): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  if (containsUnsafeMarkup(trimmed)) {
    throw new Error(`Unsafe URL scheme rejected: "${trimmed.slice(0, 40)}"`);
  }
  if (trimmed.startsWith('#') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return trimmed.slice(0, 300);
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:' ||
      parsed.protocol === 'tel:'
    ) {
      return parsed.toString().slice(0, 500);
    }
  } catch {
    // Reject malformed URLs
  }
  throw new Error(`Disallowed URL scheme in "${trimmed.slice(0, 40)}". Only https, http, mailto, tel, or relative paths are allowed.`);
}

export function normalizeWebsiteSlug(input: string): string {
  const base = (input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || `site-${Date.now().toString(36)}`;
}

const RESERVED_WEBSITE_SLUGS = new Set([
  'www',
  'api',
  'app',
  'admin',
  'dashboard',
  'auth',
  'billing',
  'blog',
  'cdn',
  'assets',
  'docs',
  'mail',
  'status',
  'support',
  'webhook',
  'webhooks',
  'widget',
  'chat',
  'book',
  'site',
]);

export function isReservedWebsiteSlug(slug: string): boolean {
  return RESERVED_WEBSITE_SLUGS.has(slug.toLowerCase());
}

const RESERVED_PAGE_SLUGS = new Set(['api', 'app', 'admin', 'auth', 'chat', 'book', 'site', 'widget.js', 'sitemap.xml', 'robots.txt']);

export function normalizePageSlug(raw: string, isHome = false): string {
  if (isHome) return '/';
  const cleaned = (raw || '')
    .toLowerCase()
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (!cleaned) return '';
  if (RESERVED_PAGE_SLUGS.has(cleaned)) {
    throw new Error(`Page slug "/${cleaned}" is reserved.`);
  }
  return cleaned;
}

export function normalizeDomainHostname(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .replace(/\.$/, '');
}

const DOMAIN_HOSTNAME_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function isValidCustomDomain(raw: string): boolean {
  const host = normalizeDomainHostname(raw);
  if (!DOMAIN_HOSTNAME_RE.test(host)) return false;
  if (host === 'onceclic.com' || host.endsWith('.onceclic.com')) return false;
  if (host === 'localhost' || host.endsWith('.localhost')) return false;
  return true;
}

export function validateWebsiteTheme(input: unknown, fallback: WebsiteTheme = DEFAULT_WEBSITE_THEME): WebsiteTheme {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const pickColor = (val: unknown, def: string) =>
    typeof val === 'string' && HEX_COLOR_RE.test(val.trim()) ? val.trim() : def;

  const preset = WEBSITE_STYLE_PRESETS.includes(raw.stylePreset as WebsiteStylePreset)
    ? (raw.stylePreset as WebsiteStylePreset)
    : fallback.stylePreset;

  const headingFont =
    raw.headingFont === 'Plus Jakarta Sans' || raw.headingFont === 'Inter' || raw.headingFont === 'Georgia'
      ? raw.headingFont
      : fallback.headingFont;

  const bodyFont =
    raw.bodyFont === 'Inter' || raw.bodyFont === 'Plus Jakarta Sans' || raw.bodyFont === 'system-ui'
      ? raw.bodyFont
      : fallback.bodyFont;

  const borderRadius =
    raw.borderRadius === 'sharp' || raw.borderRadius === 'rounded' || raw.borderRadius === 'pill'
      ? raw.borderRadius
      : fallback.borderRadius;

  return {
    stylePreset: preset,
    primaryColor: pickColor(raw.primaryColor, fallback.primaryColor),
    secondaryColor: pickColor(raw.secondaryColor, fallback.secondaryColor),
    backgroundColor: pickColor(raw.backgroundColor, fallback.backgroundColor),
    surfaceColor: pickColor(raw.surfaceColor, fallback.surfaceColor),
    textColor: pickColor(raw.textColor, fallback.textColor),
    mutedTextColor: pickColor(raw.mutedTextColor, fallback.mutedTextColor),
    headingFont,
    bodyFont,
    borderRadius,
  };
}

export function validateWebsiteBusinessInput(input: unknown): WebsiteBusinessInput {
  if (!input || typeof input !== 'object') {
    throw new Error('Business information payload is required.');
  }
  const raw = input as Record<string, unknown>;
  const businessName = sanitizeWebsiteText(raw.businessName, 140);
  const businessCategory = sanitizeWebsiteText(raw.businessCategory, 100);
  const shortDescription = sanitizeWebsiteText(raw.shortDescription, 1200);

  if (businessName.length < 2) {
    throw new Error('Business name is required (minimum 2 characters).');
  }
  if (businessCategory.length < 2) {
    throw new Error('Business category is required.');
  }
  if (shortDescription.length < 10) {
    throw new Error('Short business description must be at least 10 characters.');
  }

  const servicesRaw = Array.isArray(raw.services) ? raw.services : [];
  const services = servicesRaw
    .slice(0, 25)
    .map((s) => {
      if (!s || typeof s !== 'object') return null;
      const item = s as Record<string, unknown>;
      const name = sanitizeWebsiteText(item.name, 120);
      if (!name) return null;
      return {
        name,
        description: sanitizeWebsiteText(item.description, 400) || undefined,
        price: sanitizeWebsiteText(item.price, 40) || undefined,
      };
    })
    .filter((s): s is NonNullable<typeof s> => s !== null);

  const contactRaw = (raw.contact && typeof raw.contact === 'object' ? raw.contact : {}) as Record<string, unknown>;
  const websiteUrlRaw = typeof contactRaw.website === 'string' ? contactRaw.website.trim() : '';
  const safeWebsiteUrl = websiteUrlRaw ? sanitizeSafeUrl(websiteUrlRaw, '') : undefined;

  const preferredStyle = WEBSITE_STYLE_PRESETS.includes(raw.preferredStyle as WebsiteStylePreset)
    ? (raw.preferredStyle as WebsiteStylePreset)
    : 'modern_minimal';

  const colorsRaw = (raw.preferredColors && typeof raw.preferredColors === 'object'
    ? raw.preferredColors
    : {}) as Record<string, unknown>;

  return {
    businessName,
    businessCategory,
    shortDescription,
    locationAndServiceArea: sanitizeWebsiteText(raw.locationAndServiceArea, 300),
    services,
    contact: {
      phone: sanitizeWebsiteText(contactRaw.phone, 50) || undefined,
      email: sanitizeWebsiteText(contactRaw.email, 160) || undefined,
      address: sanitizeWebsiteText(contactRaw.address, 240) || undefined,
      website: safeWebsiteUrl || undefined,
    },
    businessHoursSummary: sanitizeWebsiteText(raw.businessHoursSummary, 300),
    targetCustomers: sanitizeWebsiteText(raw.targetCustomers, 300),
    preferredStyle,
    preferredColors: {
      primaryColor:
        typeof colorsRaw.primaryColor === 'string' && HEX_COLOR_RE.test(colorsRaw.primaryColor.trim())
          ? colorsRaw.primaryColor.trim()
          : undefined,
      accentColor:
        typeof colorsRaw.accentColor === 'string' && HEX_COLOR_RE.test(colorsRaw.accentColor.trim())
          ? colorsRaw.accentColor.trim()
          : undefined,
    },
    additionalInstructions: sanitizeWebsiteText(raw.additionalInstructions, 800) || undefined,
  };
}

export function validateWebsiteSections(rawSections: unknown): WebsiteSection[] {
  if (!Array.isArray(rawSections) || rawSections.length === 0) {
    throw new Error('Website must include at least one section.');
  }

  return rawSections.slice(0, 25).map((sec, idx) => {
    if (!sec || typeof sec !== 'object') {
      throw new Error(`Section at index ${idx} is invalid.`);
    }
    const s = sec as Record<string, unknown>;
    const type = s.type as WebsiteSectionType;
    if (!WEBSITE_SECTION_TYPES.includes(type)) {
      throw new Error(`Unsupported website section type "${String(s.type)}".`);
    }

    const id = sanitizeWebsiteText(s.id, 64) || `${type}-${idx + 1}`;
    const items = Array.isArray(s.items)
      ? s.items.slice(0, 16).map((it) => {
          if (!it || typeof it !== 'object') {
            throw new Error(`Invalid item inside section "${type}".`);
          }
          const rec = it as Record<string, unknown>;
          const title = sanitizeWebsiteText(rec.title, 140);
          if (!title) {
            throw new Error(`Item title is required inside section "${type}".`);
          }
          return {
            title,
            description: sanitizeWebsiteText(rec.description, 500) || undefined,
            price: sanitizeWebsiteText(rec.price, 40) || undefined,
            duration: sanitizeWebsiteText(rec.duration, 40) || undefined,
            meta: sanitizeWebsiteText(rec.meta, 80) || undefined,
            imageUrl: typeof rec.imageUrl === 'string' && rec.imageUrl.trim() ? sanitizeSafeUrl(rec.imageUrl, '') || undefined : undefined,
            imageAlt: sanitizeWebsiteText(rec.imageAlt, 160) || undefined,
          };
        })
      : undefined;

    const hours = Array.isArray(s.hours)
      ? s.hours.slice(0, 10).map((h) => {
          if (!h || typeof h !== 'object') {
            throw new Error('Invalid hours entry.');
          }
          const rec = h as Record<string, unknown>;
          return {
            day: sanitizeWebsiteText(rec.day, 40),
            hours: sanitizeWebsiteText(rec.hours, 80),
          };
        })
      : undefined;

    const contactRaw =
      s.contact && typeof s.contact === 'object' ? (s.contact as Record<string, unknown>) : undefined;
    const contact = contactRaw
      ? {
          phone: sanitizeWebsiteText(contactRaw.phone, 50) || undefined,
          email: sanitizeWebsiteText(contactRaw.email, 160) || undefined,
          address: sanitizeWebsiteText(contactRaw.address, 240) || undefined,
          serviceArea: sanitizeWebsiteText(contactRaw.serviceArea, 200) || undefined,
        }
      : undefined;

    const links = Array.isArray(s.links)
      ? s.links
          .slice(0, 10)
          .map((lnk) => {
            if (!lnk || typeof lnk !== 'object') return null;
            const rec = lnk as Record<string, unknown>;
            const label = sanitizeWebsiteText(rec.label, 50);
            if (!label) return null;
            return { label, href: sanitizeSafeUrl(rec.href, '#top') };
          })
          .filter((x): x is WebsiteLink => x !== null)
      : undefined;

    const placeholders = Array.isArray(s.placeholders)
      ? s.placeholders.slice(0, 8).map((p) => sanitizeWebsiteText(p, 160)).filter(Boolean)
      : undefined;

    const bgColor =
      typeof s.backgroundColor === 'string' && HEX_COLOR_RE.test(s.backgroundColor.trim())
        ? s.backgroundColor.trim()
        : undefined;
    const txtColor =
      typeof s.textColor === 'string' && HEX_COLOR_RE.test(s.textColor.trim())
        ? s.textColor.trim()
        : undefined;

    return {
      id,
      type,
      visible: s.visible === false ? false : true,
      title: sanitizeWebsiteText(s.title, 180) || undefined,
      subtitle: sanitizeWebsiteText(s.subtitle, 320) || undefined,
      body: sanitizeWebsiteText(s.body, 2000) || undefined,
      badge: sanitizeWebsiteText(s.badge, 80) || undefined,
      align: s.align === 'center' ? 'center' : s.align === 'left' ? 'left' : undefined,
      padding: s.padding === 'compact' || s.padding === 'spacious' || s.padding === 'normal' ? s.padding : undefined,
      layout: s.layout === 'grid' || s.layout === 'stacked' || s.layout === 'split' ? s.layout : undefined,
      backgroundColor: bgColor,
      textColor: txtColor,
      imageUrl: typeof s.imageUrl === 'string' && s.imageUrl.trim() ? sanitizeSafeUrl(s.imageUrl, '') || undefined : undefined,
      imageAlt: sanitizeWebsiteText(s.imageAlt, 180) || undefined,
      imagePosition: s.imagePosition === 'left' || s.imagePosition === 'top' || s.imagePosition === 'right' ? s.imagePosition : undefined,
      imageAspect: s.imageAspect === '16/9' || s.imageAspect === '1/1' || s.imageAspect === '4/3' ? s.imageAspect : undefined,
      ctaLabel: sanitizeWebsiteText(s.ctaLabel, 60) || undefined,
      ctaHref: s.ctaHref ? sanitizeSafeUrl(s.ctaHref, '#contact') : undefined,
      secondaryCtaLabel: sanitizeWebsiteText(s.secondaryCtaLabel, 60) || undefined,
      secondaryCtaHref: s.secondaryCtaHref ? sanitizeSafeUrl(s.secondaryCtaHref, '#services') : undefined,
      items,
      hours,
      contact,
      placeholders,
      isPlaceholder: type === 'testimonials_placeholder' ? true : Boolean(s.isPlaceholder),
      links,
    };
  });
}

export function validateWebsiteData(input: unknown): GeneratedWebsiteData {
  if (!input || typeof input !== 'object') {
    throw new Error('Website data must be a valid JSON object.');
  }

  const raw = input as Record<string, unknown>;
  const siteTitle = sanitizeWebsiteText(raw.siteTitle, 140);
  if (!siteTitle) {
    throw new Error('Generated website data is missing a valid siteTitle.');
  }

  const tagline = sanitizeWebsiteText(raw.tagline, 240);
  const seoRaw = (raw.seo && typeof raw.seo === 'object' ? raw.seo : {}) as Record<string, unknown>;
  const seoTitle = sanitizeWebsiteText(seoRaw.title, 140) || siteTitle;
  const seoDescription = sanitizeWebsiteText(seoRaw.description, 320) || tagline;
  const ogImageUrl =
    typeof seoRaw.ogImageUrl === 'string' && seoRaw.ogImageUrl.trim()
      ? sanitizeSafeUrl(seoRaw.ogImageUrl, '') || undefined
      : undefined;

  const navRaw = Array.isArray(raw.navigation) ? raw.navigation : [];
  const navigation: WebsiteLink[] = navRaw
    .slice(0, 8)
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const link = item as Record<string, unknown>;
      const label = sanitizeWebsiteText(link.label, 40);
      if (!label) return null;
      const href = sanitizeSafeUrl(link.href, '#top');
      return { label, href };
    })
    .filter((x): x is WebsiteLink => x !== null);

  const navConfigRaw = (raw.navConfig && typeof raw.navConfig === 'object' ? raw.navConfig : undefined) as
    | Record<string, unknown>
    | undefined;
  const navConfig: WebsiteNavigationConfig | undefined = navConfigRaw
    ? {
        logoUrl:
          typeof navConfigRaw.logoUrl === 'string' && navConfigRaw.logoUrl.trim()
            ? sanitizeSafeUrl(navConfigRaw.logoUrl, '') || undefined
            : undefined,
        businessName: sanitizeWebsiteText(navConfigRaw.businessName, 140) || undefined,
        ctaLabel: sanitizeWebsiteText(navConfigRaw.ctaLabel, 50) || undefined,
        ctaHref: navConfigRaw.ctaHref ? sanitizeSafeUrl(navConfigRaw.ctaHref, '#contact') : undefined,
      }
    : undefined;

  const footerConfigRaw = (raw.footerConfig && typeof raw.footerConfig === 'object' ? raw.footerConfig : undefined) as
    | Record<string, unknown>
    | undefined;
  const footerConfig: WebsiteFooterConfig | undefined = footerConfigRaw
    ? {
        copyrightText: sanitizeWebsiteText(footerConfigRaw.copyrightText, 200) || undefined,
        socialLinks: Array.isArray(footerConfigRaw.socialLinks)
          ? footerConfigRaw.socialLinks
              .slice(0, 8)
              .map((lnk) => {
                if (!lnk || typeof lnk !== 'object') return null;
                const rec = lnk as Record<string, unknown>;
                const label = sanitizeWebsiteText(rec.label, 40);
                if (!label) return null;
                return { label, href: sanitizeSafeUrl(rec.href, 'https://onceclic.com') };
              })
              .filter((x): x is WebsiteLink => x !== null)
          : undefined,
      }
    : undefined;

  const sections = validateWebsiteSections(raw.sections);

  if (!sections.some((sec) => sec.type === 'hero')) {
    throw new Error('Generated website must contain a hero section.');
  }

  return {
    schemaVersion: 1,
    siteTitle,
    tagline,
    seo: {
      title: seoTitle,
      description: seoDescription,
      ogImageUrl,
      robotsIndex: seoRaw.robotsIndex === false ? false : true,
    },
    navigation,
    navConfig,
    footerConfig,
    sections,
    generatedAt:
      typeof raw.generatedAt === 'string' && raw.generatedAt.trim()
        ? raw.generatedAt.trim()
        : new Date().toISOString(),
    factualNotes: Array.isArray(raw.factualNotes)
      ? raw.factualNotes.slice(0, 10).map((n) => sanitizeWebsiteText(n, 240)).filter(Boolean)
      : undefined,
  };
}
