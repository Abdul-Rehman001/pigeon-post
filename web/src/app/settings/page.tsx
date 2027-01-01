'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { GAME_CONFIG, type CarrierId, type ThemeMode } from '@/lib/config';
import { useApp } from '@/context/AppContext';
import { getPushStatus, subscribeToPush, unsubscribeFromPush } from '@/lib/push';
import { playArrive, playOpen, playSend, playStamp, playTap } from '@/lib/sound';
import type { InviteItem } from '@/lib/types';
import { TopBar } from '@/components/TopBar';
import { AvatarSprite } from '@/components/Sprite';
import { EncryptionUnlockBanner } from '@/components/EncryptionUnlockBanner';

export default function SettingsPage() {
  const { user, privateKeyJwk, loading, themeMode, timePhase, updateSettings, setThemeMode } = useApp();
  const router = useRouter();
  const [invites, setInvites] = useState<InviteItem[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Push notification state
  const [pushState, setPushState] = useState<{
    supported: boolean;
    serverEnabled: boolean;
    subscribed: boolean;
    permission: NotificationPermission | 'unsupported';
  }>({ supported: false, serverEnabled: false, subscribed: false, permission: 'unsupported' });
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace('/');
  }, [loading, user, router]);

  const loadInvites = useCallback(async () => {
    if (!user) return;
    try {
      const data = await apiFetch<{ invites: InviteItem[] }>('/api/invites');
      setInvites(data.invites);
    } catch {
      // ignore
    }
  }, [user]);

  const refreshPush = useCallback(async () => {
    const status = await getPushStatus();
    setPushState(status);
  }, []);

  useEffect(() => {
    void loadInvites();
    void refreshPush();
  }, [loadInvites, refreshPush]);

  if (loading || !user) return null;

  const flash = (msg: string) => {
    setError('');
    setNotice(msg);
    setTimeout(() => setNotice(''), 3000);
  };

  const handleAvatar = async (id: string) => {
    try {
      await updateSettings({ avatar: id });
      playTap(user.soundEnabled);
      flash('Avatar updated!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update avatar.');
    }
  };

  const handleTheme = async (mode: ThemeMode) => {
    try {
      await setThemeMode(mode);
      playTap(user.soundEnabled);
      flash(mode === 'auto' ? `Sky follows local time (now ${timePhase}).` : `Switched to ${mode} mode.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update theme.');
    }
  };

  const handleEnablePush = async () => {
    setError('');
    setPushBusy(true);
    try {
      await subscribeToPush();
      await refreshPush();
      flash('Push notifications enabled for this device!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not enable push notifications.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setError('');
    setPushBusy(true);
    try {
      await unsubscribeFromPush();
      await refreshPush();
      flash('Push notifications turned off.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not disable push notifications.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestPush = async () => {
    setError('');
    setPushBusy(true);
    try {
      const res = await apiFetch<{ sent: number }>('/api/push/test', { method: 'POST' });
      flash(res.sent > 0 ? 'Test notification sent!' : 'No active device subscribed yet.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send test push.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      playTap(user.soundEnabled);
      flash(`Copied ${label}!`);
    } catch {
      flash(`${label}: ${text}`);
    }
  };

  const inviteUrl = (code: string) =>
    typeof window === 'undefined' ? `/?invite=${encodeURIComponent(code)}` : `${window.location.origin}/?invite=${encodeURIComponent(code)}`;

  const handleCreateInvite = async () => {
    setError('');
    try {
      const res = await apiFetch<{ invite: InviteItem }>('/api/invites', { method: 'POST' });
      playTap(user.soundEnabled);
      await loadInvites();
      const link = inviteUrl(res.invite.code);
      try {
        await navigator.clipboard.writeText(link);
        flash(`New invite link copied! (${res.invite.code})`);
      } catch {
        flash(`New invite created: ${res.invite.code}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create invite.');
    }
  };

  const themeOptions: Array<{ id: ThemeMode; label: string; desc: string }> = [
    { id: 'auto', label: 'Auto', desc: `Time of day (${timePhase})` },
    { id: 'day', label: 'Day', desc: 'Bright village sky' },
    { id: 'night', label: 'Night', desc: 'Cozy lamplight' },
  ];

  return (
    <>
      <TopBar />
      <main className="page-narrow">
        <div className="page-header">
          <h1 className="heading-md">Settings</h1>
          <span className="code-pill">{user.username}</span>
        </div>

        <EncryptionUnlockBanner />

        {notice && <div className="alert-box alert-ok">{notice}</div>}
        {error && <div className="alert-box alert-error">{error}</div>}

        <div className="settings-stack">
          {/* Encryption Status */}
          <section className="panel">
            <h2 className="label-heading">Privacy & Encryption</h2>
            <div className="toggle-row">
              <div>
                <strong>{privateKeyJwk ? 'End-to-end encryption active' : 'Encryption key locked'}</strong>
                <div className="person-sub">
                  {privateKeyJwk
                    ? 'New messages are encrypted in your browser before sending. MongoDB only stores ciphertext.'
                    : 'Unlock with your password above to enable encrypted sending and reading.'}
                </div>
              </div>
              <span className="code-pill" style={{ background: privateKeyJwk ? '#DFF0D3' : '#FADADA', color: '#2B1D2F' }}>
                {privateKeyJwk ? 'E2EE ON' : 'LOCKED'}
              </span>
            </div>
          </section>

          {/* Push Notifications */}
          <section className="panel">
            <h2 className="label-heading">Push Notifications</h2>
            <div className="toggle-row">
              <div>
                <strong>Mailbox arrival alerts</strong>
                <div className="person-sub">
                  {!pushState.supported
                    ? 'Not supported in this browser (on iPhone, Add to Home Screen first).'
                    : !pushState.serverEnabled
                      ? 'Waiting for VAPID keys on the server (run `npm --prefix server run vapid`).'
                      : pushState.subscribed
                        ? 'Enabled — you’ll get notified even when the tab is closed.'
                        : 'Get a quiet ping when a friend’s letter lands.'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {pushState.supported && pushState.serverEnabled && !pushState.subscribed && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleEnablePush()} disabled={pushBusy}>
                    {pushBusy ? 'Enabling...' : 'Enable'}
                  </button>
                )}
                {pushState.subscribed && (
                  <>
                    <button type="button" className="btn btn-sky btn-sm" onClick={() => void handleTestPush()} disabled={pushBusy}>
                      Test
                    </button>
                    <button type="button" className="btn btn-paper btn-sm" onClick={() => void handleDisablePush()} disabled={pushBusy}>
                      Turn off
                    </button>
                  </>
                )}
              </div>
            </div>
          </section>

          {/* Sky & Lamplight Theme */}
          <section className="panel">
            <h2 className="label-heading">Sky & Theme</h2>
            <p className="muted-copy" style={{ marginTop: 0 }}>
              In Auto mode the village shifts from dawn, day, dusk, to a starry lamplight night.
            </p>
            <div className="theme-grid">
              {themeOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`theme-choice ${themeMode === opt.id ? 'theme-choice-active' : ''}`}
                  onClick={() => void handleTheme(opt.id)}
                  aria-pressed={themeMode === opt.id}
                >
                  <strong>{opt.label}</strong>
                  <span className="person-sub">{opt.desc}</span>
                </button>
              ))}
            </div>
          </section>

          {/* Avatar */}
          <section className="panel">
            <h2 className="label-heading">Your pixel avatar</h2>
            <div className="avatar-grid">
              {GAME_CONFIG.avatars.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className={`avatar-choice ${user.avatar === a.id ? 'avatar-choice-active' : ''}`}
                  onClick={() => void handleAvatar(a.id)}
                  aria-pressed={user.avatar === a.id}
                >
                  <AvatarSprite id={a.id} scale={3} />
                  <span>{a.id}</span>
                </button>
              ))}
            </div>
          </section>

          {/* Sound Effects & Font */}
          <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 className="label-heading">Sounds & Reading Comfort</h2>

            <div className="toggle-row">
              <div>
                <strong>8-bit carrier sounds</strong>
                <div className="person-sub">Distinct cues for send, arrive, open, and stamps.</div>
              </div>
              <button
                type="button"
                className={`btn btn-sm ${user.soundEnabled ? 'btn-grass' : 'btn-paper'}`}
                onClick={() => void updateSettings({ soundEnabled: !user.soundEnabled })}
              >
                {user.soundEnabled ? 'On' : 'Muted'}
              </button>
            </div>

            <div className="soundboard">
              {(['superfast', 'letter', 'pigeon'] as CarrierId[]).map((cid) => (
                <div key={cid} className="sound-row">
                  <strong style={{ minWidth: 92, textTransform: 'capitalize' }}>{cid}</strong>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-paper btn-sm" onClick={() => playSend(cid, true)}>
                      Send
                    </button>
                    <button type="button" className="btn btn-paper btn-sm" onClick={() => playArrive(true, cid)}>
                      Arrive
                    </button>
                    <button type="button" className="btn btn-paper btn-sm" onClick={() => playOpen(cid, true)}>
                      Open
                    </button>
                  </div>
                </div>
              ))}
              <div className="sound-row">
                <strong style={{ minWidth: 92 }}>Reaction</strong>
                <button type="button" className="btn btn-paper btn-sm" onClick={() => playStamp(true)}>
                  Stamp
                </button>
              </div>
            </div>

            <div className="toggle-row">
              <div>
                <strong>Readable font for letters</strong>
                <div className="person-sub">Swap pixel text inside messages for a plain smooth font.</div>
              </div>
              <button
                type="button"
                className={`btn btn-sm ${user.readableFont ? 'btn-grass' : 'btn-paper'}`}
                onClick={() => void updateSettings({ readableFont: !user.readableFont })}
              >
                {user.readableFont ? 'On' : 'Off'}
              </button>
            </div>

            <div className="panel-paper">
              <div className="person-sub" style={{ marginBottom: 4 }}>Preview inside a letter:</div>
              <p className="letter-body" style={{ fontSize: user.readableFont ? 16 : 20 }}>
                Meet me by the willow bridge when the pigeon lands — I brought biscuits.
              </p>
            </div>
          </section>

          {/* Friend Code & Shareable Invite Links */}
          <section className="panel">
            <h2 className="label-heading">Invite friends</h2>
            <div className="toggle-row" style={{ marginBottom: 12 }}>
              <div>
                <strong>Your friend code</strong>
                <div className="person-sub">Friends already in the village can add you with this.</div>
              </div>
              <button
                type="button"
                className="btn btn-sky btn-sm"
                onClick={() => void handleCopy(user.friendCode, 'friend code')}
              >
                {user.friendCode} (copy)
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="person-sub">Generate a one-time invite link that auto-fills sign-up:</span>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleCreateInvite()}>
                New invite link
              </button>
            </div>

            {invites.length > 0 && (
              <div style={{ marginTop: 8 }}>
                {invites.map((inv) => (
                  <div key={inv.id} className="invite-row" style={{ flexWrap: 'wrap' }}>
                    <div>
                      <span className="code-pill">{inv.code}</span>{' '}
                      <span className="person-sub">
                        {inv.usedBy ? `Used by ${inv.usedBy.username}` : 'Unused'}
                      </span>
                    </div>
                    {!inv.usedBy && (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sky btn-sm"
                          onClick={() => void handleCopy(inviteUrl(inv.code), 'invite link')}
                        >
                          Copy link
                        </button>
                        <button
                          type="button"
                          className="btn btn-paper btn-sm"
                          onClick={() => void handleCopy(inv.code, 'code')}
                        >
                          Code
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </>
  );
}
