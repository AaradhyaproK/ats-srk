/**
 * Cloudflare Worker entrypoint with Workers AI binding (env.AI) + static SPA assets (env.ASSETS).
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/parse-jd') {
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization',
          },
        });
      }

      if (request.method !== 'POST') {
        return Response.json({ success: false, error: 'Method Not Allowed. Use POST.' }, { status: 405 });
      }

      try {
        const body = await request.json().catch(() => ({}));
        const rawText = typeof body?.rawText === 'string' ? body.rawText : '';
        const userPrompt = typeof body?.userPrompt === 'string' ? body.userPrompt : '';
        const systemPrompt = typeof body?.systemPrompt === 'string' ? body.systemPrompt : '';

        const inputContent = userPrompt.trim()
          ? userPrompt.trim()
          : (rawText.trim() ? `Job Description Text to parse:\n\n${rawText.slice(0, 14000)}` : '');

        if (!inputContent) {
          return Response.json({ success: false, error: 'rawText or userPrompt is required.' }, { status: 400 });
        }

        const model = env.CLOUDFLARE_AI_MODEL || DEFAULT_CF_MODEL;
        const messages = [
          {
            role: 'system',
            content: `${systemPrompt}\n\nIMPORTANT: Return ONLY a valid JSON object. Do not include markdown fences or extra commentary.`,
          },
          {
            role: 'user',
            content: inputContent.slice(0, 14000),
          },
        ];

        let rawResponse = '';
        if (env.AI && typeof env.AI.run === 'function') {
          const aiRes = await env.AI.run(model, {
            messages,
            temperature: 0.1,
            max_tokens: 2500,
          });
          rawResponse =
            typeof aiRes?.response === 'string'
              ? aiRes.response
              : typeof aiRes?.response === 'object' && aiRes?.response !== null
              ? JSON.stringify(aiRes.response)
              : '';
        } else if (env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN) {
          const apiResp = await fetch(
            `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID)}/ai/run/${model}`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ messages, temperature: 0.1, max_tokens: 2500 }),
            }
          );
          const payload = await apiResp.json().catch(() => null);
          if (!apiResp.ok || payload?.success === false) {
            const msg = payload?.errors?.[0]?.message || `Cloudflare AI HTTP ${apiResp.status}`;
            return Response.json({ success: false, error: msg }, { status: apiResp.status || 502 });
          }
          const result = payload?.result;
          rawResponse =
            typeof result?.response === 'string'
              ? result.response
              : typeof result?.response === 'object' && result?.response !== null
              ? JSON.stringify(result.response)
              : '';
        } else {
          return Response.json(
            { success: false, code: 'CF_AI_NOT_CONFIGURED', error: 'Workers AI binding or token not configured.' },
            { status: 503 }
          );
        }

        if (!rawResponse) {
          return Response.json({ success: false, error: 'Empty response from Cloudflare Workers AI.' }, { status: 502 });
        }

        const parsed = extractJsonObject(rawResponse);
        return Response.json({
          success: true,
          provider: 'cloudflare-workers-ai',
          model,
          data: parsed,
        });
      } catch (err) {
        return Response.json(
          { success: false, error: err?.message || 'Failed to parse JD with Cloudflare Workers AI.' },
          { status: 500 }
        );
      }
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
