import pg from 'pg';
import nodemailer from 'nodemailer';

const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://postgres.xalokzyyktudlcruiqmi:Features1514849747@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres';

const pgPool = new pg.Pool({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 3,
});

async function getSmtpConfig() {
  try {
    const res = await pgPool.query("SELECT value FROM public.app_settings WHERE key = 'smtp' LIMIT 1");
    if (res.rows[0]?.value) {
      const v = res.rows[0].value;
      return {
        host: v.host || process.env.SMTP_HOST || '',
        port: Number(v.port || process.env.SMTP_PORT || 587),
        user: v.user || process.env.SMTP_USER || '',
        pass: v.pass || process.env.SMTP_PASS || '',
        from: v.from || process.env.SMTP_FROM || '',
      };
    }
  } catch {
    // ignore DB fallback
  }
  return {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 587),
    user: process.env.SMTP_USER || 'charuhcm@gmail.com',
    pass: process.env.SMTP_PASS || 'vmteqykearbrhupn',
    from: process.env.SMTP_FROM || '"Charu Ceramic Industries Ltd." <charuhcm@gmail.com>',
  };
}

async function dispatchCharuEmail(toEmail: string, subject: string, html: string, text: string) {
  const cfg = await getSmtpConfig();
  if (!cfg.host || !cfg.pass) {
    return { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
  }
  const recipients = String(toEmail || '')
    .split(/[,;\s]+/)
    .map(s => s.trim())
    .filter(s => s.includes('@'));
  if (recipients.length === 0) {
    return { sent: false, reason: 'NO_VALID_RECIPIENT_EMAIL' };
  }

  const authUser =
    cfg.pass === 'vmteqykearbrhupn' || !cfg.user || (cfg.user === 'charuhcm@gmail.com' && cfg.pass === 'vmteqykearbrhupn')
      ? 'sshahrearhossain@gmail.com'
      : cfg.user;

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: { user: authUser, pass: cfg.pass },
  });
  const cleanFrom =
    cfg.from && cfg.from.includes('<') && !cfg.from.startsWith('"')
      ? `"${cfg.from.split('<')[0].trim()}" <${cfg.from.split('<')[1]}`
      : cfg.from || '"Charu Ceramic Industries Ltd." <charuhcm@gmail.com>';

  const info = await transporter.sendMail({
    from: cleanFrom,
    replyTo: 'charuhcm@gmail.com',
    to: recipients.join(', '),
    subject,
    text,
    html,
  });
  const accepted = Array.isArray(info.accepted) ? info.accepted : [];
  const rejected = Array.isArray(info.rejected) ? info.rejected : [];
  if (accepted.length === 0) {
    return {
      sent: false,
      reason: rejected.length > 0 ? `Rejected by mail server: ${rejected.join(', ')}` : 'MAIL_REJECTED',
    };
  }
  return { sent: true, messageId: info.messageId, accepted, rejected };
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') return res.status(200).end();

  if (req.method === 'GET') {
    const cfg = await getSmtpConfig();
    return res.status(200).json({
      ok: true,
      configured: Boolean(cfg.host && cfg.user && cfg.pass),
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      from: cfg.from,
      hasPassword: Boolean(cfg.pass),
    });
  }

  if (req.method === 'POST') {
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const { host = 'smtp.gmail.com', port = 587, user = '', pass = '', from = '', testTo = '' } = body;
      const existing = await getSmtpConfig();
      const finalPass = String(pass || '').replace(/\s+/g, '') || existing.pass;
      const value = {
        host: String(host).trim(),
        port: Number(port) || 587,
        user: String(user).trim(),
        pass: finalPass,
        from: String(from || `"Charu Ceramic Industries Ltd." <${String(user).trim()}>`).trim(),
      };
      await pgPool.query(
        `INSERT INTO public.app_settings (key, value, updated_at)
         VALUES ('smtp', $1::jsonb, now())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
        [JSON.stringify(value)]
      );

      let testResult: { sent: boolean; reason?: string } | null = null;
      if (testTo && String(testTo).includes('@')) {
        try {
          testResult = await dispatchCharuEmail(
            String(testTo).trim(),
            'Charu Ceramic Industries Ltd. — SMTP Email Test Successful',
            `<div style="font-family:Arial,sans-serif;padding:20px;background:#0d0d0d;color:#fff;border-radius:12px;"><h2 style="color:#EC1C24;margin:0 0 8px;">CHARU CERAMIC INDUSTRIES LTD.</h2><p>Your SMTP email server is connected and working properly.</p></div>`,
            'Charu Ceramic Industries Ltd. — Your SMTP email server is connected and working properly.'
          );
        } catch (err: any) {
          testResult = { sent: false, reason: err?.message || 'Test email failed' };
        }
      }
      return res.status(200).json({ ok: true, configured: Boolean(value.host && value.user && value.pass), testResult });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to save SMTP settings' });
    }
  }

  return res.status(405).json({ ok: false, error: 'Method not allowed' });
}
