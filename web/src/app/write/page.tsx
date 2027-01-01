'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { fetchAndCache, getCached, invalidateCache } from '@/lib/cache';
import { CARRIER_BY_ID, GAME_CONFIG, type CarrierId } from '@/lib/config';
import { encryptForPeer } from '@/lib/crypto';
import { useApp } from '@/context/AppContext';
import { playSend, playTap } from '@/lib/sound';
import { formatShortTravel, formatTravelLabel } from '@/lib/time';
import type { FriendLink } from '@/lib/types';
import { TopBar } from '@/components/TopBar';
import { AvatarSprite, PixelImage, SpriteSheet } from '@/components/Sprite';
import { EncryptionUnlockBanner } from '@/components/EncryptionUnlockBanner';

function WriteDeskInner() {
  const { user, privateKeyJwk, loading, refreshMe } = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const presetTo = params.get('to') || '';

  const cachedFriends = getCached<{ accepted: FriendLink[] }>('friends')?.accepted || [];
  const [friends, setFriends] = useState<FriendLink[]>(cachedFriends);
  const [selectedTo, setSelectedTo] = useState(() =>
    presetTo || cachedFriends[0]?.user.id || ''
  );
  const [carrierId, setCarrierId] = useState<CarrierId>('letter');
  const [travelSeconds, setTravelSeconds] = useState<number>(CARRIER_BY_ID.letter.travelSeconds);
  const [customInput, setCustomInput] = useState<string>(String(CARRIER_BY_ID.letter.travelSeconds));
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentResult, setSentResult] = useState<{
    phrase: string;
    carrier: CarrierId;
    toName: string;
    seconds: number;
  } | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace('/');
  }, [loading, user, router]);

  const loadFriends = useCallback(async () => {
    if (!user) return;
    try {
      const data = await fetchAndCache('friends', () =>
        apiFetch<{ accepted: FriendLink[] }>('/api/friends')
      );
      setFriends(data.accepted);
      setSelectedTo((prev) => {
        if (presetTo && data.accepted.some((f) => f.user.id === presetTo)) return presetTo;
        if (prev && data.accepted.some((f) => f.user.id === prev)) return prev;
        return data.accepted[0]?.user.id || '';
      });
    } catch {
      // keep cached friends on transient error
    }
  }, [user, presetTo]);

  useEffect(() => {
    void loadFriends();
  }, [loadFriends]);

  const carrier = CARRIER_BY_ID[carrierId];
  const overLimit = body.trim().length > carrier.maxChars;
  const invalidDuration =
    !Number.isInteger(travelSeconds) ||
    travelSeconds < carrier.minTravelSeconds ||
    travelSeconds > carrier.maxTravelSeconds;

  const handleSelectCarrier = (nextId: CarrierId) => {
    const next = CARRIER_BY_ID[nextId];
    playTap(user?.soundEnabled ?? true);
    setCarrierId(nextId);
    setTravelSeconds(next.travelSeconds);
    setCustomInput(String(next.travelSeconds));
    setError('');
  };

  const handlePresetTime = (secs: number) => {
    playTap(user?.soundEnabled ?? true);
    setTravelSeconds(secs);
    setCustomInput(String(secs));
    setError('');
  };

  const handleCustomTimeChange = (raw: string) => {
    setCustomInput(raw);
    const n = Number(raw);
    if (Number.isInteger(n)) {
      setTravelSeconds(n);
    } else {
      setTravelSeconds(NaN);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!selectedTo) {
      setError('Pick a neighbour to send this to.');
      return;
    }
    if (!body.trim()) {
      setError('Write a few words first.');
      return;
    }
    if (overLimit) {
      setError(`${carrier.name} holds up to ${carrier.maxChars} characters.`);
      return;
    }
    if (invalidDuration) {
      setError(
        `Pick a travel time between ${formatShortTravel(carrier.minTravelSeconds)} and ${formatShortTravel(carrier.maxTravelSeconds)}.`
      );
      return;
    }

    setBusy(true);
    try {
      const targetFriend = friends.find((f) => f.user.id === selectedTo)?.user;
      let payload: Record<string, unknown> = {
        to: selectedTo,
        body: body.trim(),
        carrier: carrierId,
        travelSeconds,
        encrypted: false,
      };
      if (privateKeyJwk && targetFriend?.publicKey) {
        const enc = await encryptForPeer(body.trim(), privateKeyJwk, targetFriend.publicKey);
        payload = {
          to: selectedTo,
          body: enc.body,
          iv: enc.iv,
          encrypted: true,
          carrier: carrierId,
          travelSeconds,
        };
      }
      const res = await apiFetch<{ sendPhrase: string; message: { to: { username: string } | null } }>('/api/messages', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      playSend(carrierId, user?.soundEnabled ?? true);
      invalidateCache('village');
      invalidateCache('journey');
      invalidateCache(`thread:${selectedTo}`);
      invalidateCache('keepsake');
      setSentResult({
        phrase: res.sendPhrase,
        carrier: carrierId,
        toName: res.message.to?.username || 'your friend',
        seconds: travelSeconds,
      });
      setBody('');
      await refreshMe();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send message.');
    } finally {
      setBusy(false);
    }
  };

  if (loading || !user) return null;

  return (
    <>
      <TopBar />
      <main className="page-narrow">
        <div className="page-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <PixelImage src="/sprites/desk.png" alt="" width={48} height={32} scale={2} />
            <div>
              <h1 className="heading-md">Writing Desk</h1>
              <p className="muted-copy" style={{ margin: 0 }}>Once sent, it is on its way.</p>
            </div>
          </div>
          <Link href="/village" className="btn btn-paper btn-sm">
            Back to village
          </Link>
        </div>

        <EncryptionUnlockBanner />

        {sentResult ? (
          <section className="panel sent-stage">
            <h2 className="heading-md">{sentResult.phrase}</h2>
            <p className="muted-copy">
              Headed to <strong>{sentResult.toName}</strong> via {CARRIER_BY_ID[sentResult.carrier].name}. It will arrive in{' '}
              {formatTravelLabel(sentResult.seconds)}.
            </p>
            <div className="send-anim-wrap">
              <div className="send-anim-mover">
                <SpriteSheet
                  src={`/sprites/carrier-${sentResult.carrier}-travel.png`}
                  frameWidth={24}
                  frameHeight={24}
                  frames={4}
                  scale={3}
                  durationSec={0.55}
                />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 14 }}>
              <Link href={`/chat/${selectedTo}`} className="btn btn-sky">
                Open chat
              </Link>
              <Link href="/journey" className="btn btn-primary">
                Watch it travel
              </Link>
              <button type="button" className="btn btn-wood" onClick={() => setSentResult(null)}>
                Write another
              </button>
              <Link href="/village" className="btn btn-paper">
                Village
              </Link>
            </div>
          </section>
        ) : friends.length === 0 ? (
          <section className="panel">
            <p>You need at least one accepted friend before sending mail.</p>
            <Link href="/village" className="btn btn-primary">
              Go add a neighbour
            </Link>
          </section>
        ) : (
          <form onSubmit={handleSend} className="panel">
            <div className="field">
              <label>1. Who is it for?</label>
              <div className="friend-picker">
                {friends.map((f) => (
                  <button
                    key={f.friendshipId}
                    type="button"
                    className={`friend-chip ${selectedTo === f.user.id ? 'friend-chip-active' : ''}`}
                    onClick={() => {
                      playTap(user.soundEnabled);
                      setSelectedTo(f.user.id);
                    }}
                  >
                    <AvatarSprite id={f.user.avatar} scale={2} />
                    <span>{f.user.username}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>2. How should it travel?</label>
              <div className="carrier-grid">
                {GAME_CONFIG.carriers.map((c) => {
                  const active = c.id === carrierId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className={`carrier-card ${active ? 'carrier-card-active' : ''}`}
                      onClick={() => handleSelectCarrier(c.id)}
                    >
                      <SpriteSheet
                        src={`/sprites/carrier-${c.id}-travel.png`}
                        frameWidth={24}
                        frameHeight={24}
                        frames={4}
                        scale={2}
                        durationSec={active ? 0.65 : 1.2}
                      />
                      <div>
                        <div className="station-title">{c.name}</div>
                        <div className="carrier-meta">
                          {formatShortTravel(c.minTravelSeconds)}–{formatShortTravel(c.maxTravelSeconds)} · {c.maxChars} chars
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="duration-panel">
                <div className="duration-header">
                  <strong>Travel time: {invalidDuration ? '—' : formatTravelLabel(travelSeconds)}</strong>
                  <span className="person-sub">
                    Range: {formatShortTravel(carrier.minTravelSeconds)} to {formatShortTravel(carrier.maxTravelSeconds)}
                  </span>
                </div>
                <div className="duration-presets">
                  {carrier.travelPresets.map((secs) => (
                    <button
                      key={secs}
                      type="button"
                      className={`btn btn-sm ${travelSeconds === secs ? 'btn-sky' : 'btn-paper'}`}
                      onClick={() => handlePresetTime(secs)}
                    >
                      {formatShortTravel(secs)}
                    </button>
                  ))}
                </div>
                <div className="duration-custom">
                  <label htmlFor="custom-seconds" style={{ textTransform: 'none', fontFamily: 'inherit', fontSize: 17 }}>
                    Custom seconds:
                  </label>
                  <input
                    id="custom-seconds"
                    type="number"
                    min={carrier.minTravelSeconds}
                    max={carrier.maxTravelSeconds}
                    step={1}
                    value={customInput}
                    onChange={(e) => handleCustomTimeChange(e.target.value)}
                    className="duration-input"
                  />
                </div>
              </div>

              <div style={{ fontSize: 18, color: 'var(--muted)', marginTop: 6 }}>
                {carrier.description} Opening: {carrier.openingLabel.toLowerCase()}.
              </div>
            </div>

            <div className="field">
              <label htmlFor="letter-text">3. Your message</label>
              <textarea
                id="letter-text"
                className="pixel-textarea"
                placeholder={`Write something warm (${carrier.maxChars} character limit)...`}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={6}
              />
              <div className="char-row">
                <span>Arrives in: {invalidDuration ? '—' : formatTravelLabel(travelSeconds)}</span>
                <span className={overLimit ? 'char-over' : ''}>
                  {body.trim().length} / {carrier.maxChars}
                </span>
              </div>
            </div>

            {error && <div className="alert-box alert-error">{error}</div>}

            <button
              type="submit"
              className="btn btn-primary btn-lg"
              style={{ width: '100%', marginTop: 6 }}
              disabled={busy || overLimit || invalidDuration || !body.trim()}
            >
              {busy ? 'Sending off...' : `Send by ${carrier.name.toLowerCase()}`}
            </button>
          </form>
        )}
      </main>
    </>
  );
}

export default function WritePage() {
  return (
    <Suspense fallback={<main className="page-narrow"><div className="panel">Setting up the desk...</div></main>}>
      <WriteDeskInner />
    </Suspense>
  );
}
