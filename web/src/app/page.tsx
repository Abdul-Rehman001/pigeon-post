'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { GAME_CONFIG } from '@/lib/config';
import { generateAndWrapKeyBundle, isWebCryptoAvailable, unwrapPrivateKey } from '@/lib/crypto';
import { useApp } from '@/context/AppContext';
import type { MeUser } from '@/lib/types';
import { AvatarSprite, PixelImage, SpriteSheet } from '@/components/Sprite';

function GateInner() {
  const { user, loading, setSession, themeMode, cycleThemeMode, timePhase } = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const inviteParam = (params.get('invite') || '').trim().toUpperCase();

  const [mode, setMode] = useState<'login' | 'signup'>(inviteParam ? 'signup' : 'login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [inviteCode, setInviteCode] = useState(inviteParam);
  const [avatar, setAvatar] = useState('pigeon');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (inviteParam) {
      setMode('signup');
      setInviteCode(inviteParam);
    }
  }, [inviteParam]);

  useEffect(() => {
    if (!loading && user) {
      router.replace('/village');
    }
  }, [loading, user, router]);

  if (loading || user) {
    return (
      <main className="gate-shell">
        <div className="panel">Opening the village gate...</div>
      </main>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const res = await apiFetch<{ user: MeUser; token: string }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ username, password }),
        });
        let privJwk: JsonWebKey | null = null;
        if (isWebCryptoAvailable()) {
          if (res.user.hasKeys && res.user.encryptedPrivateKey && res.user.keySalt && res.user.keyIv) {
            try {
              privJwk = await unwrapPrivateKey(
                password,
                res.user.encryptedPrivateKey,
                res.user.keySalt,
                res.user.keyIv
              );
            } catch {
              privJwk = null;
            }
          } else {
            // Upgrade pre-E2EE account automatically on login!
            try {
              const bundle = await generateAndWrapKeyBundle(password);
              await apiFetch('/api/auth/keys', {
                method: 'POST',
                headers: { Authorization: `Bearer ${res.token}` },
                body: JSON.stringify({
                  password,
                  publicKey: bundle.publicKey,
                  encryptedPrivateKey: bundle.encryptedPrivateKey,
                  keySalt: bundle.keySalt,
                  keyIv: bundle.keyIv,
                }),
              });
              privJwk = bundle.privateKeyJwk;
            } catch {
              privJwk = null;
            }
          }
        }
        await setSession(res.user, res.token, privJwk);
      } else {
        let keyFields: Record<string, string> = {};
        let privJwk: JsonWebKey | null = null;
        if (isWebCryptoAvailable()) {
          const bundle = await generateAndWrapKeyBundle(password);
          keyFields = {
            publicKey: bundle.publicKey,
            encryptedPrivateKey: bundle.encryptedPrivateKey,
            keySalt: bundle.keySalt,
            keyIv: bundle.keyIv,
          };
          privJwk = bundle.privateKeyJwk;
        }
        const res = await apiFetch<{ user: MeUser; token: string }>('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify({ inviteCode, username, password, avatar, ...keyFields }),
        });
        await setSession(res.user, res.token, privJwk);
      }
      router.push('/village');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The gate stayed shut. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="gate-shell">
      <section className="gate-banner">
        <div className="night-stars" aria-hidden="true" />
        <div className="night-moon" aria-hidden="true" />
        <div className="gate-sky-row">
          <div className="village-sky-copy">
            <h1 className="heading-lg">{GAME_CONFIG.appName}</h1>
            <p style={{ margin: '4px 0 0', fontSize: 18 }}>{GAME_CONFIG.tagline}</p>
          </div>
          <SpriteSheet
            src="/sprites/carrier-pigeon-travel.png"
            frameWidth={24}
            frameHeight={24}
            frames={4}
            scale={3}
            durationSec={0.65}
            ariaLabel="Village pigeon flying with a scroll"
          />
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', position: 'relative', zIndex: 2 }}>
          <button
            type="button"
            className="sky-phase-pill"
            onClick={() => void cycleThemeMode()}
            style={{ cursor: 'pointer' }}
            title={`Switch theme (currently ${themeMode})`}
          >
            {themeMode === 'auto' ? `Auto · ${timePhase}` : themeMode}
          </button>
        </div>
        <div className="gate-ground">
          <PixelImage src="/sprites/tree.png" alt="" width={24} height={32} scale={2} />
          <PixelImage src="/sprites/house.png" alt="" width={32} height={32} scale={2} />
          <PixelImage src="/sprites/mailbox-idle.png" alt="" width={32} height={32} scale={2} />
          <PixelImage src="/sprites/flower.png" alt="" width={16} height={16} scale={2} />
        </div>
      </section>

      <section className="gate-card">
        {inviteParam && mode === 'signup' && (
          <div className="alert-box alert-ok" style={{ marginTop: 0 }}>
            You’ve been invited! Your code <strong>{inviteParam}</strong> is filled in below.
          </div>
        )}

        <div className="tab-row">
          <button
            type="button"
            className={`tab-btn ${mode === 'login' ? 'tab-btn-active' : ''}`}
            onClick={() => {
              setMode('login');
              setError('');
            }}
          >
            Log in
          </button>
          <button
            type="button"
            className={`tab-btn ${mode === 'signup' ? 'tab-btn-active' : ''}`}
            onClick={() => {
              setMode('signup');
              setError('');
            }}
          >
            Invite sign-up
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {mode === 'signup' && (
            <div className="field">
              <label htmlFor="gate-invite">Invite code</label>
              <input
                id="gate-invite"
                type="text"
                className="pixel-input"
                placeholder="e.g. POST-ABCD"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                required
                autoComplete="off"
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="gate-user">Username</label>
            <input
              id="gate-user"
              type="text"
              className="pixel-input"
              placeholder="Choose a village name"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              autoComplete="username"
              maxLength={20}
            />
          </div>

          <div className="field">
            <label htmlFor="gate-pass">Password</label>
            <div className="pw-wrap">
              <input
                id="gate-pass"
                type={showPassword ? 'text' : 'password'}
                className="pixel-input"
                placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              />
              <button
                type="button"
                className="pw-toggle"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                title={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square">
                    <path d="M3 3l18 18" />
                    <path d="M10.5 10.6a2.5 2.5 0 0 0 3 3" />
                    <path d="M6.5 6.8C4.3 8.3 2.8 10.5 2 12c1.8 3.6 5.5 7 10 7 1.7 0 3.3-.4 4.7-1.1" />
                    <path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c4.5 0 8.2 3.4 10 7a11.7 11.7 0 0 1-2.2 3.2" />
                  </svg>
                ) : (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square">
                    <path d="M2 12c1.8-3.6 5.5-7 10-7s8.2 3.4 10 7c-1.8 3.6-5.5 7-10 7s-8.2-3.4-10-7z" />
                    <rect x="9.5" y="9.5" width="5" height="5" fill="currentColor" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          {mode === 'signup' && (
            <div className="field">
              <label>Pick your pixel avatar</label>
              <div className="avatar-grid">
                {GAME_CONFIG.avatars.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className={`avatar-choice ${avatar === a.id ? 'avatar-choice-active' : ''}`}
                    onClick={() => setAvatar(a.id)}
                    aria-label={a.label}
                    aria-pressed={avatar === a.id}
                  >
                    <AvatarSprite id={a.id} scale={2} />
                    <span>{a.id}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && <div className="alert-box alert-error">{error}</div>}

          <button type="submit" className="btn btn-primary btn-lg" style={{ width: '100%' }} disabled={submitting}>
            {submitting ? 'Opening gate...' : mode === 'login' ? 'Enter the village' : 'Claim invite & join'}
          </button>
        </form>
      </section>
    </main>
  );
}

export default function GatePage() {
  return (
    <Suspense fallback={<main className="gate-shell"><div className="panel">Opening the village gate...</div></main>}>
      <GateInner />
    </Suspense>
  );
}
