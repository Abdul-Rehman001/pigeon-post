import fs from 'node:fs';
import path from 'node:path';

export interface CarrierConfig {
  id: 'superfast' | 'letter' | 'pigeon';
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

export interface GameConfig {
  appName: string;
  tagline: string;
  privacyNotice: string;
  carriers: CarrierConfig[];
  stamps: StampConfig[];
  avatars: AvatarConfig[];
  initialInvites: string[];
}

const configPath = path.resolve(__dirname, '../../config/game.config.json');
export const GAME_CONFIG: GameConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8'));

export const CARRIER_MAP = new Map<string, CarrierConfig>(
  GAME_CONFIG.carriers.map((c) => [c.id, c])
);

export const VALID_AVATARS = new Set<string>(GAME_CONFIG.avatars.map((a) => a.id));
export const VALID_STAMPS = new Set<string>(GAME_CONFIG.stamps.map((s) => s.id));
export const VALID_THEME_MODES = new Set<string>(['auto', 'day', 'night']);

export const ENV = {
  port: Number(process.env.PORT || 4000),
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/pigeon_post',
  jwtSecret: process.env.JWT_SECRET || 'dev-pigeon-post-secret-change-me',
  webOrigin: process.env.WEB_ORIGIN || 'http://localhost:3000',
  isProd: process.env.NODE_ENV === 'production',
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '',
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || '',
  vapidSubject: process.env.VAPID_SUBJECT || 'mailto:hello@pigeonpost.app',
};
