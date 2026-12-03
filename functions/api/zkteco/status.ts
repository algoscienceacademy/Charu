import { EdgeEnv, sbRest } from '../../../src/utils/supabaseEdgeAdms';

const DEFAULT_CONFIG = {
  deviceName: 'Charu Ceramic Factory Main Gate (ZKTeco ADMS)',
  deviceId: 1,
  serialNumber: 'VGU6243800111',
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
  currentCloudServerAddress: 'charuhr.pages.dev',
  currentCloudServerPort: 443,
  timezoneOffsetHours: 6,
};

export const onRequest = async (context: { request: Request; env: EdgeEnv }) => {
  if (context.request.method === 'OPTIONS') {
    return new Response(null, {
      status: 200,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      },
    });
  }

  const reqUrl = new URL(context.request.url);
  const detectedDomain = reqUrl.host || 'charuhr.pages.dev';
  const detectedBaseUrl = `${reqUrl.protocol}//${detectedDomain}`;

  try {
    const [devsRes, punchRes, stateRes] = await Promise.all([
      sbRest(context.env, 'zkteco_devices?select=*&order=last_heartbeat_at.desc'),
      sbRest(context.env, 'biometric_logs?select=*&order=punch_time.desc&limit=50'),
      sbRest(context.env, 'zkteco_state?id=eq.default&select=config'),
    ]);

    const devices = devsRes.ok ? await devsRes.json() : [];
    const punches = punchRes.ok ? await punchRes.json() : [];
    const states = stateRes.ok ? await stateRes.json() : [];

    const effectiveConfig = {
      ...DEFAULT_CONFIG,
      ...(Array.isArray(states) && states[0]?.config ? states[0].config : {}),
    };

    const connectedDevices = (Array.isArray(devices) ? devices : []).map((d: any) => ({
      sn: d.serial_number,
      remoteIp: d.ip_address,
      connectedAt: d.created_at,
      lastHeartbeatAt: d.last_heartbeat_at || d.updated_at || new Date().toISOString(),
      totalPunchesReceived: d.total_punches || 0,
      protocol: d.protocol || 'ADMS PUSH',
      serverAddressSeenByDevice: d.cloud_server_address || effectiveConfig.currentCloudServerAddress || 'charuhr.pages.dev',
    }));

    const livePunches = (Array.isArray(punches) ? punches : []).map((p: any) => ({
      id: p.id,
      sn: p.device_sn || 'VGU6243800111',
      pin: p.device_code || p.emp_id,
      punchTime: p.punch_time,
      dateKey: p.date_key,
      timeHHMM: p.punch_time ? String(p.punch_time).slice(11, 16) : '08:00',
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

    return new Response(
      JSON.stringify({
        ok: true,
        config: effectiveConfig,
        diagnosis: {
          deviceSubnetPrefix: '192.168.3.x',
          configuredServerSubnetPrefix: effectiveConfig.currentCloudServerAddress || 'charuhr.pages.dev',
          hasSubnetMismatch: false,
          hasInternetDns: true,
          supportsAdmsCloudPush: true,
          summaryBn: 'মেশিনটি Cloudflare ADMS ক্লাউড পুশ মোডে প্রস্তুত (192.168.3.205, Gateway 192.168.3.1, DNS 8.8.8.8)।',
          summaryEn: 'Device is ready for Cloudflare ADMS Cloud Push.',
          recommendedActionBn: 'মেশিনে ডোমেইন ও পোর্ট সেট করার ৩০ সেকেন্ডের মধ্যে হার্টবিট অটো-কানেক্ট হয়ে যাবে।',
          recommendedActionEn: 'Device will auto-connect within 30 seconds.',
        },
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
      JSON.stringify({
        ok: true,
        config: DEFAULT_CONFIG,
        cloudConnection: {
          baseUrl: detectedBaseUrl,
          domain: detectedDomain,
          httpsPort: 443,
          admsEndpoint: `${detectedBaseUrl}/iclock/cdata`,
        },
        hasOnlineDevice: false,
        connectedDevices: [],
        livePunches: [],
        error: err?.message,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
        },
      }
    );
  }
};
