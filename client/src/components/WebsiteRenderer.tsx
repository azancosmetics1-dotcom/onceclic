import React from 'react';
import {
  DEFAULT_WEBSITE_THEME,
  GeneratedWebsiteData,
  WebsiteSection,
  WebsiteTheme,
  sanitizeSafeUrl,
} from '@onceclic/shared';
import {
  Phone,
  Mail,
  MapPin,
  Clock,
  CheckCircle2,
  HelpCircle,
  Image as ImageIcon,
  MessageSquareQuote,
  ArrowRight,
  MessageSquare,
} from 'lucide-react';

export interface WebsiteRendererPageLink {
  id: string;
  title: string;
  slug: string;
  isHome: boolean;
  showInNav: boolean;
}

export interface WebsiteRendererProps {
  siteData: GeneratedWebsiteData;
  theme?: WebsiteTheme;
  viewport?: 'desktop' | 'tablet' | 'mobile';
  sectionsOverride?: WebsiteSection[];
  pages?: WebsiteRendererPageLink[];
  activePageSlug?: string;
  onNavigatePage?: (slug: string) => void;
  selectedSectionId?: string | null;
  onSelectSection?: (sectionId: string) => void;
  receptionistEnabled?: boolean;
  organizationSlug?: string;
  showBranding?: boolean;
  isPublicLive?: boolean;
}

function resolveSafeHref(href?: string): string {
  if (!href) return '#contact';
  try {
    return sanitizeSafeUrl(href, '#contact');
  } catch {
    return '#contact';
  }
}

function getRadiusClass(radius: WebsiteTheme['borderRadius']): string {
  if (radius === 'sharp') return 'rounded-md';
  if (radius === 'pill') return 'rounded-3xl';
  return 'rounded-2xl';
}

function getButtonRadiusClass(radius: WebsiteTheme['borderRadius']): string {
  if (radius === 'sharp') return 'rounded-md';
  if (radius === 'pill') return 'rounded-full';
  return 'rounded-xl';
}

function getPaddingClass(padding?: WebsiteSection['padding']): string {
  if (padding === 'compact') return 'px-6 sm:px-10 py-8 sm:py-10';
  if (padding === 'spacious') return 'px-6 sm:px-10 py-16 sm:py-24';
  return 'px-6 sm:px-10 py-12 sm:py-16';
}

function getAspectClass(aspect?: WebsiteSection['imageAspect']): string {
  if (aspect === '16/9') return 'aspect-video';
  if (aspect === '1/1') return 'aspect-square';
  return 'aspect-[4/3]';
}

export const WebsiteRenderer: React.FC<WebsiteRendererProps> = ({
  siteData,
  theme = DEFAULT_WEBSITE_THEME,
  viewport = 'desktop',
  sectionsOverride,
  pages,
  activePageSlug = '/',
  onNavigatePage,
  selectedSectionId,
  onSelectSection,
  receptionistEnabled = false,
  organizationSlug,
  showBranding = true,
  isPublicLive = false,
}) => {
  const isMobile = viewport === 'mobile';
  const isTablet = viewport === 'tablet';
  const cardRadius = getRadiusClass(theme.borderRadius);
  const btnRadius = getButtonRadiusClass(theme.borderRadius);
  const rawSections = sectionsOverride ?? siteData.sections ?? [];
  const visibleSections = rawSections.filter((s) => s.visible !== false);

  const navBusinessName = siteData.navConfig?.businessName || siteData.siteTitle;
  const navLogoUrl = siteData.navConfig?.logoUrl ? resolveSafeHref(siteData.navConfig.logoUrl) : '';
  const navLinks =
    pages && pages.length > 1
      ? pages
          .filter((p) => p.showInNav)
          .map((p) => ({ label: p.title, href: p.isHome ? '/' : `/${p.slug.replace(/^\/+/, '')}`, isPage: true }))
      : (siteData.navigation || []).map((n) => ({ label: n.label, href: n.href, isPage: false }));

  const wrapSection = (section: WebsiteSection, content: React.ReactNode) => {
    const isSelected = Boolean(selectedSectionId && selectedSectionId === section.id);
    if (!onSelectSection) {
      return <React.Fragment key={section.id}>{content}</React.Fragment>;
    }
    return (
      <div
        key={section.id}
        onClick={(e) => {
          e.stopPropagation();
          onSelectSection(section.id);
        }}
        className={`relative group cursor-pointer transition-all ${
          isSelected
            ? 'ring-2 ring-[#6657F5] ring-inset'
            : 'hover:ring-1 hover:ring-[#6657F5]/40 hover:ring-inset'
        }`}
      >
        <div
          className={`absolute top-2 right-2 z-20 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider pointer-events-none transition ${
            isSelected
              ? 'bg-[#6657F5] text-white opacity-100'
              : 'bg-[#080D1B]/80 text-white opacity-0 group-hover:opacity-100'
          }`}
        >
          {section.type}
        </div>
        {content}
      </div>
    );
  };

  const renderSection = (section: WebsiteSection) => {
    const anchorId = section.id || section.type;
    const alignClass = section.align === 'center' ? 'text-center items-center' : 'text-left items-start';
    const paddingClass = getPaddingClass(section.padding);
    const aspectClass = getAspectClass(section.imageAspect);

    switch (section.type) {
      case 'hero':
        return wrapSection(
          section,
          <section
            id={anchorId}
            className={section.padding ? paddingClass : 'px-6 sm:px-10 py-14 sm:py-20'}
            style={{
              backgroundColor: section.backgroundColor || theme.secondaryColor,
              color: section.textColor || '#FFFFFF',
            }}
          >
            <div
              className={`max-w-5xl mx-auto grid gap-8 items-center ${
                section.imageUrl && !isMobile ? 'grid-cols-1 md:grid-cols-12' : 'grid-cols-1'
              }`}
            >
              <div
                className={`space-y-5 flex flex-col ${alignClass} ${
                  section.imageUrl && !isMobile ? 'md:col-span-7' : ''
                }`}
              >
                {section.badge && (
                  <span
                    className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold"
                    style={{ backgroundColor: `${theme.primaryColor}30`, color: '#E2E8F0' }}
                  >
                    {section.badge}
                  </span>
                )}
                <h1
                  className={`font-extrabold tracking-tight leading-tight ${
                    isMobile ? 'text-3xl' : 'text-3xl sm:text-5xl'
                  }`}
                  style={{ fontFamily: theme.headingFont }}
                >
                  {section.title || siteData.siteTitle}
                </h1>
                {(section.subtitle || section.body || siteData.tagline) && (
                  <p className="text-base sm:text-lg opacity-85 max-w-2xl leading-relaxed">
                    {section.subtitle || section.body || siteData.tagline}
                  </p>
                )}
                {(section.ctaLabel || section.secondaryCtaLabel || (receptionistEnabled && organizationSlug)) && (
                  <div className={`flex ${isMobile ? 'flex-col w-full' : 'flex-wrap'} gap-3 pt-2`}>
                    {section.ctaLabel && (
                      <a
                        href={resolveSafeHref(section.ctaHref)}
                        className={`inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white transition hover:opacity-90 ${btnRadius}`}
                        style={{ backgroundColor: theme.primaryColor }}
                      >
                        <span>{section.ctaLabel}</span>
                        <ArrowRight className="w-4 h-4" />
                      </a>
                    )}
                    {section.secondaryCtaLabel && (
                      <a
                        href={resolveSafeHref(section.secondaryCtaHref)}
                        className={`inline-flex items-center justify-center px-6 py-3 text-sm font-semibold border border-white/25 hover:bg-white/10 transition ${btnRadius}`}
                      >
                        {section.secondaryCtaLabel}
                      </a>
                    )}
                    {receptionistEnabled && organizationSlug && (
                      <a
                        href={`/book/${encodeURIComponent(organizationSlug)}`}
                        className={`inline-flex items-center justify-center px-5 py-3 text-sm font-semibold border border-white/25 hover:bg-white/10 transition ${btnRadius}`}
                      >
                        Book Online
                      </a>
                    )}
                  </div>
                )}
              </div>

              {section.imageUrl && (
                <div className={!isMobile ? 'md:col-span-5' : ''}>
                  <img
                    src={resolveSafeHref(section.imageUrl)}
                    alt={section.imageAlt || section.title || siteData.siteTitle}
                    loading="lazy"
                    className={`w-full object-cover shadow-lg ${aspectClass} ${cardRadius}`}
                  />
                </div>
              )}
            </div>
          </section>
        );

      case 'about':
        return wrapSection(
          section,
          <section
            id={anchorId}
            className={paddingClass}
            style={{ backgroundColor: section.backgroundColor || theme.backgroundColor }}
          >
            <div
              className={`max-w-5xl mx-auto grid gap-8 items-center ${
                section.imageUrl && !isMobile ? 'grid-cols-1 md:grid-cols-12' : 'grid-cols-1'
              }`}
            >
              {section.imageUrl && section.imagePosition === 'left' && !isMobile && (
                <div className="md:col-span-5">
                  <img
                    src={resolveSafeHref(section.imageUrl)}
                    alt={section.imageAlt || section.title || 'About image'}
                    loading="lazy"
                    className={`w-full object-cover ${aspectClass} ${cardRadius}`}
                  />
                </div>
              )}
              <div className={`space-y-4 flex flex-col ${alignClass} ${section.imageUrl && !isMobile ? 'md:col-span-7' : ''}`}>
                {section.badge && (
                  <span className="text-xs font-bold uppercase tracking-wider" style={{ color: theme.primaryColor }}>
                    {section.badge}
                  </span>
                )}
                <h2
                  className="text-2xl sm:text-3xl font-bold"
                  style={{ fontFamily: theme.headingFont, color: section.textColor || theme.textColor }}
                >
                  {section.title || 'About Us'}
                </h2>
                {section.subtitle && (
                  <p className="text-base font-medium" style={{ color: section.textColor || theme.textColor }}>
                    {section.subtitle}
                  </p>
                )}
                {section.body && (
                  <p className="text-sm sm:text-base leading-relaxed max-w-3xl" style={{ color: theme.mutedTextColor }}>
                    {section.body}
                  </p>
                )}
              </div>
              {section.imageUrl && section.imagePosition !== 'left' && (
                <div className={!isMobile ? 'md:col-span-5' : ''}>
                  <img
                    src={resolveSafeHref(section.imageUrl)}
                    alt={section.imageAlt || section.title || 'About image'}
                    loading="lazy"
                    className={`w-full object-cover ${aspectClass} ${cardRadius}`}
                  />
                </div>
              )}
            </div>
          </section>
        );

      case 'services':
      case 'features':
        return wrapSection(
          section,
          <section
            id={anchorId}
            className={paddingClass}
            style={{
              backgroundColor:
                section.backgroundColor || (section.type === 'services' ? theme.surfaceColor : theme.backgroundColor),
            }}
          >
            <div className="max-w-5xl mx-auto space-y-8">
              <div className={`space-y-2 max-w-2xl flex flex-col ${alignClass} ${section.align === 'center' ? 'mx-auto' : ''}`}>
                {section.badge && (
                  <span className="text-xs font-bold uppercase tracking-wider" style={{ color: theme.primaryColor }}>
                    {section.badge}
                  </span>
                )}
                <h2
                  className="text-2xl sm:text-3xl font-bold"
                  style={{ fontFamily: theme.headingFont, color: section.textColor || theme.textColor }}
                >
                  {section.title || (section.type === 'services' ? 'Our Services' : 'Why Choose Us')}
                </h2>
                {section.subtitle && (
                  <p className="text-sm sm:text-base" style={{ color: theme.mutedTextColor }}>
                    {section.subtitle}
                  </p>
                )}
              </div>

              {section.items && section.items.length > 0 && (
                <div
                  className={`grid gap-5 ${
                    isMobile || section.layout === 'stacked'
                      ? 'grid-cols-1'
                      : isTablet
                      ? 'grid-cols-2'
                      : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'
                  }`}
                >
                  {section.items.map((item, i) => (
                    <div
                      key={`${item.title}-${i}`}
                      className={`p-5 border border-slate-200/80 shadow-sm space-y-2.5 ${cardRadius}`}
                      style={{ backgroundColor: theme.backgroundColor }}
                    >
                      {item.imageUrl && (
                        <img
                          src={resolveSafeHref(item.imageUrl)}
                          alt={item.imageAlt || item.title}
                          loading="lazy"
                          className={`w-full object-cover mb-2 ${aspectClass} rounded-xl`}
                        />
                      )}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: theme.primaryColor }} />
                          <h3 className="font-bold text-base" style={{ color: theme.textColor }}>
                            {item.title}
                          </h3>
                        </div>
                        {item.price && (
                          <span
                            className="text-xs font-bold px-2.5 py-0.5 rounded-full shrink-0"
                            style={{ backgroundColor: `${theme.primaryColor}18`, color: theme.primaryColor }}
                          >
                            {item.price}
                          </span>
                        )}
                      </div>
                      {item.description && (
                        <p className="text-sm leading-relaxed" style={{ color: theme.mutedTextColor }}>
                          {item.description}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        );

      case 'gallery':
        return wrapSection(
          section,
          <section
            id={anchorId}
            className={paddingClass}
            style={{ backgroundColor: section.backgroundColor || theme.backgroundColor }}
          >
            <div className="max-w-5xl mx-auto space-y-6">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h2
                    className="text-2xl font-bold"
                    style={{ fontFamily: theme.headingFont, color: section.textColor || theme.textColor }}
                  >
                    {section.title || 'Photo Gallery'}
                  </h2>
                  {section.subtitle && (
                    <p className="text-sm mt-1" style={{ color: theme.mutedTextColor }}>
                      {section.subtitle}
                    </p>
                  )}
                </div>
                {section.isPlaceholder && !(section.items && section.items.some((i) => i.imageUrl)) && (
                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                    Editable Placeholder
                  </span>
                )}
              </div>

              {section.items && section.items.some((i) => i.imageUrl) ? (
                <div className={`grid gap-4 ${isMobile ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-3'}`}>
                  {section.items.map((item, idx) =>
                    item.imageUrl ? (
                      <div key={idx} className={`overflow-hidden border border-slate-200 ${cardRadius}`}>
                        <img
                          src={resolveSafeHref(item.imageUrl)}
                          alt={item.imageAlt || item.title}
                          loading="lazy"
                          className={`w-full object-cover ${aspectClass}`}
                        />
                        {item.title && (
                          <div className="p-2.5 text-xs font-medium" style={{ color: theme.textColor }}>
                            {item.title}
                          </div>
                        )}
                      </div>
                    ) : null
                  )}
                </div>
              ) : (
                <div className={`grid gap-4 ${isMobile ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-3'}`}>
                  {(section.placeholders && section.placeholders.length > 0
                    ? section.placeholders
                    : ['Add photo of your workspace', 'Add photo of your team or service', 'Add completed work highlight']
                  ).map((label, idx) => (
                    <div
                      key={idx}
                      className={`${aspectClass} border-2 border-dashed border-slate-300 flex flex-col items-center justify-center p-4 text-center gap-2 ${cardRadius}`}
                      style={{ backgroundColor: theme.surfaceColor }}
                    >
                      <ImageIcon className="w-6 h-6 text-slate-400" />
                      <span className="text-xs font-medium" style={{ color: theme.mutedTextColor }}>
                        {label}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        );

      case 'testimonials_placeholder':
        return wrapSection(
          section,
          <section
            id={anchorId}
            className={paddingClass}
            style={{ backgroundColor: section.backgroundColor || theme.surfaceColor }}
          >
            <div className="max-w-5xl mx-auto space-y-6">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h2
                    className="text-2xl font-bold"
                    style={{ fontFamily: theme.headingFont, color: section.textColor || theme.textColor }}
                  >
                    {section.title || 'Customer Testimonials'}
                  </h2>
                  <p className="text-sm mt-1" style={{ color: theme.mutedTextColor }}>
                    {section.subtitle || 'Add verified customer quotes before publishing. No reviews are fabricated.'}
                  </p>
                </div>
                <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                  Editable Placeholder
                </span>
              </div>

              <div className={`grid gap-4 ${isMobile ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'}`}>
                {(section.placeholders && section.placeholders.length > 0
                  ? section.placeholders
                  : [
                      'Placeholder: Insert a verified customer quote and first name here.',
                      'Placeholder: Insert a second verified client story or project outcome.',
                    ]
                ).map((text, idx) => (
                  <div
                    key={idx}
                    className={`p-5 border border-dashed border-slate-300 flex items-start gap-3 ${cardRadius}`}
                    style={{ backgroundColor: theme.backgroundColor }}
                  >
                    <MessageSquareQuote className="w-5 h-5 shrink-0 mt-0.5" style={{ color: theme.primaryColor }} />
                    <p className="text-sm italic" style={{ color: theme.mutedTextColor }}>
                      {text}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        );

      case 'faq':
        return wrapSection(
          section,
          <section
            id={anchorId}
            className={paddingClass}
            style={{ backgroundColor: section.backgroundColor || theme.backgroundColor }}
          >
            <div className="max-w-4xl mx-auto space-y-6">
              <h2
                className="text-2xl sm:text-3xl font-bold"
                style={{ fontFamily: theme.headingFont, color: section.textColor || theme.textColor }}
              >
                {section.title || 'Frequently Asked Questions'}
              </h2>
              <div className="space-y-3">
                {(section.items || []).map((item, i) => (
                  <div
                    key={i}
                    className={`p-5 border border-slate-200 space-y-1.5 ${cardRadius}`}
                    style={{ backgroundColor: theme.surfaceColor }}
                  >
                    <div className="flex items-center gap-2 font-semibold text-sm sm:text-base" style={{ color: theme.textColor }}>
                      <HelpCircle className="w-4 h-4 shrink-0" style={{ color: theme.primaryColor }} />
                      <span>{item.title}</span>
                    </div>
                    {item.description && (
                      <p className="text-sm pl-6" style={{ color: theme.mutedTextColor }}>
                        {item.description}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </section>
        );

      case 'hours':
      case 'contact':
        return wrapSection(
          section,
          <section
            id={anchorId}
            className={paddingClass}
            style={{ backgroundColor: section.backgroundColor || theme.surfaceColor }}
          >
            <div className="max-w-5xl mx-auto space-y-6">
              <h2
                className="text-2xl sm:text-3xl font-bold"
                style={{ fontFamily: theme.headingFont, color: section.textColor || theme.textColor }}
              >
                {section.title || (section.type === 'hours' ? 'Business Hours' : 'Contact Us')}
              </h2>
              {section.body && (
                <p className="text-sm sm:text-base" style={{ color: theme.mutedTextColor }}>
                  {section.body}
                </p>
              )}

              {section.hours && section.hours.length > 0 && (
                <div className={`p-5 border border-slate-200 space-y-2 ${cardRadius}`} style={{ backgroundColor: theme.backgroundColor }}>
                  {section.hours.map((h, i) => (
                    <div key={i} className="flex items-center justify-between text-sm py-1.5 border-b border-slate-100 last:border-0">
                      <span className="font-semibold flex items-center gap-2" style={{ color: theme.textColor }}>
                        <Clock className="w-4 h-4" style={{ color: theme.primaryColor }} />
                        {h.day}
                      </span>
                      <span style={{ color: theme.mutedTextColor }}>{h.hours}</span>
                    </div>
                  ))}
                </div>
              )}

              {section.contact && (
                <div className={`grid gap-4 ${isMobile ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-3'}`}>
                  {section.contact.phone && (
                    <div className={`p-4 border border-slate-200 flex items-center gap-3 ${cardRadius}`} style={{ backgroundColor: theme.backgroundColor }}>
                      <Phone className="w-4 h-4 shrink-0" style={{ color: theme.primaryColor }} />
                      <div className="text-sm">
                        <div className="text-xs font-semibold" style={{ color: theme.mutedTextColor }}>Phone</div>
                        <div className="font-medium" style={{ color: theme.textColor }}>{section.contact.phone}</div>
                      </div>
                    </div>
                  )}
                  {section.contact.email && (
                    <div className={`p-4 border border-slate-200 flex items-center gap-3 ${cardRadius}`} style={{ backgroundColor: theme.backgroundColor }}>
                      <Mail className="w-4 h-4 shrink-0" style={{ color: theme.primaryColor }} />
                      <div className="text-sm min-w-0">
                        <div className="text-xs font-semibold" style={{ color: theme.mutedTextColor }}>Email</div>
                        <div className="font-medium truncate" style={{ color: theme.textColor }}>{section.contact.email}</div>
                      </div>
                    </div>
                  )}
                  {(section.contact.address || section.contact.serviceArea) && (
                    <div className={`p-4 border border-slate-200 flex items-center gap-3 ${cardRadius}`} style={{ backgroundColor: theme.backgroundColor }}>
                      <MapPin className="w-4 h-4 shrink-0" style={{ color: theme.primaryColor }} />
                      <div className="text-sm">
                        <div className="text-xs font-semibold" style={{ color: theme.mutedTextColor }}>Location</div>
                        <div className="font-medium" style={{ color: theme.textColor }}>
                          {section.contact.address || section.contact.serviceArea}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        );

      case 'cta':
        return wrapSection(
          section,
          <section
            id={anchorId}
            className="px-6 sm:px-10 py-14"
            style={{ backgroundColor: section.backgroundColor || theme.primaryColor, color: section.textColor || '#FFFFFF' }}
          >
            <div className="max-w-4xl mx-auto text-center space-y-4">
              <h2 className="text-2xl sm:text-3xl font-extrabold" style={{ fontFamily: theme.headingFont }}>
                {section.title || 'Ready to get started?'}
              </h2>
              {(section.subtitle || section.body) && (
                <p className="text-sm sm:text-base opacity-90 max-w-xl mx-auto">
                  {section.subtitle || section.body}
                </p>
              )}
              {section.ctaLabel && (
                <div className="pt-2">
                  <a
                    href={resolveSafeHref(section.ctaHref)}
                    className={`inline-flex items-center gap-2 px-6 py-3 text-sm font-bold bg-white hover:bg-slate-100 transition ${btnRadius}`}
                    style={{ color: theme.secondaryColor }}
                  >
                    <span>{section.ctaLabel}</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>
                </div>
              )}
            </div>
          </section>
        );

      case 'footer':
        return wrapSection(
          section,
          <footer
            id={anchorId}
            className="px-6 sm:px-10 py-10 border-t border-white/10"
            style={{ backgroundColor: section.backgroundColor || theme.secondaryColor, color: section.textColor || '#CBD5E1' }}
          >
            <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div>
                <div className="font-bold text-white text-base" style={{ fontFamily: theme.headingFont }}>
                  {navBusinessName}
                </div>
                {(siteData.footerConfig?.copyrightText || section.body) && (
                  <p className="text-xs text-slate-400 mt-1">
                    {siteData.footerConfig?.copyrightText || section.body}
                  </p>
                )}
                {showBranding && (
                  <p className="text-[11px] text-slate-500 mt-1">Built with ONCEClic</p>
                )}
              </div>
              <div className="flex flex-wrap gap-4 text-xs">
                {(section.links || []).map((lnk, i) => (
                  <a key={i} href={resolveSafeHref(lnk.href)} className="hover:text-white transition">
                    {lnk.label}
                  </a>
                ))}
                {(siteData.footerConfig?.socialLinks || []).map((lnk, i) => (
                  <a key={`soc-${i}`} href={resolveSafeHref(lnk.href)} target="_blank" rel="noreferrer" className="hover:text-white transition">
                    {lnk.label}
                  </a>
                ))}
              </div>
            </div>
          </footer>
        );

      default:
        return null;
    }
  };

  return (
    <div
      className={`mx-auto border border-slate-200 shadow-oc-card overflow-hidden transition-all relative ${
        isMobile
          ? 'w-[390px] max-w-full rounded-[28px] border-4 border-[#080D1B]'
          : isTablet
          ? 'w-[768px] max-w-full rounded-2xl border-2 border-[#111A2D]'
          : 'w-full rounded-2xl'
      }`}
      style={{
        backgroundColor: theme.backgroundColor,
        color: theme.textColor,
        fontFamily: theme.bodyFont,
      }}
    >
      {/* Generated Site Header / Navigation */}
      <header
        className="px-6 py-4 border-b border-slate-200/80 flex items-center justify-between gap-4"
        style={{ backgroundColor: theme.backgroundColor }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {navLogoUrl && (
            <img src={navLogoUrl} alt={navBusinessName} className="w-8 h-8 rounded-lg object-cover shrink-0" />
          )}
          <span className="font-bold text-base truncate" style={{ fontFamily: theme.headingFont, color: theme.textColor }}>
            {navBusinessName}
          </span>
        </div>

        <div className="flex items-center gap-4">
          {!isMobile && navLinks.length > 0 && (
            <nav className="flex items-center gap-5 text-xs font-medium" style={{ color: theme.mutedTextColor }}>
              {navLinks.map((nav, i) =>
                nav.isPage && onNavigatePage ? (
                  <button
                    key={i}
                    type="button"
                    onClick={() => onNavigatePage(nav.href)}
                    className={`hover:opacity-80 transition ${
                      activePageSlug === nav.href ? 'font-bold underline' : ''
                    }`}
                    style={activePageSlug === nav.href ? { color: theme.primaryColor } : undefined}
                  >
                    {nav.label}
                  </button>
                ) : (
                  <a key={i} href={resolveSafeHref(nav.href)} className="hover:opacity-80 transition">
                    {nav.label}
                  </a>
                )
              )}
            </nav>
          )}
          {siteData.navConfig?.ctaLabel && !isMobile && (
            <a
              href={resolveSafeHref(siteData.navConfig.ctaHref)}
              className={`px-3.5 py-1.5 text-xs font-semibold text-white ${btnRadius}`}
              style={{ backgroundColor: theme.primaryColor }}
            >
              {siteData.navConfig.ctaLabel}
            </a>
          )}
        </div>
      </header>

      {/* Ordered Sections */}
      <div>{visibleSections.map((sec) => renderSection(sec))}</div>

      {/* Preview indicator when AI Receptionist is enabled (on live published pages, PublicWebsite injects real widget.js) */}
      {receptionistEnabled && !isPublicLive && (
        <div className="sticky bottom-4 right-4 float-right mr-4 mb-4 z-30">
          <div
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-bold text-white shadow-lg"
            style={{ backgroundColor: theme.primaryColor }}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>AI Receptionist Active</span>
          </div>
        </div>
      )}
    </div>
  );
};
