/* ════════════════════════════════════════════════════════════
   CUTUUU ULTIMATE EDITION — Realtime Couple Game Engine
   js/realtime-games.js
   Enables real-time 2-player play from different locations
   using Supabase Realtime (Presence + Broadcast + DB sync)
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

/**
 * Create a real-time multiplayer session for any game.
 *
 * @param {Object} opts
 * @param {string} opts.gameId - unique key, e.g. 'wheel', 'battle_ttt', 'quiz'
 * @param {string} opts.gameTitle - human title for invites, e.g. 'Love Wheel 🎡'
 * @param {string} opts.pagePath - relative path from hub, e.g. 'pages/games/wheel.html'
 * @param {Object} opts.user - Supabase auth user
 * @param {Function} opts.onEvent - (eventName, payload, senderInfo) => void
 * @param {Function} [opts.onStateSync] - (stateObj) => void (called when snapshot loads or arrives)
 * @param {Function} [opts.onPartnerPresence] - (isOnline, partnerProfile) => void
 * @param {HTMLElement} [opts.mountBefore] - element before which the Live Couple Bar mounts
 */
export async function createRealtimeGame({
  gameId,
  gameTitle,
  pagePath,
  user,
  onEvent,
  onStateSync,
  onPartnerPresence,
  mountBefore,
}) {
  const myProfile = await getProfile(user.id);
  const myName =
    myProfile?.display_name ||
    user.user_metadata?.display_name ||
    (myProfile?.role === 'owner' ? 'Harsh' : 'Cutuuu');
  const myRole =
    myProfile?.role ||
    (myName.toLowerCase().includes('harsh') ? 'owner' : 'partner');
  const myAvatar = myRole === 'owner' ? '❤️' : '💕';

  const partnerId = await getOtherUserId(user.id);
  let partnerProfile = partnerId ? await getProfile(partnerId) : null;
  const partnerName =
    partnerProfile?.display_name || (myRole === 'owner' ? 'Cutuuu' : 'Harsh');
  const partnerAvatar = myRole === 'owner' ? '💕' : '❤️';

  let partnerOnline = false;
  const stateFeatureKey = `game_state_${gameId}`;

  // ── Render Live Couple Bar UI ──
  const bar = document.createElement('div');
  bar.className = 'rt-couple-bar';
  bar.id = 'rtCoupleBar';
  bar.innerHTML = `
    <div class="rt-players-row">
      <div class="rt-player rt-player--me">
        <span class="rt-avatar">${myAvatar}</span>
        <div class="rt-player-info">
          <span class="rt-name">${escapeHtml(myName)} (You)</span>
          <span class="rt-status rt-status--online">🟢 Online</span>
        </div>
      </div>
      <div class="rt-vs">💞</div>
      <div class="rt-player rt-player--partner" id="rtPartnerBox">
        <span class="rt-avatar">${partnerAvatar}</span>
        <div class="rt-player-info">
          <span class="rt-name">${escapeHtml(partnerName)}</span>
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

  // ── Subscribe to Supabase Realtime Channel ──
  const channel = supabase.channel(`cutuuu-game:${gameId}`, {
    config: {
      broadcast: { self: false },
      presence: { key: user.id },
    },
  });

  channel
    .on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState();
      const otherKeys = Object.keys(state).filter((k) => k !== user.id);
      const isHere = otherKeys.length > 0;
      if (isHere && !partnerOnline) {
        showToast(`${partnerName} joined ${gameTitle}! 💕`);
      }
      updatePartnerUI(isHere);
    })
    .on('broadcast', { event: 'game_event' }, ({ payload }) => {
      if (!payload || payload.senderId === user.id) return;
      if (payload.eventName === '__reaction__') {
        spawnFloatingReaction(payload.data.emoji, payload.senderName || partnerName);
        showLiveBanner(`${payload.senderName || partnerName} sent ${payload.data.emoji}`);
        return;
      }
      if (payload.eventName === '__ping_sync__' && onStateSync && payload.data) {
        onStateSync(payload.data);
        return;
      }
      if (onEvent) {
        onEvent(payload.eventName, payload.data, {
          senderId: payload.senderId,
          senderName: payload.senderName || partnerName,
          senderRole: payload.senderRole,
        });
      }
    })
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await channel.track({
          userId: user.id,
          name: myName,
          role: myRole,
          joinedAt: new Date().toISOString(),
        });
      }
    });

  // ── Also listen to DB shared_messages for persistent cross-device sync ──
  let dbChannel = null;
  if (partnerId) {
    dbChannel = supabase
      .channel(`cutuuu-game-db:${gameId}:${user.id}`)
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
            if (parsed?.__event && onEvent) {
              onEvent(parsed.__event, parsed.data, {
                senderId: row.sender_id,
                senderName: partnerName,
                fromDb: true,
              });
            } else if (onStateSync && parsed) {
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
      showToast(`${partnerName}'s account hasn't signed up yet! Ask them to sign up on Login page 🌸`, 'info');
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

  /**
   * Broadcast an instant real-time event to partner
   */
  async function broadcast(eventName, data = {}) {
    await channel.send({
      type: 'broadcast',
      event: 'game_event',
      payload: {
        eventName,
        data,
        senderId: user.id,
        senderName: myName,
        senderRole: myRole,
        ts: Date.now(),
      },
    });
  }

  /**
   * Persist latest game state snapshot into shared_messages so even if partner
   * opens later or refreshes, they get the exact latest state.
   */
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

  /**
   * Load the latest saved snapshot between the two users
   */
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

  /**
   * Save game score cleanly
   */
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
    myName,
    myRole,
    myAvatar,
    partnerId,
    partnerName,
    partnerAvatar,
    isPartnerOnline: () => partnerOnline,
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
