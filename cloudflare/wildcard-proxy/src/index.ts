export interface Env {
  ORIGIN_HOST?: string;
  ROOT_DOMAIN?: string;
}

const DEFAULT_ORIGIN_HOST = 'onceclic.netlify.app';
const DEFAULT_ROOT_DOMAIN = 'onceclic.com';

const RESERVED_SUBDOMAINS = new Set([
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
  'smtp',
  'imap',
  'pop',
  'ftp',
  'ns1',
  'ns2',
  'static',
]);

const SUBDOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function normalizeHostname(raw: string): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/\.+$/, '');
}

export function isBypassedHost(hostname: string, rootDomain = DEFAULT_ROOT_DOMAIN): boolean {
  const host = normalizeHostname(hostname);
  const root = normalizeHostname(rootDomain);
  return host === root || host === `www.${root}` || host === `api.${root}`;
}

export function extractCustomerSubdomain(
  hostname: string,
  rootDomain = DEFAULT_ROOT_DOMAIN
): string | null {
  const host = normalizeHostname(hostname);
  const root = normalizeHostname(rootDomain);
  if (!host || isBypassedHost(host, root)) {
    return null;
  }

  const suffix = `.${root}`;
  if (!host.endsWith(suffix)) {
    return null;
  }

  const label = host.slice(0, host.length - suffix.length);
  if (!label || label.includes('.') || !SUBDOMAIN_LABEL_RE.test(label)) {
    return null;
  }

  if (RESERVED_SUBDOMAINS.has(label)) {
    return null;
  }

  return label;
}

function buildUpstreamHeaders(
  incoming: Headers,
  customerHost: string,
  originHost: string
): Headers {
  const headers = new Headers();

  for (const [key, value] of incoming.entries()) {
    const lower = key.toLowerCase();
    // Strip client-controlled host and forwarding headers to prevent spoofing
    if (
      lower === 'host' ||
      lower === 'x-forwarded-host' ||
      lower === 'x-forwarded-proto' ||
      lower === 'x-forwarded-for' ||
      lower === 'forwarded' ||
      lower === 'x-real-ip' ||
      lower === 'x-onceclic-original-host' ||
      lower === 'cf-connecting-ip'
    ) {
      continue;
    }
    headers.append(key, value);
  }

  headers.set('Host', originHost);
  headers.set('X-Forwarded-Host', customerHost);
  headers.set('X-Onceclic-Original-Host', customerHost);
  headers.set('X-Forwarded-Proto', 'https');

  const clientIp = incoming.get('cf-connecting-ip');
  if (clientIp) {
    headers.set('X-Forwarded-For', clientIp);
  }

  return headers;
}

function isStaticAssetPath(pathname: string): boolean {
  return pathname.startsWith('/assets/') || /\.(?:js|css|woff2?|png|jpe?g|webp|svg|ico)$/i.test(pathname);
}

function sanitizeResponseHeaders(
  upstreamHeaders: Headers,
  customerHost: string,
  originHost: string,
  requestUrl: URL
): Headers {
  const headers = new Headers(upstreamHeaders);

  // Rewrite Location header if upstream redirects to the Netlify origin hostname
  const location = headers.get('location');
  if (location) {
    try {
      const resolved = new URL(location, `https://${originHost}`);
      if (normalizeHostname(resolved.hostname) === originHost) {
        resolved.protocol = 'https:';
        resolved.hostname = customerHost;
        resolved.port = '';
        headers.set('location', resolved.toString());
      }
    } catch {
      // Leave relative or unparseable Location headers untouched
    }
  }

  // Rewrite any Set-Cookie Domain referencing the Netlify origin host
  const setCookies = typeof (headers as any).getSetCookie === 'function'
    ? ((headers as any).getSetCookie() as string[])
    : headers.get('set-cookie')
      ? [headers.get('set-cookie') as string]
      : [];

  if (setCookies.length > 0) {
    headers.delete('set-cookie');
    for (const cookie of setCookies) {
      const rewritten = cookie.replace(
        new RegExp(`(;\\s*Domain=)${originHost.replace(/\./g, '\\.')}`, 'i'),
        `$1${customerHost}`
      );
      headers.append('set-cookie', rewritten);
    }
  }

  const isApi = requestUrl.pathname.startsWith('/api/');
  const contentType = (headers.get('content-type') || '').toLowerCase();
  const isHtml = contentType.includes('text/html') || requestUrl.pathname === '/' || !isStaticAssetPath(requestUrl.pathname);

  if (isApi || isHtml) {
    headers.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    const existingVary = headers.get('vary');
    if (!existingVary) {
      headers.set('Vary', 'Host');
    } else if (!existingVary.toLowerCase().includes('host')) {
      headers.set('Vary', `${existingVary}, Host`);
    }
  }

  headers.set('X-Content-Type-Options', 'nosniff');
  return headers;
}

function safeErrorResponse(status: number, message: string, isApi: boolean): Response {
  if (isApi) {
    return new Response(JSON.stringify({ success: false, error: message }), {
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Site Unavailable</title></head><body style="font-family:system-ui,sans-serif;padding:48px;text-align:center;color:#0f172a;background:#f8fafc;"><h1>Temporarily Unavailable</h1><p>${message}</p></body></html>`,
    {
      status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    }
  );
}

export async function handleProxyRequest(
  request: Request,
  env: Env = {},
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const rootDomain = normalizeHostname(env.ROOT_DOMAIN || DEFAULT_ROOT_DOMAIN);
  const originHost = normalizeHostname(env.ORIGIN_HOST || DEFAULT_ORIGIN_HOST);

  const requestUrl = new URL(request.url);
  const customerHost = normalizeHostname(requestUrl.hostname);

  // Never intercept apex, www, or api hosts
  if (isBypassedHost(customerHost, rootDomain)) {
    return fetchImpl(request);
  }

  const subdomain = extractCustomerSubdomain(customerHost, rootDomain);
  if (!subdomain) {
    return safeErrorResponse(404, 'Website not found.', requestUrl.pathname.startsWith('/api/'));
  }

  const upstreamUrl = new URL(request.url);
  upstreamUrl.protocol = 'https:';
  upstreamUrl.hostname = originHost;
  upstreamUrl.port = '';

  const upstreamHeaders = buildUpstreamHeaders(request.headers, customerHost, originHost);

  const isWebSocket = request.headers.get('upgrade')?.toLowerCase() === 'websocket';
  if (isWebSocket) {
    try {
      return await fetchImpl(upstreamUrl.toString(), {
        method: request.method,
        headers: upstreamHeaders,
      });
    } catch {
      return safeErrorResponse(502, 'Unable to establish upstream connection.', false);
    }
  }

  const init: RequestInit & { cf?: Record<string, unknown> } = {
    method: request.method,
    headers: upstreamHeaders,
    redirect: 'manual',
    cf: {
      cacheEverything: false,
    },
  };

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = request.body;
  }

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetchImpl(upstreamUrl.toString(), init);
  } catch {
    return safeErrorResponse(
      502,
      'The requested website is temporarily unavailable. Please try again shortly.',
      requestUrl.pathname.startsWith('/api/')
    );
  }

  // Prevent self-redirect loops back to the exact same customer URL
  if (upstreamResponse.status >= 300 && upstreamResponse.status < 400) {
    const loc = upstreamResponse.headers.get('location');
    if (loc) {
      try {
        const target = new URL(loc, requestUrl);
        if (
          normalizeHostname(target.hostname) === customerHost &&
          target.pathname === requestUrl.pathname &&
          target.search === requestUrl.search
        ) {
          return safeErrorResponse(
            508,
            'Redirect loop detected while loading this website.',
            requestUrl.pathname.startsWith('/api/')
          );
        }
      } catch {
        // Ignore unparseable Location
      }
    }
  }

  const responseHeaders = sanitizeResponseHeaders(
    upstreamResponse.headers,
    customerHost,
    originHost,
    requestUrl
  );

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleProxyRequest(request, env, fetch);
  },
};
