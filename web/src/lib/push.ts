'use client';

import { apiFetch } from './api';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function getPushStatus(): Promise<{
  supported: boolean;
  serverEnabled: boolean;
  subscribed: boolean;
  permission: NotificationPermission | 'unsupported';
}> {
  if (!isPushSupported()) {
    return { supported: false, serverEnabled: false, subscribed: false, permission: 'unsupported' };
  }

  let serverEnabled = false;
  try {
    const info = await apiFetch<{ enabled: boolean; publicKey: string | null }>('/api/push/public-key');
    serverEnabled = info.enabled;
  } catch {
    serverEnabled = false;
  }

  let subscribed = false;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    if (reg) {
      const sub = await reg.pushManager.getSubscription();
      subscribed = Boolean(sub);
    }
  } catch {
    subscribed = false;
  }

  return {
    supported: true,
    serverEnabled,
    subscribed,
    permission: Notification.permission,
  };
}

export async function subscribeToPush(): Promise<void> {
  if (!isPushSupported()) {
    throw new Error('This browser does not support push notifications.');
  }
  const info = await apiFetch<{ enabled: boolean; publicKey: string | null }>('/api/push/public-key');
  if (!info.enabled || !info.publicKey) {
    throw new Error('Push notifications are not enabled on the server yet (missing VAPID keys).');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Notifications were blocked. Allow them in your browser settings.');
  }

  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const keyBytes = urlBase64ToUint8Array(info.publicKey);
    const keyBuf = new ArrayBuffer(keyBytes.byteLength);
    new Uint8Array(keyBuf).set(keyBytes);
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBuf,
    });
  }

  await apiFetch('/api/push/subscribe', {
    method: 'POST',
    body: JSON.stringify(sub.toJSON()),
  });
}

export async function unsubscribeFromPush(): Promise<void> {
  if (!isPushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration('/sw.js');
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (sub) {
    await apiFetch('/api/push/unsubscribe', {
      method: 'DELETE',
      body: JSON.stringify({ endpoint: sub.endpoint }),
    }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
}
