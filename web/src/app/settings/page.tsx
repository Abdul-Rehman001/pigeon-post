'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { GAME_CONFIG, type ThemeMode } from '@/lib/config';
import { useApp } from '@/context/AppContext';
import { playArrive, playTap } from '@/lib/sound';
import type { InviteItem } from '@/lib/types';
import { TopBar } from '@/components/TopBar';
import { AvatarSprite } from '@/components/Sprite';

export default function SettingsPage() {
  const { user, loading, themeMode, timePhase, updateSettings, setThemeMode } = useApp();
  const router = useRouter();
  const [invites, setInvites] = useState<InviteItem[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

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

  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  if (loading || !user) return null;

  const flash = (msg: string) => {
    setError('');
    setNotice(msg);
    setTimeout(() => setNotice(''), 2800);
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

        {notice && <div className="alert-box alert-ok">{notice}</div>}
        {error && <div className="alert-box alert-error">{error}</div>}

        <div className="settings-stack">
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

          {/* Preferences */}
          <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 className="label-heading">Comfort & Sound</h2>

            <div className="toggle-row">
              <div>
                <strong>8-bit sounds</strong>
                <div className="person-sub">Short cues for send, arrive, and open.</div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn btn-paper btn-sm" onClick={() => playArrive(true)}>
                  Test
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${user.soundEnabled ? 'btn-grass' : 'btn-paper'}`}
                  onClick={() => void updateSettings({ soundEnabled: !user.soundEnabled })}
                >
                  {user.soundEnabled ? 'On' : 'Muted'}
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

          <p className="privacy-note" style={{ marginTop: 0 }}>{GAME_CONFIG.privacyNotice}</p>
        </div>
      </main>
    </>
  );
}
