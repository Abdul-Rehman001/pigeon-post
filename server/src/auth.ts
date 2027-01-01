import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import type { HydratedDocument } from 'mongoose';
import { ENV } from './config';
import { User, type IUser } from './models';

export const AUTH_COOKIE = 'pp_session';

export interface TokenPayload {
  sub: string;
  username: string;
}

export interface AuthedRequest extends Request {
  user?: HydratedDocument<IUser>;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signToken(user: IUser): string {
  const payload: TokenPayload = { sub: user._id.toString(), username: user.username };
  return jwt.sign(payload, ENV.jwtSecret, { expiresIn: '30d' });
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, ENV.jwtSecret) as TokenPayload;
  } catch {
    return null;
  }
}

export function setAuthCookie(res: Response, token: string): void {
  res.cookie(AUTH_COOKIE, token, {
    httpOnly: true,
    sameSite: ENV.isProd ? 'none' : 'lax',
    secure: ENV.isProd,
    maxAge: 30 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res: Response): void {
  res.clearCookie(AUTH_COOKIE, {
    httpOnly: true,
    sameSite: ENV.isProd ? 'none' : 'lax',
    secure: ENV.isProd,
    path: '/',
  });
}

export function extractTokenFromCookieHeader(cookieHeader?: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [k, ...v] = part.trim().split('=');
    if (k === AUTH_COOKIE) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function generateFriendCode(username: string): string {
  const clean = username.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4).padEnd(3, 'X');
  const num = crypto.randomInt(1000, 9999);
  return `${clean}-${num}`;
}

export function generateInviteCode(): string {
  const words = ['POST', 'MAIL', 'WING', 'SEAL', 'QUILL', 'LANE', 'OAK', 'WREN', 'MOSS', 'BELL'];
  const word = words[crypto.randomInt(0, words.length)];
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) suffix += chars[crypto.randomInt(0, chars.length)];
  return `${word}-${suffix}`;
}

export function publicUser(user: IUser) {
  return {
    id: user._id.toString(),
    username: user.username,
    avatar: user.avatar,
    friendCode: user.friendCode,
    publicKey: user.publicKey || null,
  };
}

export function meUser(user: IUser) {
  return {
    ...publicUser(user),
    soundEnabled: user.soundEnabled,
    readableFont: user.readableFont,
    themeMode: user.themeMode || 'auto',
    encryptedPrivateKey: user.encryptedPrivateKey || null,
    keySalt: user.keySalt || null,
    keyIv: user.keyIv || null,
    hasKeys: Boolean(user.publicKey && user.encryptedPrivateKey && user.keySalt && user.keyIv),
    createdAt: user.createdAt,
  };
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const cookieToken = req.cookies?.[AUTH_COOKIE];
  const header = req.headers.authorization;
  const bearerToken = header?.startsWith('Bearer ') ? header.slice(7) : null;
  const token = cookieToken || bearerToken;

  if (!token) {
    res.status(401).json({ error: 'Please log in at the village gate first.' });
    return;
  }

  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Your session expired. Please log in again.' });
    return;
  }

  const user = await User.findById(payload.sub);
  if (!user) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }

  req.user = user;
  next();
}
