/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Charu HCM — Employee Avatar & Default Logo Fallback Helper
 */

export const DEFAULT_AVATAR_URL = './assets/charu-default-avatar.png';

/**
 * Returns true if the URL is empty or points to a legacy demo placeholder (e.g., Unsplash)
 * or the default Charu black-background logo avatar.
 */
export function isDemoAvatarUrl(url?: string | null): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.includes('images.unsplash.com')) return true;
  if (trimmed === DEFAULT_AVATAR_URL || trimmed.endsWith('/charu-default-avatar.png')) return true;
  return false;
}

/**
 * Resolves an employee's or user's profile image URL.
 * Preserves uploaded photos (Supabase Storage, data URLs, custom images)
 * and falls back to the Charu black-background logo for missing or legacy demo photos.
 */
export function resolveEmployeeAvatar(url?: string | null): string {
  if (!url || !url.trim() || url.includes('images.unsplash.com')) {
    return DEFAULT_AVATAR_URL;
  }
  return url;
}

/**
 * Attaches a one-shot image error handler that swaps broken avatar images
 * to the Charu black-background logo.
 */
export function handleAvatarError(e: React.SyntheticEvent<HTMLImageElement>): void {
  const img = e.currentTarget;
  if (!img.dataset.fallbackApplied) {
    img.dataset.fallbackApplied = '1';
    img.src = DEFAULT_AVATAR_URL;
  }
}

