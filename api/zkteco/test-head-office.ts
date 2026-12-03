import { normalizeAdmsBaseUrl } from '../../src/utils/supabaseEdgeAdms';

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, message: 'Method Not Allowed' });

  try {
    const baseUrl = normalizeAdmsBaseUrl(req.body?.url || '');
    if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
      return res.status(400).json({ ok: false, message: 'Valid http:// or https:// URL required.' });
    }
    const target = `${baseUrl}/iclock/cdata?SN=CLOUD-HUB-PROBE&options=all`;
    const r = await fetch(target, { method: 'GET', signal: AbortSignal.timeout(5000) });
    const text = await r.text().catch(() => '');
    return res.status(200).json({
      ok: r.status < 500,
      status: r.status,
      target,
      preview: text.slice(0, 140),
    });
  } catch (err: any) {
    return res.status(200).json({
      ok: false,
      message: err?.message || 'Head Office endpoint unreachable from cloud.',
    });
  }
}
