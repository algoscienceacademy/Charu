import React, { useEffect, useState } from 'react';
import {
  UserPlus,
  Shield,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Users,
  Mail,
  Copy,
  ExternalLink,
  KeyRound,
  Pencil,
  Trash2,
  Settings,
  Send,
  X,
} from 'lucide-react';
import { Locale, Role, UserSession } from '../types';
import { CHARU_FACTORY_SECTIONS, resolveOfficialSection } from '../data/charuSectionsData';
import {
  fetchAllProfiles,
  updateUserProfileRole,
  createAuthUserViaServer,
  updateAuthUserViaServer,
  deleteAuthUserViaServer,
} from '../services/supabaseService';

interface SupabaseUserManagerProps {
  locale: Locale;
  currentUid?: string;
}

export const SupabaseUserManager: React.FC<SupabaseUserManagerProps> = ({ locale, currentUid }) => {
  const isBn = locale === 'bn';
  const [users, setUsers] = useState<UserSession[]>([]);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // SMTP Settings Panel
  const [showSmtp, setShowSmtp] = useState(false);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [smtpHost, setSmtpHost] = useState('smtp.gmail.com');
  const [smtpPort, setSmtpPort] = useState('587');
  const [smtpUser, setSmtpUser] = useState('charuhcm@gmail.com');
  const [smtpPass, setSmtpPass] = useState('');
  const [smtpFrom, setSmtpFrom] = useState('"Charu Ceramic Industries Ltd." <charuhcm@gmail.com>');
  const [smtpTestTo, setSmtpTestTo] = useState('');
  const [savingSmtp, setSavingSmtp] = useState(false);

  // Create / Edit User Form
  const [showForm, setShowForm] = useState(false);
  const formRef = React.useRef<HTMLFormElement>(null);
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [deliveryEmail, setDeliveryEmail] = useState('');
  const [password, setPassword] = useState('');
  const [empId, setEmpId] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [nameBn, setNameBn] = useState('');
  const [role, setRole] = useState<Role>('employee');
  const [deptId, setDeptId] = useState(CHARU_FACTORY_SECTIONS[0].id);
  const [sendEmail, setSendEmail] = useState(true);
  const [savingUser, setSavingUser] = useState(false);

  const [lastEmailDispatch, setLastEmailDispatch] = useState<{
    to: string;
    sent: boolean;
    reason?: string;
    mailtoUrl: string;
    textSummary: string;
  } | null>(null);

  const generatePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$';
    let out = 'Charu#';
    for (let i = 0; i < 6; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    setPassword(out);
  };

  const loadSmtpStatus = async () => {
    try {
      const res = await fetch('/api/admin/smtp-settings');
      const text = await res.text();
      if (!text) return;
      const data = JSON.parse(text);
      if (data.ok) {
        setSmtpConfigured(Boolean(data.configured));
        if (data.host) setSmtpHost(data.host);
        if (data.port) setSmtpPort(String(data.port));
        if (data.user) setSmtpUser(data.user);
        if (data.from) setSmtpFrom(data.from);
      }
    } catch {
      // ignore
    }
  };

  const loadUsers = async () => {
    setLoading(true);
    const list = await fetchAllProfiles();
    setUsers(list);
    setLoading(false);
  };

  useEffect(() => {
    loadUsers();
    loadSmtpStatus();
  }, []);

  const resetForm = () => {
    setEditingUid(null);
    setEmail('');
    setDeliveryEmail('');
    setPassword('');
    setEmpId('');
    setNameEn('');
    setNameBn('');
    setRole('employee');
    setDeptId('casting');
    setSendEmail(true);
    setShowForm(false);
  };

  const openCreateForm = () => {
    resetForm();
    setShowForm(true);
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const openEditForm = (u: UserSession) => {
    setEditingUid(u.uid);
    setEmail(u.email);
    setDeliveryEmail(u.email);
    setPassword('');
    setEmpId(u.empId);
    setNameEn(u.nameEn);
    setNameBn(u.nameBn);
    setRole(u.role);
    const resolved =
      CHARU_FACTORY_SECTIONS.find(s => s.id === u.deptIds?.[0]) ||
      resolveOfficialSection(u.deptNameEn || u.deptIds?.[0] || '') ||
      CHARU_FACTORY_SECTIONS[0];
    setDeptId(resolved.id);
    setSendEmail(true);
    setShowForm(true);
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  };

  const handleSaveSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSmtp(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/admin/smtp-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: smtpHost,
          port: Number(smtpPort) || 587,
          user: smtpUser,
          pass: smtpPass,
          from: smtpFrom,
          testTo: smtpTestTo,
        }),
      });
      const text = await res.text();
      if (!text || !text.trim()) {
        throw new Error(`Empty response from server (HTTP ${res.status}).`);
      }
      let data: any;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(`Backend route returned non-JSON (HTTP ${res.status}). Please check API deployment.`);
      }
      if (!data.ok) throw new Error(data.error || 'Failed to save SMTP');
      setSmtpConfigured(Boolean(data.configured));
      setSmtpPass('');
      if (data.testResult) {
        setStatusMsg(
          data.testResult.sent
            ? { type: 'ok', text: isBn ? `SMTP সংরক্ষিত এবং ${smtpTestTo} এ টেস্ট ইমেইল পাঠানো হয়েছে!` : `SMTP saved and test email sent to ${smtpTestTo}!` }
            : { type: 'err', text: `SMTP saved, but test email failed: ${data.testResult.reason}` }
        );
      } else {
        setStatusMsg({ type: 'ok', text: isBn ? 'SMTP ইমেইল সার্ভার সেটিংস সংরক্ষিত হয়েছে!' : 'SMTP Email settings saved!' });
      }
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: err?.message || 'SMTP save error' });
    } finally {
      setSavingSmtp(false);
    }
  };

  const handleRoleChange = async (userId: string, newRole: Role) => {
    try {
      await updateUserProfileRole(userId, { role: newRole });
      setUsers(prev => prev.map(u => (u.uid === userId ? { ...u, role: newRole } : u)));
      setStatusMsg({
        type: 'ok',
        text: isBn ? 'ব্যবহারকারীর রোল সুপাবেজে আপডেট হয়েছে।' : 'User role updated in Supabase.',
      });
      setTimeout(() => setStatusMsg(null), 2500);
    } catch (e: any) {
      setStatusMsg({ type: 'err', text: e?.message || 'Update failed' });
    }
  };

  const handleDeleteUser = async (u: UserSession) => {
    if (u.uid === currentUid) {
      setStatusMsg({
        type: 'err',
        text: isBn ? 'নিজের চলমান সুপার অ্যাডমিন অ্যাকাউন্ট মুছা যাবে না।' : 'You cannot delete your own active session account.',
      });
      return;
    }
    const confirmed = window.confirm(
      isBn
        ? `আপনি কি নিশ্চিতভাবে ${u.nameEn} (${u.email}) অ্যাকাউন্টটি স্থায়ীভাবে মুছে ফেলতে চান?`
        : `Permanently delete ${u.nameEn} (${u.email}) from Supabase Auth & Profiles?`
    );
    if (!confirmed) return;

    const res = await deleteAuthUserViaServer(u.uid);
    if (!res.ok) {
      setStatusMsg({ type: 'err', text: res.error || 'Delete failed' });
      return;
    }
    setUsers(prev => prev.filter(x => x.uid !== u.uid));
    setStatusMsg({
      type: 'ok',
      text: isBn ? `${u.email} স্থায়ীভাবে মুছে ফেলা হয়েছে।` : `${u.email} deleted permanently.`,
    });
  };

  const handleSubmitUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUser(true);
    setStatusMsg(null);
    setLastEmailDispatch(null);

    const sec =
      CHARU_FACTORY_SECTIONS.find(s => s.id === deptId) ||
      resolveOfficialSection(deptId) ||
      CHARU_FACTORY_SECTIONS[0];

    if (editingUid) {
      const res = await updateAuthUserViaServer({
        uid: editingUid,
        email: email.trim(),
        deliveryEmail: deliveryEmail.trim() || email.trim(),
        password: password.trim() || undefined,
        empId: empId.trim(),
        nameEn: nameEn.trim(),
        nameBn: nameBn.trim() || nameEn.trim(),
        role,
        deptId: sec.id,
        deptNameEn: sec.nameEn,
        deptNameBn: sec.nameBn,
        sendEmail,
      });
      setSavingUser(false);
      if (!res.ok) {
        setStatusMsg({ type: 'err', text: res.error || 'Failed to update user' });
        return;
      }
      if (res.emailDispatch) setLastEmailDispatch(res.emailDispatch);
      resetForm();
      setStatusMsg({
        type: res.emailDispatch && !res.emailDispatch.sent ? 'err' : 'ok',
        text: res.emailDispatch?.sent
          ? isBn
            ? `ইউজার আপডেট হয়েছে এবং ${res.emailDispatch.to} এ চারু সিরামিক ইন্ডাস্ট্রিজের ইমেইল পাঠানো হয়েছে!`
            : `User updated and Charu Ceramic Industries email sent to ${res.emailDispatch.to}!`
          : res.emailDispatch && !res.emailDispatch.sent
            ? isBn
              ? `ইউজার আপডেট হয়েছে, কিন্তু ইমেইল যায়নি (${res.emailDispatch.reason})`
              : `User updated, but email failed: ${res.emailDispatch.reason}`
            : isBn
              ? 'ইউজার সফলভাবে আপডেট হয়েছে!'
              : 'User updated successfully!',
      });
      loadUsers();
      return;
    }

    const res = await createAuthUserViaServer({
      email: email.trim(),
      deliveryEmail: deliveryEmail.trim() || email.trim(),
      password,
      empId: empId.trim() || String(Math.floor(20000 + Math.random() * 79999)),
      nameEn: nameEn.trim() || email.split('@')[0],
      nameBn: nameBn.trim() || nameEn.trim() || email.split('@')[0],
      role,
      deptId: sec.id,
      deptNameEn: sec.nameEn,
      deptNameBn: sec.nameBn,
      sendEmail,
    });

    setSavingUser(false);
    if (!res.ok) {
      setStatusMsg({ type: 'err', text: res.error || 'Failed to create user' });
      return;
    }

    if (res.emailDispatch) {
      setLastEmailDispatch(res.emailDispatch);
    }

    resetForm();
    setStatusMsg({
      type: sendEmail && res.emailDispatch && !res.emailDispatch.sent ? 'err' : 'ok',
      text: res.emailDispatch?.sent
        ? isBn
          ? `ইউজার তৈরি হয়েছে এবং ${res.emailDispatch.to} এ চারু সিরামিক ইন্ডাস্ট্রিজ লিমিটেডের পাসওয়ার্ড ইমেইল পাঠানো হয়েছে!`
          : `User created and Charu Ceramic Industries Ltd. credential email sent to ${res.emailDispatch.to}!`
        : sendEmail && res.emailDispatch && !res.emailDispatch.sent
          ? isBn
            ? `ইউজার তৈরি হয়েছে, কিন্তু ইমেইল যায়নি: ${res.emailDispatch.reason}`
            : `User created, but email failed: ${res.emailDispatch.reason}`
          : isBn
            ? 'নতুন ইউজার ও রোল সফলভাবে তৈরি হয়েছে!'
            : 'New Supabase Auth user & role created!',
    });
    loadUsers();
  };

  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="p-4 sm:p-5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3 bg-gray-50/70">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#EC1C24]/10 text-[#EC1C24] flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-[#2A1A1B]">
              {isBn
                ? 'সুপাবেজ ইউজার ও রোল ম্যানেজমেন্ট (Admin / HOD / Employee)'
                : 'Supabase Auth Users & Role Assignment (Admin / HOD / Employee)'}
            </h3>
            <p className="text-[11px] text-gray-500">
              {isBn
                ? 'Admin, HOD বা Employee তৈরি, এডিট, ডিলিট করুন এবং নির্বাচিত ইমেইলে পাসওয়ার্ড পাঠান'
                : 'Create, edit, or delete Admin, HOD, or Employee accounts & send Charu credential emails'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowSmtp(!showSmtp)}
            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition ${
              smtpConfigured
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>
              {smtpConfigured
                ? isBn ? 'SMTP ইমেইল সক্রিয় ✓' : 'SMTP Connected ✓'
                : isBn ? 'SMTP ইমেইল সেটআপ' : 'Setup SMTP Email'}
            </span>
          </button>

          <button
            onClick={loadUsers}
            className="p-2 rounded-xl border border-gray-200 hover:bg-gray-100 text-gray-600 transition"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={openCreateForm}
            className="px-3.5 py-2 rounded-xl bg-[#0D0D0D] hover:bg-[#2A1A1B] text-white text-xs font-bold flex items-center gap-1.5 transition"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>{isBn ? 'নতুন ইউজার তৈরি' : 'Add Auth User'}</span>
          </button>
        </div>
      </div>

      {/* SMTP Configuration Drawer */}
      {showSmtp && (
        <form onSubmit={handleSaveSmtp} className="p-4 sm:p-5 bg-slate-900 text-white border-b border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-xs font-extrabold text-white flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#EC1C24]" />
                <span>
                  {isBn
                    ? 'চারু সিরামিক ইন্ডাস্ট্রিজ লিমিটেড — SMTP ইমেইল সার্ভার কনফিগারেশন'
                    : 'Charu Ceramic Industries Ltd. — SMTP Email Server Settings'}
                </span>
              </h4>
              <p className="text-[11px] text-white/60 mt-0.5">
                {isBn
                  ? 'Gmail ব্যবহার করলে আপনার Gmail ও ১৬ অক্ষরের Google App Password দিন — সরাসরি ইমেইল চলে যাবে।'
                  : 'For Gmail, use smtp.gmail.com, port 587, your Gmail address, and a 16-char Google App Password.'}
              </p>
            </div>
            <button type="button" onClick={() => setShowSmtp(false)} className="text-white/50 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <input
              type="text"
              required
              value={smtpHost}
              onChange={e => setSmtpHost(e.target.value)}
              placeholder="smtp.gmail.com"
              className="px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs text-white"
            />
            <input
              type="number"
              required
              value={smtpPort}
              onChange={e => setSmtpPort(e.target.value)}
              placeholder="587"
              className="px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs text-white"
            />
            <input
              type="email"
              required
              value={smtpUser}
              onChange={e => setSmtpUser(e.target.value)}
              placeholder="charuhcm@gmail.com"
              className="px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs text-white"
            />
            <input
              type="password"
              name="smtp-app-password"
              autoComplete="new-password"
              value={smtpPass}
              onChange={e => setSmtpPass(e.target.value)}
              placeholder={smtpConfigured ? '•••• (leave blank to keep)' : 'Gmail App Password (16 chars)'}
              className="px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs text-white"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-center">
            <input
              type="text"
              value={smtpFrom}
              onChange={e => setSmtpFrom(e.target.value)}
              placeholder='Charu Ceramic Industries Ltd. <charuhcm@gmail.com>'
              className="px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs text-white"
            />
            <input
              type="email"
              value={smtpTestTo}
              onChange={e => setSmtpTestTo(e.target.value)}
              placeholder={isBn ? 'টেস্ট ইমেইল পাঠানোর ঠিকানা (ঐচ্ছিক)' : 'Optional: Send test email to...'}
              className="px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs text-white"
            />
            <button
              type="submit"
              disabled={savingSmtp}
              className="px-4 py-2 rounded-xl bg-[#EC1C24] hover:bg-[#d1171e] text-white text-xs font-bold disabled:opacity-50"
            >
              {savingSmtp
                ? isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...'
                : isBn ? 'SMTP সংরক্ষণ ও টেস্ট করুন' : 'Save & Test SMTP'}
            </button>
          </div>
        </form>
      )}

      {statusMsg && (
        <div
          className={`mx-4 mt-4 p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              : 'bg-red-50 text-red-700 border border-red-200'
          }`}
        >
          {statusMsg.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {lastEmailDispatch && !lastEmailDispatch.sent && (
        <div className="mx-4 mt-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-2">
          <div className="font-bold text-amber-900 flex items-center gap-1.5">
            <Mail className="w-4 h-4 text-amber-700" />
            <span>
              {isBn
                ? `SMTP কনফিগার না থাকায় (${lastEmailDispatch.to}) ইমেইলে পাঠাতে নিচের বাটন ব্যবহার করুন অথবা উপরে 'SMTP ইমেইল সেটআপ' এ অ্যাপ পাসওয়ার্ড দিন:`
                : `SMTP not configured (${lastEmailDispatch.reason}). Use your email app below or configure SMTP above:`}
            </span>
          </div>
          <pre className="bg-white p-2.5 rounded-lg border border-amber-200 text-[11px] text-gray-700 whitespace-pre-wrap font-mono">
            {lastEmailDispatch.textSummary}
          </pre>
          <div className="flex flex-wrap gap-2">
            <a
              href={lastEmailDispatch.mailtoUrl}
              className="px-3 py-1.5 rounded-lg bg-[#EC1C24] text-white font-bold inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{isBn ? 'ইমেইল অ্যাপে পাঠান' : 'Open in Email App & Send'}</span>
            </a>
            <button
              type="button"
              onClick={() => navigator.clipboard.writeText(lastEmailDispatch.textSummary)}
              className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 font-bold inline-flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{isBn ? 'কপি করুন' : 'Copy Email Text'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Create / Edit User Form Modal / Drawer */}
      {showForm && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            ref={formRef}
            onSubmit={handleSubmitUser}
            autoComplete="off"
            className="w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-gray-200 p-6 space-y-4 my-8 animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-red-50 text-[#EC1C24]">
                  {editingUid ? <Pencil className="w-5 h-5" /> : <UserPlus className="w-5 h-5" />}
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-[#2A1A1B]">
                    {editingUid
                      ? isBn ? 'ইউজার তথ্য ও রোল এডিট করুন' : 'Edit User, Role & Credentials'
                      : isBn ? 'নতুন Admin / HOD / Employee তৈরি করুন' : 'Create New Admin / HOD / Employee'}
                  </h3>
                  <p className="text-[11px] text-gray-500">
                    {isBn ? 'সুপাবেস ডাটাবেজ ও ক্রেডেনশিয়াল আপডেট' : 'Update Supabase authentication & user profile'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={resetForm}
                className="p-1.5 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-bold text-gray-500 mb-1">
                {isBn ? 'লগইন ইমেইল *' : 'Login Email *'}
              </label>
              <input
                type="email"
                name="new-user-login-email"
                autoComplete="off"
                required
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="staff@charuceramic.com"
                className="w-full px-3 py-2 rounded-xl border border-gray-300 text-xs bg-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-gray-500 mb-1">
                {isBn ? 'পাসওয়ার্ড যে ইমেইলে যাবে (ঐচ্ছিক)' : 'Send Password To Email (Optional)'}
              </label>
              <input
                type="email"
                name="new-user-delivery-email"
                autoComplete="off"
                value={deliveryEmail}
                onChange={e => setDeliveryEmail(e.target.value)}
                placeholder={isBn ? 'ফাঁকা রাখলে লগইন ইমেইলে যাবে' : 'Defaults to login email'}
                className="w-full px-3 py-2 rounded-xl border border-gray-300 text-xs bg-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-gray-500 mb-1">
                {editingUid
                  ? isBn ? 'নতুন পাসওয়ার্ড (পরিবর্তন না করলে ফাঁকা রাখুন)' : 'New Password (optional)'
                  : isBn ? 'পাসওয়ার্ড *' : 'Password *'}
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  name="new-user-password"
                  autoComplete="new-password"
                  required={!editingUid}
                  minLength={6}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder={isBn ? 'কমপক্ষে ৬ অক্ষর' : 'Min 6 chars'}
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 text-xs bg-white"
                />
                <button
                  type="button"
                  onClick={generatePassword}
                  className="px-2.5 py-2 rounded-xl bg-gray-200 hover:bg-gray-300 text-gray-700 text-[10px] font-bold shrink-0 flex items-center gap-1"
                  title={isBn ? 'অটো পাসওয়ার্ড তৈরি' : 'Generate Password'}
                >
                  <KeyRound className="w-3 h-3" />
                  <span>Auto</span>
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <input
              type="text"
              value={empId}
              onChange={e => setEmpId(e.target.value)}
              placeholder={isBn ? 'কর্মী আইডি (যেমন: 10055)' : 'Emp ID (e.g. 10055)'}
              className="px-3 py-2 rounded-xl border border-gray-300 text-xs bg-white"
            />
            <input
              type="text"
              required
              value={nameEn}
              onChange={e => setNameEn(e.target.value)}
              placeholder={isBn ? 'নাম (ইংরেজি) *' : 'Full Name (EN) *'}
              className="px-3 py-2 rounded-xl border border-gray-300 text-xs bg-white"
            />
            <input
              type="text"
              value={nameBn}
              onChange={e => setNameBn(e.target.value)}
              placeholder={isBn ? 'নাম (বাংলা)' : 'Full Name (BN)'}
              className="px-3 py-2 rounded-xl border border-gray-300 text-xs bg-white"
            />
            <select
              value={role}
              onChange={e => setRole(e.target.value as Role)}
              className="px-3 py-2 rounded-xl border border-gray-300 text-xs bg-white font-bold"
            >
              <option value="superAdmin">Super Admin</option>
              <option value="gm">General Manager (GM)</option>
              <option value="productionManager">Production Manager (PM)</option>
              <option value="hrManager">HR Manager (Admin)</option>
              <option value="hrExecutive">HR Executive</option>
              <option value="hod">HOD (Department Head)</option>
              <option value="assistantHod">Assistant of HOD</option>
              <option value="supervisor">Supervisor</option>
              <option value="employee">Employee</option>
              <option value="accounts">Accounts</option>
            </select>
            <select
              value={deptId}
              onChange={e => setDeptId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-gray-300 text-xs bg-white font-semibold"
            >
              {CHARU_FACTORY_SECTIONS.map(sec => (
                <option key={sec.id} value={sec.id}>
                  {isBn ? `${sec.nameEn} (${sec.nameBn})` : sec.nameEn}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                checked={sendEmail}
                onChange={e => setSendEmail(e.target.checked)}
                className="rounded border-gray-300 text-[#EC1C24]"
              />
              <span>
                {isBn
                  ? 'চারু সিরামিক ইন্ডাস্ট্রিজ লিমিটেডের ইমেইল টেমপ্লেটে নির্বাচিত ইমেইলে রোল ও পাসওয়ার্ড পাঠান'
                  : 'Send Charu Ceramic Industries Ltd. credential email (with selected Role & Password)'}
              </span>
            </label>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={resetForm}
                className="px-4 py-2 rounded-xl border border-gray-300 text-xs font-bold text-gray-600 hover:bg-gray-100 transition"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={savingUser}
                className="px-5 py-2 rounded-xl bg-[#EC1C24] hover:bg-[#d1171e] text-white text-xs font-bold disabled:opacity-50 transition shadow-md"
              >
                {savingUser
                  ? isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...'
                  : editingUid
                    ? isBn ? 'আপডেট ও ইমেইল পাঠান' : 'Update User'
                    : isBn ? 'ইউজার সংরক্ষণ ও পাঠান' : 'Create User & Send'}
              </button>
            </div>
          </div>
        </form>
        </div>
      )}

      {/* Search Bar by ID / Name / Email */}
      <div className="px-4 py-3 bg-[#FAF6F2] border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <input
            type="text"
            value={userSearchQuery}
            onChange={e => setUserSearchQuery(e.target.value)}
            placeholder={
              isBn
                ? 'আইডি (ID), নাম বা ইমেইল দিয়ে খুঁজুন (যেমন: 4517)...'
                : 'Search by Emp ID, Name or Email (e.g. 4517)...'
            }
            className="w-full px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-bold text-[#2A1A1B] focus:outline-none focus:ring-1 focus:ring-[#EC1C24]"
          />
        </div>
        <span className="text-[11px] font-bold text-gray-500">
          {isBn
            ? `মোট ${users.filter(u => {
                const q = userSearchQuery.trim().toLowerCase();
                if (!q) return true;
                return (
                  (u.empId || '').toLowerCase().includes(q) ||
                  (u.nameEn || '').toLowerCase().includes(q) ||
                  (u.nameBn || '').toLowerCase().includes(q) ||
                  (u.email || '').toLowerCase().includes(q)
                );
              }).length} / ${users.length} জন`
            : `${users.filter(u => {
                const q = userSearchQuery.trim().toLowerCase();
                if (!q) return true;
                return (
                  (u.empId || '').toLowerCase().includes(q) ||
                  (u.nameEn || '').toLowerCase().includes(q) ||
                  (u.nameBn || '').toLowerCase().includes(q) ||
                  (u.email || '').toLowerCase().includes(q)
                );
              }).length} / ${users.length} users`}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-gray-50 text-gray-500 uppercase text-[10px] font-bold border-b border-gray-100">
            <tr>
              <th className="px-4 py-3">{isBn ? 'নাম ও আইডি' : 'User & Emp ID'}</th>
              <th className="px-4 py-3">{isBn ? 'ইমেইল' : 'Email'}</th>
              <th className="px-4 py-3">{isBn ? 'বিভাগ' : 'Department'}</th>
              <th className="px-4 py-3">{isBn ? 'বর্তমান রোল' : 'Assigned Role'}</th>
              <th className="px-4 py-3 text-right">{isBn ? 'অ্যাকশন (এডিট / ইমেইল / ডিলিট)' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {users
              .filter(u => {
                const q = userSearchQuery.trim().toLowerCase();
                if (!q) return true;
                return (
                  (u.empId || '').toLowerCase().includes(q) ||
                  (u.nameEn || '').toLowerCase().includes(q) ||
                  (u.nameBn || '').toLowerCase().includes(q) ||
                  (u.email || '').toLowerCase().includes(q)
                );
              })
              .map(u => (
              <tr key={u.uid} className="hover:bg-gray-50/60">
                <td className="px-4 py-3 font-bold text-[#2A1A1B]">
                  <div>{isBn ? u.nameBn : u.nameEn}</div>
                  <div className="text-[10px] text-gray-400">ID: {u.empId}</div>
                </td>
                <td className="px-4 py-3 text-gray-600">{u.email}</td>
                <td className="px-4 py-3 text-gray-600">
                  {isBn ? u.deptNameBn : u.deptNameEn}
                </td>
                <td className="px-4 py-3">
                  <div className="inline-flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-[#EC1C24]" />
                    <select
                      value={u.role}
                      onChange={e => handleRoleChange(u.uid, e.target.value as Role)}
                      className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white font-bold text-xs text-[#2A1A1B]"
                    >
                      <option value="superAdmin">Super Admin</option>
                      <option value="gm">General Manager (GM)</option>
                      <option value="productionManager">Production Manager (PM)</option>
                      <option value="hrManager">Admin (HR Manager)</option>
                      <option value="hrExecutive">HR Executive</option>
                      <option value="hod">HOD</option>
                      <option value="assistantHod">Assistant of HOD</option>
                      <option value="supervisor">Supervisor</option>
                      <option value="employee">Employee</option>
                      <option value="accounts">Accounts</option>
                    </select>
                  </div>
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditForm(u)}
                      className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-[11px] inline-flex items-center gap-1 transition"
                      title={isBn ? 'এডিট ও ইমেইল পাঠান' : 'Edit & Send Email'}
                    >
                      <Pencil className="w-3 h-3" />
                      <span>{isBn ? 'এডিট' : 'Edit'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(u)}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-[11px] inline-flex items-center gap-1 transition"
                      title={isBn ? 'পাসওয়ার্ড ও ইমেইল পাঠান' : 'Send Email'}
                    >
                      <Send className="w-3 h-3" />
                    </button>
                    {u.uid !== currentUid && (
                      <button
                        type="button"
                        onClick={() => handleDeleteUser(u)}
                        className="px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 font-bold text-[11px] inline-flex items-center gap-1 transition"
                        title={isBn ? 'ইউজার মুছুন' : 'Delete User'}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {!loading && users.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-gray-400">
                  {isBn ? 'কোনো ইউজার পাওয়া যায়নি' : 'No users found'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
