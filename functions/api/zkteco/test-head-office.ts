import { normalizeAdmsBaseUrl } from '../../../src/utils/supabaseEdgeAdms';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export const onRequestOptions = async () => new Response(null, { status: 204, headers: JSON_HEADERS });

export const onRequestPost = async (context: { request: Request }) => {
  try {
    const body = (await context.request.json().catch(() => ({}))) as any;
    const baseUrl = normalizeAdmsBaseUrl(body.url || '');
    if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
      return new Response(JSON.stringify({ ok: false, message: 'Valid http:// or https:// URL required.' }), {
        status: 400,
        headers: JSON_HEADERS,
      });
    }
    const target = `${baseUrl}/iclock/cdata?SN=CLOUD-HUB-PROBE&options=all`;
    const res = await fetch(target, { method: 'GET', signal: AbortSignal.timeout(5000) });
    const text = await res.text().catch(() => '');
    return new Response(
      JSON.stringify({
        ok: res.status < 500,
        status: res.status,
        target,
        preview: text.slice(0, 140),
      }),
      { status: 200, headers: JSON_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, message: err?.message || 'Head Office endpoint unreachable from cloud.' }),
      { status: 200, headers: JSON_HEADERS }
    );
  }
};
