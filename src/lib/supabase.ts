import { createClient } from '@supabase/supabase-js';

// Read URL & Key from Vite env, or dynamically from Electron bridge / .env
const electronEnvUrl = typeof window !== 'undefined' && (window as any).electronAPI?.getEnv ? (window as any).electronAPI.getEnv('VITE_SUPABASE_URL') || (window as any).electronAPI.getEnv('SUPABASE_URL') : '';
const electronEnvKey = typeof window !== 'undefined' && (window as any).electronAPI?.getEnv ? (window as any).electronAPI.getEnv('VITE_SUPABASE_ANON_KEY') || (window as any).electronAPI.getEnv('SUPABASE_ANON_KEY') : '';

const supabaseUrl =
  electronEnvUrl || import.meta.env.VITE_SUPABASE_URL || 'https://xalokzyyktudlcruiqmi.supabase.co';
const supabaseAnonKey =
  electronEnvKey || import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_SLP5jQhE39TLGcUDvu2Y2w_Bv0aETOT';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: typeof window !== 'undefined' ? window.sessionStorage : undefined,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
    reconnectAfterMs: (tries: number) => {
      if (tries >= 2) return 60000;
      return [1500, 4000][tries] || 4000;
    },
  },
});

/**
 * Subscribe to Supabase Realtime tables with automatic graceful fallback to
 * periodic HTTPS polling if the browser/network blocks or drops WebSockets.
 * Prevents infinite WebSocket reconnect console errors.
 */
export function subscribeWithPollingFallback(
  channelName: string,
  tables: Array<{ table: string; event?: '*' | 'INSERT' | 'UPDATE' | 'DELETE'; onChange: () => void }>,
  onFallbackPoll: () => void,
  pollIntervalMs = 25000
): () => void {
  let disposed = false;
  let errorCount = 0;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let activeChannel: ReturnType<typeof supabase.channel> | null = null;

  const startPollingFallback = () => {
    if (disposed || pollTimer) return;
    pollTimer = setInterval(() => {
      if (!disposed && (typeof document === 'undefined' || document.visibilityState === 'visible')) {
        onFallbackPoll();
      }
    }, pollIntervalMs);
  };

  try {
    let ch = supabase.channel(channelName);
    for (const item of tables) {
      ch = ch.on(
        'postgres_changes',
        { event: item.event || '*', schema: 'public', table: item.table },
        () => {
          if (!disposed) item.onChange();
        }
      );
    }

    activeChannel = ch.subscribe(status => {
      if (disposed) return;
      if (status === 'SUBSCRIBED') {
        errorCount = 0;
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        errorCount += 1;
        if (errorCount >= 2 && activeChannel) {
          const chToRemove = activeChannel;
          activeChannel = null;
          supabase.removeChannel(chToRemove).catch(() => {});
          if (supabase.getChannels().length === 0) {
            supabase.realtime.disconnect();
          }
          startPollingFallback();
        }
      }
    });
  } catch {
    startPollingFallback();
  }

  return () => {
    disposed = true;
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (activeChannel) {
      const chToRemove = activeChannel;
      activeChannel = null;
      supabase.removeChannel(chToRemove).catch(() => {});
    }
  };
}

/**
 * Upload a File or base64 data URL to Supabase Storage ('avatars' or 'documents')
 * and return its public URL.
 */
export async function uploadFileToStorage(
  bucket: 'avatars' | 'documents',
  filePath: string,
  fileOrDataUrl: File | Blob | string
): Promise<string> {
  let payload: Blob | File;
  let contentType = 'application/octet-stream';

  if (typeof fileOrDataUrl === 'string') {
    if (!fileOrDataUrl.startsWith('data:')) {
      return fileOrDataUrl; // Already a URL
    }
    const [header, b64] = fileOrDataUrl.split(',');
    const mimeMatch = header.match(/data:([^;]+);/);
    contentType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    payload = new Blob([bytes], { type: contentType });
  } else {
    payload = fileOrDataUrl;
    if (fileOrDataUrl instanceof File && fileOrDataUrl.type) {
      contentType = fileOrDataUrl.type;
    }
  }

  const cleanPath = filePath.replace(/^\/+/, '');
  const { error } = await supabase.storage.from(bucket).upload(cleanPath, payload, {
    contentType,
    upsert: true,
  });

  if (error) {
    throw error;
  }

  const { data } = supabase.storage.from(bucket).getPublicUrl(cleanPath);
  return data.publicUrl;
}

/**
 * Extract { bucket, path } from a Supabase Storage public/signed URL.
 */
export function extractStorageLocation(
  urlOrPath: string
): { bucket: 'avatars' | 'documents'; path: string } | null {
  if (!urlOrPath || urlOrPath.startsWith('data:')) return null;
  const match = urlOrPath.match(/\/storage\/v1\/object\/(?:public|sign)\/(avatars|documents)\/([^?#]+)/i);
  if (match) {
    return {
      bucket: match[1].toLowerCase() as 'avatars' | 'documents',
      path: decodeURIComponent(match[2]).replace(/^\/+/, ''),
    };
  }
  return null;
}

/**
 * Delete a file from Supabase Storage by its public URL or explicit bucket+path.
 * Safely no-ops for external placeholder URLs (e.g., Unsplash) or data URLs.
 */
export async function deleteFileFromStorage(
  urlOrPath: string,
  defaultBucket: 'avatars' | 'documents' = 'avatars'
): Promise<boolean> {
  if (!urlOrPath || urlOrPath.startsWith('data:')) return false;

  const extracted = extractStorageLocation(urlOrPath);
  let bucket: 'avatars' | 'documents' = defaultBucket;
  let cleanPath = '';

  if (extracted) {
    bucket = extracted.bucket;
    cleanPath = extracted.path;
  } else if (!/^https?:\/\//i.test(urlOrPath)) {
    cleanPath = urlOrPath.replace(/^\/+/, '');
  } else {
    return false; // External URL (not Supabase Storage)
  }

  if (!cleanPath) return false;

  const { error } = await supabase.storage.from(bucket).remove([cleanPath]);
  if (error) {
    console.warn('Supabase storage delete note:', error.message);
    return false;
  }
  return true;
}
