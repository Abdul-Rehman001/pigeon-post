'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { fetchAndCache, getCached } from '@/lib/cache';
import { CARRIER_BY_ID } from '@/lib/config';
import { useApp } from '@/context/AppContext';
import { formatDuration, formatShortTime } from '@/lib/time';
import type { JourneyIncomingItem, JourneyOutgoingItem } from '@/lib/types';
import { TopBar } from '@/components/TopBar';
import { AvatarSprite, PixelImage, SpriteSheet } from '@/components/Sprite';

export default function JourneyPage() {
  const { user, loading, clockOffsetMs, socketVersion } = useApp();
  const router = useRouter();
  const cached = getCached<{ incoming: JourneyIncomingItem[]; outgoing: JourneyOutgoingItem[] }>('journey');
  const [incoming, setIncoming] = useState<JourneyIncomingItem[]>(cached?.incoming || []);
  const [outgoing, setOutgoing] = useState<JourneyOutgoingItem[]>(cached?.outgoing || []);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!loading && !user) router.replace('/');
  }, [loading, user, router]);

  const loadJourney = useCallback(async () => {
    if (!user) return;
    try {
      const data = await fetchAndCache('journey', () =>
        apiFetch<{ incoming: JourneyIncomingItem[]; outgoing: JourneyOutgoingItem[] }>('/api/messages/journey')
      );
      setIncoming(data.incoming);
      setOutgoing(data.outgoing);
    } catch {
      // keep cached data
    }
  }, [user]);

  useEffect(() => {
    void loadJourney();
  }, [loadJourney, socketVersion]);

  const hasActiveTransit =
    outgoing.length > 0 || incoming.some((m) => !m.arrived);

  useEffect(() => {
    if (!hasActiveTransit) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [hasActiveTransit]);

  if (loading || !user) return null;

  const syncedNow = nowMs + clockOffsetMs;

  function calcProgress(sentAt: string, deliverAt: string) {
    const start = new Date(sentAt).getTime();
    const end = new Date(deliverAt).getTime();
    const total = Math.max(1, end - start);
    const pct = Math.min(100, Math.max(0, ((syncedNow - start) / total) * 100));
    const leftSec = Math.max(0, (end - syncedNow) / 1000);
    return { pct, leftSec, due: end <= syncedNow };
  }

  return (
    <>
      <TopBar />
      <main className="page-narrow">
        <div className="page-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <PixelImage src="/sprites/signpost.png" alt="" width={32} height={32} scale={2} />
            <div>
              <h1 className="heading-md">Journey</h1>
              <p className="muted-copy" style={{ margin: 0 }}>Messages currently travelling the lane.</p>
            </div>
          </div>
          <Link href="/write" className="btn btn-primary btn-sm">
            Write a letter
          </Link>
        </div>

        {/* Incoming */}
        <section style={{ marginBottom: 24 }}>
          <h2 className="label-heading">Headed to your mailbox ({incoming.length})</h2>
          {incoming.length === 0 ? (
            <div className="empty-note">Nothing headed your way right now.</div>
          ) : (
            <div className="journey-list">
              {incoming.map((m) => {
                const carrier = CARRIER_BY_ID[m.carrier] || CARRIER_BY_ID.letter;
                const { pct, leftSec, due } = calcProgress(m.sentAt, m.deliverAt);
                const ready = m.arrived || due;
                return (
                  <div key={m.id} className={`journey-card ${ready ? 'journey-card-ready' : ''}`}>
                    <div className="journey-top">
                      <div className="row-person">
                        {m.from && <AvatarSprite id={m.from.avatar} scale={2} />}
                        <div>
                          <div className="person-name">From {m.from?.username || 'a neighbour'}</div>
                          <div className="person-sub">
                            {carrier.name} · {ready ? 'Arrived!' : carrier.travelPhrase}
                          </div>
                        </div>
                      </div>
                      {ready ? (
                        <Link href={`/open/${m.id}`} className="btn btn-primary btn-sm">
                          Open mail
                        </Link>
                      ) : (
                        <span className="countdown-pill">{formatDuration(leftSec)} left</span>
                      )}
                    </div>

                    <div className="journey-lane">
                      <div className="journey-ground" />
                      <div className="journey-progress-bar" style={{ width: `${ready ? 100 : pct}%` }} />
                      <div
                        className="journey-sprite-pos"
                        style={{ left: `${Math.min(92, Math.max(8, ready ? 90 : pct))}%` }}
                      >
                        <SpriteSheet
                          src={`/sprites/carrier-${m.carrier}-travel.png`}
                          frameWidth={24}
                          frameHeight={24}
                          frames={4}
                          scale={2}
                          durationSec={0.65}
                          stillFrame={ready ? 0 : undefined}
                        />
                      </div>
                    </div>

                    <div style={{ fontSize: 16, color: '#543D4F' }}>
                      {ready
                        ? 'Your mailbox flag is up. Tap Open mail to read it!'
                        : `Sealed until ${formatShortTime(m.deliverAt)}. Contents stay hidden until arrival.`}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Outgoing */}
        <section>
          <h2 className="label-heading">On the road from you ({outgoing.length})</h2>
          {outgoing.length === 0 ? (
            <div className="empty-note">None of your letters are on the road right now.</div>
          ) : (
            <div className="journey-list">
              {outgoing.map((m) => {
                const carrier = CARRIER_BY_ID[m.carrier] || CARRIER_BY_ID.letter;
                const { pct, leftSec, due } = calcProgress(m.sentAt, m.deliverAt);
                return (
                  <div key={m.id} className="journey-card">
                    <div className="journey-top">
                      <div className="row-person">
                        {m.to && <AvatarSprite id={m.to.avatar} scale={2} />}
                        <div>
                          <div className="person-name">To {m.to?.username || 'a neighbour'}</div>
                          <div className="person-sub">
                            {carrier.name} · {due ? 'Arriving right now!' : carrier.travelPhrase}
                          </div>
                        </div>
                      </div>
                      <span className="countdown-pill">{due ? '0:00' : `${formatDuration(leftSec)} left`}</span>
                    </div>

                    <div className="journey-lane">
                      <div className="journey-ground" />
                      <div className="journey-progress-bar" style={{ width: `${due ? 100 : pct}%` }} />
                      <div
                        className="journey-sprite-pos"
                        style={{ left: `${Math.min(92, Math.max(8, due ? 90 : pct))}%` }}
                      >
                        <SpriteSheet
                          src={`/sprites/carrier-${m.carrier}-travel.png`}
                          frameWidth={24}
                          frameHeight={24}
                          frames={4}
                          scale={2}
                          durationSec={0.65}
                        />
                      </div>
                    </div>

                    <div style={{ fontSize: 16, color: '#543D4F' }}>
                      Sent at {formatShortTime(m.sentAt)} · Expected around {formatShortTime(m.deliverAt)}.
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </>
  );
}
