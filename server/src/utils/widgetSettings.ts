import { WidgetLauncherShape, WidgetPosition, WidgetSettings } from '@onceclic/shared';

export const DEFAULT_WIDGET_SETTINGS: WidgetSettings = {
  primaryColor: '#10b981',
  secondaryColor: '#059669',
  backgroundColor: '#0f172a',
  textColor: '#f8fafc',
  buttonColor: '#10b981',
  accentColor: '#34d399',
  logoUrl: '',
  welcomeMessage: '',
  widgetTitle: '',
  position: 'bottom-right',
  launcherShape: 'circle',
  buttonLabel: 'Chat with us',
  showPoweredBy: true,
  websiteChatEnabled: true,
};

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const RASTER_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;
const MAX_LOGO_LENGTH = 350_000;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value.trim());
}

export function normalizeHexColor(value: unknown, fallback: string, fieldName: string, strict: boolean): string {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  if (typeof value !== 'string') {
    if (strict) throw new Error(`Invalid ${fieldName}: expected hex color such as #10b981.`);
    return fallback;
  }
  const trimmed = value.trim();
  if (!HEX_COLOR_RE.test(trimmed)) {
    if (strict) throw new Error(`Invalid ${fieldName} "${trimmed}": expected 3- or 6-digit hex color (e.g. #10b981).`);
    return fallback;
  }
  if (trimmed.length === 4) {
    // Expand #rgb -> #rrggbb for <input type="color"> compatibility
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return trimmed.toLowerCase();
}

export function sanitizeWidgetText(value: unknown, maxLen: number, fallback = ''): string {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string') return fallback;
  return value
    .replace(/[<>]/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function validateAndNormalizeLogoUrl(value: unknown, strict: boolean): string {
  if (value === undefined || value === null || value === '') {
    return '';
  }
  if (typeof value !== 'string') {
    if (strict) throw new Error('Invalid logoUrl: must be a URL or uploaded image data URI.');
    return '';
  }
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length > MAX_LOGO_LENGTH) {
    if (strict) throw new Error('Logo image is too large. Please upload an image under 250 KB or use a hosted HTTPS URL.');
    return '';
  }

  if (/^data:/i.test(trimmed)) {
    if (!RASTER_DATA_URL_RE.test(trimmed)) {
      if (strict) {
        throw new Error('Invalid logo data URL. Only PNG, JPG, GIF, or WebP images are permitted.');
      }
      return '';
    }
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      if (strict) throw new Error('Logo URL must use http:// or https://.');
      return '';
    }
    return parsed.toString();
  } catch {
    if (strict) {
      throw new Error('Invalid logoUrl: provide a valid http(s) URL or upload a PNG/JPG/WebP image.');
    }
    return '';
  }
}

export function parseRawWidgetSettings(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? (raw as Record<string, any>) : {};
}

export function validateAndNormalizeWidgetSettings(
  input: unknown,
  options: {
    existingRaw?: unknown;
    orgName?: string;
    defaultGreeting?: string;
    websiteChatEnabled?: boolean;
    strict?: boolean;
  } = {}
): WidgetSettings {
  const strict = Boolean(options.strict);
  if (strict && (!input || typeof input !== 'object' || Array.isArray(input))) {
    throw new Error('widgetSettings payload must be a JSON object.');
  }

  const base = parseRawWidgetSettings(options.existingRaw);
  const incoming = strict
    ? (input as Record<string, any>)
    : parseRawWidgetSettings(input);
  const merged = { ...base, ...incoming };

  const rawPosition = merged.position;
  let position: WidgetPosition = DEFAULT_WIDGET_SETTINGS.position;
  if (rawPosition !== undefined && rawPosition !== null && rawPosition !== '') {
    if (rawPosition === 'bottom-right' || rawPosition === 'bottom-left') {
      position = rawPosition;
    } else if (strict) {
      throw new Error('Invalid widget position: must be "bottom-right" or "bottom-left".');
    }
  }

  const rawShape = merged.launcherShape;
  let launcherShape: WidgetLauncherShape = DEFAULT_WIDGET_SETTINGS.launcherShape!;
  if (rawShape !== undefined && rawShape !== null && rawShape !== '') {
    if (rawShape === 'circle' || rawShape === 'rounded' || rawShape === 'pill') {
      launcherShape = rawShape;
    } else if (strict) {
      throw new Error('Invalid launcherShape: must be "circle", "rounded", or "pill".');
    }
  }

  const welcomeMessage =
    merged.welcomeMessage !== undefined
      ? sanitizeWidgetText(merged.welcomeMessage, 500, '')
      : sanitizeWidgetText(options.defaultGreeting || '', 500, '');

  const widgetTitle =
    merged.widgetTitle !== undefined
      ? sanitizeWidgetText(merged.widgetTitle, 100, '')
      : sanitizeWidgetText(options.orgName || '', 100, '');

  const buttonLabel = sanitizeWidgetText(
    merged.buttonLabel ?? DEFAULT_WIDGET_SETTINGS.buttonLabel,
    36,
    DEFAULT_WIDGET_SETTINGS.buttonLabel
  );

  const chatEnabled =
    typeof merged.websiteChatEnabled === 'boolean'
      ? merged.websiteChatEnabled
      : typeof options.websiteChatEnabled === 'boolean'
        ? options.websiteChatEnabled
        : true;

  return {
    primaryColor: normalizeHexColor(merged.primaryColor, DEFAULT_WIDGET_SETTINGS.primaryColor, 'primaryColor', strict),
    secondaryColor: normalizeHexColor(merged.secondaryColor, DEFAULT_WIDGET_SETTINGS.secondaryColor, 'secondaryColor', strict),
    backgroundColor: normalizeHexColor(merged.backgroundColor, DEFAULT_WIDGET_SETTINGS.backgroundColor, 'backgroundColor', strict),
    textColor: normalizeHexColor(merged.textColor, DEFAULT_WIDGET_SETTINGS.textColor, 'textColor', strict),
    buttonColor: normalizeHexColor(merged.buttonColor, DEFAULT_WIDGET_SETTINGS.buttonColor, 'buttonColor', strict),
    accentColor: normalizeHexColor(merged.accentColor, DEFAULT_WIDGET_SETTINGS.accentColor, 'accentColor', strict),
    logoUrl: validateAndNormalizeLogoUrl(merged.logoUrl, strict),
    welcomeMessage,
    widgetTitle,
    position,
    launcherShape,
    buttonLabel,
    showPoweredBy: merged.showPoweredBy !== undefined ? Boolean(merged.showPoweredBy) : true,
    websiteChatEnabled: chatEnabled,
  };
}
