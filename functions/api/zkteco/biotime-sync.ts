import { EdgeEnv, syncFromBiotimeEdge } from '../../../src/utils/supabaseEdgeAdms';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export const onRequestOptions = async () => new Response(null, { status: 204, headers: JSON_HEADERS });

export const onRequestPost = async (context: { request: Request; env: EdgeEnv }) => {
  try {
    const body = (await context.request.json().catch(() => ({}))) as any;
    const result = await syncFromBiotimeEdge(context.env, {
      serverUrl: body.serverUrl || 'http://192.168.1.201:8580',
      username: body.username || '',
      password: body.password || '',
      hoursBack: body.hoursBack,
    });
    return new Response(JSON.stringify(result), {
      status: result.ok ? 200 : 400,
      headers: JSON_HEADERS,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, message: err?.message || 'BioTime sync failed', syncedCount: 0, terminalCount: 0 }),
      { status: 500, headers: JSON_HEADERS }
    );
  }
};
