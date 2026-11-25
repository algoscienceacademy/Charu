import React, { useState } from 'react';
import { Lock, Mail, Shield, Globe, LogIn, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { CharuLogo } from './CharuLogo';
import { Locale } from '../types';

interface AuthScreenProps {
  locale: Locale;
  onToggleLocale: () => void;
  onAuthSuccess: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  locale,
  onToggleLocale,
  onAuthSuccess,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isBn = locale === 'bn';

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { error: authErr } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (authErr) throw authErr;
      onAuthSuccess();
    } catch (err: any) {
      setError(err?.message || (isBn ? 'ইমেইল বা পাসওয়ার্ড সঠিক নয়' : 'Invalid email or password'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0D0D0D] text-white flex flex-col justify-between p-4 sm:p-8 relative overflow-hidden">
      {/* Subtle Ceramic Red Glow */}
      <div className="absolute -top-40 -right-40 w-96 h-96 bg-[#EC1C24]/20 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-[#FF6B57]/15 rounded-full blur-3xl pointer-events-none" />

      {/* Top Bar */}
      <div className="flex items-center justify-between max-w-5xl w-full mx-auto relative z-10">
        <div className="flex items-center gap-3">
          <CharuLogo variant="on-black" size="md" />
          <div className="hidden sm:block border-l border-white/20 pl-3">
            <div className="text-xs font-extrabold tracking-wider text-white">
              CHARU CERAMIC INDUSTRIES LTD.
            </div>
            <div className="text-[11px] text-white/60">
              {isBn ? 'চারু সিরামিক ইন্ডাস্ট্রিজ লিমিটেড — এইচসিএম পোর্টাল' : 'Charu Ceramic Industries Ltd. — HCM Portal'}
            </div>
          </div>
        </div>

        <button
          onClick={onToggleLocale}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold border border-white/15 transition"
        >
          <Globe className="w-3.5 h-3.5" />
          <span>{isBn ? 'English' : 'বাংলা'}</span>
        </button>
      </div>

      {/* Main Login Card (Login-Only, No Public Signup) */}
      <div className="max-w-md w-full mx-auto my-8 relative z-10">
        <div className="bg-[#161618] border border-white/15 rounded-3xl p-6 sm:p-8 shadow-2xl">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-white">
                {isBn ? 'চারু এইচআর লগইন' : 'Charu HCM Login'}
              </h1>
              <p className="text-xs text-white/60 mt-1">
                {isBn
                  ? 'অ্যাডমিন প্রদত্ত ইমেইল ও পাসওয়ার্ড দিয়ে প্রবেশ করুন'
                  : 'Sign in with your Charu Ceramic Industries credentials'}
              </p>
            </div>
            <div className="w-10 h-10 rounded-2xl bg-[#EC1C24]/20 border border-[#EC1C24]/40 flex items-center justify-center">
              <Shield className="w-5 h-5 text-[#EC1C24]" />
            </div>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-red-200 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleLogin} autoComplete="off" className="space-y-4">
            <div>
              <label className="block text-[11px] font-bold text-white/70 mb-1.5">
                {isBn ? 'ইমেইল অ্যাড্রেস' : 'Email Address'}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  name="charu-email"
                  autoComplete="off"
                  required
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="name@charuceramic.com"
                  className="w-full bg-white/5 border border-white/15 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-white/30 focus:outline-none focus:border-[#EC1C24]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-white/70 mb-1.5">
                {isBn ? 'পাসওয়ার্ড' : 'Password'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="charu-password"
                  autoComplete="new-password"
                  required
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-white/5 border border-white/15 rounded-xl pl-10 pr-11 py-2.5 text-sm text-white placeholder-white/30 focus:outline-none focus:border-[#EC1C24]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(prev => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-white/50 hover:text-white transition p-1"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  title={showPassword ? (isBn ? 'পাসওয়ার্ড লুকান' : 'Hide password') : (isBn ? 'পাসওয়ার্ড দেখুন' : 'Preview password')}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-[#EC1C24] hover:bg-[#d1171e] disabled:opacity-50 text-white font-extrabold text-sm transition shadow-lg shadow-[#EC1C24]/25 flex items-center justify-center gap-2"
            >
              <LogIn className="w-4 h-4" />
              <span>
                {loading
                  ? isBn
                    ? 'যাচাই করা হচ্ছে...'
                    : 'Signing in...'
                  : isBn
                    ? 'লগইন করুন'
                    : 'Sign In'}
              </span>
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-white/10 text-[11px] text-white/50 text-center">
            {isBn
              ? 'নতুন অ্যাকাউন্টের জন্য অ্যাডমিনের সাথে যোগাযোগ করুন।'
              : 'Accounts are provisioned exclusively by System Administration.'}
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="text-center text-[11px] text-white/40 relative z-10">
        Charu Ceramic Industries Ltd. • Supabase Auth & PostgreSQL
      </div>
    </div>
  );
};
