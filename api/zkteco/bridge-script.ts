import { generateLocalBridgeScript, DEFAULT_USER_ZKTECO_CONFIG } from '../../src/utils/zktecoProtocol';

export default function handler(req: any, res: any) {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="zkteco-charu-bridge.mjs"');
  const baseUrl = 'https://charuhr.vercel.app';
  const script = generateLocalBridgeScript(baseUrl, DEFAULT_USER_ZKTECO_CONFIG);
  return res.status(200).send(script);
}
