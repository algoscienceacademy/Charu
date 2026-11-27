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

function resolveBaseUrl(req: any): string {
  if (process.env.APP_URL && process.env.APP_URL.trim()) {
    return process.env.APP_URL.trim().replace(/\/+$/, '');
  }
  const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || 'charuhr.vercel.app').split(',')[0].trim();
  const proto = String(req.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();
  return `${proto}://${host}`.replace(/\/+$/, '');
}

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
  if (!cfg.host || !cfg.user || !cfg.pass) {
    return { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
  }
  const recipients = String(toEmail || '')
    .split(/[,;\s]+/)
    .map(s => s.trim())
    .filter(s => s.includes('@'));
  if (recipients.length === 0) {
    return { sent: false, reason: 'NO_VALID_RECIPIENT_EMAIL' };
  }
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: { user: cfg.user, pass: cfg.pass },
  });
  const cleanFrom =
    cfg.from && cfg.from.includes('<') && !cfg.from.startsWith('"')
      ? `"${cfg.from.split('<')[0].trim()}" <${cfg.from.split('<')[1]}`
      : cfg.from || `"Charu Ceramic Industries Ltd." <${cfg.user}>`;

  const info = await transporter.sendMail({
    from: cleanFrom,
    replyTo: cfg.user,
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

function buildCharuCredentialEmail(params: {
  toEmail: string;
  loginEmail: string;
  password: string;
  nameEn: string;
  nameBn: string;
  empId: string;
  role: string;
  deptNameEn: string;
  portalUrl: string;
}) {
  const roleMeta =
    params.role === 'superAdmin'
      ? { title: 'Super Admin', badgeBg: '#EC1C24', badgeText: '#FFFFFF', accessNote: 'Full System Administration, RBAC Control & All Views' }
      : ['hrManager', 'hrExecutive'].includes(params.role)
        ? { title: 'Admin (HR Management)', badgeBg: '#EC1C24', badgeText: '#FFFFFF', accessNote: 'HR Administration, Onboarding, Approvals & Reports' }
        : ['hod', 'supervisor'].includes(params.role)
          ? { title: 'HOD (Head of Department)', badgeBg: '#EA580C', badgeText: '#FFFFFF', accessNote: 'Departmental Supervision, Leave & Late Approvals' }
          : { title: 'Employee', badgeBg: '#0F172A', badgeText: '#FFFFFF', accessNote: 'Personal Attendance, Leave Requests & Self-Service Portal' };

  const roleTitle = roleMeta.title;
  const subject = `Charu Ceramic Industries Ltd. — Your ${roleTitle} Portal Credentials`;
  const textSummary = [
    `CHARU CERAMIC INDUSTRIES LTD.`,
    `Smart HCM & Biometric Attendance Platform`,
    ``,
    `Dear ${params.nameEn}${params.nameBn && params.nameBn !== params.nameEn ? ` (${params.nameBn})` : ''},`,
    `Your official Charu HCM account has been provisioned by System Administration.`,
    ``,
    `Assigned Role : ${roleTitle}`,
    `Employee ID   : ${params.empId}`,
    `Department    : ${params.deptNameEn}`,
    `Login Email   : ${params.loginEmail}`,
    `Password      : ${params.password}`,
    `Portal URL    : ${params.portalUrl}`,
    ``,
    `Access Scope  : ${roleMeta.accessNote}`,
    ``,
    `Please sign in and keep your credentials confidential.`,
    `Regards,`,
    `Human Capital Management — Charu Ceramic Industries Ltd.`,
  ].join('\n');

  const html = `
    <!DOCTYPE html>
    <html>
    <body style="margin:0;padding:0;background-color:#F4EFEA;font-family:'Segoe UI',Arial,Helvetica,sans-serif;color:#1F1617;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F4EFEA;padding:32px 16px;">
        <tr>
          <td align="center">
            <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border-radius:18px;overflow:hidden;border:1px solid #E5DDD5;box-shadow:0 12px 32px rgba(0,0,0,0.08);">
              <tr>
                <td style="background:#0D0D0D;padding:24px 28px;border-bottom:4px solid #EC1C24;">
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                    <tr>
                      <td>
                        <div style="display:inline-block;background:#EC1C24;color:#FFFFFF;font-weight:900;font-size:13px;letter-spacing:1.5px;padding:6px 12px;border-radius:8px;">CHARU HR</div>
                        <h1 style="margin:12px 0 2px;font-size:20px;font-weight:800;letter-spacing:0.6px;color:#FFFFFF;">CHARU CERAMIC INDUSTRIES LTD.</h1>
                        <p style="margin:0;font-size:12px;color:#A1A1AA;">Stylish Living • Smart HCM &amp; Biometric Attendance Portal</p>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
              <tr>
                <td style="padding:28px 28px 12px;">
                  <p style="margin:0 0 10px;font-size:15px;color:#1F1617;">
                    Dear <strong>${params.nameEn}</strong>${params.nameBn && params.nameBn !== params.nameEn ? ` <span style="color:#6B5B5D;">(${params.nameBn})</span>` : ''},
                  </p>
                  <p style="margin:0 0 18px;font-size:13.5px;line-height:1.6;color:#4B3F40;">
                    Welcome to the <strong>Charu Ceramic Industries Ltd.</strong> Human Capital Management system. Your account has been configured by Administration with the following role and login credentials:
                  </p>
                  <div style="margin-bottom:18px;">
                    <span style="display:inline-block;background:${roleMeta.badgeBg};color:${roleMeta.badgeText};font-size:12px;font-weight:800;letter-spacing:0.5px;padding:6px 14px;border-radius:999px;text-transform:uppercase;">
                      Role: ${roleTitle}
                    </span>
                  </div>
                </td>
              </tr>
              <tr>
                <td style="padding:0 28px 20px;">
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#FAF7F4;border:1px solid #E8DFD7;border-radius:14px;padding:6px 18px;">
                    <tr>
                      <td style="padding:10px 0;border-bottom:1px solid #EDE5DD;font-size:12px;color:#78686A;width:38%;">Employee ID</td>
                      <td style="padding:10px 0;border-bottom:1px solid #EDE5DD;font-size:13px;font-weight:700;color:#1F1617;">${params.empId}</td>
                    </tr>
                    <tr>
                      <td style="padding:10px 0;border-bottom:1px solid #EDE5DD;font-size:12px;color:#78686A;">Department</td>
                      <td style="padding:10px 0;border-bottom:1px solid #EDE5DD;font-size:13px;font-weight:600;color:#1F1617;">${params.deptNameEn}</td>
                    </tr>
                    <tr>
                      <td style="padding:10px 0;border-bottom:1px solid #EDE5DD;font-size:12px;color:#78686A;">Access Scope</td>
                      <td style="padding:10px 0;border-bottom:1px solid #EDE5DD;font-size:12px;font-weight:600;color:#4B3F40;">${roleMeta.accessNote}</td>
                    </tr>
                    <tr>
                      <td style="padding:10px 0;border-bottom:1px solid #EDE5DD;font-size:12px;color:#78686A;">Login Email</td>
                      <td style="padding:10px 0;border-bottom:1px solid #EDE5DD;font-size:13px;font-weight:700;color:#0F172A;">${params.loginEmail}</td>
                    </tr>
                    <tr>
                      <td style="padding:12px 0;font-size:12px;color:#78686A;">Password</td>
                      <td style="padding:12px 0;">
                        <span style="display:inline-block;background:#0D0D0D;color:#4ADE80;font-family:'Courier New',monospace;font-size:14px;font-weight:800;letter-spacing:0.8px;padding:6px 12px;border-radius:8px;">
                          ${params.password}
                        </span>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
              <tr>
                <td style="padding:4px 28px 26px;" align="left">
                  <a href="${params.portalUrl}" style="display:inline-block;background:#EC1C24;color:#FFFFFF;text-decoration:none;font-weight:800;font-size:13.5px;padding:13px 26px;border-radius:10px;box-shadow:0 6px 16px rgba(236,28,36,0.28);">
                    Sign In to Charu HCM Portal &rarr;
                  </a>
                </td>
              </tr>
              <tr>
                <td style="background:#FAF7F4;padding:16px 28px;border-top:1px solid #EDE5DD;">
                  <p style="margin:0 0 6px;font-size:11.5px;color:#6B5B5D;">
                    <strong>Security Note:</strong> Please keep these login credentials confidential and do not share them with unauthorized personnel.
                  </p>
                  <p style="margin:0;font-size:11px;color:#9A8C8E;">
                    Sent from: <strong>charuhcm@gmail.com</strong> • Support: <a href="mailto:charuhcm@gmail.com" style="color:#EC1C24;text-decoration:none;">charuhcm@gmail.com</a> • &copy; ${new Date().getFullYear()} Charu Ceramic Industries Ltd.
                  </p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;

  const mailtoUrl = `mailto:${encodeURIComponent(params.toEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(textSummary)}`;
  return { subject, html, textSummary, mailtoUrl };
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const {
      email,
      deliveryEmail,
      password,
      empId,
      nameEn,
      nameBn,
      role = 'employee',
      deptId = 'casting',
      deptNameEn = 'Casting & Moulding',
      deptNameBn = 'কাস্টিং ও মোল্ডিং',
      avatarUrl = '',
      sendEmail = true,
      portalUrl = resolveBaseUrl(req),
    } = body;

    if (!email || !password || String(password).length < 6) {
      return res.status(400).json({ ok: false, error: 'Valid email and password (min 6 chars) are required.' });
    }

    const validRoles = ['superAdmin', 'hrManager', 'hrExecutive', 'hod', 'supervisor', 'employee', 'accounts'];
    const safeRole = validRoles.includes(role) ? role : 'employee';
    const cleanEmail = String(email).trim().toLowerCase();
    const targetDeliveryEmail = String(deliveryEmail || cleanEmail).trim().toLowerCase();
    const safeEmpId = String(empId || Math.floor(20000 + Math.random() * 79999)).trim();

    const existing = await pgPool.query('SELECT id FROM auth.users WHERE email = $1', [cleanEmail]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ ok: false, error: 'A user with this email already exists.' });
    }

    const meta = {
      emp_id: safeEmpId,
      role: safeRole,
      name_en: String(nameEn || cleanEmail.split('@')[0]),
      name_bn: String(nameBn || nameEn || cleanEmail.split('@')[0]),
      dept_id: String(deptId),
      dept_name_en: String(deptNameEn),
      dept_name_bn: String(deptNameBn),
      avatar_url: String(avatarUrl || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80'),
    };

    const created = await pgPool.query(
      `WITH new_user AS (
        INSERT INTO auth.users (
          instance_id, id, aud, role, email, encrypted_password,
          email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
          created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change
        ) VALUES (
          '00000000-0000-0000-0000-000000000000',
          gen_random_uuid(),
          'authenticated',
          'authenticated',
          $1,
          extensions.crypt($2, extensions.gen_salt('bf')),
          now(),
          '{"provider":"email","providers":["email"]}'::jsonb,
          $3::jsonb,
          now(), now(), '', '', '', ''
        )
        RETURNING id, email
      ), new_identity AS (
        INSERT INTO auth.identities (
          id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
        )
        SELECT
          gen_random_uuid(),
          id,
          jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true, 'phone_verified', false),
          'email',
          id::text,
          now(), now(), now()
        FROM new_user
      )
      SELECT id FROM new_user`,
      [cleanEmail, String(password), JSON.stringify(meta)]
    );

    const userId = created.rows[0]?.id;

    const emailPayload = buildCharuCredentialEmail({
      toEmail: targetDeliveryEmail,
      loginEmail: cleanEmail,
      password: String(password),
      nameEn: meta.name_en,
      nameBn: meta.name_bn,
      empId: safeEmpId,
      role: safeRole,
      deptNameEn: meta.dept_name_en,
      portalUrl: portalUrl || resolveBaseUrl(req),
    });

    let emailStatus: { sent: boolean; reason?: string } = { sent: false, reason: 'SKIPPED' };
    if (sendEmail) {
      try {
        emailStatus = await dispatchCharuEmail(
          targetDeliveryEmail,
          emailPayload.subject,
          emailPayload.html,
          emailPayload.textSummary
        );
      } catch (mailErr: any) {
        emailStatus = { sent: false, reason: mailErr?.message || 'SMTP_ERROR' };
      }
    }

    return res.status(200).json({
      ok: true,
      user: {
        uid: userId,
        empId: safeEmpId,
        email: cleanEmail,
        nameEn: meta.name_en,
        nameBn: meta.name_bn,
        role: safeRole,
        deptIds: [String(deptId)],
        deptNameEn: meta.dept_name_en,
        deptNameBn: meta.dept_name_bn,
        avatarUrl: meta.avatar_url,
        locale: 'bn',
        active: true,
      },
      emailDispatch: {
        to: targetDeliveryEmail,
        sent: emailStatus.sent,
        reason: emailStatus.reason,
        mailtoUrl: emailPayload.mailtoUrl,
        textSummary: emailPayload.textSummary,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to create user' });
  }
}
