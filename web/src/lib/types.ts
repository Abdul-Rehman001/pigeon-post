import type { CarrierId, ThemeMode } from './config';

export interface PublicUser {
  id: string;
  username: string;
  avatar: string;
  friendCode: string;
  publicKey?: string | null;
}

export interface MeUser extends PublicUser {
  soundEnabled: boolean;
  readableFont: boolean;
  themeMode: ThemeMode;
  encryptedPrivateKey?: string | null;
  keySalt?: string | null;
  keyIv?: string | null;
  hasKeys?: boolean;
  createdAt: string;
}

export interface AppCounts {
  unopenedCount: number;
  inTransitInCount: number;
  inTransitOutCount: number;
  pendingFriendsCount: number;
}

export interface FriendLink {
  friendshipId: string;
  user: PublicUser;
  createdAt?: string;
}

export interface UnopenedMailItem {
  id: string;
  from: PublicUser | null;
  carrier: CarrierId;
  sentAt: string;
  deliverAt: string;
}

export interface JourneyIncomingItem extends UnopenedMailItem {
  arrived: boolean;
}

export interface JourneyOutgoingItem {
  id: string;
  to: PublicUser | null;
  carrier: CarrierId;
  sentAt: string;
  deliverAt: string;
}

export interface FullMessage {
  id: string;
  from: PublicUser | null;
  to: PublicUser | null;
  body: string;
  encrypted?: boolean;
  iv?: string | null;
  carrier: CarrierId;
  travelSeconds?: number;
  sentAt: string;
  deliverAt: string;
  openedAt: string | null;
  stamp?: string | null;
  stampedAt?: string | null;
}

export interface KeepsakeItem extends FullMessage {
  direction: 'received' | 'sent';
  delivered: boolean;
}

export interface ThreadMessage {
  id: string;
  direction: 'sent' | 'received';
  body: string | null;
  encrypted?: boolean;
  iv?: string | null;
  carrier: CarrierId;
  travelSeconds?: number;
  sentAt: string;
  deliverAt: string;
  openedAt: string | null;
  arrived: boolean;
  sealed: boolean;
  stamp?: string | null;
  stampedAt?: string | null;
}

export interface InviteItem {
  id: string;
  code: string;
  usedBy: { username: string } | null;
  usedAt: string | null;
  createdAt: string;
}
