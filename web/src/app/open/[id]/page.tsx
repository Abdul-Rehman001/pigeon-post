'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api';
import { CARRIER_BY_ID } from '@/lib/config';
import { decryptFromPeer } from '@/lib/crypto';
import { useApp } from '@/context/AppContext';
import { playOpen } from '@/lib/sound';
import { formatPostDate } from '@/lib/time';
import type { FullMessage } from '@/lib/types';
import { AvatarSprite, SpriteSheet } from '@/components/Sprite';
import { StampBar } from '@/components/StampBar';
import { EncryptionUnlockBanner } from '@/components/EncryptionUnlockBanner';

export default function OpeningPage() {
  const { id } = useParams<{ id: string }>();
  const { user, privateKeyJwk, loading, refreshMe } = useApp();
  const router = useRouter();

  const [message, setMessage] = useState<FullMessage | null>(null);
  const [error, setError] = useState('');
  const [phase, setPhase] = useState<'loading' | 'animating' | 'revealed'>('loading');
  const [animKey, setAnimKey] = useState(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace('/');
  }, [loading, user, router]);

  useEffect(() => {
    if (!user || !id) return;
    let cancelled = false;

    const loadAndOpen = async () => {
      try {
        const res = await apiFetch<{ firstOpen: boolean; message: FullMessage }>(`/api/messages/${id}/open`, {
          method: 'POST',
        });
        if (cancelled) return;
        let decryptedBody = res.message.body;
        if (res.message.encrypted && res.message.iv) {
          const peer =
            res.message.from && res.message.from.id !== user.id
              ? res.message.from
              : res.message.to;
          decryptedBody = await decryptFromPeer(
            res.message.body,
            res.message.iv,
            privateKeyJwk,
            peer?.publicKey
          );
        }
        setMessage({ ...res.message, body: decryptedBody });
        if (res.firstOpen) void refreshMe();

        const carrier = CARRIER_BY_ID[res.message.carrier] || CARRIER_BY_ID.letter;
        const prefersReduced =
          typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

        if (prefersReduced) {
          setPhase('revealed');
          return;
        }

        setPhase('animating');
        playOpen(res.message.carrier, user.soundEnabled);
        timerRef.current = setTimeout(() => {
          setPhase('revealed');
        }, carrier.openDurationMs);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 403) {
          setError(err.message);
        } else {
          setError(err instanceof Error ? err.message : 'Could not open this message.');
        }
      }
    };

    void loadAndOpen();
    return () => {
      cancelled = true;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [user, id, privateKeyJwk, refreshMe]);

  const handleSkip = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setPhase('revealed');
  };

  const handleReplay = () => {
    if (!message) return;
    const carrier = CARRIER_BY_ID[message.carrier] || CARRIER_BY_ID.letter;
    setAnimKey((k) => k + 1);
    setPhase('animating');
    playOpen(message.carrier, user?.soundEnabled ?? true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setPhase('revealed');
    }, carrier.openDurationMs);
  };

  if (error) {
    return (
      <main className="opening-stage">
        <div className="opening-frame">
          <h1 className="heading-md">Not yet!</h1>
          <p className="muted-copy" style={{ marginTop: 10 }}>{error}</p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 16 }}>
            <Link href="/journey" className="btn btn-primary">Check Journey</Link>
            <Link href="/village" className="btn btn-paper">Village</Link>
          </div>
        </div>
      </main>
    );
  }

  if (phase === 'loading' || !message || !user) {
    return (
      <main className="opening-stage">
        <div className="opening-frame">Reaching into the mailbox...</div>
      </main>
    );
  }

  const carrier = CARRIER_BY_ID[message.carrier] || CARRIER_BY_ID.letter;
  const replyTarget = message.from && message.from.id !== user.id ? message.from : message.to;

  if (phase === 'animating') {
    return (
      <main className="opening-stage">
        <div className="opening-frame">
          <h1 className="heading-sm">{carrier.name}</h1>
          <p className="muted-copy" style={{ marginBottom: 0 }}>{carrier.openingLabel}...</p>
          <div className="opening-sky">
            <SpriteSheet
              key={animKey}
              src={`/sprites/open-${message.carrier}.png`}
              frameWidth={48}
              frameHeight={48}
              frames={carrier.spriteFrames}
              scale={5}
              durationSec={Math.max(1.2, (carrier.openDurationMs - 300) / 1000)}
              loop={false}
              ariaLabel={carrier.openingLabel}
            />
          </div>
          <button type="button" className="btn btn-paper" onClick={handleSkip}>
            Skip animation
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="opening-stage">
      <div style={{ width: '100%', maxWidth: 660 }}>
        <EncryptionUnlockBanner />
      </div>
      <article className="letter-reveal">
        <div className="letter-head">
          <div className="row-person">
            {message.from && <AvatarSprite id={message.from.avatar} scale={3} />}
            <div>
              <h1 className="heading-sm">From {message.from?.username || 'a friend'}</h1>
              <div className="person-sub">
                Sent {formatPostDate(message.sentAt)} · Arrived {formatPostDate(message.deliverAt)}
              </div>
            </div>
          </div>
          <span className="wax-seal-tag">{carrier.name}</span>
        </div>

        <div className="letter-paper">
          <p className="letter-body">{message.body}</p>
          <div style={{ marginTop: 14, paddingTop: 10, borderTop: '2px dashed var(--paper-shade)' }}>
            <StampBar
              messageId={message.id}
              currentStamp={message.stamp || null}
              canStamp={Boolean(message.to && message.to.id === user.id)}
              soundEnabled={user.soundEnabled}
              onUpdated={(nextStamp) => setMessage((prev) => (prev ? { ...prev, stamp: nextStamp } : prev))}
            />
          </div>
        </div>

        <div className="letter-actions">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {replyTarget && (
              <>
                <Link href={`/chat/${replyTarget.id}`} className="btn btn-primary">
                  Open chat with {replyTarget.username}
                </Link>
                <Link href={`/write?to=${replyTarget.id}`} className="btn btn-wood">
                  Write back
                </Link>
              </>
            )}
            <button type="button" className="btn btn-sky" onClick={handleReplay}>
              Replay opening
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link href="/keepsake" className="btn btn-wood">
              Keepsake box
            </Link>
            <Link href="/village" className="btn btn-paper">
              Village
            </Link>
          </div>
        </div>
      </article>
    </main>
  );
}
