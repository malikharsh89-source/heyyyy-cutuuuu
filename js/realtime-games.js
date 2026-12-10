/* ════════════════════════════════════════════════════════════
   CUTUUU ULTIMATE EDITION — Realtime Couple Game Engine
   js/realtime-games.js
   Enables real-time 2-player play from different locations
   even if both log in with separate OR shared accounts!
   ════════════════════════════════════════════════════════════ */

import {
  supabase,
  getProfile,
  getOtherUserId,
  sendNotification,
  logActivity,
  showToast,
} from './supabase-client.js';

/**
 * Safely execute a Supabase query without throwing on PostgrestBuilder .catch absence
 */
export async function safeQuery(promise) {
  try {
    const res = await promise;
    if (res?.error) console.warn('Supabase warning:', res.error.message);
    return res;
  } catch (err) {
    console.warn('Supabase query error:', err);
    return { data: null, error: err };
  }
}

function getOrCreateClientId() {
  let id = sessionStorage.getItem('cutuuu_client_id');
  if (!id) {
    id = (window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`);
    sessionStorage.setItem('cutuuu_client_id', id);
  }
  return id;
}

/**
 * Create a real-time multiplayer session for any game.
 */
export async function createRealtimeGame({
  gameId,
  gameTitle,
  pagePath,
  user,
  onEvent,
  onStateSync,
  onPartnerPresence,
  onRoleChange,
  getStateSnapshot,
  mountBefore,
}) {
  const clientId = getOrCreateClientId();
  const joinedAt = Date.now();

  const myProfile = await getProfile(user.id);
  const rawName = (
    myProfile?.display_name ||
    user.user_metadata?.display_name ||
    ''
  ).trim();
  const emailLower = (user.email || '').toLowerCase();

  const inferredOwner =
    myProfile?.role === 'owner' ||
    user.user_metadata?.role === 'owner' ||
    rawName.toLowerCase().includes('harsh') ||
    emailLower.includes('harsh');

  let myRole = sessionStorage.getItem('cutuuu_player_role') || (inferredOwner ? 'owner' : 'partner');
  let myName = myRole === 'owner' ? 'Harsh' : 'Cutuuu';
  let myAvatar = myRole === 'owner' ? '❤️' : '💕';

  const partnerId = await getOtherUserId(user.id);
  const partnerProfile = partnerId ? await getProfile(partnerId) : null;
  let partnerName = myRole === 'owner' ? 'Cutuuu' : 'Harsh';
  let partnerAvatar = myRole === 'owner' ? '💕' : '❤️';

  let partnerOnline = false;
  let hasRequestedSync = false;
  const stateFeatureKey = `game_state_${gameId}`;

  function syncNamesFromRole() {
    myName = myRole === 'owner' ? 'Harsh' : 'Cutuuu';
    myAvatar = myRole === 'owner' ? '❤️' : '💕';
    partnerName = myRole === 'owner' ? 'Cutuuu' : 'Harsh';
    partnerAvatar = myRole === 'owner' ? '💕' : '❤️';
  }
  syncNamesFromRole();

  // ── Render Live Couple Bar UI ──
  const bar = document.createElement('div');
  bar.className = 'rt-couple-bar';
  bar.id = 'rtCoupleBar';
  bar.innerHTML = `
    <div class="rt-role-bar">
      <span class="rt-role-label">Playing as:</span>
      <div class="rt-role-pills">
        <button type="button" class="rt-role-pill ${myRole === 'owner' ? 'active' : ''}" data-role="owner">❤️ Harsh</button>
        <button type="button" class="rt-role-pill ${myRole === 'partner' ? 'active' : ''}" data-role="partner">💕 Cutuuu</button>
      </div>
    </div>
    <div class="rt-players-row">
      <div class="rt-player rt-player--me">
        <span class="rt-avatar" id="rtMyAvatar">${myAvatar}</span>
        <div class="rt-player-info">
          <span class="rt-name" id="rtMyName">${escapeHtml(myName)} (You)</span>
          <span class="rt-status rt-status--online">🟢 Online</span>
        </div>
      </div>
      <div class="rt-vs">💞</div>
      <div class="rt-player rt-player--partner" id="rtPartnerBox">
        <span class="rt-avatar" id="rtPartnerAvatar">${partnerAvatar}</span>
        <div class="rt-player-info">
          <span class="rt-name" id="rtPartnerName">${escapeHtml(partnerName)}</span>
          <span class="rt-status rt-status--offline" id="rtPartnerStatus">⚪ Not in game yet</span>
        </div>
      </div>
    </div>
    <div class="rt-actions-row">
      <button type="button" class="rt-invite-btn" id="rtInviteBtn">
        💌 Invite ${escapeHtml(partnerName)} to Play Live
      </button>
      <div class="rt-reactions">
        <button type="button" class="rt-react-btn" data-react="❤️" title="Send Love">❤️</button>
        <button type="button" class="rt-react-btn" data-react="😘" title="Send Kiss">😘</button>
        <button type="button" class="rt-react-btn" data-react="😂" title="Haha">😂</button>
        <button type="button" class="rt-react-btn" data-react="🥺" title="Cute">🥺</button>
        <button type="button" class="rt-react-btn" data-react="🎉" title="Yay!">🎉</button>
      </div>
    </div>
    <div class="rt-live-feed hidden" id="rtLiveFeed"></div>
  `;

  if (mountBefore && mountBefore.parentNode) {
    mountBefore.parentNode.insertBefore(bar, mountBefore);
  } else {
    const container =
      document.querySelector('.wheel-page, .battle-page, .quiz-page, .scratch-page, .gifts-page, .treasure-page') ||
      document.body;
    const target = container.querySelector('.page-subtitle') || container.firstChild;
    if (target && target.nextSibling) {
      container.insertBefore(bar, target.nextSibling);
    } else {
      container.prepend(bar);
    }
  }

  function renderRoleUI() {
    syncNamesFromRole();
    document.getElementById('rtMyAvatar').textContent = myAvatar;
    document.getElementById('rtMyName').textContent = `${myName} (You)`;
    document.getElementById('rtPartnerAvatar').textContent = partnerAvatar;
    document.getElementById('rtPartnerName').textContent = partnerName;
    bar.querySelectorAll('.rt-role-pill').forEach((pill) => {
      pill.classList.toggle('active', pill.dataset.role === myRole);
    });
    updatePartnerUI(partnerOnline);
  }

  function updatePartnerUI(online) {
    partnerOnline = online;
    const statusEl = document.getElementById('rtPartnerStatus');
    const inviteBtn = document.getElementById('rtInviteBtn');
    if (statusEl) {
      statusEl.textContent = online
        ? '🟢 Live here with you!'
        : '⚪ Not in game yet';
      statusEl.className = `rt-status ${online ? 'rt-status--online' : 'rt-status--offline'}`;
    }
    if (inviteBtn) {
      inviteBtn.textContent = online
        ? `🟢 Playing Live with ${partnerName}`
        : `💌 Invite ${partnerName} to Play Live`;
    }
    if (onPartnerPresence) onPartnerPresence(online, partnerProfile);
  }

  function showLiveBanner(text) {
    const feed = document.getElementById('rtLiveFeed');
    if (!feed) return;
    feed.textContent = text;
    feed.classList.remove('hidden');
    clearTimeout(feed._timer);
    feed._timer = setTimeout(() => feed.classList.add('hidden'), 4500);
  }

  function spawnFloatingReaction(emoji, fromName) {
    const floater = document.createElement('div');
    floater.className = 'rt-floating-reaction';
    floater.innerHTML = `<span class="rt-fr-emoji">${emoji}</span><span class="rt-fr-name">${escapeHtml(fromName)}</span>`;
    floater.style.left = `${20 + Math.random() * 60}%`;
    document.body.appendChild(floater);
    setTimeout(() => floater.remove(), 2600);
  }

  // ── Subscribe to Supabase Realtime Channel (keyed by per-tab clientId) ──
  const channel = supabase.channel(`cutuuu-game:${gameId}`, {
    config: {
      broadcast: { self: false },
      presence: { key: clientId },
    },
  });

  async function trackPresence() {
    await channel.track({
      clientId,
      userId: user.id,
      name: myName,
      role: myRole,
      joinedAt,
    });
  }

  async function setRole(newRole, announce = true) {
    if (newRole === myRole) return;
    myRole = newRole;
    sessionStorage.setItem('cutuuu_player_role', newRole);
    renderRoleUI();
    await trackPresence();
    if (onRoleChange) onRoleChange(myRole, myName);
    if (announce) {
      await broadcast('__role_changed__', { role: myRole, name: myName });
      showToast(`Now playing as ${myAvatar} ${myName}!`);
    }
  }

  bar.querySelectorAll('.rt-role-pill').forEach((pill) => {
    pill.addEventListener('click', () => setRole(pill.dataset.role, true));
  });

  channel
    .on('presence', { event: 'sync' }, async () => {
      const state = channel.presenceState();
      const others = [];
      for (const [key, entries] of Object.entries(state)) {
        if (key === clientId) continue;
        if (Array.isArray(entries)) {
          entries.forEach((e) => others.push(e));
        }
      }
      const isHere = others.length > 0;
      if (isHere && !partnerOnline) {
        // Auto-resolve role collision if both joined with the same role
        const collision = others.find((o) => o.role === myRole);
        if (collision && collision.joinedAt < joinedAt) {
          const otherRole = myRole === 'owner' ? 'partner' : 'owner';
          await setRole(otherRole, false);
          showToast(`Auto-set you as ${myAvatar} ${myName} so both can play! 💕`);
        } else {
          showToast(`${partnerName} joined ${gameTitle}! 💕`);
        }

        // Hand off live game state or request it
        if (!hasRequestedSync) {
          hasRequestedSync = true;
          await broadcast('__request_state__', {});
        }
      }
      updatePartnerUI(isHere);
    })
    .on('broadcast', { event: 'game_event' }, ({ payload }) => {
      if (!payload || payload.clientId === clientId) return;

      if (payload.eventName === '__reaction__') {
        spawnFloatingReaction(payload.data.emoji, payload.senderName || partnerName);
        showLiveBanner(`${payload.senderName || partnerName} sent ${payload.data.emoji}`);
        return;
      }
      if (payload.eventName === '__request_state__') {
        if (getStateSnapshot) {
          const snap = getStateSnapshot();
          if (snap) broadcast('__state_handoff__', snap);
        }
        return;
      }
      if (payload.eventName === '__state_handoff__') {
        if (onStateSync && payload.data) onStateSync(payload.data);
        return;
      }
      if (payload.eventName === '__role_changed__') {
        showLiveBanner(`${payload.data.name} switched to ${payload.data.role === 'owner' ? '❤️ Harsh' : '💕 Cutuuu'}`);
        return;
      }
      if (onEvent) {
        onEvent(payload.eventName, payload.data, {
          clientId: payload.clientId,
          senderId: payload.senderId,
          senderName: payload.senderName || partnerName,
          senderRole: payload.senderRole,
        });
      }
    })
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await trackPresence();
      }
    });

  // ── Also listen to DB shared_messages for persistent cross-device sync ──
  let dbChannel = null;
  if (partnerId) {
    dbChannel = supabase
      .channel(`cutuuu-game-db:${gameId}:${clientId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'shared_messages',
          filter: `recipient_id=eq.${user.id}`,
        },
        (payload) => {
          const row = payload.new;
          if (!row || row.feature !== stateFeatureKey) return;
          try {
            const parsed = JSON.parse(row.content);
            if (onStateSync && parsed && !parsed.__event) {
              onStateSync(parsed);
            }
          } catch {}
        }
      )
      .subscribe();
  }

  // ── Reactions ──
  bar.querySelectorAll('.rt-react-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const emoji = btn.dataset.react;
      spawnFloatingReaction(emoji, 'You');
      broadcast('__reaction__', { emoji });
    });
  });

  // ── Invite button ──
  document.getElementById('rtInviteBtn')?.addEventListener('click', async () => {
    const inviteBtn = document.getElementById('rtInviteBtn');
    if (partnerOnline) {
      showToast(`${partnerName} is already here with you! 💕`);
      return;
    }
    if (!partnerId) {
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(window.location.href);
          showToast(`Game link copied! Send it to ${partnerName} on WhatsApp 💌`);
          return;
        } catch {}
      }
      showToast(`Share this page link with ${partnerName} to play live! 💌`, 'info');
      return;
    }
    inviteBtn.disabled = true;
    await safeQuery(
      sendNotification(
        partnerId,
        user.id,
        'quiz',
        `${myName} invited you to play ${gameTitle}! 🎮`,
        `Open ${gameTitle} right now to play together live! 💕`,
        { page: pagePath, gameId }
      )
    );
    await safeQuery(
      logActivity(user.id, 'game_invite', `${myName} ne ${partnerName} ko ${gameTitle} khelne invite kiya 🎮`)
    );
    showToast(`Invite sent to ${partnerName}! 💌`);
    setTimeout(() => {
      inviteBtn.disabled = false;
    }, 3000);
  });

  async function broadcast(eventName, data = {}) {
    await channel.send({
      type: 'broadcast',
      event: 'game_event',
      payload: {
        eventName,
        data,
        clientId,
        senderId: user.id,
        senderName: myName,
        senderRole: myRole,
        ts: Date.now(),
      },
    });
  }

  async function saveSnapshot(stateObj) {
    if (!partnerId) return;
    await safeQuery(
      supabase.from('shared_messages').insert({
        sender_id: user.id,
        recipient_id: partnerId,
        feature: stateFeatureKey,
        content: JSON.stringify(stateObj),
      })
    );
  }

  async function loadLatestSnapshot() {
    const { data } = await safeQuery(
      supabase
        .from('shared_messages')
        .select('*')
        .eq('feature', stateFeatureKey)
        .or(`sender_id.eq.${user.id},recipient_id.eq.${user.id}`)
        .order('created_at', { ascending: false })
        .limit(1)
    );
    if (data && data.length > 0) {
      try {
        return JSON.parse(data[0].content);
      } catch {
        return null;
      }
    }
    return null;
  }

  async function recordScore(gameType, score, maxScore = null, details = {}) {
    await safeQuery(
      supabase.from('game_scores').insert({
        user_id: user.id,
        game_type: gameType,
        score,
        max_score: maxScore,
        details,
      })
    );
  }

  window.addEventListener('beforeunload', () => {
    supabase.removeChannel(channel);
    if (dbChannel) supabase.removeChannel(dbChannel);
  });

  return {
    clientId,
    get myName() { return myName; },
    get myRole() { return myRole; },
    get myAvatar() { return myAvatar; },
    partnerId,
    get partnerName() { return partnerName; },
    get partnerAvatar() { return partnerAvatar; },
    isPartnerOnline: () => partnerOnline,
    setRole,
    broadcast,
    saveSnapshot,
    loadLatestSnapshot,
    recordScore,
    showLiveBanner,
    spawnFloatingReaction,
  };
}

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
