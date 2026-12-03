import { syncFromBiotimeEdge } from '../../src/utils/supabaseEdgeAdms';

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, message: 'Method Not Allowed' });
  }

  try {
    const body = req.body || {};
    const result = await syncFromBiotimeEdge(
      {
        SUPABASE_URL: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
        SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
      },
      {
        serverUrl: body.serverUrl || 'http://192.168.1.201:8580',
        username: body.username || '',
        password: body.password || '',
        hoursBack: body.hoursBack,
      }
    );
    return res.status(result.ok ? 200 : 400).json(result);
  } catch (err: any) {
    return res.status(500).json({
      ok: false,
      message: err?.message || 'BioTime sync failed',
      syncedCount: 0,
      terminalCount: 0,
    });
  }
}
