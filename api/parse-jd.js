/**
 * Serverless Function: Cloudflare Workers AI Job Description Parser
 *
 * Uses Cloudflare Workers AI REST API (free tier: 10,000 Neurons/day).
 * Secret credentials (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN) stay strictly server-side.
 */

const DEFAULT_CF_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

function stripJsonFences(text = '') {
  return String(text).replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
}

function sanitizeParsedJd(obj) {
  if (!obj || typeof obj !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined) continue;
    if (k === 'customFields' && Array.isArray(v)) {
      out.customFields = v
        .map((cf) => ({
          key: cf?.key != null ? String(cf.key).trim() : '',
          value: cf?.value != null ? String(cf.value).trim() : '',
        }))
        .filter((cf) => cf.key && cf.value);
    } else if (k === 'skills' && Array.isArray(v)) {
      out.skills = v.map((s) => String(s ?? '').trim()).filter(Boolean).join(', ');
    } else {
      out[k] = v;
    }
  }
  return out;
}

function extractJsonObject(rawText) {
  const cleaned = stripJsonFences(rawText);
  try {
    return sanitizeParsedJd(JSON.parse(cleaned));
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return sanitizeParsedJd(JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)));
    }
    throw new Error('Cloudflare AI returned non-JSON output.');
  }
}

export default async function handler(req, res) {
  const origin = req.headers?.origin || req.headers?.Origin || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  if (origin !== '*') {
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed. Use POST.' });
  }

  try {
    const { systemPrompt = '', rawText = '', userPrompt = '' } = req.body || {};
    const inputContent = (typeof userPrompt === 'string' && userPrompt.trim())
      ? userPrompt.trim()
      : (typeof rawText === 'string' && rawText.trim()
        ? `Job Description Text to parse:\n\n${rawText.slice(0, 14000)}`
        : '');

    if (!inputContent) {
      return res.status(400).json({ success: false, error: 'rawText or userPrompt is required.' });
    }

    const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').replace(/['"]/g, '').trim();
    const apiToken = (process.env.CLOUDFLARE_API_TOKEN || '').replace(/['"]/g, '').trim();
    const model = (process.env.CLOUDFLARE_AI_MODEL || DEFAULT_CF_MODEL).replace(/['"]/g, '').trim();

    if (!accountId || !apiToken) {
      return res.status(503).json({
        success: false,
        code: 'CF_AI_NOT_CONFIGURED',
        error: 'CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN is not configured.',
      });
    }

    const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`;
    const cfResp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messages: [
          {
            role: 'system',
            content: `${systemPrompt}\n\nIMPORTANT: Return ONLY a valid JSON object. Do not include markdown fences or extra commentary.`,
          },
          {
            role: 'user',
            content: inputContent.slice(0, 14000),
          },
        ],
        temperature: 0.1,
        max_tokens: 2500,
      }),
    });

    const payload = await cfResp.json().catch(() => null);
    if (!cfResp.ok || payload?.success === false) {
      const msg =
        payload?.errors?.[0]?.message ||
        payload?.error ||
        `Cloudflare Workers AI HTTP ${cfResp.status}`;
      return res.status(cfResp.status || 502).json({
        success: false,
        error: msg,
      });
    }

    const result = payload?.result;
    const rawResponse =
      typeof result?.response === 'string'
        ? result.response
        : typeof result?.response === 'object' && result?.response !== null
        ? JSON.stringify(result.response)
        : '';

    if (!rawResponse) {
      return res.status(502).json({
        success: false,
        error: 'Empty response from Cloudflare Workers AI.',
      });
    }

    const parsed = extractJsonObject(rawResponse);
    return res.status(200).json({
      success: true,
      provider: 'cloudflare-workers-ai',
      model,
      data: parsed,
    });
  } catch (err) {
    console.error('Cloudflare JD Parse error:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to parse JD with Cloudflare Workers AI.',
    });
  }
}
