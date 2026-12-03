/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Charu HCM — Live ZKTeco Biometric ADMS Cloud Server & Local LAN Bridge Panel
 * Pre-configured with the user's real ZKTeco machine hardware setup:
 *   - Ethernet IPv4: 192.168.3.205 | Subnet: 255.255.255.0 | Gateway: 192.168.3.1 | DNS: 8.8.8.8
 *   - Device ID: 1 | TCP Port: 4370 | Serial: No Using (115200) | Mode: ADMS
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Cpu,
  Wifi,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Download,
  RefreshCw,
  Send,
  ShieldCheck,
  Server,
  Save,
  Radio,
  Fingerprint,
  Activity,
  Plus,
  Trash2,
} from 'lucide-react';
import { Locale } from '../types';
import { supabase, subscribeWithPollingFallback } from '../lib/supabase';
import {
  fetchZktecoDevices,
  upsertZktecoDevice,
  deleteZktecoDevice,
  fetchZktecoStateConfig,
  saveZktecoStateConfig,
  ZktecoDeviceRow,
} from '../services/supabaseService';
import {
  DEFAULT_USER_ZKTECO_CONFIG,
  ZktecoDeviceConfig,
  ZktecoLivePunch,
  ZktecoConnectedDevice,
  ZktecoNetworkDiagnosis,
  analyzeZktecoNetworkReadiness,
  generateLocalBridgeScript,
  generateWindowsBridgeBatScript,
} from '../utils/zktecoProtocol';

interface ZktecoStatusPayload {
  ok: boolean;
  config: ZktecoDeviceConfig;
  diagnosis: ZktecoNetworkDiagnosis;
  cloudConnection: {
    baseUrl: string;
    domain: string;
    httpsPort: number;
    admsEndpoint: string;
    bridgeIngestEndpoint: string;
    bridgeSecretConfigured: boolean;
  };
  hasOnlineDevice: boolean;
  connectedDevices: ZktecoConnectedDevice[];
  livePunches: ZktecoLivePunch[];
  totalStoredPunches: number;
  serverTime: string;
}

interface ZktecoDevicePanelProps {
  locale: Locale;
  onLivePunchesSynced?: (punches: ZktecoLivePunch[]) => void;
}

export const ZktecoDevicePanel: React.FC<ZktecoDevicePanelProps> = ({
  locale,
  onLivePunchesSynced,
}) => {
  const [statusData, setStatusData] = useState<ZktecoStatusPayload | null>(null);
  const [formConfig, setFormConfig] = useState<ZktecoDeviceConfig>(DEFAULT_USER_ZKTECO_CONFIG);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [testing, setTesting] = useState<boolean>(false);
  const [testPin, setTestPin] = useState<string>('1001');
  const [testVerifyMode, setTestVerifyMode] = useState<number>(15);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [supabaseDevices, setSupabaseDevices] = useState<ZktecoDeviceRow[]>([]);
  const formConfigRef = useRef<ZktecoDeviceConfig>(formConfig);
  formConfigRef.current = formConfig;
  const supabaseDevicesRef = useRef<ZktecoDeviceRow[]>(supabaseDevices);
  supabaseDevicesRef.current = supabaseDevices;
  const [newTermIp, setNewTermIp] = useState('');
  const [newTermName, setNewTermName] = useState('');
  const [showAddTerminal, setShowAddTerminal] = useState(false);

  // BioTime 192.168.1.201:8580 Login & Sync State
  const [biotimeUrl, setBiotimeUrl] = useState('http://192.168.1.201:8580');
  const [biotimeUsername, setBiotimeUsername] = useState('');
  const [biotimePassword, setBiotimePassword] = useState('');
  const [biotimeSyncing, setBiotimeSyncing] = useState(false);
  const [biotimeAutoSync, setBiotimeAutoSync] = useState(false);
  const [biotimeLastStatus, setBiotimeLastStatus] = useState<string | null>(null);

  // Cloud Hub -> Head Office ADMS Endpoint State
  const [testingHeadOffice, setTestingHeadOffice] = useState(false);
  const [headOfficeTestResult, setHeadOfficeTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const isPrivateHeadOfficeUrl = (() => {
    const u = (formConfig.headOfficeAdmsUrl || '').trim();
    return /^https?:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(u);
  })();

  const handleSaveHeadOffice = async () => {
    setSaving(true);
    setBannerMsg(null);
    try {
      await saveZktecoStateConfig(formConfig as Record<string, any>);
      setBannerMsg({
        type: 'success',
        text:
          locale === 'bn'
            ? 'হেড অফিস ADMS এন্ডপয়েন্ট সফলভাবে সংরক্ষিত হয়েছে! এখন ক্লাউড সার্ভার সরাসরি Supabase ও হেড অফিস—উভয় স্থানে ডাটা পাঠাবে।'
            : 'Head Office ADMS endpoint saved! Cloud hub will now simultaneously persist to Supabase and forward to Head Office.',
      });
    } catch {
      setBannerMsg({
        type: 'error',
        text: locale === 'bn' ? 'হেড অফিস এন্ডপয়েন্ট সেভ করতে সমস্যা হয়েছে।' : 'Failed to save Head Office ADMS endpoint.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestHeadOffice = async () => {
    const url = (formConfig.headOfficeAdmsUrl || '').trim();
    if (!url) {
      setHeadOfficeTestResult({
        ok: false,
        text: locale === 'bn' ? 'আগে হেড অফিস ADMS URL দিন।' : 'Enter a Head Office ADMS URL first.',
      });
      return;
    }
    setTestingHeadOffice(true);
    setHeadOfficeTestResult(null);
    try {
      const res = await fetch('/api/zkteco/test-head-office', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.ok) {
        setHeadOfficeTestResult({
          ok: true,
          text:
            locale === 'bn'
              ? `কানেকশন সফল! (HTTP ${data.status}) → ${data.target}`
              : `Reachable from cloud! (HTTP ${data.status}) → ${data.target}`,
        });
      } else {
        setHeadOfficeTestResult({
          ok: false,
          text: data?.message || (locale === 'bn' ? 'হেড অফিস এন্ডপয়েন্টে পৌঁছানো যায়নি।' : 'Head Office endpoint unreachable.'),
        });
      }
    } catch (err: any) {
      setHeadOfficeTestResult({
        ok: false,
        text: err?.message || 'Test request failed',
      });
    } finally {
      setTestingHeadOffice(false);
    }
  };

  const loadSupabaseDevices = useCallback(async () => {
    const [list, savedCfg] = await Promise.all([
      fetchZktecoDevices(),
      fetchZktecoStateConfig().catch(() => null),
    ]);
    setSupabaseDevices(list);
    if (savedCfg) {
      setFormConfig(prev => ({
        ...prev,
        ...savedCfg,
      }));
    }
  }, []);

  const handleBiotimeSync = useCallback(async (silent = false) => {
    if (!biotimeUsername.trim() || !biotimePassword) {
      if (!silent) {
        setBannerMsg({
          type: 'error',
          text: locale === 'bn'
            ? 'BioTime Username এবং Password দিন।'
            : 'Please enter BioTime Username and Password.',
        });
      }
      return;
    }
    setBiotimeSyncing(true);
    try {
      const res = await fetch('/api/zkteco/biotime-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serverUrl: biotimeUrl.trim() || 'http://192.168.1.201:8580',
          username: biotimeUsername.trim(),
          password: biotimePassword,
          hoursBack: 24,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
        const msg = locale === 'bn'
          ? `BioTime কানেক্টেড! ${data.syncedCount || 0}টি পাঞ্চ ও ${data.terminalCount || 0}টি মেশিন সিঙ্ক হয়েছে।`
          : `BioTime connected! Synced ${data.syncedCount || 0} punch(es) across ${data.terminalCount || 0} terminal(s).`;
        setBiotimeLastStatus(msg);
        if (!silent) setBannerMsg({ type: 'success', text: msg });
        loadSupabaseDevices();
      } else {
        const errMsg = data?.message || data?.error || 'BioTime login/sync failed';
        setBiotimeLastStatus(errMsg);
        if (!silent) setBannerMsg({ type: 'error', text: errMsg });
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Cannot reach BioTime sync API';
      setBiotimeLastStatus(errMsg);
      if (!silent) setBannerMsg({ type: 'error', text: errMsg });
    } finally {
      setBiotimeSyncing(false);
    }
  }, [biotimeUrl, biotimeUsername, biotimePassword, locale, loadSupabaseDevices]);

  useEffect(() => {
    if (!biotimeAutoSync || !biotimeUsername.trim() || !biotimePassword) return;
    const timer = setInterval(() => {
      handleBiotimeSync(true);
    }, 30000);
    return () => clearInterval(timer);
  }, [biotimeAutoSync, biotimeUsername, biotimePassword, handleBiotimeSync]);

  const fetchStatus = useCallback(async (syncForm = false) => {
    try {
      const res = await fetch('/api/zkteco/status');
      if (res.ok) {
        const data: ZktecoStatusPayload = await res.json();
        setStatusData(data);
        if (syncForm && data.config) {
          setFormConfig(prev => ({
            ...prev,
            ...data.config,
          }));
        }
        if (onLivePunchesSynced && Array.isArray(data.livePunches)) {
          onLivePunchesSynced(data.livePunches);
        }
        return;
      }
    } catch {
      // Fallback to direct Supabase query when running in Electron / static mode
    }

    try {
      const { data: punches } = await supabase
        .from('biometric_logs')
        .select('*')
        .order('punch_time', { ascending: false })
        .limit(50);

      if (Array.isArray(punches)) {
        const mapped: ZktecoLivePunch[] = punches.map((p: any) => ({
          id: p.id,
          sn: p.device_sn || 'ZK-FACTORY',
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
        const currentCfg = formConfigRef.current;
        const currentDevs = supabaseDevicesRef.current;
        setStatusData(prev => ({
          ok: true,
          config: prev?.config || currentCfg,
          diagnosis: analyzeZktecoNetworkReadiness(currentCfg),
          cloudConnection: prev?.cloudConnection || {
            baseUrl: 'https://charuhr.pages.dev',
            domain: 'charuhr.pages.dev',
            httpsPort: 443,
            admsEndpoint: 'https://charuhr.pages.dev/iclock/cdata',
            bridgeIngestEndpoint: '',
            bridgeSecretConfigured: false,
          },
          hasOnlineDevice: currentDevs.some(d => d.status === 'online'),
          connectedDevices: prev?.connectedDevices || [],
          livePunches: mapped,
          totalStoredPunches: mapped.length,
          serverTime: new Date().toISOString(),
        }));
        if (onLivePunchesSynced) {
          onLivePunchesSynced(mapped);
        }
      }
    } catch {
      // ignore offline error
    } finally {
      setLoading(false);
    }
  }, [onLivePunchesSynced]);

  useEffect(() => {
    fetchStatus(true);
    loadSupabaseDevices();
    const interval = setInterval(() => {
      fetchStatus(false);
    }, 5000);

    const unsubscribeRealtime = subscribeWithPollingFallback(
      'zkteco-panel-realtime',
      [
        { table: 'zkteco_devices', onChange: () => loadSupabaseDevices() },
        { table: 'biometric_logs', event: 'INSERT', onChange: () => fetchStatus(false) },
      ],
      () => loadSupabaseDevices(),
      15000
    );

    return () => {
      clearInterval(interval);
      unsubscribeRealtime();
    };
  }, [fetchStatus, loadSupabaseDevices]);

  const handleCopy = (key: string, value: string) => {
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const triggerTextDownload = (filename: string, content: string, mime = 'text/plain;charset=utf-8') => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadBridgeScript = () => {
    const eApi = typeof window !== 'undefined' ? (window as any).electronAPI : null;
    const sbUrl = (eApi?.getEnv?.('VITE_SUPABASE_URL') || eApi?.getEnv?.('SUPABASE_URL') || (import.meta as any).env?.VITE_SUPABASE_URL || 'https://xalokzyyktudlcruiqmi.supabase.co');
    const sbKey = (eApi?.getEnv?.('VITE_SUPABASE_ANON_KEY') || eApi?.getEnv?.('SUPABASE_ANON_KEY') || (import.meta as any).env?.VITE_SUPABASE_ANON_KEY || 'sb_publishable_SLP5jQhE39TLGcUDvu2Y2w_Bv0aETOT');
    const scriptContent = generateLocalBridgeScript(
      statusData?.cloudConnection?.baseUrl || 'https://charuhr.pages.dev',
      formConfig,
      {
        url: sbUrl,
        anonKey: sbKey,
      }
    );
    triggerTextDownload('zkteco-charu-bridge.mjs', scriptContent, 'application/javascript;charset=utf-8');
    setBannerMsg({
      type: 'success',
      text:
        locale === 'bn'
          ? 'zkteco-charu-bridge.mjs সফলভাবে ডাউনলোড হয়েছে! উইন্ডোজ পিসিতে চালাতে চাইলে .bat লঞ্চারটিও ডাউনলোড করে একই ফোল্ডারে রাখুন।'
          : 'zkteco-charu-bridge.mjs downloaded! Download the .bat launcher into the same folder to run with one click.',
    });
  };

  const handleDownloadBatLauncher = () => {
    triggerTextDownload('start-charu-bridge.bat', generateWindowsBridgeBatScript(), 'text/plain;charset=utf-8');
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setBannerMsg(null);
    try {
      await saveZktecoStateConfig(formConfig as Record<string, any>);
      // Also update Express/Node server state when available
      try {
        await fetch('/api/zkteco/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(formConfig),
        });
      } catch {
        // Ignore when running standalone without Express server (e.g. Electron)
      }
      setBannerMsg({
        type: 'success',
        text:
          locale === 'bn'
            ? 'জেডকেটেকো মেশিনের আইপি ও কনফিগারেশন সফলভাবে সুপাবেজে সংরক্ষিত হয়েছে।'
            : 'ZKTeco device IP and configuration saved to Supabase.',
      });
      await fetchStatus(false);
    } catch {
      setBannerMsg({
        type: 'error',
        text: locale === 'bn' ? 'সুপাবেজের সাথে সংযোগে সমস্যা হয়েছে।' : 'Failed to save configuration to Supabase.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSendTestPunch = async () => {
    setTesting(true);
    setBannerMsg(null);
    try {
      const res = await fetch('/api/zkteco/test-punch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pin: testPin,
          verifyCode: testVerifyMode,
          statusCode: 0,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.ok) {
          setBannerMsg({
            type: 'success',
            text:
              locale === 'bn'
                ? `ADMS টেস্ট পাঞ্চ সফলভাবে রিসিভ হয়েছে! (PIN: #${testPin} → /iclock/cdata পার্সার সক্রিয়)`
                : `ADMS test punch received successfully! (PIN: #${testPin} → /iclock/cdata parser active)`,
          });
          await fetchStatus(false);
          return;
        }
      }
      throw new Error('Fallback to Supabase');
    } catch {
      // Direct Supabase fallback (e.g. Electron standalone mode)
      try {
        const bdNow = new Date(Date.now() + 6 * 60 * 60 * 1000);
        const dateKey = bdNow.toISOString().slice(0, 10);
        const punchTime = bdNow.toISOString().replace('T', ' ').slice(0, 19);
        const sn =
          formConfig.serialNumber && formConfig.serialNumber !== 'AUTO-DETECT-ON-CONNECT'
            ? formConfig.serialNumber
            : 'ZK-DEV01-1921683205';
        const cleanPin = testPin.trim() || '1001';
        await supabase.from('biometric_logs').upsert({
          id: `zk-test-${sn}-${cleanPin}-${Date.now()}`,
          emp_id: cleanPin,
          device_code: cleanPin,
          emp_name: `Employee #${cleanPin}`,
          dept_id: 'casting',
          punch_time: punchTime,
          date_key: dateKey,
          verify_mode: testVerifyMode === 15 ? 'Face' : testVerifyMode === 4 ? 'RFID' : 'Biometric',
          status_code: 0,
          device_sn: sn,
          source: 'ADMS_DIAGNOSTIC_TEST',
        });
        setBannerMsg({
          type: 'success',
          text:
            locale === 'bn'
              ? `সুপাবেজে টেস্ট পাঞ্চ সফলভাবে সংরক্ষিত হয়েছে! (PIN: #${cleanPin})`
              : `Test punch saved directly to Supabase! (PIN: #${cleanPin})`,
        });
        await fetchStatus(false);
      } catch {
        setBannerMsg({
          type: 'error',
          text: locale === 'bn' ? 'টেস্ট পাঞ্চ পাঠাতে ব্যর্থ হয়েছে।' : 'Failed to send test punch.',
        });
      }
    } finally {
      setTesting(false);
    }
  };

  const hostFromWindow =
    typeof window !== 'undefined' && window.location.protocol !== 'file:' && window.location.host
      ? window.location.host
      : '';
  const detectedDomain =
    statusData?.cloudConnection?.domain ||
    hostFromWindow ||
    formConfig.currentCloudServerAddress ||
    '192.168.1.201';
  const admsEndpoint =
    statusData?.cloudConnection?.admsEndpoint ||
    (hostFromWindow && typeof window !== 'undefined'
      ? `${window.location.origin}/iclock/cdata`
      : `http://${detectedDomain}:${formConfig.currentCloudServerPort || 8580}/iclock/cdata`);
  const diagnosis = statusData?.diagnosis || analyzeZktecoNetworkReadiness(formConfig);
  const livePunches = statusData?.livePunches || [];
  const connectedDevices = statusData?.connectedDevices || [];

  return (
    <div className="space-y-6">
      {/* TOP LIVE ADMS SERVER HEADER */}
      <div className="rounded-3xl bg-gradient-to-br from-[#0A251D] via-[#10382C] to-[#0E1113] text-white p-6 border-2 border-emerald-500/35 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 flex items-center justify-center shrink-0">
              <Cpu className="w-7 h-7" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-black">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                  <span>ADMS CLOUD SERVER ACTIVE (/iclock/cdata)</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-amber-300 text-xs font-extrabold">
                  Device IP: {formConfig.ipAddress} · Port: {formConfig.tcpPort} · ID: {formConfig.deviceId}
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-white">
                {locale === 'bn'
                  ? 'জেডকেটেকো বায়োমেট্রিক মেশিন কানেকশন ও ADMS লাইভ সার্ভার'
                  : 'ZKTeco Biometric Machine & Live ADMS Push Server'}
              </h2>
              <p className="text-xs sm:text-sm font-semibold text-emerald-100/90 mt-1">
                {locale === 'bn'
                  ? 'আপনার মেশিনের (192.168.3.205, Gateway 192.168.3.1, DNS 8.8.8.8, ADMS Mode) সকল তথ্য অনুযায়ী ব্যাকএন্ড সার্ভার প্রস্তুত করা হয়েছে।'
                  : 'Backend ADMS server pre-configured from your machine settings (192.168.3.205, Gateway 192.168.3.1, DNS 8.8.8.8, ADMS Mode).'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-center">
            <button
              type="button"
              onClick={() => fetchStatus(false)}
              className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-extrabold flex items-center gap-2 transition"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>{locale === 'bn' ? 'স্ট্যাটাস রিফ্রেশ' : 'Refresh Status'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadBridgeScript}
              className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#052E16] text-xs font-black flex items-center gap-2 shadow-md transition cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{locale === 'bn' ? 'লোকাল পিসি ব্রিজ ডাউনলোড (.mjs)' : 'Download LAN Bridge (.mjs)'}</span>
            </button>
          </div>
        </div>

        {/* Network Diagnosis Alert Box */}
        <div
          className={`mt-5 p-4 rounded-2xl border-2 flex items-start gap-3 ${
            diagnosis.hasSubnetMismatch
              ? 'bg-amber-500/15 border-amber-400/50 text-amber-100'
              : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-100'
          }`}
        >
          {diagnosis.hasSubnetMismatch ? (
            <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
          )}
          <div className="text-xs sm:text-sm space-y-1">
            <div className="font-black text-white">
              {locale === 'bn' ? diagnosis.summaryBn : diagnosis.summaryEn}
            </div>
            <div className="font-semibold opacity-95">
              {locale === 'bn' ? diagnosis.recommendedActionBn : diagnosis.recommendedActionEn}
            </div>
          </div>
        </div>
      </div>

      {/* SUPABASE MULTI-TERMINAL ZKTECO REGISTRY (192.168.3.203 / .205 / .207) */}
      <div className="bg-white rounded-3xl border border-[#EDE4DC] p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-black text-[#2A1A1B] flex items-center gap-2">
              <Server className="w-4 h-4 text-[#EC1C24]" />
              <span>
                {locale === 'bn'
                  ? `সুপাবেজ জেডকেটেকো টার্মিনাল রেজিস্ট্রি (${supabaseDevices.length}টি মেশিন)`
                  : `Supabase ZKTeco Terminal Registry (${supabaseDevices.length} Devices)`}
              </span>
            </h3>
            <p className="text-xs text-[#6B5B5D]">
              {locale === 'bn'
                ? 'সকল ফ্যাক্টরি গেট টার্মিনাল থেকে আসা পাঞ্চ স্বয়ংক্রিয়ভাবে Supabase biometric_logs ও attendance_logs এ সেভ হয়'
                : 'Live punches from all factory terminals automatically sync to Supabase biometric_logs & attendance_logs'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                setBannerMsg(null);
                const eApi = typeof window !== 'undefined' ? (window as any).electronAPI : null;
                const fallbackDevs =
                  supabaseDevices.length > 0
                    ? supabaseDevices
                    : [
                        {
                          id: 'default-form-device',
                          deviceName: formConfig.deviceName,
                          ipAddress: formConfig.ipAddress,
                          tcpPort: formConfig.tcpPort || 4370,
                          serialNumber: formConfig.serialNumber,
                        },
                      ];
                try {
                  let data: any;
                  if (eApi?.probeZktecoDevices) {
                    data = await eApi.probeZktecoDevices(fallbackDevs);
                  } else {
                    const res = await fetch('/api/zkteco/probe-devices', { method: 'POST' });
                    data = await res.json();
                  }
                  if (data?.ok && Array.isArray(data.results)) {
                    const summary =
                      data.results.length > 0
                        ? data.results
                            .map((r: any) => `${r.ipAddress}:${r.tcpPort} → ${r.reachable ? `ONLINE (${r.latencyMs}ms)` : r.error || 'Unreachable'}`)
                            .join(' | ')
                        : locale === 'bn'
                          ? 'কোনো ডিভাইস রেজিস্ট্রি করা নেই। নিচে "নতুন টার্মিনাল যোগ" থেকে মেশিনের আইপি যোগ করুন।'
                          : 'No devices registered. Click "Add Terminal" to add your machine IP.';
                    setBannerMsg({
                      type: data.results.some((r: any) => r.reachable) ? 'success' : 'error',
                      text: summary,
                    });
                    loadSupabaseDevices();
                  }
                } catch {
                  setBannerMsg({
                    type: 'error',
                    text: locale === 'bn' ? 'LAN ডিভাইস পিং করতে ব্যর্থ হয়েছে।' : 'Failed to probe LAN devices.',
                  });
                }
              }}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Wifi className="w-3.5 h-3.5" />
              <span>{locale === 'bn' ? 'TCP 4370 পিং চেক' : 'Probe TCP 4370'}</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                setBannerMsg(null);
                const eApi = typeof window !== 'undefined' ? (window as any).electronAPI : null;
                const fallbackDevs =
                  supabaseDevices.length > 0
                    ? supabaseDevices
                    : [
                        {
                          id: 'default-form-device',
                          deviceName: formConfig.deviceName,
                          ipAddress: formConfig.ipAddress,
                          tcpPort: formConfig.tcpPort || 4370,
                          serialNumber: formConfig.serialNumber,
                        },
                      ];
                try {
                  let data: any;
                  if (eApi?.syncZktecoDevicesTcp) {
                    data = await eApi.syncZktecoDevicesTcp(fallbackDevs);
                  } else {
                    const res = await fetch('/api/zkteco/sync-tcp', { method: 'POST' });
                    data = await res.json();
                  }
                  if (data?.ok && Array.isArray(data.results)) {
                    const summary = data.results
                      .map((r: any) =>
                        r.reachable
                          ? `${r.ip}: ${r.pulled} read, ${r.added} synced to Supabase`
                          : `${r.ip}: unreachable (${r.error || 'timeout'})`
                      )
                      .join(' | ');
                    setBannerMsg({
                      type: data.results.some((r: any) => r.reachable) ? 'success' : 'error',
                      text: summary || (locale === 'bn' ? 'সিঙ্ক সম্পন্ন হয়েছে' : 'Sync complete'),
                    });
                    fetchStatus(false);
                    loadSupabaseDevices();
                  } else if (data?.error) {
                    setBannerMsg({ type: 'error', text: data.error });
                  }
                } catch {
                  setBannerMsg({
                    type: 'error',
                    text: locale === 'bn' ? 'TCP 4370 সিঙ্ক ব্যর্থ হয়েছে। অফিস নেটওয়ার্ক (LAN) চেক করুন।' : 'TCP 4370 sync failed.',
                  });
                }
              }}
              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{locale === 'bn' ? 'পাঞ্চ সিঙ্ক (4370)' : 'Sync Punches (4370)'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddTerminal(!showAddTerminal)}
              className="px-3 py-1.5 rounded-xl bg-[#0D0D0D] text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{locale === 'bn' ? 'নতুন টার্মিনাল যোগ' : 'Add Terminal'}</span>
            </button>
          </div>
        </div>

        {showAddTerminal && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 rounded-2xl bg-[#FAF7F4] border border-[#EDE4DC]">
            <input
              type="text"
              value={newTermName}
              onChange={e => setNewTermName(e.target.value)}
              placeholder={locale === 'bn' ? 'টার্মিনাল নাম (যেমন: Gate #4)' : 'Terminal Name (e.g. Gate #4)'}
              className="px-3 py-2 rounded-xl border border-gray-300 text-xs bg-white"
            />
            <input
              type="text"
              value={newTermIp}
              onChange={e => setNewTermIp(e.target.value)}
              placeholder="192.168.3.209"
              className="px-3 py-2 rounded-xl border border-gray-300 text-xs bg-white"
            />
            <button
              type="button"
              onClick={async () => {
                if (!newTermIp.trim()) return;
                const cleanIp = newTermIp.trim();
                await upsertZktecoDevice({
                  id: `zk-${cleanIp.replace(/\./g, '-')}`,
                  deviceName: newTermName.trim() || `Factory Terminal (${cleanIp})`,
                  deviceId: supabaseDevices.length + 1,
                  serialNumber: `ZK-${cleanIp.split('.').pop()}-ADMS`,
                  ipAddress: cleanIp,
                  subnetMask: '255.255.255.0',
                  gateway: '192.168.3.1',
                  dns: '8.8.8.8',
                  tcpPort: 4370,
                  httpsEnabled: true,
                  serverMode: 'ADMS',
                  cloudServerAddress: formConfig.currentCloudServerAddress || '192.168.1.201',
                  cloudServerPort: formConfig.currentCloudServerPort || 8580,
                  protocol: 'T&A PUSH',
                  status: 'standby',
                  lastHeartbeatAt: null,
                  totalPunches: 0,
                  isActive: true,
                });
                setNewTermIp('');
                setNewTermName('');
                setShowAddTerminal(false);
                loadSupabaseDevices();
              }}
              className="px-3 py-2 rounded-xl bg-[#EC1C24] text-white text-xs font-bold"
            >
              {locale === 'bn' ? 'সুপাবেজে সেভ করুন' : 'Save to Supabase'}
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {supabaseDevices.map(dev => (
            <div
              key={dev.id}
              onClick={() =>
                setFormConfig(prev => ({
                  ...prev,
                  deviceName: dev.deviceName,
                  deviceId: dev.deviceId,
                  serialNumber: dev.serialNumber,
                  ipAddress: dev.ipAddress,
                  tcpPort: dev.tcpPort,
                  currentCloudServerAddress: dev.cloudServerAddress,
                  currentCloudServerPort: dev.cloudServerPort,
                }))
              }
              className={`p-3.5 rounded-2xl border cursor-pointer transition ${
                formConfig.ipAddress === dev.ipAddress
                  ? 'border-[#EC1C24] bg-[#FDF2F2]'
                  : 'border-[#EDE4DC] bg-[#FAF7F4] hover:border-gray-400'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-black text-[#2A1A1B] truncate">{dev.deviceName}</div>
                  <div className="text-[11px] font-bold text-[#6B5B5D] mt-0.5">
                    IP: {dev.ipAddress} · Port: {dev.tcpPort} · ID: {dev.deviceId}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                      dev.status === 'online'
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {dev.status === 'online' ? 'ONLINE' : 'STANDBY'}
                  </span>
                  <button
                    type="button"
                    onClick={async e => {
                      e.stopPropagation();
                      await deleteZktecoDevice(dev.id);
                      loadSupabaseDevices();
                    }}
                    className="p-1 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"
                    title="Remove"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="mt-2.5 pt-2 border-t border-black/5 flex items-center justify-between text-[10px] text-gray-500 font-semibold">
                <span>ADMS → {dev.cloudServerAddress}:{dev.cloudServerPort}</span>
                <span className="font-black text-[#2A1A1B]">{dev.totalPunches} Punches</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Feedback Banner */}
      {bannerMsg && (
        <div
          className={`p-4 rounded-2xl border-2 text-sm font-extrabold flex items-center gap-2.5 ${
            bannerMsg.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : 'bg-rose-50 border-rose-300 text-rose-900'
          }`}
        >
          {bannerMsg.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
          )}
          <span>{bannerMsg.text}</span>
        </div>
      )}

      {/* CENTRALIZED CLOUD HUB -> HEAD OFFICE ADMS ENDPOINT */}
      <div className="bg-white rounded-3xl border-2 border-indigo-500/40 p-6 shadow-md space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDE4DC] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
              <Radio className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-[#1E1314]">
                {locale === 'bn'
                  ? 'কেন্দ্রীয় ক্লাউড হাব → হেড অফিস ADMS এন্ডপয়েন্ট'
                  : 'Centralized Cloud Hub → Head Office ADMS Endpoint'}
              </h3>
              <p className="text-xs font-bold text-[#5E4D4E]">
                {locale === 'bn'
                  ? 'কোনো লোকাল পিসি বা প্রক্সি ছাড়াই ক্লাউড থেকে একই সাথে Supabase ডাটাবেজ ও হেড অফিস ADMS সার্ভারে পাঞ্চ ফরোয়ার্ড হবে'
                  : 'Server-side dual execution: simultaneously saves every punch to Supabase and forwards to your Head Office ADMS endpoint'}
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#FBF6F2] border border-[#E6DCD2] text-xs font-extrabold text-[#1E1314] cursor-pointer">
            <input
              type="checkbox"
              checked={formConfig.headOfficeAdmsEnabled !== false}
              onChange={(e) => setFormConfig({ ...formConfig, headOfficeAdmsEnabled: e.target.checked })}
              className="accent-indigo-600 w-4 h-4"
            />
            {locale === 'bn' ? 'হেড অফিস ফরোয়ার্ডিং চালু' : 'Enable Head Office Forwarding'}
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label className="block text-xs font-extrabold text-[#1E1314] mb-1">
              {locale === 'bn' ? 'হেড অফিস লোকেশন / নাম' : 'Head Office Location / Label'}
            </label>
            <input
              type="text"
              value={formConfig.headOfficeAdmsLocation || ''}
              onChange={(e) => setFormConfig({ ...formConfig, headOfficeAdmsLocation: e.target.value })}
              placeholder="Head Office Dhaka — BioTime ADMS"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#D9CEC5] bg-[#FBF6F2] text-sm font-bold text-[#1E1314] focus:outline-none focus:border-indigo-600"
            />
          </div>

          <div className="md:col-span-5">
            <label className="block text-xs font-extrabold text-[#1E1314] mb-1">
              {locale === 'bn' ? 'হেড অফিস ADMS এন্ডপয়েন্ট URL' : 'Head Office ADMS Endpoint URL'}
            </label>
            <input
              type="text"
              value={formConfig.headOfficeAdmsUrl || ''}
              onChange={(e) => setFormConfig({ ...formConfig, headOfficeAdmsUrl: e.target.value })}
              placeholder="https://biotime.yourdomain.com অথবা http://<Public-IP>:8580"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#D9CEC5] bg-[#FBF6F2] text-sm font-bold text-[#1E1314] focus:outline-none focus:border-indigo-600"
            />
          </div>

          <div className="md:col-span-3 flex gap-2">
            <button
              type="button"
              disabled={testingHeadOffice}
              onClick={handleTestHeadOffice}
              className="flex-1 px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 disabled:opacity-60 text-white text-xs font-black transition-colors"
            >
              {testingHeadOffice
                ? (locale === 'bn' ? 'টেস্ট হচ্ছে...' : 'Testing...')
                : (locale === 'bn' ? 'টেস্ট' : 'Test')}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveHeadOffice}
              className="flex-1 px-3 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-black flex items-center justify-center gap-1.5 transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? (locale === 'bn' ? 'সেভ...' : 'Saving...') : (locale === 'bn' ? 'সেভ করুন' : 'Save')}
            </button>
          </div>
        </div>

        {isPrivateHeadOfficeUrl && formConfig.headOfficeAdmsEnabled !== false && (
          <div className="text-xs font-bold text-amber-900 bg-amber-50 border border-amber-300 rounded-xl px-3.5 py-2 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {locale === 'bn'
                ? 'সতর্কতা: এটি একটি প্রাইভেট LAN IP (192.168.x.x)। কোনো লোকাল প্রক্সি ছাড়া সরাসরি ক্লাউড (Cloudflare/Vercel) থেকে পাঠাতে চাইলে হেড অফিস সার্ভারের পাবলিক IP/পোর্ট-ফরোয়ার্ড অথবা Cloudflare Tunnel URL দিন।'
                : 'Note: This is a private LAN IP (192.168.x.x). For direct cloud-to-head-office forwarding without any on-premise proxy, use a public IP/port-forward or Cloudflare Tunnel URL.'}
            </span>
          </div>
        )}

        {headOfficeTestResult && (
          <div
            className={`text-xs font-bold rounded-xl px-3.5 py-2 border ${
              headOfficeTestResult.ok
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-rose-50 border-rose-300 text-rose-900'
            }`}
          >
            {headOfficeTestResult.text}
          </div>
        )}
      </div>

      {/* BIOTIME LOGIN & DIRECT SYNC (192.168.1.201:8580 — NO MACHINE SETTINGS CHANGE NEEDED) */}
      <div className="bg-white rounded-3xl border-2 border-[#EC1C24]/40 p-6 shadow-md space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDE4DC] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#EC1C24] text-white flex items-center justify-center">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-[#1E1314]">
                {locale === 'bn'
                  ? 'BioTime লগইন দিয়ে সরাসরি কানেক্ট (192.168.1.201:8580)'
                  : 'Connect Directly via BioTime Login (192.168.1.201:8580)'}
              </h3>
              <p className="text-xs font-bold text-[#5E4D4E]">
                {locale === 'bn'
                  ? 'মেশিনে কোনো সেটিং না বদলেই আপনার BioTime Username ও Password দিয়ে সরাসরি হাজিরা সিঙ্ক করুন'
                  : 'Sync punches using your BioTime Username & Password without changing any machine settings'}
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#FBF6F2] border border-[#E6DCD2] text-xs font-extrabold text-[#1E1314] cursor-pointer">
            <input
              type="checkbox"
              checked={biotimeAutoSync}
              onChange={(e) => setBiotimeAutoSync(e.target.checked)}
              className="accent-[#EC1C24] w-4 h-4"
            />
            {locale === 'bn' ? 'প্রতি ৩০ সেকেন্ডে অটো-সিঙ্ক' : 'Auto-sync every 30s'}
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            type="text"
            value={biotimeUrl}
            onChange={(e) => setBiotimeUrl(e.target.value)}
            placeholder="http://192.168.1.201:8580"
            className="px-3.5 py-2.5 rounded-xl border border-[#D9CEC5] bg-[#FBF6F2] text-sm font-bold text-[#1E1314] focus:outline-none focus:border-[#EC1C24]"
          />
          <input
            type="text"
            value={biotimeUsername}
            onChange={(e) => setBiotimeUsername(e.target.value)}
            placeholder={locale === 'bn' ? 'BioTime Username' : 'BioTime Username'}
            className="px-3.5 py-2.5 rounded-xl border border-[#D9CEC5] bg-[#FBF6F2] text-sm font-bold text-[#1E1314] focus:outline-none focus:border-[#EC1C24]"
          />
          <input
            type="password"
            value={biotimePassword}
            onChange={(e) => setBiotimePassword(e.target.value)}
            placeholder={locale === 'bn' ? 'BioTime Password' : 'BioTime Password'}
            className="px-3.5 py-2.5 rounded-xl border border-[#D9CEC5] bg-[#FBF6F2] text-sm font-bold text-[#1E1314] focus:outline-none focus:border-[#EC1C24]"
          />
          <button
            type="button"
            disabled={biotimeSyncing}
            onClick={() => handleBiotimeSync(false)}
            className="px-4 py-2.5 rounded-xl bg-[#EC1C24] hover:bg-[#c8151c] disabled:opacity-60 text-white text-sm font-black flex items-center justify-center gap-2 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${biotimeSyncing ? 'animate-spin' : ''}`} />
            {biotimeSyncing
              ? (locale === 'bn' ? 'সিঙ্ক হচ্ছে...' : 'Syncing...')
              : (locale === 'bn' ? 'লগইন ও সিঙ্ক করুন' : 'Connect & Sync Now')}
          </button>
        </div>

        {biotimeLastStatus && (
          <div className="text-xs font-bold text-[#5E4D4E] bg-[#FBF6F2] border border-[#E6DCD2] rounded-xl px-3.5 py-2">
            {biotimeLastStatus}
          </div>
        )}
      </div>

      {/* 2 CONNECTION METHODS SIDE BY SIDE */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* METHOD 1: DIRECT CLOUDFLARE ADMS (charuhr.pages.dev — ZERO PC NEEDED) */}
        <div className="bg-white rounded-3xl border-2 border-emerald-500/60 p-6 shadow-md space-y-4">
          <div className="flex items-center justify-between border-b border-[#EDE4DC] pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-[#EC1C24] text-white flex items-center justify-center font-black">
                ১
              </div>
              <div>
                <h3 className="text-base font-black text-[#1E1314]">
                  {locale === 'bn'
                    ? 'পদ্ধতি ১: সরাসরি মেশিন থেকে Cloudflare ক্লাউড ADMS'
                    : 'Method 1: Direct Machine-to-Cloudflare ADMS (Zero PC Needed)'}
                </h3>
                <p className="text-xs font-bold text-[#5E4D4E]">
                  {locale === 'bn'
                    ? 'আপনার ZKTeco মেশিনের স্ক্রিনে নিচের ৪টি মান বসালেই সরাসরি হাজিরা আসবে'
                    : 'Enter these exact 4 settings on your ZKTeco device screen'}
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-black shrink-0">
              সুপারিশকৃত
            </span>
          </div>

          <div className="space-y-3 text-sm">
            <div className="p-3.5 rounded-2xl bg-[#FBF6F2] border border-[#E6DCD2] flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[#5E4D4E]">
                  ১. PC Connection → HTTPS
                </div>
                <div className="text-base font-black text-emerald-700 mt-0.5">
                  ON (চালু করুন)
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-extrabold">
                HTTPS: ON
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#FBF6F2] border border-[#E6DCD2] flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[#5E4D4E]">
                  ২. Cloud Server Settings → Server Mode & Enable Domain Name
                </div>
                <div className="text-base font-black text-[#1E1314] mt-0.5">
                  Server Mode: <span className="text-[#EC1C24]">ADMS</span> · Enable Domain Name:{' '}
                  <span className="text-emerald-700">ON</span>
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#FFF8F1] border-2 border-amber-300 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-amber-900">
                  ৩. Cloud Server Settings → Server Address (Domain)
                </div>
                <div className="text-sm font-black text-[#1E1314] mt-0.5 break-all">
                  {detectedDomain}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('domain', detectedDomain)}
                className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-[#1E1314] text-xs font-black flex items-center gap-1 shrink-0"
              >
                {copiedKey === 'domain' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'domain' ? 'কপি হয়েছে' : 'কপি'}</span>
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#FBF6F2] border border-[#E6DCD2] flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[#5E4D4E]">
                  ৪. Cloud Server Settings → Server Port
                </div>
                <div className="text-sm font-black text-[#EC1C24] mt-0.5">
                  HTTPS Port 443 <span className="text-xs font-bold text-emerald-700">(ডোমেইন ও HTTPS: ON থাকলে মেশিন স্বয়ংক্রিয়ভাবে ৪৪৩ পোর্ট নেয়)</span>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-extrabold">
                Auto 443
              </span>
            </div>

            <div className="p-3 rounded-xl bg-slate-900 text-emerald-300 text-xs font-mono break-all flex items-center justify-between gap-2">
              <span>ADMS Push Endpoint: {admsEndpoint}</span>
              <button
                type="button"
                onClick={() => handleCopy('endpoint', admsEndpoint)}
                className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-white text-[11px] font-sans font-bold shrink-0"
              >
                {copiedKey === 'endpoint' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>

        {/* METHOD 2: LOCAL FACTORY PC BRIDGE (DIRECT TO SUPABASE — ZERO BIOTIME NEEDED) */}
        <div className="bg-white rounded-3xl border-2 border-[#E6DCD2] p-6 shadow-sm flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-[#EDE4DC] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black">
                  ২
                </div>
                <div>
                  <h3 className="text-base font-black text-[#1E1314]">
                    {locale === 'bn'
                      ? 'পদ্ধতি ২: ফ্যাক্টরি পিসি লোকাল ব্রিজ (সরাসরি Supabase সিঙ্ক)'
                      : 'Method 2: Factory PC Local LAN Bridge (Direct Supabase)'}
                  </h3>
                  <p className="text-xs font-bold text-[#5E4D4E]">
                    {locale === 'bn'
                      ? 'পুরনো ফার্মওয়্যারে HTTPS কাজ না করলে ফ্যাক্টরি পিসিতে ব্রিজ চালিয়ে সরাসরি Supabase-এ পাঠান'
                      : 'HTTP ADMS fallback on any factory PC — pushes directly to Supabase'}
                  </p>
                </div>
              </div>
              <Server className="w-5 h-5 text-blue-600 shrink-0" />
            </div>

            <ol className="space-y-2.5 text-xs sm:text-sm font-bold text-[#2A1A1B] list-decimal pl-5">
              <li>
                ফ্যাক্টরির যেকোনো Windows/Linux পিসিতে <a href="https://nodejs.org" target="_blank" rel="noreferrer" className="text-blue-600 underline">Node.js (v18+)</a> ইনস্টল করে নিচের বাটন থেকে{' '}
                <code className="px-1.5 py-0.5 rounded bg-[#FBF6F2] border border-[#D9CEC5]">zkteco-charu-bridge.mjs</code> ও{' '}
                <code className="px-1.5 py-0.5 rounded bg-[#FBF6F2] border border-[#D9CEC5]">start-charu-bridge.bat</code> ডাউনলোড করুন।
              </li>
              <li>
                পিসির <code className="px-1.5 py-0.5 rounded bg-slate-100">ipconfig</code> দেখে ZKTeco মেশিনের{' '}
                <span className="text-[#EC1C24]">Cloud Server Settings</span>-এ <strong>Enable Domain Name = OFF</strong>,{' '}
                <strong>Server Address = ঐ পিসির IP</strong> এবং <strong>Server Port = 8580</strong> দিন।
              </li>
              <li>
                পিসিতে <code className="bg-slate-900 text-amber-300 px-2 py-0.5 rounded">start-charu-bridge.bat</code> ডাবল-ক্লিক করে চালালেই প্রতিটি ফিঙ্গার/ফেস পাঞ্চ সরাসরি Supabase-এ চলে আসবে!
              </li>
            </ol>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 leading-relaxed">
              <span className="font-black text-slate-900">💡 সরাসরি Supabase সিঙ্ক:</span> কোনো BioTime বা এক্সট্রা সফটওয়্যার ছাড়াই মেশিন থেকে পাঞ্চ সরাসরি আপনার <strong>Supabase</strong> ডাটাবেজে ও Cloudflare পোর্টালে (<code className="bg-white px-1 border rounded">charuhr.pages.dev</code>) রিয়েল-টাইমে পৌঁছে যাবে।
            </div>
          </div>

          <div className="pt-3 border-t border-[#EDE4DC] flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleDownloadBatLauncher}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-black flex items-center gap-1.5 shadow-sm transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>উইন্ডোজ .bat ডাউনলোড</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadBridgeScript}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black flex items-center gap-2 shadow-sm transition cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>ব্রিজ স্ক্রিপ্ট ডাউনলোড (.mjs)</span>
            </button>
          </div>
        </div>
      </div>

      {/* SAVED HARDWARE PARAMETERS (FROM USER'S 5 PHOTOS) */}
      <form
        onSubmit={handleSaveConfig}
        className="bg-white rounded-3xl border-2 border-[#E6DCD2] p-6 shadow-sm space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EDE4DC] pb-3">
          <div className="flex items-center gap-2.5">
            <Wifi className="w-5 h-5 text-[#EC1C24]" />
            <div>
              <h3 className="text-base font-black text-[#1E1314]">
                {locale === 'bn'
                  ? 'সংরক্ষিত জেডকেটেকো হার্ডওয়্যার কনফিগারেশন (আপনার মেশিনের ছবি অনুযায়ী সেট করা)'
                  : 'Saved ZKTeco Hardware Configuration (Pre-loaded from Your Device)'}
              </h3>
              <p className="text-xs font-bold text-[#5E4D4E]">
                Serial Comm: {formConfig.serialPort} · Baudrate: {formConfig.baudrate} · TimeZone: Asia/Dhaka (UTC+6)
              </p>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-[#EC1C24] hover:bg-[#C4141B] text-white text-xs font-black flex items-center gap-2 shadow-sm transition self-start sm:self-center"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'সেভ হচ্ছে...' : 'কনফিগারেশন আপডেট করুন'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-extrabold text-[#1E1314] mb-1">
              মেশিন ইথারনেট IP (IPv4)
            </label>
            <input
              type="text"
              value={formConfig.ipAddress}
              onChange={e => setFormConfig({ ...formConfig, ipAddress: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FBF6F2] border-2 border-[#D9CEC5] text-sm font-black text-[#1E1314]"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-[#1E1314] mb-1">
              Subnet Mask
            </label>
            <input
              type="text"
              value={formConfig.subnetMask}
              onChange={e => setFormConfig({ ...formConfig, subnetMask: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FBF6F2] border-2 border-[#D9CEC5] text-sm font-bold text-[#1E1314]"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-[#1E1314] mb-1">
              Gateway IP
            </label>
            <input
              type="text"
              value={formConfig.gateway}
              onChange={e => setFormConfig({ ...formConfig, gateway: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FBF6F2] border-2 border-[#D9CEC5] text-sm font-bold text-[#1E1314]"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-[#1E1314] mb-1">
              DNS Server
            </label>
            <input
              type="text"
              value={formConfig.dns}
              onChange={e => setFormConfig({ ...formConfig, dns: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FBF6F2] border-2 border-[#D9CEC5] text-sm font-bold text-[#1E1314]"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-[#1E1314] mb-1">
              Device ID (PC Connection)
            </label>
            <input
              type="number"
              value={formConfig.deviceId}
              onChange={e => setFormConfig({ ...formConfig, deviceId: Number(e.target.value) })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FBF6F2] border-2 border-[#D9CEC5] text-sm font-bold text-[#1E1314]"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-[#1E1314] mb-1">
              TCP COMM Port
            </label>
            <input
              type="number"
              value={formConfig.tcpPort}
              onChange={e => setFormConfig({ ...formConfig, tcpPort: Number(e.target.value) })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FBF6F2] border-2 border-[#D9CEC5] text-sm font-bold text-[#1E1314]"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-[#1E1314] mb-1">
              মেশিনে বর্তমানে থাকা Cloud Server IP
            </label>
            <input
              type="text"
              value={formConfig.currentCloudServerAddress}
              onChange={e =>
                setFormConfig({ ...formConfig, currentCloudServerAddress: e.target.value })
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FBF6F2] border-2 border-[#D9CEC5] text-sm font-bold text-[#1E1314]"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-[#1E1314] mb-1">
              Device Serial Number (SN)
            </label>
            <input
              type="text"
              value={formConfig.serialNumber}
              onChange={e => setFormConfig({ ...formConfig, serialNumber: e.target.value })}
              placeholder="প্রথম কানেকশনে অটো ডিটেক্ট হবে"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FBF6F2] border-2 border-[#D9CEC5] text-sm font-bold text-[#1E1314]"
            />
          </div>
        </div>
      </form>

      {/* LIVE ADMS HEARTBEAT & REAL-TIME PUNCH STREAM MONITOR */}
      <div className="bg-white rounded-3xl border-2 border-[#E6DCD2] p-6 shadow-sm space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#EDE4DC] pb-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <Activity className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black text-[#1E1314]">
                {locale === 'bn'
                  ? 'লাইভ ADMS হার্টবিট ও রিয়েল-টাইম পাঞ্চ মনিটর'
                  : 'Live ADMS Device Heartbeat & Real-Time Punch Stream'}
              </h3>
              <p className="text-xs font-bold text-[#5E4D4E]">
                {locale === 'bn'
                  ? 'মেশিন কানেক্ট হলে প্রতি ১০ সেকেন্ডে হার্টবিট এবং প্রতিটি ফিঙ্গার/ফেস পাঞ্চ সাথে সাথে এখানে জমা হবে'
                  : 'Auto-refreshes every 5s. Incoming ZKTeco ATTLOG punches appear here immediately.'}
              </p>
            </div>
          </div>

          {/* Instant Pipeline Test Controls */}
          <div className="flex flex-wrap items-center gap-2 bg-[#FBF6F2] p-2 rounded-2xl border border-[#E6DCD2]">
            <input
              type="text"
              value={testPin}
              onChange={e => setTestPin(e.target.value)}
              placeholder="Emp ID (e.g. 1001)"
              className="w-28 px-3 py-1.5 rounded-xl bg-white border border-[#D9CEC5] text-xs font-black text-[#1E1314]"
            />
            <select
              value={testVerifyMode}
              onChange={e => setTestVerifyMode(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-xl bg-white border border-[#D9CEC5] text-xs font-bold text-[#1E1314]"
            >
              <option value={15}>Face (15)</option>
              <option value={1}>Fingerprint (1)</option>
              <option value={4}>RFID Card (4)</option>
            </select>
            <button
              type="button"
              onClick={handleSendTestPunch}
              disabled={testing}
              className="px-3.5 py-1.5 rounded-xl bg-[#1E1314] hover:bg-[#EC1C24] text-white text-xs font-black flex items-center gap-1.5 transition"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{testing ? 'পাঠানো হচ্ছে...' : 'টেস্ট ADMS পাঞ্চ'}</span>
            </button>
          </div>
        </div>

        {/* Connected Hardware Devices List */}
        {connectedDevices.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {connectedDevices.map(dev => (
              <div
                key={dev.sn}
                className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-300 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3">
                  <Radio className="w-5 h-5 text-emerald-600 animate-pulse" />
                  <div>
                    <div className="text-sm font-black text-emerald-950">SN: {dev.sn}</div>
                    <div className="text-xs font-bold text-emerald-800">
                      {dev.protocol} · IP: {dev.remoteIp || formConfig.ipAddress}
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-black text-emerald-700">
                    {dev.totalPunchesReceived} পাঞ্চ
                  </div>
                  <div className="text-[11px] font-bold text-emerald-900/70">
                    {new Date(dev.lastHeartbeatAt).toLocaleTimeString()}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Live Punches Table */}
        {livePunches.length === 0 ? (
          <div className="p-8 rounded-2xl bg-[#FBF6F2] border border-dashed border-[#D9CEC5] text-center space-y-2">
            <Fingerprint className="w-9 h-9 text-[#8C7B7C] mx-auto" />
            <div className="text-sm font-black text-[#1E1314]">
              {locale === 'bn'
                ? 'মেশিনের প্রথম পাঞ্চের জন্য সার্ভার প্রস্তুত ও অপেক্ষমাণ...'
                : 'ADMS Server Ready & Listening for Incoming ZKTeco Punches...'}
            </div>
            <p className="text-xs font-bold text-[#5E4D4E] max-w-md mx-auto">
              {locale === 'bn'
                ? 'উপরের "টেস্ট ADMS পাঞ্চ" বাটনে ক্লিক করে এখনই সার্ভার পাইপলাইন যাচাই করুন, অথবা মেশিনে উপরের ডোমেইন/ব্রিজ সেটআপ করে ফিঙ্গার/ফেস পাঞ্চ দিন।'
                : 'Click "Test ADMS Punch" above to verify the ingestion pipeline immediately, or configure your ZKTeco device to begin live syncing.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#E6DCD2] rounded-2xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FBF6F2] text-[#5E4D4E] font-black border-b border-[#E6DCD2]">
                <tr>
                  <th className="p-3">এমপ্লয়ি আইডি (PIN)</th>
                  <th className="p-3">পাঞ্চের সময় (UTC+6)</th>
                  <th className="p-3">ধরণ (Status)</th>
                  <th className="p-3">ভেরিফাই মোড</th>
                  <th className="p-3">মেশিন SN</th>
                  <th className="p-3">সোর্স</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDE4DC]">
                {livePunches.slice(0, 25).map(p => (
                  <tr key={p.id} className="hover:bg-[#FBF6F2]/60">
                    <td className="p-3 font-black text-[#EC1C24]">#{p.pin}</td>
                    <td className="p-3 font-extrabold text-[#1E1314] whitespace-nowrap">
                      {p.punchTime}
                    </td>
                    <td className="p-3 font-bold text-emerald-700">{p.statusLabelBn}</td>
                    <td className="p-3 font-bold text-[#1E1314]">{p.verifyLabelBn}</td>
                    <td className="p-3 font-mono text-[#5E4D4E]">{p.sn}</td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold">
                        {p.source === 'ADMS_CLOUD_PUSH'
                          ? 'ডিরেক্ট ADMS'
                          : p.source === 'LAN_BRIDGE_PUSH'
                          ? 'লোকাল ব্রিজ'
                          : 'ডায়াগনস্টিক টেস্ট'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
