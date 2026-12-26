import crypto from 'node:crypto';

function cleanEnv(val) {
  return String(val || '').replace(/['"]/g, '').trim();
}

/**
 * Extracts { cloudName, resourceType, publicId } from a Cloudinary delivery URL.
 * Example: https://res.cloudinary.com/dozm7o22/image/upload/v1798214798/resumes/abc.pdf
 */
function parseCloudinaryUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.hostname.includes('cloudinary.com')) return null;

    // Path format: /<cloudName>/<resourceType>/upload/[transformations/][v12345/]<publicId>
    const segments = parsed.pathname.split('/').filter(Boolean);
    const uploadIdx = segments.indexOf('upload');
    if (uploadIdx < 2) return null;

    const cloudName = segments[0];
    const resourceType = segments[uploadIdx - 1] || 'image';
    let rest = segments.slice(uploadIdx + 1);

    // Drop version segment (e.g. v1798214798) and any transformation segments before it
    const versionIdx = rest.findIndex((seg) => /^v\d+$/.test(seg));
    if (versionIdx !== -1) {
      rest = rest.slice(versionIdx + 1);
    }

    if (rest.length === 0) return null;
    let publicId = decodeURIComponent(rest.join('/'));

    // For image & video, Cloudinary public_id excludes the file extension.
    // For raw, Cloudinary public_id includes the file extension.
    if (resourceType !== 'raw') {
      publicId = publicId.replace(/\.[^/.]+$/, '');
    }

    return { cloudName, resourceType, publicId };
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const cloudName = cleanEnv(process.env.CLOUDINARY_CLOUD_NAME || process.env.VITE_CLOUDINARY_CLOUD_NAME);
  const apiKey = cleanEnv(process.env.CLOUDINARY_API_KEY);
  const apiSecret = cleanEnv(process.env.CLOUDINARY_API_SECRET);

  if (!cloudName || !apiKey || !apiSecret) {
    return res.status(200).json({
      success: false,
      configured: false,
      message: 'Cloudinary API credentials (CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) are not configured on the server.',
    });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const urls = Array.isArray(body.urls) ? body.urls : body.url ? [body.url] : [];

  const results = [];
  for (const url of urls) {
    const parsed = parseCloudinaryUrl(url);
    if (!parsed) {
      results.push({ url, deleted: false, reason: 'Not a valid Cloudinary URL' });
      continue;
    }

    const targetCloud = parsed.cloudName || cloudName;
    const timestamp = Math.floor(Date.now() / 1000);
    const sigBase = `public_id=${parsed.publicId}&timestamp=${timestamp}${apiSecret}`;
    const signature = crypto.createHash('sha1').update(sigBase).digest('hex');

    const form = new URLSearchParams();
    form.append('public_id', parsed.publicId);
    form.append('timestamp', String(timestamp));
    form.append('api_key', apiKey);
    form.append('signature', signature);

    try {
      const resp = await fetch(`https://api.cloudinary.com/v1_1/${targetCloud}/${parsed.resourceType}/destroy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      const data = await resp.json().catch(() => ({}));
      results.push({
        url,
        publicId: parsed.publicId,
        resourceType: parsed.resourceType,
        deleted: data?.result === 'ok' || data?.result === 'not found',
        result: data?.result || data?.error?.message || 'unknown',
      });
    } catch (err) {
      results.push({ url, deleted: false, error: err?.message || 'Destroy request failed' });
    }
  }

  return res.status(200).json({
    success: true,
    configured: true,
    results,
  });
}
