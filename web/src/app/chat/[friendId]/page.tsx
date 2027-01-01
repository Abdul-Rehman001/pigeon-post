'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { fetchAndCache, getCached, invalidateCache } from '@/lib/cache';
import { CARRIER_BY_ID, GAME_CONFIG, type CarrierId } from '@/lib/config';
import { decryptFromPeer, encryptForPeer } from '@/lib/crypto';
import { useApp } from '@/context/AppContext';
import { playSend, playTap } from '@/lib/sound';
import { formatDuration, formatPostDate, formatShortTravel } from '@/lib/time';
import type { PublicUser, ThreadMessage } from '@/lib/types';
import { TopBar } from '@/components/TopBar';
import { AvatarSprite, SpriteSheet } from '@/components/Sprite';
import { StampBar } from '@/components/StampBar';
import { EncryptionUnlockBanner } from '@/components/EncryptionUnlockBanner';

interface DisplayMessage extends ThreadMessage {
  displayBody: string | null;
}

export default function ChatThreadPage() {
  const { friendId } = useParams<{ friendId: string }>();
  const { user, privateKeyJwk, loading, clockOffsetMs, socketVersion, refreshMe } = useApp();
  const router = useRouter();

  const threadCacheKey = `thread:${friendId}`;
  const initialThread = getCached<{ friend: PublicUser; messages: ThreadMessage[] }>(threadCacheKey);
  const [friend, setFriend] = useState<PublicUser | null>(initialThread?.friend || null);
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [error, setError] = useState('');
  const [fetching, setFetching] = useState(!initialThread);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Inline quick composer state
  const [carrierId, setCarrierId] = useState<CarrierId>('superfast');
  const [travelSeconds, setTravelSeconds] = useState<number>(CARRIER_BY_ID.superfast.travelSeconds);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);
  const didInitialScrollRef = useRef(false);

  useEffect(() => {
    if (!loading && !user) router.replace('/');
  }, [loading, user, router]);

  const hasActiveTransit = messages.some((m) => !m.arrived);

  useEffect(() => {
    if (!hasActiveTransit) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [hasActiveTransit]);

  const loadThread = useCallback(async () => {
    if (!user || !friendId) return;
    try {
      const data = await fetchAndCache(threadCacheKey, () =>
        apiFetch<{ friend: PublicUser; messages: ThreadMessage[] }>(`/api/messages/thread/${friendId}`)
      );
      setFriend(data.friend);
      setError('');

      const decrypted = await Promise.all(
        data.messages.map(async (m): Promise<DisplayMessage> => {
          if (m.sealed || m.body === null) {
            return { ...m, displayBody: null };
          }
          if (m.encrypted && m.iv) {
            const plain = await decryptFromPeer(m.body, m.iv, privateKeyJwk, data.friend.publicKey);
            return { ...m, displayBody: plain };
          }
          return { ...m, displayBody: m.body };
        })
      );
      setMessages(decrypted);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this conversation.');
    } finally {
      setFetching(false);
    }
  }, [user, friendId, threadCacheKey, privateKeyJwk]);

  useEffect(() => {
    void loadThread();
  }, [loadThread, socketVersion]);

  useEffect(() => {
    if (!fetching && messages.length > 0 && !didInitialScrollRef.current) {
      didInitialScrollRef.current = true;
      endRef.current?.scrollIntoView({ behavior: 'auto' });
    }
  }, [fetching, messages.length]);

  const carrier = CARRIER_BY_ID[carrierId];
  const overLimit = body.trim().length > carrier.maxChars;
  const syncedNow = nowMs + clockOffsetMs;

  const handleCarrier = (nextId: CarrierId) => {
    const next = CARRIER_BY_ID[nextId];
    playTap(user?.soundEnabled ?? true);
    setCarrierId(nextId);
    setTravelSeconds(next.travelSeconds);
    setSendError('');
  };

  const handleMarkSeen = async (msgId: string) => {
    try {
      await apiFetch(`/api/messages/${msgId}/seen`, { method: 'POST' });
      playTap(user?.soundEnabled ?? true);
      await loadThread();
      await refreshMe();
    } catch {
      // ignore
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!friend || !user) return;
    setSendError('');
    const clean = body.trim();
    if (!clean) return;
    if (overLimit) {
      setSendError(`${carrier.name} allows up to ${carrier.maxChars} characters.`);
      return;
    }

    setSending(true);
    try {
      let payload: Record<string, unknown> = {
        to: friend.id,
        body: clean,
        carrier: carrierId,
        travelSeconds,
        encrypted: false,
      };
      if (privateKeyJwk && friend.publicKey) {
        const enc = await encryptForPeer(clean, privateKeyJwk, friend.publicKey);
        payload = {
          to: friend.id,
          body: enc.body,
          iv: enc.iv,
          encrypted: true,
          carrier: carrierId,
          travelSeconds,
        };
      }
      await apiFetch('/api/messages', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      playSend(carrierId, user.soundEnabled);
      setBody('');
      invalidateCache(threadCacheKey);
      invalidateCache('journey');
      invalidateCache('village');
      await loadThread();
      await refreshMe();
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 80);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  if (loading || !user) return null;

  const isE2eeReady = Boolean(privateKeyJwk && friend?.publicKey);

  return (
    <>
      <TopBar />
      <main className="page-narrow chat-page">
        <div className="chat-header panel">
          <div className="row-person" style={{ minWidth: 0 }}>
            <Link href="/village" className="btn btn-paper btn-sm" aria-label="Back to village">
              ←
            </Link>
            {friend && <AvatarSprite id={friend.avatar} scale={2} />}
            <div style={{ minWidth: 0 }}>
              <h1 className="heading-sm" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {friend ? friend.username : 'Chat'}
              </h1>
              <div className="person-sub">
                {isE2eeReady ? 'Encrypted chat' : friend?.friendCode || 'Loading...'}
              </div>
            </div>
          </div>
          {friend && (
            <Link href={`/write?to=${friend.id}`} className="btn btn-wood btn-sm">
              Full desk
            </Link>
          )}
        </div>

        <EncryptionUnlockBanner />

        {error && <div className="alert-box alert-error">{error}</div>}

        <section className="chat-scroll panel-paper" aria-label="Conversation">
          {fetching && messages.length === 0 ? (
            <div className="empty-note">Opening your correspondence...</div>
          ) : messages.length === 0 ? (
            <div className="empty-note" style={{ textAlign: 'center' }}>
              No letters between you and {friend?.username || 'this neighbour'} yet. Send the first one below!
            </div>
          ) : (
            <div className="chat-stream">
              {messages.map((m) => {
                const mc = CARRIER_BY_ID[m.carrier] || CARRIER_BY_ID.letter;
                const endMs = new Date(m.deliverAt).getTime();
                const due = endMs <= syncedNow;
                const leftSec = Math.max(0, (endMs - syncedNow) / 1000);
                const isSent = m.direction === 'sent';
                const statusLabel = isSent
                  ? m.openedAt
                    ? '✓✓ Seen'
                    : due
                      ? '✓ Delivered'
                      : `~ ${formatDuration(leftSec)}`
                  : null;

                if (!isSent && m.sealed) {
                  return (
                    <div key={m.id} className="chat-row chat-row-in">
                      <div className={`chat-bubble chat-bubble-sealed ${due ? 'chat-bubble-arrived' : ''}`}>
                        <div className="chat-bubble-top">
                          <span className="code-pill">{mc.shortName}</span>
                          <span className="chat-time">{due ? 'Arrived!' : `${formatDuration(leftSec)} left`}</span>
                        </div>
                        <div className="sealed-row">
                          <SpriteSheet
                            src={`/sprites/carrier-${m.carrier}-travel.png`}
                            frameWidth={24}
                            frameHeight={24}
                            frames={4}
                            scale={2}
                            durationSec={due ? 1.2 : 0.65}
                          />
                          <div>
                            <strong>{due ? 'The red flag is up!' : mc.travelPhrase}</strong>
                            <div className="person-sub">
                              {due ? 'Tap to break it open & read.' : 'Sealed until arrival.'}
                            </div>
                          </div>
                        </div>
                        {due && (
                          <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                            <Link href={`/open/${m.id}`} className="btn btn-primary btn-sm">
                              Open with animation
                            </Link>
                            <button
                              type="button"
                              className="btn btn-paper btn-sm"
                              onClick={() => void handleMarkSeen(m.id)}
                            >
                              Mark seen
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={m.id} className={`chat-row ${isSent ? 'chat-row-out' : 'chat-row-in'}`}>
                    <div className={`chat-bubble ${isSent ? 'chat-bubble-out' : 'chat-bubble-in'}`}>
                      <div className="chat-bubble-top">
                        <span className="code-pill">{mc.shortName}</span>
                        <span className="chat-time">
                          {formatPostDate(m.sentAt)}
                          {m.encrypted ? ' · E2EE' : ''}
                        </span>
                      </div>

                      <p className="letter-body chat-body-text">{m.displayBody}</p>

                      <StampBar
                        messageId={m.id}
                        currentStamp={m.stamp || null}
                        canStamp={!isSent}
                        soundEnabled={user.soundEnabled}
                        onUpdated={(nextStamp) =>
                          setMessages((prev) =>
                            prev.map((item) => (item.id === m.id ? { ...item, stamp: nextStamp } : item))
                          )
                        }
                      />

                      <div className="chat-bubble-foot">
                        {isSent ? (
                          <span className={`receipt-pill ${m.openedAt ? 'receipt-seen' : due ? 'receipt-delivered' : 'receipt-transit'}`}>
                            {statusLabel}
                          </span>
                        ) : (
                          <Link href={`/open/${m.id}`} className="chat-replay-link">
                            Replay opening
                          </Link>
                        )}
                        {m.openedAt && !isSent && (
                          <span className="person-sub">Seen {formatPostDate(m.openedAt)}</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={endRef} />
            </div>
          )}
        </section>

        {/* Inline quick composer */}
        {friend && (
          <form onSubmit={handleSend} className="chat-composer panel">
            <div className="composer-controls">
              <div className="composer-carriers">
                {GAME_CONFIG.carriers.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`btn btn-sm ${carrierId === c.id ? 'btn-wood' : 'btn-paper'}`}
                    onClick={() => handleCarrier(c.id)}
                  >
                    {c.shortName}
                  </button>
                ))}
              </div>
              <div className="composer-times">
                {carrier.travelPresets.slice(0, 3).map((secs) => (
                  <button
                    key={secs}
                    type="button"
                    className={`btn btn-sm ${travelSeconds === secs ? 'btn-sky' : 'btn-paper'}`}
                    onClick={() => setTravelSeconds(secs)}
                  >
                    {formatShortTravel(secs)}
                  </button>
                ))}
              </div>
            </div>

            {sendError && <div className="alert-box alert-error" style={{ margin: '6px 0' }}>{sendError}</div>}

            <div className="composer-input-row">
              <textarea
                className="pixel-textarea composer-textarea"
                rows={2}
                placeholder={
                  isE2eeReady
                    ? `Write to ${friend.username} (encrypted, ${carrier.maxChars} chars)...`
                    : `Write to ${friend.username} (${carrier.maxChars} chars)...`
                }
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={sending || overLimit || !body.trim()}
              >
                {sending ? '...' : 'Send'}
              </button>
            </div>
            <div className="char-row" style={{ marginTop: 4 }}>
              <span>{carrier.name} · arrives in {formatShortTravel(travelSeconds)}</span>
              <span className={overLimit ? 'char-over' : ''}>
                {body.trim().length} / {carrier.maxChars}
              </span>
            </div>
          </form>
        )}
      </main>
    </>
  );
}
