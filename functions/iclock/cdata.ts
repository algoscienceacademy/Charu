import {
  EdgeEnv,
  ingestAdmsAttlogEdge,
  recordDeviceHeartbeatEdge,
  sanitizeSn,
} from '../../src/utils/supabaseEdgeAdms';

export const onRequestGet = async (context: { request: Request; env: EdgeEnv }) => {
  const url = new URL(context.request.url);
  const sn = sanitizeSn(url.searchParams.get('SN') || url.searchParams.get('sn'));
  await recordDeviceHeartbeatEdge(context.env, sn);

  const body = [
    `GET OPTION FROM: ${sn}`,
    'ATTLOGStamp=0',
    'OPERLOGStamp=9999',
    'ErrorDelay=30',
    'Delay=10',
    'TransTimes=00:00;14:05',
    'TransInterval=1',
    'TransFlag=TransData AttLog\tOpLog',
    'TimeZone=6',
    'Realtime=1',
    'Encrypt=None',
  ].join('\n');

  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};

export const onRequestPost = async (context: { request: Request; env: EdgeEnv }) => {
  const url = new URL(context.request.url);
  const sn = sanitizeSn(url.searchParams.get('SN') || url.searchParams.get('sn'));
  const table = (url.searchParams.get('table') || '').toUpperCase();
  const rawBody = await context.request.text();

  if (table === 'ATTLOG' && rawBody.trim()) {
    const parsedCount = await ingestAdmsAttlogEdge(context.env, rawBody, sn, 'ADMS_CLOUD_PUSH');
    return new Response(`OK: ${parsedCount}`, {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  await recordDeviceHeartbeatEdge(context.env, sn);
  return new Response('OK', {
    status: 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
