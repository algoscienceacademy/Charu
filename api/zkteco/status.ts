import { createClient } from '@supabase/supabase-js';
import { DEFAULT_USER_ZKTECO_CONFIG, analyzeZktecoNetworkReadiness } from '../../src/utils/zktecoProtocol';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://xalokzyyktudlcruiqmi.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_SLP5jQhE39TLGcUDvu2Y2w_Bv0aETOT';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const detectedDomain = 'charuhr.vercel.app';
  const detectedBaseUrl = 'https://charuhr.vercel.app';

  try {
    // 1. Fetch devices from zkteco_devices
    const { data: devices } = await supabase
      .from('zkteco_devices')
      .select('*')
      .order('last_heartbeat_at', { ascending: false });

    // 2. Fetch latest punches from biometric_logs
    const { data: punches } = await supabase
      .from('biometric_logs')
      .select('*')
      .order('punch_time', { ascending: false })
      .limit(50);

    const connectedDevices = (devices || []).map(d => ({
      sn: d.serial_number,
      remoteIp: d.ip_address,
      connectedAt: d.created_at,
      lastHeartbeatAt: d.last_heartbeat_at || d.updated_at || new Date().toISOString(),
      totalPunchesReceived: d.total_punches || 0,
      protocol: d.protocol || 'ADMS PUSH',
      serverAddressSeenByDevice: d.cloud_server_address || 'charuhr.vercel.app',
    }));

    const livePunches = (punches || []).map(p => ({
      id: p.id,
      sn: p.device_sn || 'ZK-205-ADMS',
      pin: p.device_code || p.emp_id,
      punchTime: p.punch_time,
      dateKey: p.date_key,
      timeHHMM: p.punch_time ? p.punch_time.slice(11, 16) : '08:00',
      statusCode: p.status_code || 0,
      statusLabelEn: p.status_code === 1 ? 'Check-Out' : 'Check-In',
      statusLabelBn: p.status_code === 1 ? 'চেক-আউট' : 'চেক-ইন',
      verifyCode: p.verify_mode === 'Face' ? 15 : 1,
      verifyLabelEn: p.verify_mode || 'Biometric',
      verifyLabelBn: p.verify_mode || 'বায়োমেট্রিক',
      workCode: '0',
      source: p.source || 'ADMS_CLOUD_PUSH',
      receivedAt: p.created_at || new Date().toISOString(),
    }));

    const nowMs = Date.now();
    const hasOnlineDevice = connectedDevices.some(
      (d: any) => nowMs - new Date(d.lastHeartbeatAt).getTime() <= 5 * 60 * 1000
    );

    const config = {
      ...DEFAULT_USER_ZKTECO_CONFIG,
      httpsEnabled: true,
      enableDomainName: true,
      currentCloudServerAddress: 'charuhr.vercel.app',
      currentCloudServerPort: 443,
    };

    return res.status(200).json({
      ok: true,
      config,
      diagnosis: analyzeZktecoNetworkReadiness(config),
      cloudConnection: {
        baseUrl: detectedBaseUrl,
        domain: detectedDomain,
        httpsPort: 443,
        admsEndpoint: `${detectedBaseUrl}/iclock/cdata`,
        bridgeIngestEndpoint: `${detectedBaseUrl}/api/zkteco/ingest`,
        bridgeSecretConfigured: false,
      },
      hasOnlineDevice,
      connectedDevices,
      livePunches,
      lastUpdated: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('Status fetch error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to fetch status' });
  }
}
