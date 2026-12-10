/* ════════════════════════════════════════════════════════════
   CUTUUU ULTIMATE EDITION — Notification Center
   js/notifications.js
   ════════════════════════════════════════════════════════════ */

import { supabase, sendNotification } from './supabase-client.js';

let notificationSubscription = null;
let currentUserId = null;

/* ── Initialize notifications for a user ── */
export function initNotifications(userId) {
  currentUserId = userId;
  renderBell();
  loadNotifications();
  subscribeToRealtime(userId);
}

/* ── Load notifications from DB ── */
async function loadNotifications() {
  const { data, error } = await supabase
    .from('notifications')
    .select('*, profiles!sender_id(display_name, username)')
    .eq('recipient_id', currentUserId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) { console.error(error); return; }
  renderNotifications(data || []);
  updateBadge(data?.filter(n => !n.is_read).length || 0);
}

/* ── Realtime subscription ── */
function subscribeToRealtime(userId) {
  if (notificationSubscription) {
    supabase.removeChannel(notificationSubscription);
  }

  notificationSubscription = supabase
    .channel(`notifications:${userId}`)
    .on('postgres_changes', {
      event: 'INSERT',
      schema: 'public',
      table: 'notifications',
      filter: `recipient_id=eq.${userId}`,
    }, (payload) => {
      onNewNotification(payload.new);
    })
    .subscribe();
}

/* ── Handle new incoming notification ── */
function onNewNotification(notification) {
  showInAppAlert(notification);
  loadNotifications(); // Refresh list
}

function resolveAppPath(pagePath) {
  if (!pagePath) return null;
  const prefix = window.location.pathname.includes('/pages/') ? '../../' : '';
  return prefix + pagePath;
}

/* ── Show in-app alert (top banner) ── */
function showInAppAlert(notification) {
  const existing = document.getElementById('notif-alert');
  if (existing) existing.remove();

  const targetUrl = resolveAppPath(notification.data?.page);
  const alert = document.createElement('div');
  alert.id = 'notif-alert';
  alert.className = 'notif-alert';
  if (targetUrl) alert.style.cursor = 'pointer';
  alert.innerHTML = `
    <div class="notif-alert-inner">
      <span class="notif-alert-icon">${getNotifIcon(notification.type)}</span>
      <div class="notif-alert-text">
        <strong>${notification.title}</strong>
        ${notification.body ? `<span>${notification.body}</span>` : ''}
      </div>
      <button class="notif-alert-close" onclick="event.stopPropagation();this.parentElement.parentElement.remove()">×</button>
    </div>
  `;
  if (targetUrl) {
    alert.addEventListener('click', () => {
      window.location.href = targetUrl;
    });
  }
  document.body.prepend(alert);

  // Auto-dismiss after 5s
  setTimeout(() => {
    alert.classList.add('notif-alert--out');
    setTimeout(() => alert.remove(), 400);
  }, 5000);
}

/* ── Get icon by type ── */
function getNotifIcon(type) {
  const icons = {
    hug: '🧸',
    coupon: '🎟️',
    mood: '🌸',
    message: '💌',
    gift: '🎁',
    treasure: '🗺️',
    quiz: '💝',
    diary: '📔',
    capsule: '⏳',
    system: '💗',
  };
  return icons[type] || '💗';
}

/* ── Render notification bell ── */
function renderBell() {
  const nav = document.querySelector('.nav, .hub-nav');
  if (!nav || document.getElementById('notif-bell')) return;

  const bell = document.createElement('button');
  bell.id = 'notif-bell';
  bell.className = 'notif-bell';
  bell.innerHTML = `
    🔔
    <span class="notif-badge hidden" id="notif-badge">0</span>
  `;
  bell.addEventListener('click', toggleNotifPanel);
  nav.appendChild(bell);

  // Create panel
  const panel = document.createElement('div');
  panel.id = 'notif-panel';
  panel.className = 'notif-panel hidden';
  panel.innerHTML = `
    <div class="notif-panel-header">
      <h3>Notifications 🔔</h3>
      <button class="notif-mark-all" id="notifMarkAll">Mark all read</button>
    </div>
    <div class="notif-list" id="notif-list">
      <div class="notif-empty">No notifications yet 💗</div>
    </div>
  `;
  document.body.appendChild(panel);

  document.getElementById('notifMarkAll')?.addEventListener('click', markAllRead);

  // Close on outside click
  document.addEventListener('click', (e) => {
    if (!bell.contains(e.target) && !panel.contains(e.target)) {
      panel.classList.add('hidden');
    }
  });
}

/* ── Toggle notification panel ── */
function toggleNotifPanel() {
  const panel = document.getElementById('notif-panel');
  if (!panel) return;
  panel.classList.toggle('hidden');
  if (!panel.classList.contains('hidden')) {
    loadNotifications();
  }
}

/* ── Render notification list ── */
function renderNotifications(notifications) {
  const list = document.getElementById('notif-list');
  if (!list) return;

  if (!notifications.length) {
    list.innerHTML = '<div class="notif-empty">No notifications yet 💗</div>';
    return;
  }

  list.innerHTML = notifications.map(n => `
    <div class="notif-item ${n.is_read ? '' : 'notif-item--unread'}" data-id="${n.id}" data-page="${n.data?.page || ''}" style="${n.data?.page ? 'cursor:pointer;' : ''}">
      <span class="notif-item-icon">${getNotifIcon(n.type)}</span>
      <div class="notif-item-body">
        <div class="notif-item-title">${n.title}</div>
        ${n.body ? `<div class="notif-item-sub">${n.body}</div>` : ''}
        <div class="notif-item-time">${formatTimeAgo(n.created_at)}</div>
      </div>
      ${!n.is_read ? `<button class="notif-read-btn" data-id="${n.id}">✓</button>` : ''}
    </div>
  `).join('');

  // Mark individual as read
  list.querySelectorAll('.notif-read-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      markAsRead(btn.dataset.id);
    });
  });

  // Open game/feature link if notification has data.page
  list.querySelectorAll('.notif-item[data-page]').forEach(item => {
    const page = item.dataset.page;
    if (!page) return;
    item.addEventListener('click', async () => {
      await markAsRead(item.dataset.id);
      window.location.href = resolveAppPath(page);
    });
  });
}

/* ── Update badge count ── */
function updateBadge(count) {
  const badge = document.getElementById('notif-badge');
  if (!badge) return;
  if (count > 0) {
    badge.textContent = count > 9 ? '9+' : count;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

/* ── Mark single notification as read ── */
async function markAsRead(notifId) {
  await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('id', notifId)
    .eq('recipient_id', currentUserId);
  loadNotifications();
}

/* ── Mark all as read ── */
async function markAllRead() {
  await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('recipient_id', currentUserId)
    .eq('is_read', false);
  loadNotifications();
}

/* ── Format time ago ── */
function formatTimeAgo(timestamp) {
  const diff = Date.now() - new Date(timestamp).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1)  return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24)  return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export { sendNotification };
