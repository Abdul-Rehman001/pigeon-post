'use client';

import React, { useState } from 'react';
import { apiFetch } from '@/lib/api';
import { GAME_CONFIG, STAMP_BY_ID } from '@/lib/config';
import { playStamp } from '@/lib/sound';

interface StampBarProps {
  messageId: string;
  currentStamp?: string | null;
  canStamp: boolean;
  soundEnabled?: boolean;
  onUpdated?: (stamp: string | null) => void;
}

export function StampBar({
  messageId,
  currentStamp = null,
  canStamp,
  soundEnabled = true,
  onUpdated,
}: StampBarProps) {
  const [busy, setBusy] = useState(false);

  const handleToggle = async (stampId: string) => {
    if (!canStamp || busy) return;
    setBusy(true);
    const next = currentStamp === stampId ? null : stampId;
    try {
      const res = await apiFetch<{ stamp: string | null }>(`/api/messages/${messageId}/stamp`, {
        method: 'POST',
        body: JSON.stringify({ stamp: next }),
      });
      playStamp(soundEnabled);
      onUpdated?.(res.stamp);
    } catch {
      // ignore transient error
    } finally {
      setBusy(false);
    }
  };

  if (!canStamp) {
    if (!currentStamp) return null;
    const s = STAMP_BY_ID[currentStamp];
    if (!s) return null;
    return (
      <div className="stamp-display" title={`Stamped: ${s.label}`}>
        <span className="stamp-badge" style={{ background: s.color }}>
          {s.mark}
        </span>
        <span className="person-sub">Stamped: {s.label}</span>
      </div>
    );
  }

  return (
    <div className="stamp-picker" role="group" aria-label="React with a stamp">
      <span className="stamp-label">Stamp:</span>
      {GAME_CONFIG.stamps.map((s) => {
        const active = currentStamp === s.id;
        return (
          <button
            key={s.id}
            type="button"
            disabled={busy}
            className={`stamp-btn ${active ? 'stamp-btn-active' : ''}`}
            style={active ? { background: s.color, color: '#FFF8E7' } : undefined}
            onClick={() => void handleToggle(s.id)}
            title={s.label}
            aria-label={s.label}
            aria-pressed={active}
          >
            <span className="stamp-mark">{s.mark}</span>
            <span className="stamp-text">{s.label}</span>
          </button>
        );
      })}
    </div>
  );
}
