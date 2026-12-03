import { EdgeEnv, handleAdmsCdataEdge } from '../../src/utils/supabaseEdgeAdms';

function getVercelEnv(): EdgeEnv {
  return {
    SUPABASE_URL: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
    HEAD_OFFICE_ADMS_URL: process.env.HEAD_OFFICE_ADMS_URL,
  };
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();

  let rawBody = req.body;
  if (rawBody !== undefined && typeof rawBody !== 'string') {
    rawBody = typeof rawBody === 'object' ? JSON.stringify(rawBody) : String(rawBody || '');
  }

  const reply = await handleAdmsCdataEdge(getVercelEnv(), {
    method: req.method || 'GET',
    sn: String(req.query?.SN || req.query?.sn || 'ZK-GATE-01'),
    table: String(req.query?.table || ''),
    pathWithQuery: req.url || '/iclock/cdata',
    rawBody: rawBody || '',
    contentType: req.headers?.['content-type'] || null,
    userAgent: req.headers?.['user-agent'] || null,
    incomingHeaders: req.headers,
  });

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  return res.status(200).send(reply);
}
