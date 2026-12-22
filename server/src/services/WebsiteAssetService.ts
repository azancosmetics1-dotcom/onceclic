import { v4 as uuidv4 } from 'uuid';
import https from 'node:https';
import { db } from '../db';
import { WebsiteAssetRecord, sanitizeWebsiteText } from '@onceclic/shared';
import { WebsiteEntitlementService } from './WebsiteEntitlementService';

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const WEBSITE_ASSETS_BUCKET = process.env.SUPABASE_WEBSITE_ASSETS_BUCKET || 'website-assets';

function detectImageMimeFromMagicBytes(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // GIF: GIF87a or GIF89a
  if (buf.slice(0, 4).toString('ascii') === 'GIF8') {
    return 'image/gif';
  }
  // WEBP: RIFF....WEBP
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

function extFromMime(mime: string): string {
  switch (mime) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    case 'image/gif':
      return 'gif';
    default:
      return 'bin';
  }
}

async function uploadToSupabasePublicBucket(
  supabaseUrl: string,
  serviceKey: string,
  bucket: string,
  storagePath: string,
  buffer: Buffer,
  contentType: string
): Promise<string> {
  const cleanUrl = supabaseUrl.replace(/\/$/, '');
  const uploadUrl = `${cleanUrl}/storage/v1/object/${bucket}/${storagePath}`;
  const parsed = new URL(uploadUrl);

  await new Promise<void>((resolve, reject) => {
    const req = https.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: parsed.pathname + parsed.search,
        method: 'POST',
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
          'Content-Type': contentType,
          'Content-Length': buffer.length,
          'x-upsert': 'true',
        },
        timeout: 15000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const status = res.statusCode || 500;
          if (status >= 200 && status < 300) {
            resolve();
          } else {
            const msg = Buffer.concat(chunks).toString('utf8').slice(0, 200);
            reject(new Error(`Storage upload failed (${status}): ${msg}`));
          }
        });
      }
    );
    req.on('error', reject);
    req.write(buffer);
    req.end();
  });

  return `${cleanUrl}/storage/v1/object/public/${bucket}/${storagePath}`;
}

async function deleteFromSupabaseBucket(
  supabaseUrl: string,
  serviceKey: string,
  bucket: string,
  storagePath: string
): Promise<void> {
  const cleanUrl = supabaseUrl.replace(/\/$/, '');
  const deleteUrl = `${cleanUrl}/storage/v1/object/${bucket}/${storagePath}`;
  const parsed = new URL(deleteUrl);

  await new Promise<void>((resolve, reject) => {
    const req = https.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: parsed.pathname + parsed.search,
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
        },
        timeout: 15000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const status = res.statusCode || 500;
          if ((status >= 200 && status < 300) || status === 404) {
            resolve();
          } else {
            const msg = Buffer.concat(chunks).toString('utf8').slice(0, 200);
            const err: any = new Error(`Storage deletion failed (${status}): ${msg}`);
            err.statusCode = 502;
            reject(err);
          }
        });
      }
    );
    req.on('error', (e: any) => {
      e.statusCode = 502;
      reject(e);
    });
    req.end();
  });
}

function mapAssetRow(r: any): WebsiteAssetRecord {
  return {
    id: r.id,
    organizationId: r.organization_id,
    websiteId: r.website_id || null,
    storageBucket: r.storage_bucket,
    storagePath: r.storage_path,
    publicUrl: r.public_url,
    originalFilename: r.original_filename,
    mimeType: r.mime_type,
    sizeBytes: Number(r.size_bytes || 0),
    width: r.width !== null && r.width !== undefined ? Number(r.width) : null,
    height: r.height !== null && r.height !== undefined ? Number(r.height) : null,
    altText: r.alt_text || null,
    createdBy: r.created_by || null,
    createdAt: r.created_at,
  };
}

export class WebsiteAssetService {
  static async listAssets(organizationId: string): Promise<WebsiteAssetRecord[]> {
    const res = await db.query(
      'SELECT * FROM website_assets WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 100',
      [organizationId]
    );
    return res.rows.map(mapAssetRow);
  }

  static async uploadBase64Image(
    organizationId: string,
    input: {
      websiteId?: string;
      filename: string;
      mimeType: string;
      base64Data: string;
      altText?: string;
      width?: number;
      height?: number;
    },
    userId?: string
  ): Promise<WebsiteAssetRecord> {
    const declaredMime = String(input?.mimeType || '').toLowerCase().trim();
    if (!ALLOWED_IMAGE_MIME_TYPES.has(declaredMime)) {
      const err: any = new Error('Unsupported image format. Only PNG, JPEG, WebP, and GIF images are allowed.');
      err.statusCode = 400;
      throw err;
    }

    const rawB64 = String(input?.base64Data || '').replace(/^data:[^;]+;base64,/i, '').trim();
    if (!rawB64) {
      const err: any = new Error('Image data is required.');
      err.statusCode = 400;
      throw err;
    }

    const buffer = Buffer.from(rawB64, 'base64');
    if (buffer.length === 0) {
      const err: any = new Error('Invalid empty image payload.');
      err.statusCode = 400;
      throw err;
    }

    // Magic-byte signature check prevents disguised HTML/SVG/scripts
    const detectedMime = detectImageMimeFromMagicBytes(buffer);
    if (!detectedMime || !ALLOWED_IMAGE_MIME_TYPES.has(detectedMime)) {
      const err: any = new Error('File signature failed validation. SVG, HTML, and script files are not permitted.');
      err.statusCode = 400;
      throw err;
    }

    await WebsiteEntitlementService.assertCanUploadAsset(organizationId, buffer.length);

    if (input.width && input.width > 8000) {
      const err: any = new Error('Image width exceeds 8000px maximum.');
      err.statusCode = 400;
      throw err;
    }
    if (input.height && input.height > 8000) {
      const err: any = new Error('Image height exceeds 8000px maximum.');
      err.statusCode = 400;
      throw err;
    }

    const assetId = `wast_${uuidv4().replace(/-/g, '').slice(0, 20)}`;
    const ext = extFromMime(detectedMime);
    const storagePath = `orgs/${organizationId}/assets/${assetId}.${ext}`;
    const safeFilename = sanitizeWebsiteText(input.filename || `image.${ext}`, 180) || `image.${ext}`;
    const safeAlt = sanitizeWebsiteText(input.altText || '', 220) || null;

    const supabaseUrl = process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    let publicUrl = '';
    let bucket = WEBSITE_ASSETS_BUCKET;

    const now = new Date().toISOString();

    await db.withTransaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`website_entitlement:${organizationId}`]);
      await WebsiteEntitlementService.assertCanUploadAsset(organizationId, buffer.length, tx);

      if (supabaseUrl && serviceKey) {
        publicUrl = await uploadToSupabasePublicBucket(
          supabaseUrl,
          serviceKey,
          WEBSITE_ASSETS_BUCKET,
          storagePath,
          buffer,
          detectedMime
        );
      } else if (process.env.NODE_ENV === 'test' || process.env.USE_EMBEDDED_DB === 'true') {
        bucket = 'embedded-test';
        publicUrl = `data:${detectedMime};base64,${buffer.toString('base64')}`;
      } else {
        const err: any = new Error(
          'Media storage is not configured on the server (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY required).'
        );
        err.statusCode = 503;
        throw err;
      }

      await tx.execute(
        `INSERT INTO website_assets (
          id, organization_id, website_id, storage_bucket, storage_path,
          public_url, original_filename, mime_type, size_bytes,
          width, height, alt_text, created_by, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          assetId,
          organizationId,
          input.websiteId || null,
          bucket,
          storagePath,
          publicUrl,
          safeFilename,
          detectedMime,
          buffer.length,
          input.width ?? null,
          input.height ?? null,
          safeAlt,
          userId || null,
          now,
        ]
      );
    });

    const row = await db.getOne('SELECT * FROM website_assets WHERE id = $1 AND organization_id = $2', [
      assetId,
      organizationId,
    ]);
    return mapAssetRow(row);
  }

  static async deleteAsset(
    organizationId: string,
    assetId: string,
    storageDeleter: (bucket: string, storagePath: string) => Promise<void> = async (bucket, storagePath) => {
      const supabaseUrl = process.env.SUPABASE_URL;
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (bucket === 'embedded-test') return;
      if (!supabaseUrl || !serviceKey) {
        const err: any = new Error(
          'Media storage is not configured on the server (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY required).'
        );
        err.statusCode = 503;
        throw err;
      }
      await deleteFromSupabaseBucket(supabaseUrl, serviceKey, bucket, storagePath);
    }
  ): Promise<boolean> {
    const asset = await db.getOne<{
      id: string;
      organization_id: string;
      website_id: string | null;
      storage_bucket: string;
      storage_path: string;
      public_url: string;
    }>('SELECT * FROM website_assets WHERE id = $1 AND organization_id = $2', [assetId, organizationId]);

    if (!asset) return false;

    // Prevent deleting assets actively referenced by a published website revision
    const publishedSites = await db.query<{ id: string; published_revision_id: string | null }>(
      "SELECT id, published_revision_id FROM websites WHERE organization_id = $1 AND status = 'PUBLISHED' AND published_revision_id IS NOT NULL",
      [organizationId]
    );
    for (const site of publishedSites.rows) {
      if (!site.published_revision_id) continue;
      const rev = await db.getOne<{ snapshot_json: string }>(
        'SELECT snapshot_json FROM website_revisions WHERE id = $1 AND organization_id = $2',
        [site.published_revision_id, organizationId]
      );
      if (rev?.snapshot_json && rev.snapshot_json.includes(asset.public_url)) {
        const err: any = new Error(
          'This asset is referenced by a published website. Remove it from the published site or unpublish before deleting.'
        );
        err.statusCode = 409;
        throw err;
      }
    }

    await storageDeleter(asset.storage_bucket, asset.storage_path);

    const count = await db.execute('DELETE FROM website_assets WHERE id = $1 AND organization_id = $2', [
      assetId,
      organizationId,
    ]);
    return count > 0;
  }
}
