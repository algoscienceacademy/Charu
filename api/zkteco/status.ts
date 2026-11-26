import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://xalokzyyktudlcruiqmi.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_SLP5jQhE39TLGcUDvu2Y2w_Bv0aETOT';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const DEFAULT_CONFIG = {
  deviceName: 'Charu Ceramic Factory Main Gate (ZKTeco ADMS)',
  deviceId: 1,
  serialNumber: 'ZK-205-ADMS',
  ipAddress: '192.168.3.205',
  subnetMask: '255.255.255.0',
  gateway: '192.168.3.1',
  dns: '8.8.8.8',
  tcpPort: 4370,
  httpsEnabled: true,
  serialPort: 'No Using',
  baudrate: 115200,
  serverMode: 'ADMS',
  enableDomainName: true,
  currentCloudServerAddress: 'charuhr.vercel.app',
  currentCloudServerPort: 443,
  timezoneOffsetHours: 6,
};

function analyzeReadiness(config: any) {
  const isLocalServerIp =
    config.currentCloudServerAddress.startsWith('192.168.') ||
    config.currentCloudServerAddress.startsWith('10.') ||
    config.currentCloudServerAddress.startsWith('172.');

  const hasSubnetMismatch =
    isLocalServerIp &&
    config.currentCloudServerAddress !== config.ipAddress &&
    !config.currentCloudServerAddress.startsWith('192.168.3.');

  if (hasSubnetMismatch) {
    return {
      deviceSubnetPrefix: '192.168.3.x',
      configuredServerSubnetPrefix: config.currentCloudServerAddress,
      hasSubnetMismatch: true,
      hasInternetDns: true,
      supportsAdmsCloudPush: true,
      summaryBn: `সাবনেট অমিল শনাক্ত হয়েছে: মেশিনের IP 192.168.3.x, কিন্তু Cloud Server দেওয়া আছে ${config.currentCloudServerAddress}।`,
      summaryEn: `Subnet mismatch detected: ${config.ipAddress} vs ${config.currentCloudServerAddress}`,
      recommendedActionBn: 'মেশিনে Cloud Server Address হিসেবে charuhr.vercel.app দিন।',
      recommendedActionEn: 'Set Cloud Server Address to charuhr.vercel.app.',
    };
  }

  return {
    deviceSubnetPrefix: '192.168.3.x',
    configuredServerSubnetPrefix: 'charuhr.vercel.app',
    hasSubnetMismatch: false,
    hasInternetDns: true,
    supportsAdmsCloudPush: true,
    summaryBn: `মেশিনটি ADMS ক্লাউড পুশ মোডে প্রস্তুত (192.168.3.205, Gateway 192.168.3.1, DNS 8.8.8.8)।`,
    summaryEn: `Device is ready for ADMS Cloud Push.`,
    recommendedActionBn: 'মেশিনে ডোমেইন ও পোর্ট সেট করার ৩০ সেকেন্ডের মধ্যে হার্টবিট অটো-কানেক্ট হয়ে যাবে।',
    recommendedActionEn: 'Device will auto-connect within 30 seconds.',
  };
}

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
    const { data: devices } = await supabase
      .from('zkteco_devices')
      .select('*')
      .order('last_heartbeat_at', { ascending: false });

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

    return res.status(200).json({
      ok: true,
      config: DEFAULT_CONFIG,
      diagnosis: analyzeReadiness(DEFAULT_CONFIG),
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
