# ONCEClic Cloudflare Free Wildcard Proxy (`*.onceclic.com`)

## Architecture Overview

1. **Main Platform (`onceclic.com`, `www.onceclic.com`)**: DNS-only (`Grey cloud`) pointing to Netlify, bypassing the Worker completely.
2. **Backend API (`api.onceclic.com`)**: DNS-only (`Grey cloud`) pointing to Railway, bypassing the Worker completely.
3. **Customer Subdomains (`*.onceclic.com`)**: Proxied (`Orange cloud`) in Cloudflare DNS with Worker route `*.onceclic.com/*` bound to `onceclic-wildcard-proxy`.
4. **Origin**: The Worker rewrites the upstream URL to `https://onceclic.netlify.app`, strips client-supplied `Host` / `X-Forwarded-Host` / `Forwarded` headers to prevent spoofing, and sets `X-Forwarded-Host: <customer>.onceclic.com`.
5. **Frontend & API Resolution**: Netlify serves the React SPA; `App.tsx` detects `<slug>.onceclic.com` via `isCustomOrSubdomainHost()` and `PublicWebsite.tsx` fetches `GET https://api.onceclic.com/api/public/sites/by-host?host=<slug>.onceclic.com`.

## Required Cloudflare DNS Records

| Type | Name | Target / Value | Proxy Status | Notes |
|---|---|---|---|---|
| `ALIAS` / `CNAME` / `A` | `@` (`onceclic.com`) | `<EXISTING_NETLIFY_APEX_TARGET>` | DNS only (Grey) | Preserves existing Netlify apex |
| `CNAME` | `www` | `onceclic.netlify.app` | DNS only (Grey) | Preserves existing `www` |
| `CNAME` | `api` | `<EXISTING_RAILWAY_CNAME_TARGET>` | DNS only (Grey) | Preserves Railway API & TLS |
| `CNAME` | `*` | `onceclic.netlify.app` | Proxied (Orange) | Routed through `onceclic-wildcard-proxy` |
| `MX` | `@` | `<EXISTING_MX_RECORDS>` | DNS only | Copy verbatim from Namecheap before cutover |
| `TXT` | `@` / `_dmarc` / `<DKIM_SELECTOR>._domainkey` | `<EXISTING_SPF_DKIM_DMARC_VALUES>` | DNS only | Copy verbatim from Namecheap before cutover |

## SSL/TLS & Worker Route

- **SSL/TLS Encryption Mode**: `Full (strict)` (validates Netlify's `onceclic.netlify.app` origin certificate).
- **Universal SSL**: Enabled on Cloudflare Free (covers `onceclic.com` and `*.onceclic.com` one-level wildcards).
- **Worker Route**: `*.onceclic.com/*` -> `onceclic-wildcard-proxy` (Failure mode: `Fail closed`).
- **Bypass Guarantee**: `onceclic.com`, `www.onceclic.com`, and `api.onceclic.com` are both DNS-only AND explicitly bypassed in Worker code (`isBypassedHost()`).

## Namecheap Nameserver Migration Checklist

1. Export/screenshot every existing DNS record in Namecheap (A, AAAA, CNAME, MX, TXT/SPF, DKIM, DMARC, SRV).
2. Add `onceclic.com` to Cloudflare Free and import/verify every record above before changing nameservers.
3. Verify `MX`, `SPF`, `DKIM`, `DMARC`, `@`, `www`, and `api` match Namecheap 1:1 (all DNS-only / Grey cloud).
4. Add the `*` CNAME (`onceclic.netlify.app`, Proxied / Orange cloud).
5. Deploy `onceclic-wildcard-proxy` and bind route `*.onceclic.com/*`.
6. Set Cloudflare SSL/TLS mode to `Full (strict)` and wait for Universal SSL edge certificate `Active`.
7. Update Namecheap Custom DNS nameservers to the two Cloudflare-assigned nameservers.

## Rollback Procedure

- **Fast Worker/Wildcard Rollback (keeps Cloudflare DNS)**: Disable or delete the `*.onceclic.com/*` Worker route and set the `*` DNS record to DNS-only (or remove `*`).
- **Full DNS Rollback**: Revert Namecheap nameservers back to Namecheap BasicDNS (all original records remain intact in Namecheap).
