import { handleAdmsCommandEdge } from '../../src/utils/supabaseEdgeAdms';

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const rawBody = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || '');
  const reply = await handleAdmsCommandEdge(
    {
      SUPABASE_URL: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
      SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
      HEAD_OFFICE_ADMS_URL: process.env.HEAD_OFFICE_ADMS_URL,
    },
    {
      method: 'POST',
      sn: String(req.query?.SN || req.query?.sn || 'ZK-GATE-01'),
      pathWithQuery: req.url || '/iclock/devicecmd',
      rawBody,
      contentType: req.headers?.['content-type'] || null,
      userAgent: req.headers?.['user-agent'] || null,
      incomingHeaders: req.headers,
    }
  );
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  return res.status(200).send(reply);
}
