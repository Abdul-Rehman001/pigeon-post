import rawConfig from '@config/game.config.json';

export type CarrierId = 'superfast' | 'letter' | 'pigeon';
export type ThemeMode = 'auto' | 'day' | 'night';
export type TimePhase = 'dawn' | 'day' | 'dusk' | 'night';

export interface CarrierConfig {
  id: CarrierId;
  name: string;
  shortName: string;
  travelSeconds: number;
  minTravelSeconds: number;
  maxTravelSeconds: number;
  travelPresets: number[];
  maxChars: number;
  description: string;
  openingLabel: string;
  sendPhrase: string;
  travelPhrase: string;
  arrivedPhrase: string;
  accentColor: string;
  spriteFrames: number;
  travelFrames: number;
  openDurationMs: number;
}

export interface StampConfig {
  id: string;
  label: string;
  mark: string;
  color: string;
}

export interface AvatarConfig {
  id: string;
  label: string;
}

export const GAME_CONFIG = rawConfig as {
  appName: string;
  tagline: string;
  privacyNotice: string;
  carriers: CarrierConfig[];
  stamps: StampConfig[];
  avatars: AvatarConfig[];
  initialInvites: string[];
};

export const CARRIER_BY_ID: Record<CarrierId, CarrierConfig> = GAME_CONFIG.carriers.reduce(
  (acc, c) => {
    acc[c.id] = c;
    return acc;
  },
  {} as Record<CarrierId, CarrierConfig>
);

export const STAMP_BY_ID: Record<string, StampConfig> = GAME_CONFIG.stamps.reduce(
  (acc, s) => {
    acc[s.id] = s;
    return acc;
  },
  {} as Record<string, StampConfig>
);

export function getTimePhase(mode: ThemeMode, date: Date = new Date()): TimePhase {
  if (mode === 'day') return 'day';
  if (mode === 'night') return 'night';
  const h = date.getHours();
  if (h >= 5 && h < 8) return 'dawn';
  if (h >= 8 && h < 17) return 'day';
  if (h >= 17 && h < 20) return 'dusk';
  return 'night';
}

export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
export const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || API_URL;
