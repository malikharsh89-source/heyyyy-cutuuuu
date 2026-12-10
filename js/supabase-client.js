/* ════════════════════════════════════════════════════════════
   CUTUUU ULTIMATE EDITION — Supabase Client
   js/supabase-client.js
   ════════════════════════════════════════════════════════════ */

const SUPABASE_URL  = 'https://xvqpafstggnwtwppxnal.supabase.co';
const SUPABASE_ANON = 'sb_publishable_kXy3ZRzTVPl3-f_FPFYXUQ_7cWNqZVE';

// Import Supabase from CDN (loaded via <script type="module"> in HTML)
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON, {
  auth: {
    persistSession:   true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  realtime: {
    params: { eventsPerSecond: 10 },
  },
});

/* ── Helper: get current user (cached) ── */
export async function getCurrentUser() {
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

/* ── Helper: get profile ── */
export async function getProfile(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();
  if (error) console.warn('Profile fetch warning:', error.message);
  return data || null;
}

/* ── Helper: get other user's ID (safe even if >2 rows exist) ── */
export async function getOtherUserId(myId) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id')
    .neq('id', myId)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error || !data?.length) return null;
  return data[0]?.id || null;
}

/* ── Helper: log activity ── */
export async function logActivity(actorId, actionType, actionLabel, details = {}) {
  await supabase.from('activity_feed').insert({
    actor_id: actorId,
    action_type: actionType,
    action_label: actionLabel,
    details,
  });
}

/* ── Helper: send notification ── */
export async function sendNotification(recipientId, senderId, type, title, body, data = {}) {
  const { error } = await supabase.from('notifications').insert({
    recipient_id: recipientId,
    sender_id: senderId,
    type,
    title,
    body,
    data,
  });
  if (error) console.error('Notification send error:', error);
}

/* ── Helper: show toast message ── */
export function showToast(message, type = 'success') {
  const existing = document.getElementById('cutuuu-toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'cutuuu-toast';
  toast.className = `cutuuu-toast cutuuu-toast--${type}`;
  toast.innerHTML = `
    <span class="toast-icon">${type === 'success' ? '✅' : type === 'error' ? '❌' : 'ℹ️'}</span>
    <span class="toast-msg">${message}</span>
  `;
  document.body.appendChild(toast);

  requestAnimationFrame(() => toast.classList.add('toast-visible'));
  setTimeout(() => {
    toast.classList.remove('toast-visible');
    setTimeout(() => toast.remove(), 400);
  }, 3200);
}

/* ── Helper: loading state ── */
export function setLoading(btn, isLoading, originalText) {
  if (!btn) return;
  btn.disabled = isLoading;
  btn.textContent = isLoading ? 'Loading... ⏳' : originalText;
}
