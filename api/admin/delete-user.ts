import pg from 'pg';

const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://postgres.xalokzyyktudlcruiqmi:Features1514849747@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres';

const pgPool = new pg.Pool({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 3,
});

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'DELETE') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  try {
    const userId = String(
      req.query?.userId ||
        req.query?.id ||
        String(req.url || '')
          .split('?')[0]
          .split('/')
          .filter(Boolean)
          .pop() ||
        ''
    ).trim();

    if (!userId || userId === 'delete-user') {
      return res.status(400).json({ ok: false, error: 'userId is required.' });
    }

    const prof = await pgPool.query('SELECT email, emp_id, avatar_url FROM public.profiles WHERE id = $1', [userId]);
    const storageUrls: string[] = [];
    if (prof.rows[0]) {
      if (prof.rows[0].avatar_url) storageUrls.push(String(prof.rows[0].avatar_url));
      const empRows = await pgPool.query(
        'SELECT photo_url FROM public.employees WHERE emp_id = $1 OR lower(work_email) = lower($2)',
        [prof.rows[0].emp_id, prof.rows[0].email]
      );
      for (const r of empRows.rows) {
        if (r.photo_url) storageUrls.push(String(r.photo_url));
      }
      await pgPool.query('DELETE FROM public.employees WHERE emp_id = $1 OR lower(work_email) = lower($2)', [
        prof.rows[0].emp_id,
        prof.rows[0].email,
      ]);
    }
    for (const url of storageUrls) {
      const m = url.match(/\/storage\/v1\/object\/(?:public|sign)\/(avatars|documents)\/([^?#]+)/i);
      if (m) {
        await pgPool.query('DELETE FROM storage.objects WHERE bucket_id = $1 AND name = $2', [
          m[1].toLowerCase(),
          decodeURIComponent(m[2]).replace(/^\/+/, ''),
        ]).catch(() => {});
      }
    }
    await pgPool.query('DELETE FROM public.profiles WHERE id = $1', [userId]);
    await pgPool.query('DELETE FROM auth.identities WHERE user_id = $1', [userId]);
    await pgPool.query('DELETE FROM auth.users WHERE id = $1', [userId]);

    return res.status(200).json({ ok: true });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to delete user' });
  }
}
