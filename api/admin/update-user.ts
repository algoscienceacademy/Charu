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
    `Your official Charu HCM account has been updated by System Administration.`,
    ``,
    `Assigned Role : ${roleTitle}`,
    `Employee ID   : ${params.empId}`,
    `Department    : ${params.deptNameEn}`,
    `Login Email   : ${params.loginEmail}`,
    `Password      : ${params.password}`,
    `Portal URL    : ${params.portalUrl}`,
    ``,
    `Access Scope  : ${roleMeta.accessNote}`,
  ].join('\n');

  const html = `
    <!DOCTYPE html>
    <html>
    <body style="margin:0;padding:0;background-color:#F4EFEA;font-family:'Segoe UI',Arial,Helvetica,sans-serif;color:#1F1617;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F4EFEA;padding:32px 16px;">
        <tr>
          <td align="center">
            <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border-radius:18px;overflow:hidden;border:1px solid #E5DDD5;">
              <tr>
                <td style="background:#0D0D0D;padding:24px 28px;border-bottom:4px solid #EC1C24;">
                  <div style="display:inline-block;background:#EC1C24;color:#FFFFFF;font-weight:900;font-size:13px;letter-spacing:1.5px;padding:6px 12px;border-radius:8px;">CHARU HR</div>
                  <h1 style="margin:12px 0 2px;font-size:20px;font-weight:800;color:#FFFFFF;">CHARU CERAMIC INDUSTRIES LTD.</h1>
                </td>
              </tr>
              <tr>
                <td style="padding:28px 28px 12px;">
                  <p style="margin:0 0 10px;font-size:15px;">Dear <strong>${params.nameEn}</strong>,</p>
                  <p style="margin:0 0 18px;font-size:13.5px;color:#4B3F40;">Your Charu HCM account details have been updated:</p>
                  <span style="display:inline-block;background:${roleMeta.badgeBg};color:${roleMeta.badgeText};font-size:12px;font-weight:800;padding:6px 14px;border-radius:999px;">Role: ${roleTitle}</span>
                </td>
              </tr>
              <tr>
                <td style="padding:0 28px 20px;">
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#FAF7F4;border:1px solid #E8DFD7;border-radius:14px;padding:6px 18px;">
                    <tr><td style="padding:8px 0;font-size:12px;color:#78686A;">Employee ID</td><td style="padding:8px 0;font-size:13px;font-weight:700;">${params.empId}</td></tr>
                    <tr><td style="padding:8px 0;font-size:12px;color:#78686A;">Department</td><td style="padding:8px 0;font-size:13px;font-weight:600;">${params.deptNameEn}</td></tr>
                    <tr><td style="padding:8px 0;font-size:12px;color:#78686A;">Login Email</td><td style="padding:8px 0;font-size:13px;font-weight:700;">${params.loginEmail}</td></tr>
                    <tr><td style="padding:8px 0;font-size:12px;color:#78686A;">Password</td><td style="padding:8px 0;font-size:13px;font-weight:700;">${params.password}</td></tr>
                  </table>
                </td>
              </tr>
              <tr>
                <td style="padding:4px 28px 26px;">
                  <a href="${params.portalUrl}" style="display:inline-block;background:#EC1C24;color:#FFFFFF;text-decoration:none;font-weight:800;font-size:13.5px;padding:13px 26px;border-radius:10px;">Sign In to Charu HCM Portal &rarr;</a>
                </td>
              </tr>
              <tr>
                <td style="background:#FAF7F4;padding:16px 28px;border-top:1px solid #EDE5DD;">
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
  res.setHeader('Access-Control-Allow-Methods', 'PUT, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'PUT' && req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const {
      uid,
      email,
      deliveryEmail,
      password,
      empId,
      nameEn,
      nameBn,
      role,
      deptId,
      deptNameEn,
      deptNameBn,
      active,
      sendEmail = false,
      portalUrl = resolveBaseUrl(req),
    } = body;

    if (!uid) {
      return res.status(400).json({ ok: false, error: 'User uid is required.' });
    }

    const validRoles = ['superAdmin', 'hrManager', 'hrExecutive', 'hod', 'supervisor', 'employee', 'accounts'];
    const safeRole = validRoles.includes(role) ? role : 'employee';
    const cleanEmail = String(email || '').trim().toLowerCase();

    if (cleanEmail) {
      await pgPool.query('UPDATE auth.users SET email = $1, updated_at = now() WHERE id = $2', [cleanEmail, uid]);
    }
    if (password && String(password).length >= 6) {
      await pgPool.query(
        'UPDATE auth.users SET encrypted_password = extensions.crypt($1, extensions.gen_salt(\'bf\')), updated_at = now() WHERE id = $2',
        [String(password), uid]
      );
    }

    await pgPool.query(
      `UPDATE public.profiles SET
        email = COALESCE(NULLIF($1, ''), email),
        emp_id = COALESCE(NULLIF($2, ''), emp_id),
        name_en = COALESCE(NULLIF($3, ''), name_en),
        name_bn = COALESCE(NULLIF($4, ''), name_bn),
        role = $5,
        dept_ids = COALESCE($6, dept_ids),
        dept_name_en = COALESCE(NULLIF($7, ''), dept_name_en),
        dept_name_bn = COALESCE(NULLIF($8, ''), dept_name_bn),
        active = COALESCE($9, active),
        updated_at = now()
      WHERE id = $10`,
      [
        cleanEmail,
        empId ? String(empId).trim() : '',
        nameEn ? String(nameEn).trim() : '',
        nameBn ? String(nameBn).trim() : '',
        safeRole,
        deptId ? [String(deptId)] : null,
        deptNameEn || '',
        deptNameBn || '',
        typeof active === 'boolean' ? active : null,
        uid,
      ]
    );

    let emailDispatch: any = null;
    if (sendEmail && (deliveryEmail || cleanEmail)) {
      const target = String(deliveryEmail || cleanEmail).trim().toLowerCase();
      const emailPayload = buildCharuCredentialEmail({
        toEmail: target,
        loginEmail: cleanEmail,
        password: password ? String(password) : '(Unchanged — use your existing password)',
        nameEn: String(nameEn || cleanEmail.split('@')[0]),
        nameBn: String(nameBn || nameEn || ''),
        empId: String(empId || ''),
        role: safeRole,
        deptNameEn: String(deptNameEn || ''),
        portalUrl: portalUrl || resolveBaseUrl(req),
      });
      let emailStatus: { sent: boolean; reason?: string } = { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
      try {
        emailStatus = await dispatchCharuEmail(target, emailPayload.subject, emailPayload.html, emailPayload.textSummary);
      } catch (err: any) {
        emailStatus = { sent: false, reason: err?.message || 'SMTP_ERROR' };
      }
      emailDispatch = {
        to: target,
        sent: emailStatus.sent,
        reason: emailStatus.reason,
        mailtoUrl: emailPayload.mailtoUrl,
        textSummary: emailPayload.textSummary,
      };
    }

    return res.status(200).json({ ok: true, emailDispatch });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to update user' });
  }
}
