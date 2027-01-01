'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { fetchAndCache, getCached } from '@/lib/cache';
import { CARRIER_BY_ID } from '@/lib/config';
import { decryptFromPeer } from '@/lib/crypto';
import { useApp } from '@/context/AppContext';
import { formatPostDate } from '@/lib/time';
import type { FriendLink, KeepsakeItem } from '@/lib/types';
import { TopBar } from '@/components/TopBar';
import { AvatarSprite, PixelImage } from '@/components/Sprite';
import { StampBar } from '@/components/StampBar';
import { EncryptionUnlockBanner } from '@/components/EncryptionUnlockBanner';

function KeepsakeInner() {
  const { user, privateKeyJwk, loading, socketVersion } = useApp();
  const router = useRouter();
  const cachedFriends = getCached<{ accepted: FriendLink[] }>('friends')?.accepted || [];
  const [friends, setFriends] = useState<FriendLink[]>(cachedFriends);
  const [messages, setMessages] = useState<KeepsakeItem[]>([]);
  const [friendFilter, setFriendFilter] = useState('');
  const [direction, setDirection] = useState<'all' | 'received' | 'sent'>('all');
  const [fetching, setFetching] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace('/');
  }, [loading, user, router]);

  useEffect(() => {
    if (!user) return;
    fetchAndCache('friends', () => apiFetch<{ accepted: FriendLink[] }>('/api/friends'))
      .then((d) => setFriends(d.accepted))
      .catch(() => {});
  }, [user, socketVersion]);

  const loadMessages = useCallback(async () => {
    if (!user) return;
    const qs = new URLSearchParams();
    if (friendFilter) qs.set('friendId', friendFilter);
    qs.set('direction', direction);
    const cacheKey = `keepsake:${qs.toString()}`;
    const cached = getCached<KeepsakeItem[]>(cacheKey);
    if (cached) setMessages(cached);
    else setFetching(true);

    try {
      const data = await fetchAndCache(cacheKey, async () => {
        const res = await apiFetch<{ messages: KeepsakeItem[] }>(`/api/messages/keepsake?${qs.toString()}`);
        return res.messages;
      });
      const decrypted = await Promise.all(
        data.map(async (m) => {
          if (m.encrypted && m.iv) {
            const peer = m.direction === 'received' ? m.from : m.to;
            const plain = await decryptFromPeer(m.body, m.iv, privateKeyJwk, peer?.publicKey);
            return { ...m, body: plain };
          }
          return m;
        })
      );
      setMessages(decrypted);
    } catch {
      // keep cached view
    } finally {
      setFetching(false);
    }
  }, [user, friendFilter, direction, privateKeyJwk]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages, socketVersion]);

  if (loading || !user) return null;

  return (
    <>
      <TopBar />
      <main className="page-narrow">
        <div className="page-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <PixelImage src="/sprites/keepsake-box.png" alt="" width={32} height={32} scale={2} />
            <div>
              <h1 className="heading-md">Keepsake Box</h1>
              <p className="muted-copy" style={{ margin: 0 }}>Every letter you have opened or sent.</p>
            </div>
          </div>
          <Link href="/write" className="btn btn-primary btn-sm">
            New letter
          </Link>
        </div>

        <EncryptionUnlockBanner />

        <div className="filter-bar">
          <select
            className="pixel-select"
            style={{ maxWidth: 230 }}
            value={friendFilter}
            onChange={(e) => setFriendFilter(e.target.value)}
            aria-label="Filter by friend"
          >
            <option value="">All friends</option>
            {friends.map((f) => (
              <option key={f.user.id} value={f.user.id}>
                {f.user.username}
              </option>
            ))}
          </select>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['all', 'received', 'sent'] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                className={`btn btn-sm ${direction === dir ? 'btn-wood' : 'btn-paper'}`}
                onClick={() => setDirection(dir)}
              >
                {dir === 'all' ? 'All' : dir === 'received' ? 'Received' : 'Sent'}
              </button>
            ))}
          </div>
        </div>

        {fetching && messages.length === 0 ? (
          <div className="panel">Rummaging through the box...</div>
        ) : messages.length === 0 ? (
          <div className="empty-note">
            No keepsakes match this filter yet. Once you send or open a letter, it rests here safely.
          </div>
        ) : (
          <div className="keepsake-list">
            {messages.map((m) => {
              const carrier = CARRIER_BY_ID[m.carrier] || CARRIER_BY_ID.letter;
              const other = m.direction === 'received' ? m.from : m.to;
              return (
                <article key={m.id} className="keepsake-card">
                  <div className="keepsake-meta">
                    <div className="row-person">
                      {other && <AvatarSprite id={other.avatar} scale={2} />}
                      <div>
                        <strong>
                          {m.direction === 'received' ? 'From' : 'To'} {other?.username || 'a friend'}
                        </strong>
                        <div className="person-sub">
                          {m.direction === 'received'
                            ? 'Received'
                            : m.openedAt
                              ? '✓✓ Seen'
                              : m.delivered
                                ? '✓ Delivered'
                                : 'In transit'}{' '}
                          · {formatPostDate(m.sentAt)}
                          {m.encrypted ? ' · E2EE' : ''}
                        </div>
                      </div>
                    </div>
                    <span className="code-pill">{carrier.name}</span>
                  </div>

                  <p className="letter-body">{m.body}</p>

                  <StampBar
                    messageId={m.id}
                    currentStamp={m.stamp || null}
                    canStamp={m.direction === 'received'}
                    soundEnabled={user.soundEnabled}
                    onUpdated={(nextStamp) =>
                      setMessages((prev) =>
                        prev.map((item) => (item.id === m.id ? { ...item, stamp: nextStamp } : item))
                      )
                    }
                  />

                  <div className="keepsake-foot">
                    <span>
                      {m.direction === 'received'
                        ? `Opened ${m.openedAt ? formatPostDate(m.openedAt) : ''}`
                        : `Arrived ${formatPostDate(m.deliverAt)}`}
                    </span>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <Link href={`/open/${m.id}`} className="btn btn-sky btn-sm">
                        Replay
                      </Link>
                      {other && (
                        <Link href={`/chat/${other.id}`} className="btn btn-wood btn-sm">
                          Open chat
                        </Link>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </>
  );
}

export default function KeepsakePage() {
  return (
    <Suspense fallback={<main className="page-narrow"><div className="panel">Opening keepsake box...</div></main>}>
      <KeepsakeInner />
    </Suspense>
  );
}
