'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { fetchAndCache, getCached } from '@/lib/cache';
import { CARRIER_BY_ID } from '@/lib/config';
import { useApp } from '@/context/AppContext';
import { playTap } from '@/lib/sound';
import { formatPostDate } from '@/lib/time';
import type { FriendLink, UnopenedMailItem } from '@/lib/types';
import { TopBar } from '@/components/TopBar';
import { FriendsModal } from '@/components/FriendsModal';
import { AvatarSprite, PixelImage, SpriteSheet } from '@/components/Sprite';
import { EncryptionUnlockBanner } from '@/components/EncryptionUnlockBanner';

interface VillageSnapshot {
  friends: FriendLink[];
  unopenedMail: UnopenedMailItem[];
  unreadByFriend: Record<string, number>;
  counts: {
    unopenedCount: number;
    incomingInTransitCount: number;
    outgoingInTransitCount: number;
    pendingFriendsCount: number;
  };
}

export default function VillagePage() {
  const { user, loading, socketVersion, timePhase } = useApp();
  const router = useRouter();
  const [data, setData] = useState<VillageSnapshot | null>(() => getCached<VillageSnapshot>('village'));
  const [showFriends, setShowFriends] = useState(false);
  const [showMailbox, setShowMailbox] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace('/');
  }, [loading, user, router]);

  const loadVillage = useCallback(async () => {
    if (!user) return;
    try {
      const snap = await fetchAndCache('village', () => apiFetch<VillageSnapshot>('/api/village'));
      setData(snap);
    } catch {
      // keep cached state on transient network glitch
    }
  }, [user]);

  useEffect(() => {
    void loadVillage();
  }, [loadVillage, socketVersion]);

  if (loading || !user) {
    return (
      <main className="page-wrap">
        <div className="panel">Walking down the lane...</div>
      </main>
    );
  }

  const unopened = data?.unopenedMail || [];
  const friends = data?.friends || [];
  const hasMail = unopened.length > 0;
  const totalInTransit = (data?.counts.incomingInTransitCount || 0) + (data?.counts.outgoingInTransitCount || 0);
  const pendingFriends = data?.counts.pendingFriendsCount || 0;

  const handleMailboxClick = () => {
    playTap(user.soundEnabled);
    if (unopened.length === 1) {
      router.push(`/open/${unopened[0].id}`);
    } else {
      setShowMailbox(true);
    }
  };

  return (
    <>
      <TopBar />
      <main className="page-wrap">
        <EncryptionUnlockBanner />
        <div className="village-scene">
          {/* Sky band */}
          <div className="village-sky">
            <div className="night-stars" aria-hidden="true" />
            <div className="night-moon" aria-hidden="true" />
            <div className="village-sky-copy">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <AvatarSprite id={user.avatar} scale={2} />
                <div>
                  <h1 className="heading-sm">Hello, {user.username}</h1>
                  <div style={{ fontSize: 17, color: 'var(--muted)' }}>
                    {hasMail
                      ? `${unopened.length} ${unopened.length === 1 ? 'letter is' : 'letters are'} waiting in your box!`
                      : totalInTransit > 0
                        ? `${totalInTransit} on the road right now.`
                        : timePhase === 'night'
                          ? 'Lamps are lit at the village post office.'
                          : timePhase === 'dusk'
                            ? 'A golden evening at the post office.'
                            : timePhase === 'dawn'
                              ? 'An early morning at the post office.'
                              : 'A quiet morning at the village post office.'}
                  </div>
                </div>
              </div>
            </div>
            <div className="cloud-drift-1">
              <PixelImage src="/sprites/cloud.png" alt="" width={48} height={16} scale={2} />
            </div>
            <div className="cloud-drift-2">
              <PixelImage src="/sprites/cloud.png" alt="" width={48} height={16} scale={1} />
            </div>
            {totalInTransit > 0 && (
              <div className="sky-flyer">
                <SpriteSheet
                  src="/sprites/carrier-pigeon-travel.png"
                  frameWidth={24}
                  frameHeight={24}
                  frames={4}
                  scale={2}
                  durationSec={0.6}
                />
              </div>
            )}
          </div>

          {/* Meadow & Village Landmarks */}
          <div className="village-meadow">
            <div className="village-path">
              {/* Mailbox */}
              <button
                type="button"
                onClick={handleMailboxClick}
                className={`station-card ${hasMail ? 'station-card-alert' : ''}`}
              >
                {hasMail && <span className="station-badge">{unopened.length} NEW</span>}
                <div className="station-sprite-slot">
                  {hasMail ? (
                    <SpriteSheet
                      src="/sprites/mailbox-alert.png"
                      frameWidth={32}
                      frameHeight={32}
                      frames={4}
                      scale={2}
                      durationSec={0.9}
                      ariaLabel="Mailbox with red flag up"
                    />
                  ) : (
                    <PixelImage src="/sprites/mailbox-idle.png" alt="Empty mailbox" width={32} height={32} scale={2} />
                  )}
                </div>
                <div>
                  <div className="station-title">Mailbox</div>
                  <div className="station-sub">
                    {hasMail ? 'The red flag is up!' : 'Empty for now'}
                  </div>
                </div>
              </button>

              {/* Writing Desk */}
              <Link href="/write" className="station-card" onClick={() => playTap(user.soundEnabled)}>
                <div className="station-sprite-slot">
                  <PixelImage src="/sprites/desk.png" alt="Writing desk" width={48} height={32} scale={2} />
                </div>
                <div>
                  <div className="station-title">Writing Desk</div>
                  <div className="station-sub">Pick a carrier & write</div>
                </div>
              </Link>

              {/* Journey Signpost */}
              <Link href="/journey" className="station-card" onClick={() => playTap(user.soundEnabled)}>
                {totalInTransit > 0 && <span className="station-badge">{totalInTransit}</span>}
                <div className="station-sprite-slot">
                  <PixelImage src="/sprites/signpost.png" alt="Journey signpost" width={32} height={32} scale={2} />
                </div>
                <div>
                  <div className="station-title">Journey</div>
                  <div className="station-sub">
                    {totalInTransit > 0 ? `${totalInTransit} travelling` : 'All quiet on the road'}
                  </div>
                </div>
              </Link>

              {/* Keepsake Box */}
              <Link href="/keepsake" className="station-card" onClick={() => playTap(user.soundEnabled)}>
                <div className="station-sprite-slot">
                  <PixelImage src="/sprites/keepsake-box.png" alt="Keepsake box" width={32} height={32} scale={2} />
                </div>
                <div>
                  <div className="station-title">Keepsake Box</div>
                  <div className="station-sub">Saved letters & replay</div>
                </div>
              </Link>
            </div>

            <div className="stone-road" aria-hidden="true" />

            {/* Friends' Houses */}
            <div className="cottages-header">
              <div className="cottages-label">Friends’ Houses ({friends.length})</div>
              <button
                type="button"
                className={`btn ${pendingFriends > 0 ? 'btn-primary' : 'btn-paper'}`}
                onClick={() => {
                  playTap(user.soundEnabled);
                  setShowFriends(true);
                }}
              >
                {pendingFriends > 0 ? `Neighbours (${pendingFriends} new)` : 'Add / Manage friends'}
              </button>
            </div>

            {friends.length === 0 ? (
              <div className="panel" style={{ textAlign: 'center' }}>
                <p style={{ margin: '0 0 10px' }}>The cottages next door are empty for now.</p>
                <p className="muted-copy" style={{ marginBottom: 14 }}>
                  Share your friend code <strong className="code-pill">{user.friendCode}</strong> or add a friend by username.
                </p>
                <button type="button" className="btn btn-primary" onClick={() => setShowFriends(true)}>
                  Add your first neighbour
                </button>
              </div>
            ) : (
              <div className="cottages-list">
                {friends.map((f) => {
                  const unread = data?.unreadByFriend[f.user.id] || 0;
                  return (
                    <Link
                      key={f.friendshipId}
                      href={`/chat/${f.user.id}`}
                      className={`cottage-row ${unread > 0 ? 'cottage-row-unread' : ''}`}
                      onClick={() => playTap(user.soundEnabled)}
                    >
                      <div className="cottage-row-left">
                        <div className="cottage-row-house">
                          <SpriteSheet
                            src="/sprites/house-smoke.png"
                            frameWidth={32}
                            frameHeight={32}
                            frames={4}
                            scale={1}
                            durationSec={1.6}
                            ariaLabel={`${f.user.username}'s cottage`}
                          />
                        </div>
                        <AvatarSprite id={f.user.avatar} scale={2} />
                        <div className="cottage-row-text">
                          <strong className="cottage-row-name">{f.user.username}</strong>
                          <span className="cottage-hint">
                            {unread > 0 ? 'New mail waiting in your box!' : `Tap to open chat · ${f.user.friendCode}`}
                          </span>
                        </div>
                      </div>

                      <div className="cottage-row-right">
                        {unread > 0 && <span className="cottage-unread-pill">{unread} NEW</span>}
                        <span className="cottage-open-pill">Chat →</span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}

            <div className="village-decor" aria-hidden="true">
              <PixelImage src="/sprites/tree.png" alt="" width={24} height={32} scale={2} />
              <PixelImage src="/sprites/flower.png" alt="" width={16} height={16} scale={2} />
              <PixelImage src="/sprites/flower.png" alt="" width={16} height={16} scale={2} />
              <PixelImage src="/sprites/tree.png" alt="" width={24} height={32} scale={2} />
            </div>
          </div>
        </div>
      </main>

      {/* Mailbox Modal when 0 or 2+ letters are waiting */}
      {showMailbox && (
        <div className="modal-backdrop" onClick={() => setShowMailbox(false)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Mailbox">
            <div className="modal-header">
              <h2 className="heading-sm">Your Mailbox</h2>
              <button type="button" className="btn btn-paper btn-sm" onClick={() => setShowMailbox(false)}>
                Close
              </button>
            </div>

            {unopened.length === 0 ? (
              <div className="empty-note">
                No unopened mail right now. Check the Journey signpost to see if anything is on its way.
              </div>
            ) : (
              <div>
                <p className="muted-copy">Pick a letter to break it open:</p>
                {unopened.map((m) => {
                  const carrier = CARRIER_BY_ID[m.carrier] || CARRIER_BY_ID.letter;
                  return (
                    <div key={m.id} className="list-row">
                      <div className="row-person">
                        {m.from && <AvatarSprite id={m.from.avatar} scale={2} />}
                        <div>
                          <div className="person-name">From {m.from?.username || 'a friend'}</div>
                          <div className="person-sub">
                            {carrier.name} · arrived {formatPostDate(m.deliverAt)}
                          </div>
                        </div>
                      </div>
                      <Link
                        href={`/open/${m.id}`}
                        className="btn btn-primary btn-sm"
                        onClick={() => setShowMailbox(false)}
                      >
                        Open
                      </Link>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      <FriendsModal open={showFriends} onClose={() => setShowFriends(false)} onChanged={() => void loadVillage()} />
    </>
  );
}
