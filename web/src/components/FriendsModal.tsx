'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/context/AppContext';
import { playTap } from '@/lib/sound';
import type { FriendLink, InviteItem } from '@/lib/types';
import { AvatarSprite } from './Sprite';

interface FriendsModalProps {
  open: boolean;
  onClose: () => void;
  onChanged?: () => void;
}

export function FriendsModal({ open, onClose, onChanged }: FriendsModalProps) {
  const { user, refreshMe, socketVersion } = useApp();
  const [accepted, setAccepted] = useState<FriendLink[]>([]);
  const [incoming, setIncoming] = useState<FriendLink[]>([]);
  const [outgoing, setOutgoing] = useState<FriendLink[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{
        accepted: FriendLink[];
        incomingRequests: FriendLink[];
        outgoingRequests: FriendLink[];
      }>('/api/friends');
      setAccepted(data.accepted);
      setIncoming(data.incomingRequests);
      setOutgoing(data.outgoingRequests);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load, socketVersion]);

  if (!open || !user) return null;

  const handleSendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!query.trim()) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ status: string; friend: { username: string } }>('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ query: query.trim() }),
      });
      playTap(user.soundEnabled);
      setQuery('');
      setNotice(
        res.status === 'accepted'
          ? `You and ${res.friend.username} are now neighbours!`
          : `Invited ${res.friend.username} to be neighbours.`
      );
      await load();
      await refreshMe();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send request.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateInviteLink = async () => {
    setError('');
    setNotice('');
    setInviteBusy(true);
    try {
      const res = await apiFetch<{ invite: InviteItem }>('/api/invites', { method: 'POST' });
      const url = `${window.location.origin}/?invite=${encodeURIComponent(res.invite.code)}`;
      playTap(user.soundEnabled);
      try {
        await navigator.clipboard.writeText(url);
        setNotice(`Invite link copied! (${res.invite.code})`);
      } catch {
        setNotice(`Share this link: ${url}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not make invite link.');
    } finally {
      setInviteBusy(false);
    }
  };

  const handleAccept = async (friendshipId: string) => {
    setError('');
    try {
      await apiFetch(`/api/friends/${friendshipId}/accept`, { method: 'POST' });
      playTap(user.soundEnabled);
      setNotice('New cottage added to the village!');
      await load();
      await refreshMe();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not accept.');
    }
  };

  const handleRemove = async (friendshipId: string, label: string) => {
    setError('');
    try {
      await apiFetch(`/api/friends/${friendshipId}`, { method: 'DELETE' });
      playTap(user.soundEnabled);
      setNotice(`Removed ${label}.`);
      await load();
      await refreshMe();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove.');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Village neighbours">
        <div className="modal-header">
          <h2 className="heading-sm">Neighbours</h2>
          <button type="button" className="btn btn-paper btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="toggle-row" style={{ marginBottom: 10 }}>
          <div>
            <div className="person-sub">Your friend code</div>
            <strong className="code-pill">{user.friendCode}</strong>
          </div>
          <button
            type="button"
            className="btn btn-sky btn-sm"
            onClick={() => void handleCreateInviteLink()}
            disabled={inviteBusy}
          >
            {inviteBusy ? 'Stamping...' : 'Copy invite link'}
          </button>
        </div>

        <form onSubmit={handleSendRequest} className="inline-form">
          <input
            type="text"
            className="pixel-input"
            placeholder="Username or friend code (e.g. PIP-4821)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={32}
          />
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Add
          </button>
        </form>

        {error && <div className="alert-box alert-error">{error}</div>}
        {notice && <div className="alert-box alert-ok">{notice}</div>}

        {incoming.length > 0 && (
          <section className="modal-section">
            <h3 className="label-heading">Knocking at the door ({incoming.length})</h3>
            {incoming.map((req) => (
              <div key={req.friendshipId} className="list-row">
                <div className="row-person">
                  <AvatarSprite id={req.user.avatar} scale={2} />
                  <div>
                    <div className="person-name">{req.user.username}</div>
                    <div className="person-sub">{req.user.friendCode}</div>
                  </div>
                </div>
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void handleAccept(req.friendshipId)}
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    className="btn btn-paper btn-sm"
                    onClick={() => void handleRemove(req.friendshipId, req.user.username)}
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        <section className="modal-section">
          <h3 className="label-heading">Friends ({accepted.length})</h3>
          {accepted.length === 0 ? (
            <p className="empty-note">No neighbours yet. Add a friend above or share a new invite link.</p>
          ) : (
            accepted.map((f) => (
              <div key={f.friendshipId} className="list-row">
                <div className="row-person">
                  <AvatarSprite id={f.user.avatar} scale={2} />
                  <div>
                    <div className="person-name">{f.user.username}</div>
                    <div className="person-sub">{f.user.friendCode}</div>
                  </div>
                </div>
                <div className="row-actions">
                  <Link href={`/chat/${f.user.id}`} className="btn btn-primary btn-sm" onClick={onClose}>
                    Chat
                  </Link>
                  <Link href={`/write?to=${f.user.id}`} className="btn btn-wood btn-sm" onClick={onClose}>
                    Write
                  </Link>
                  <button
                    type="button"
                    className="btn btn-paper btn-sm"
                    onClick={() => void handleRemove(f.friendshipId, f.user.username)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))
          )}
        </section>

        {outgoing.length > 0 && (
          <section className="modal-section">
            <h3 className="label-heading">Waiting for reply ({outgoing.length})</h3>
            {outgoing.map((req) => (
              <div key={req.friendshipId} className="list-row">
                <div className="row-person">
                  <AvatarSprite id={req.user.avatar} scale={2} />
                  <div>
                    <div className="person-name">{req.user.username}</div>
                    <div className="person-sub">Request sent</div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-paper btn-sm"
                  onClick={() => void handleRemove(req.friendshipId, req.user.username)}
                >
                  Cancel
                </button>
              </div>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
