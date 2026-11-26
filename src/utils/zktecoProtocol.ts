/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pure ZKTeco Biometric ADMS Push Protocol & Network Readiness Logic
 * Configured from the user's real ZKTeco machine hardware photos:
 * - Ethernet IPv4: 192.168.3.205 / Subnet: 255.255.255.0 / Gateway: 192.168.3.1 / DNS: 8.8.8.8
 * - PC Connection: Device ID = 1, TCP COMM Port = 4370, HTTPS = OFF (toggle ON for Cloud ADMS)
 * - Serial Comm: No Using, Baudrate = 115200
 * - Cloud Server Settings: Server Mode = ADMS, Enable Domain Name = OFF, Server Address = 192.168.1.201, Server Port = 8580
 */

export interface ZktecoDeviceConfig {
  deviceName: string;
  deviceId: number;
  serialNumber: string;
  ipAddress: string;
  subnetMask: string;
  gateway: string;
  dns: string;
  tcpPort: number;
  httpsEnabled: boolean;
  serialPort: string;
  baudrate: number;
  serverMode: 'ADMS' | 'TCP';
  enableDomainName: boolean;
  currentCloudServerAddress: string;
  currentCloudServerPort: number;
  timezoneOffsetHours: number;
}

export interface ZktecoLivePunch {
  id: string;
  sn: string;
  pin: string; // User ID / Device Code on ZKTeco machine
  punchTime: string; // YYYY-MM-DD HH:mm:ss
  dateKey: string; // YYYY-MM-DD
  timeHHMM: string; // HH:mm
  statusCode: number;
  statusLabelEn: string;
  statusLabelBn: string;
  verifyCode: number;
  verifyLabelEn: string;
  verifyLabelBn: string;
  workCode: string;
  source: 'ADMS_CLOUD_PUSH' | 'LAN_BRIDGE_PUSH' | 'ADMS_DIAGNOSTIC_TEST';
  receivedAt: string;
}

export interface ZktecoConnectedDevice {
  sn: string;
  remoteIp: string;
  lastHeartbeatAt: string;
  firstSeenAt: string;
  totalPunchesReceived: number;
  protocol: string;
  firmwareInfo?: string;
}

export interface ZktecoNetworkDiagnosis {
  deviceSubnetPrefix: string;
  configuredServerSubnetPrefix: string;
  hasSubnetMismatch: boolean;
  hasInternetDns: boolean;
  supportsAdmsCloudPush: boolean;
  summaryBn: string;
  summaryEn: string;
  recommendedActionBn: string;
  recommendedActionEn: string;
}

export const DEFAULT_USER_ZKTECO_CONFIG: ZktecoDeviceConfig = {
  deviceName: 'Charu Ceramic Factory Main Gate (ZKTeco ADMS)',
  deviceId: 1,
  serialNumber: 'AUTO-DETECT-ON-CONNECT',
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
  timezoneOffsetHours: 6, // Asia/Dhaka (UTC+6)
};

const IPV4_REGEX =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

export function isValidIpv4(ip: string): boolean {
  return IPV4_REGEX.test((ip || '').trim());
}

export function isValidPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

export function sanitizeSerialNumber(raw: unknown): string {
  const str = String(raw || '').trim();
  const cleaned = str.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  return cleaned || 'ZK-UNKNOWN';
}

const VERIFY_MODE_MAP: Record<number, { en: string; bn: string }> = {
  0: { en: 'Password', bn: 'পাসওয়ার্ড' },
  1: { en: 'Fingerprint', bn: 'ফিঙ্গারপ্রিন্ট' },
  2: { en: 'RFID Card', bn: 'কার্ড পাঞ্চ' },
  3: { en: 'Password', bn: 'পাসওয়ার্ড' },
  4: { en: 'RFID Card', bn: 'আরএফআইডি কার্ড' },
  15: { en: 'Face Recognition', bn: 'ফেস রিকগনিশন' },
  25: { en: 'Palm Vein', bn: 'পাম ভেইন' },
};

const PUNCH_STATUS_MAP: Record<number, { en: string; bn: string }> = {
  0: { en: 'Check-In', bn: 'প্রবেশ (Check-In)' },
  1: { en: 'Check-Out', bn: 'প্রস্থান (Check-Out)' },
  2: { en: 'Break-Out', bn: 'বিরতি প্রস্থান' },
  3: { en: 'Break-In', bn: 'বিরতি প্রবেশ' },
  4: { en: 'OT-In', bn: 'ওভারটাইম শুরু' },
  5: { en: 'OT-Out', bn: 'ওভারটাইম শেষ' },
};

/**
 * Parses official ZKTeco ADMS HTTP Push `table=ATTLOG` payloads.
 * Typical raw line format sent by ZKTeco devices:
 *   1001\t2026-11-23 08:04:15\t0\t15\t0\t0
 *   PIN \t Timestamp \t Status \t VerifyMode \t WorkCode \t Reserved
 */
export function parseAdmsAttlogPayload(
  rawBody: string,
  deviceSn: string,
  source: ZktecoLivePunch['source'] = 'ADMS_CLOUD_PUSH',
  receivedAtIso: string = new Date().toISOString()
): ZktecoLivePunch[] {
  if (!rawBody || typeof rawBody !== 'string') return [];

  const cleanSn = sanitizeSerialNumber(deviceSn);
  const lines = rawBody
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .slice(0, 2000); // Bound maximum records per batch for safety

  const punches: ZktecoLivePunch[] = [];

  for (const line of lines) {
    // Support tab-separated (standard ADMS), comma-separated (bridge fallback), or space-separated firmware variants
    let parts: string[];
    if (line.includes('\t')) {
      parts = line.split('\t');
    } else if (line.includes(',')) {
      parts = line.split(',');
    } else {
      const wsMatch = line.match(
        /^([A-Za-z0-9_-]+)\s+(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?)(?:\s+(\S+))?(?:\s+(\S+))?(?:\s+(\S+))?/
      );
      if (!wsMatch) continue;
      parts = [wsMatch[1], wsMatch[2], wsMatch[3] || '0', wsMatch[4] || '1', wsMatch[5] || '0'];
    }
    if (parts.length < 2) continue;

    const pin = parts[0].trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
    const rawTime = parts[1].trim();

    // Validate YYYY-MM-DD HH:mm:ss (or YYYY-MM-DDTHH:mm:ss)
    const timeMatch = rawTime.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::\d{2})?/);
    if (!pin || !timeMatch) continue;

    const dateKey = timeMatch[1];
    const timeHHMM = timeMatch[2];
    const normalizedPunchTime = rawTime.replace('T', ' ').slice(0, 19);

    const statusCode = Number.isFinite(Number(parts[2])) ? Number(parts[2]) : 0;
    const verifyCode = Number.isFinite(Number(parts[3])) ? Number(parts[3]) : 1;
    const workCode = (parts[4] || '0').trim().slice(0, 16);

    const statusMeta = PUNCH_STATUS_MAP[statusCode] || PUNCH_STATUS_MAP[0];
    const verifyMeta = VERIFY_MODE_MAP[verifyCode] || { en: 'Biometric', bn: 'বায়োমেট্রিক' };

    punches.push({
      id: `zk-${cleanSn}-${pin}-${normalizedPunchTime.replace(/[^0-9]/g, '')}`,
      sn: cleanSn,
      pin,
      punchTime: normalizedPunchTime,
      dateKey,
      timeHHMM,
      statusCode,
      statusLabelEn: statusMeta.en,
      statusLabelBn: statusMeta.bn,
      verifyCode,
      verifyLabelEn: verifyMeta.en,
      verifyLabelBn: verifyMeta.bn,
      workCode,
      source,
      receivedAt: receivedAtIso,
    });
  }

  return punches;
}

/**
 * Generates the official ZKTeco ADMS `GET /iclock/cdata?SN=...&options=all` handshake response.
 * Instructs the ZKTeco machine to push Attendance Logs in real time (`Realtime=1`) in Bangladesh Time (`TimeZone=6`).
 */
export function buildAdmsHandshakeResponse(
  sn: string,
  attlogStamp: string = '0',
  timezoneOffsetHours: number = 6
): string {
  const cleanSn = sanitizeSerialNumber(sn);
  const safeStamp = String(attlogStamp || '0').replace(/[^0-9]/g, '') || '0';
  const safeTz = Number.isFinite(timezoneOffsetHours) ? timezoneOffsetHours : 6;

  return [
    `GET OPTION FROM: ${cleanSn}`,
    `ATTLOGStamp=${safeStamp}`,
    `OPERLOGStamp=9999`,
    `ATTPHOTOStamp=None`,
    `ErrorDelay=30`,
    `Delay=10`,
    `TransTimes=00:00;14:05`,
    `TransInterval=1`,
    `TransFlag=TransData AttLog\tOpLog`,
    `TimeZone=${safeTz}`,
    `Realtime=1`,
    `Encrypt=None`,
  ].join('\n');
}

/**
 * Analyzes the user's ZKTeco hardware network settings to detect subnet mismatches & cloud readiness.
 */
export function analyzeZktecoNetworkReadiness(
  config: ZktecoDeviceConfig
): ZktecoNetworkDiagnosis {
  const ipParts = config.ipAddress.split('.');
  const srvParts = config.currentCloudServerAddress.split('.');

  const deviceSubnetPrefix = ipParts.length === 4 ? `${ipParts[0]}.${ipParts[1]}.${ipParts[2]}.x` : 'unknown';
  const configuredServerSubnetPrefix =
    isValidIpv4(config.currentCloudServerAddress) && srvParts.length === 4
      ? `${srvParts[0]}.${srvParts[1]}.${srvParts[2]}.x`
      : config.currentCloudServerAddress;

  const isLocalServerIp =
    config.currentCloudServerAddress.startsWith('192.168.') ||
    config.currentCloudServerAddress.startsWith('10.') ||
    config.currentCloudServerAddress.startsWith('172.');

  const hasSubnetMismatch =
    isLocalServerIp &&
    ipParts.length === 4 &&
    srvParts.length === 4 &&
    deviceSubnetPrefix !== configuredServerSubnetPrefix;

  const hasInternetDns = config.dns === '8.8.8.8' || config.dns === '1.1.1.1' || isValidIpv4(config.dns);
  const supportsAdmsCloudPush = config.serverMode === 'ADMS';

  if (hasSubnetMismatch) {
    return {
      deviceSubnetPrefix,
      configuredServerSubnetPrefix,
      hasSubnetMismatch: true,
      hasInternetDns,
      supportsAdmsCloudPush,
      summaryBn: `সাবনেট অমিল শনাক্ত হয়েছে: মেশিনের ইথারনেট IP (${config.ipAddress}) আছে ${deviceSubnetPrefix} নেটওয়ার্কে, কিন্তু Cloud Server Address দেওয়া আছে ${config.currentCloudServerAddress}:${config.currentCloudServerPort} (${configuredServerSubnetPrefix})।`,
      summaryEn: `Subnet mismatch detected: Machine Ethernet IP (${config.ipAddress}) is on ${deviceSubnetPrefix}, while Cloud Server Address points to ${config.currentCloudServerAddress}:${config.currentCloudServerPort} (${configuredServerSubnetPrefix}).`,
      recommendedActionBn:
        'আপনার মেশিনে ADMS এবং ইন্টারনেট DNS (8.8.8.8) চালু আছে। সরাসরি ক্লাউড কানেক্ট করতে মেশিনের Cloud Server Settings-এ "Enable Domain Name = ON", "HTTPS = ON", Server Address = এই অ্যাপের ডোমেইন, এবং Server Port = 443 দিন। অথবা ফ্যাক্টরি পিসিতে আমাদের লোকাল ব্রিজ স্ক্রিপ্ট চালান।',
      recommendedActionEn:
        'Your device already supports ADMS with DNS 8.8.8.8. For direct Cloud sync, turn ON "Enable Domain Name" and "HTTPS" on the device and enter this app domain on port 443—or run our 1-file Local LAN Bridge on any PC in 192.168.3.x.',
    };
  }

  return {
    deviceSubnetPrefix,
    configuredServerSubnetPrefix,
    hasSubnetMismatch: false,
    hasInternetDns,
    supportsAdmsCloudPush,
    summaryBn: `মেশিনটি ADMS ক্লাউড পুশ মোডে প্রস্তুত (${config.ipAddress}, Gateway ${config.gateway}, DNS ${config.dns})।`,
    summaryEn: `Device is ready for ADMS Cloud Push (${config.ipAddress}, Gateway ${config.gateway}, DNS ${config.dns}).`,
    recommendedActionBn:
      'মেশিনে ডোমেইন ও পোর্ট সেট করার ৩০ সেকেন্ডের মধ্যে হার্টবিট অটো-কানেক্ট হয়ে যাবে।',
    recommendedActionEn:
      'Once configured on the machine, the first heartbeat will auto-register within 30 seconds.',
  };
}

/**
 * Generates a standalone zero-dependency Node.js Local LAN Bridge (`zkteco-charu-bridge.mjs`)
 * for factory Windows PCs on 192.168.3.x in case older ZKTeco firmware does not support modern TLS 1.3 HTTPS.
 * The ZKTeco machine pushes plain HTTP ADMS to the factory PC on port 8580, and the PC relays over HTTPS to Charu HCM Cloud!
 */
export function generateLocalBridgeScript(
  cloudAppBaseUrl: string,
  config: ZktecoDeviceConfig
): string {
  const safeBaseUrl = (cloudAppBaseUrl || 'https://ais-pre-7hrrgzbejnv6nj6iw44pfk-433233810347.asia-east1.run.app')
    .replace(/\/+$/, '');

  return `#!/usr/bin/env node
/**
 * Charu Ceramic Industries Ltd — ZKTeco Local LAN-to-Cloud ADMS Bridge
 * =====================================================================
 * Pre-configured for your ZKTeco Machine:
 *   - Machine Ethernet IP : ${config.ipAddress} (Subnet ${config.subnetMask}, Gateway ${config.gateway})
 *   - Machine Device ID   : ${config.deviceId} (TCP Port ${config.tcpPort})
 *   - Local ADMS Listen   : Port ${config.currentCloudServerPort || 8580} (HTTP, zero TLS issues)
 *   - Cloud HCM Target    : ${safeBaseUrl}/api/zkteco/ingest
 *
 * HOW TO RUN ON ANY FACTORY PC IN 192.168.3.x:
 *   1. Install Node.js (v18+) on your Windows/Linux PC on the same 192.168.3.x LAN.
 *   2. Find this PC's local IP (run "ipconfig", e.g., 192.168.3.100).
 *   3. On your ZKTeco machine -> Cloud Server Settings:
 *        Server Mode        : ADMS
 *        Enable Domain Name : OFF
 *        Server Address     : <THIS_PC_LOCAL_IP> (e.g., 192.168.3.100)
 *        Server Port        : ${config.currentCloudServerPort || 8580}
 *   4. Run in terminal:
 *        node zkteco-charu-bridge.mjs
 *      (Optional: set ZKTECO_BRIDGE_SECRET=your_secret if configured on Cloud server)
 */

import http from 'node:http';

const LISTEN_PORT = Number(process.env.LOCAL_ADMS_PORT || ${config.currentCloudServerPort || 8580});
const CLOUD_URL = (process.env.CHARU_CLOUD_URL || '${safeBaseUrl}').replace(/\\/+$/, '');
const BRIDGE_SECRET = process.env.ZKTECO_BRIDGE_SECRET || '';

async function forwardToCloud(pathSuffix, payload) {
  const headers = { 'Content-Type': 'application/json' };
  if (BRIDGE_SECRET) headers['x-zkteco-key'] = BRIDGE_SECRET;

  const res = await fetch(\`\${CLOUD_URL}\${pathSuffix}\`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return res.json();
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', \`http://\${req.headers.host || 'localhost'}\`);
  const sn = urlObj.searchParams.get('SN') || 'ZK-FACTORY-01';
  const table = (urlObj.searchParams.get('table') || '').toUpperCase();

  // 1. ZKTeco ADMS Initial Handshake
  if (req.method === 'GET' && urlObj.pathname === '/iclock/cdata') {
    console.log(\`[HEARTBEAT] ZKTeco SN=\${sn} connected from \${req.socket.remoteAddress}\`);
    forwardToCloud('/api/zkteco/ingest', {
      type: 'heartbeat',
      sn,
      remoteIp: req.socket.remoteAddress || '${config.ipAddress}',
    }).catch(err => console.error('[CLOUD HEARTBEAT ERR]', err.message));

    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end([
      \`GET OPTION FROM: \${sn}\`,
      'ATTLOGStamp=0',
      'OPERLOGStamp=9999',
      'ErrorDelay=30',
      'Delay=10',
      'TransTimes=00:00;14:05',
      'TransInterval=1',
      'TransFlag=TransData AttLog\\tOpLog',
      'TimeZone=6',
      'Realtime=1',
      'Encrypt=None',
    ].join('\\n'));
    return;
  }

  // 2. ZKTeco ADMS Real-Time Attendance Push
  if (req.method === 'POST' && urlObj.pathname === '/iclock/cdata') {
    let rawBody = '';
    req.on('data', chunk => {
      rawBody += chunk.toString('utf-8');
    });
    req.on('end', async () => {
      try {
        if (table === 'ATTLOG' && rawBody.trim()) {
          const result = await forwardToCloud('/api/zkteco/ingest', {
            type: 'attlog',
            sn,
            remoteIp: req.socket.remoteAddress || '${config.ipAddress}',
            rawAttlog: rawBody,
          });
          console.log(\`[PUNCH SYNCED] SN=\${sn} -> Cloud stored \${result.addedCount || 0} new punch(es)\`);
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          res.end(\`OK: \${result.parsedCount || 1}\`);
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('OK');
      } catch (err) {
        console.error('[CLOUD SYNC ERROR]', err.message);
        res.writeHead(502, { 'Content-Type': 'text/plain' });
        res.end('ERROR');
      }
    });
    return;
  }

  // 3. ZKTeco Command Poll & Ack
  if (urlObj.pathname === '/iclock/getrequest' || urlObj.pathname === '/iclock/devicecmd') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('OK');
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Charu HCM ZKTeco Local LAN Bridge Active');
});

server.listen(LISTEN_PORT, '0.0.0.0', () => {
  console.log('==================================================================');
  console.log(\`Charu HCM ZKTeco Local LAN Bridge running on port \${LISTEN_PORT}\`);
  console.log(\`Listening for ZKTeco machine (${config.ipAddress}) -> Forwarding to:\`);
  console.log(\`  \${CLOUD_URL}/api/zkteco/ingest\`);
  console.log('==================================================================');
});
`;
}
