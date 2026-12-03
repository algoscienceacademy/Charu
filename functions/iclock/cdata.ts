import { EdgeEnv, handleAdmsCdataEdge } from '../../src/utils/supabaseEdgeAdms';

const TEXT_HEADERS = { 'Content-Type': 'text/plain; charset=utf-8' };

export const onRequestGet = async (context: { request: Request; env: EdgeEnv }) => {
  const url = new URL(context.request.url);
  const reply = await handleAdmsCdataEdge(context.env, {
    method: 'GET',
    sn: url.searchParams.get('SN') || url.searchParams.get('sn') || 'ZK-GATE-01',
    pathWithQuery: `${url.pathname}${url.search}`,
    contentType: context.request.headers.get('content-type'),
    userAgent: context.request.headers.get('user-agent'),
    incomingHeaders: context.request.headers,
  });
  return new Response(reply, { status: 200, headers: TEXT_HEADERS });
};

export const onRequestPost = async (context: { request: Request; env: EdgeEnv }) => {
  const url = new URL(context.request.url);
  const rawBody = await context.request.text();
  const reply = await handleAdmsCdataEdge(context.env, {
    method: 'POST',
    sn: url.searchParams.get('SN') || url.searchParams.get('sn') || 'ZK-GATE-01',
    table: url.searchParams.get('table') || '',
    pathWithQuery: `${url.pathname}${url.search}`,
    rawBody,
    contentType: context.request.headers.get('content-type'),
    userAgent: context.request.headers.get('user-agent'),
    incomingHeaders: context.request.headers,
  });
  return new Response(reply, { status: 200, headers: TEXT_HEADERS });
};
