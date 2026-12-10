/* ════════════════════════════════════════════════════════════
   CUTUUU ULTIMATE EDITION — Authentication Module
   js/auth.js
   ════════════════════════════════════════════════════════════ */

import { supabase } from './supabase-client.js';

function resolveLoginUrl(customPath) {
  if (customPath) return customPath;
  return window.location.pathname.includes('/pages/') ? '../../login.html' : 'login.html';
}

/* ── Sign in with email + password ── */
export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

/* ── Sign up (first-time setup) ── */
export async function signUp(email, password, username, displayName, role) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { username, display_name: displayName, role },
    },
  });
  if (error) throw error;
  return data;
}

/* ── Sign out ── */
export async function signOut(loginPath) {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
  window.location.href = resolveLoginUrl(loginPath);
}

/* ── Require auth — redirect to login if not logged in ── */
export async function requireAuth(loginPath) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    window.location.href = resolveLoginUrl(loginPath);
    return null;
  }
  return session.user;
}

/* ── Get current session ── */
export async function getSession() {
  const { data: { session } } = await supabase.auth.getSession();
  return session;
}

/* ── Auth state change listener ── */
export function onAuthStateChange(callback) {
  return supabase.auth.onAuthStateChange(callback);
}

/* ── Update profile ── */
export async function updateProfile(userId, updates) {
  const { error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', userId);
  if (error) throw error;
}

/* ── Change password ── */
export async function changePassword(newPassword) {
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
}
