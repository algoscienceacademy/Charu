import { EdgeEnv, handleAdmsCommandEdge } from '../../src/utils/supabaseEdgeAdms';

export const onRequestGet = async (context: { request: Request; env: EdgeEnv }) => {
  const url = new URL(context.request.url);
  const reply = await handleAdmsCommandEdge(context.env, {
    method: 'GET',
    sn: url.searchParams.get('SN') || url.searchParams.get('sn') || 'ZK-GATE-01',
    pathWithQuery: `${url.pathname}${url.search}`,
    contentType: context.request.headers.get('content-type'),
    userAgent: context.request.headers.get('user-agent'),
    incomingHeaders: context.request.headers,
  });
  return new Response(reply, {
    status: 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
