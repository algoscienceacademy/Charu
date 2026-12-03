import { EdgeEnv, ingestAdmsAttlogEdge } from '../../../src/utils/supabaseEdgeAdms';

export const onRequestPost = async (context: { request: Request; env: EdgeEnv }) => {
  try {
    const body = (await context.request.json().catch(() => ({}))) as any;
    const pin = String(body.pin || '1001').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || '1001';
    const verifyCode = Number.isFinite(Number(body.verifyCode)) ? Number(body.verifyCode) : 15;
    const statusCode = Number.isFinite(Number(body.statusCode)) ? Number(body.statusCode) : 0;

    const bdNow = new Date(Date.now() + 6 * 60 * 60 * 1000);
    const bdTimestamp = bdNow.toISOString().replace('T', ' ').slice(0, 19);
    const sn = 'ZK-DEV01-1921683205';
    const rawLine = `${pin}\t${bdTimestamp}\t${statusCode}\t${verifyCode}\t0\t0`;

    const parsedCount = await ingestAdmsAttlogEdge(context.env, rawLine, sn, 'ADMS_DIAGNOSTIC_TEST');

    return new Response(
      JSON.stringify({
        ok: true,
        rawPayloadSent: rawLine,
        parsedCount,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
        },
      }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, error: err?.message || 'Test punch failed' }),
      {
        status: 500,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
        },
      }
    );
  }
};
