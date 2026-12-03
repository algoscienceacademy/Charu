import { EdgeEnv, recordDeviceHeartbeatEdge, sanitizeSn } from '../../src/utils/supabaseEdgeAdms';

export const onRequestPost = async (context: { request: Request; env: EdgeEnv }) => {
  const url = new URL(context.request.url);
  const sn = sanitizeSn(url.searchParams.get('SN') || url.searchParams.get('sn'));
  await recordDeviceHeartbeatEdge(context.env, sn);
  return new Response('OK', {
    status: 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
