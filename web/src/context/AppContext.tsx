'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { apiFetch, getStoredToken, setStoredToken } from '@/lib/api';
import {
  CARRIER_BY_ID,
  getTimePhase,
  SOCKET_URL,
  type CarrierId,
  type ThemeMode,
  type TimePhase,
} from '@/lib/config';
import { invalidateCache } from '@/lib/cache';
import {
  cachePrivateKey,
  clearCachedPrivateKey,
  clearCryptoMemoryCache,
  generateAndWrapKeyBundle,
  isWebCryptoAvailable,
  loadCachedPrivateKey,
  unwrapPrivateKey,
} from '@/lib/crypto';
import { playArrive, playSeen, setLocalMuted } from '@/lib/sound';
import type { AppCounts, MeUser, PublicUser } from '@/lib/types';

export interface ArrivalToast {
  id: string;
  title: string;
  subtitle: string;
  href?: string;
}

const THEME_STORAGE_KEY = 'pp_theme_mode';

function readStoredThemeMode(): ThemeMode {
  if (typeof window === 'undefined') return 'auto';
  try {
    const v = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (v === 'auto' || v === 'day' || v === 'night') return v;
  } catch {
    // ignore
  }
  return 'auto';
}

function writeStoredThemeMode(mode: ThemeMode) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // ignore
  }
}

interface AppContextValue {
  user: MeUser | null;
  privateKeyJwk: JsonWebKey | null;
  counts: AppCounts;
  loading: boolean;
  clockOffsetMs: number;
  toast: ArrivalToast | null;
  socketVersion: number;
  themeMode: ThemeMode;
  timePhase: TimePhase;
  dismissToast: () => void;
  showToast: (toast: ArrivalToast) => void;
  refreshMe: () => Promise<void>;
  setSession: (user: MeUser, token?: string, privKeyJwk?: JsonWebKey | null) => Promise<void>;
  unlockWithPassword: (password: string) => Promise<void>;
  logout: () => Promise<void>;
  updateSettings: (patch: {
    avatar?: string;
    soundEnabled?: boolean;
    readableFont?: boolean;
    themeMode?: ThemeMode;
  }) => Promise<void>;
  toggleSound: () => Promise<void>;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  cycleThemeMode: () => Promise<void>;
}

const DEFAULT_COUNTS: AppCounts = {
  unopenedCount: 0,
  inTransitInCount: 0,
  inTransitOutCount: 0,
  pendingFriendsCount: 0,
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<MeUser | null>(null);
  const [privateKeyJwk, setPrivateKeyJwk] = useState<JsonWebKey | null>(null);
  const [counts, setCounts] = useState<AppCounts>(DEFAULT_COUNTS);
  const [loading, setLoading] = useState(true);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [toast, setToast] = useState<ArrivalToast | null>(null);
  const [socketVersion, setSocketVersion] = useState(0);
  const [themeMode, setThemeModeState] = useState<ThemeMode>('auto');
  const [timePhase, setTimePhase] = useState<TimePhase>('day');

  const socketRef = useRef<Socket | null>(null);
  const soundEnabledRef = useRef(true);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const stored = readStoredThemeMode();
    setThemeModeState(stored);
    setTimePhase(getTimePhase(stored));
  }, []);

  useEffect(() => {
    const apply = () => {
      const nextPhase = getTimePhase(themeMode);
      setTimePhase(nextPhase);
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.phase = nextPhase;
        document.documentElement.dataset.theme = nextPhase === 'night' ? 'dark' : 'light';
      }
    };
    apply();
    const id = setInterval(apply, 60_000);
    return () => clearInterval(id);
  }, [themeMode]);

  useEffect(() => {
    soundEnabledRef.current = user ? user.soundEnabled : true;
    if (user) {
      setLocalMuted(!user.soundEnabled);
      if (user.themeMode) {
        setThemeModeState(user.themeMode);
        writeStoredThemeMode(user.themeMode);
      }
      // Restore cached private key for seamless page reloads
      const cached = loadCachedPrivateKey(user.id);
      if (cached) setPrivateKeyJwk(cached);
    }
  }, [user]);

  const dismissToast = useCallback(() => {
    setToast(null);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }, []);

  const showToast = useCallback((next: ArrivalToast) => {
    setToast(next);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 6500);
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const data = await apiFetch<{ user: MeUser; counts: AppCounts; serverNow: string }>('/api/auth/me');
      setUser(data.user);
      setCounts(data.counts);
      if (data.serverNow) {
        setClockOffsetMs(new Date(data.serverNow).getTime() - Date.now());
      }
      const cached = loadCachedPrivateKey(data.user.id);
      if (cached) setPrivateKeyJwk(cached);
    } catch {
      setUser(null);
      setPrivateKeyJwk(null);
      setCounts(DEFAULT_COUNTS);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  useEffect(() => {
    if (!user) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      return;
    }

    const token = getStoredToken();
    const socket = io(SOCKET_URL, {
      withCredentials: true,
      transports: ['polling', 'websocket'],
      auth: token ? { token } : undefined,
    });
    socketRef.current = socket;

    const bump = () => setSocketVersion((v) => v + 1);

    socket.on('mailbox:sync', (data: { unopenedCount: number; inTransitInCount: number; serverNow?: string }) => {
      if (data.serverNow) {
        setClockOffsetMs(new Date(data.serverNow).getTime() - Date.now());
      }
      setCounts((prev) => ({
        ...prev,
        unopenedCount: data.unopenedCount,
        inTransitInCount: data.inTransitInCount,
      }));
      bump();
    });

    socket.on('message:arrived', (payload: { id: string; from: PublicUser | null; carrier: CarrierId }) => {
      const carrier = CARRIER_BY_ID[payload.carrier] || CARRIER_BY_ID.letter;
      playArrive(soundEnabledRef.current, payload.carrier);
      setCounts((prev) => ({
        ...prev,
        unopenedCount: prev.unopenedCount + 1,
        inTransitInCount: Math.max(0, prev.inTransitInCount - 1),
      }));
      showToast({
        id: `arrived-${payload.id}`,
        title: 'The red flag is up!',
        subtitle: payload.from
          ? `${carrier.arrivedPhrase} From ${payload.from.username}.`
          : carrier.arrivedPhrase,
        href: `/open/${payload.id}`,
      });
      bump();
    });

    socket.on('message:delivered', (payload: { id: string; to: PublicUser | null; carrier: CarrierId }) => {
      setCounts((prev) => ({
        ...prev,
        inTransitOutCount: Math.max(0, prev.inTransitOutCount - 1),
      }));
      if (payload.to) {
        showToast({
          id: `delivered-${payload.id}`,
          title: 'Safe arrival!',
          subtitle: `Your ${CARRIER_BY_ID[payload.carrier]?.shortName.toLowerCase() || 'mail'} reached ${payload.to.username}'s mailbox.`,
        });
      }
      bump();
    });

    socket.on('message:seen', () => {
      playSeen(soundEnabledRef.current);
      bump();
    });

    socket.on('message:incoming_transit', () => {
      setCounts((prev) => ({ ...prev, inTransitInCount: prev.inTransitInCount + 1 }));
      bump();
    });

    socket.on('message:opened', () => {
      setCounts((prev) => ({ ...prev, unopenedCount: Math.max(0, prev.unopenedCount - 1) }));
      bump();
    });

    socket.on('message:stamped', () => {
      bump();
    });

    socket.on('friend:updated', () => {
      void refreshMe();
      bump();
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user?.id, refreshMe, showToast]);

  const setSession = useCallback(
    async (nextUser: MeUser, token?: string, privKeyJwk?: JsonWebKey | null) => {
      if (token) setStoredToken(token);
      if (privKeyJwk) {
        cachePrivateKey(nextUser.id, privKeyJwk);
        setPrivateKeyJwk(privKeyJwk);
      }
      setUser(nextUser);
      await refreshMe();
    },
    [refreshMe]
  );

  const unlockWithPassword = useCallback(
    async (password: string) => {
      if (!user) return;
      if (!isWebCryptoAvailable()) {
        throw new Error('Your browser does not support Web Crypto encryption.');
      }

      if (user.hasKeys && user.encryptedPrivateKey && user.keySalt && user.keyIv) {
        // Verify password on server first for a clear error message, then unwrap locally.
        const check = await apiFetch<{ user: MeUser }>('/api/auth/keys/unlock', {
          method: 'POST',
          body: JSON.stringify({ password }),
        });
        const priv = await unwrapPrivateKey(
          password,
          check.user.encryptedPrivateKey!,
          check.user.keySalt!,
          check.user.keyIv!
        );
        cachePrivateKey(check.user.id, priv);
        setPrivateKeyJwk(priv);
        setUser(check.user);
      } else {
        // Legacy account upgrading to E2EE for the first time
        const bundle = await generateAndWrapKeyBundle(password);
        const res = await apiFetch<{ user: MeUser }>('/api/auth/keys', {
          method: 'POST',
          body: JSON.stringify({
            password,
            publicKey: bundle.publicKey,
            encryptedPrivateKey: bundle.encryptedPrivateKey,
            keySalt: bundle.keySalt,
            keyIv: bundle.keyIv,
          }),
        });
        cachePrivateKey(res.user.id, bundle.privateKeyJwk);
        setPrivateKeyJwk(bundle.privateKeyJwk);
        setUser(res.user);
      }
    },
    [user]
  );

  const logout = useCallback(async () => {
    const uid = user?.id;
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setStoredToken(null);
    if (uid) clearCachedPrivateKey(uid);
    clearCryptoMemoryCache();
    invalidateCache();
    setPrivateKeyJwk(null);
    setUser(null);
    setCounts(DEFAULT_COUNTS);
    dismissToast();
  }, [user?.id, dismissToast]);

  const updateSettings = useCallback(
    async (patch: {
      avatar?: string;
      soundEnabled?: boolean;
      readableFont?: boolean;
      themeMode?: ThemeMode;
    }) => {
      const data = await apiFetch<{ user: MeUser }>('/api/auth/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setUser(data.user);
      if (typeof patch.soundEnabled === 'boolean') {
        setLocalMuted(!patch.soundEnabled);
      }
      if (patch.themeMode) {
        setThemeModeState(patch.themeMode);
        writeStoredThemeMode(patch.themeMode);
      }
    },
    []
  );

  const toggleSound = useCallback(async () => {
    if (!user) return;
    await updateSettings({ soundEnabled: !user.soundEnabled });
  }, [user, updateSettings]);

  const setThemeMode = useCallback(
    async (mode: ThemeMode) => {
      setThemeModeState(mode);
      writeStoredThemeMode(mode);
      if (user) {
        await updateSettings({ themeMode: mode });
      }
    },
    [user, updateSettings]
  );

  const cycleThemeMode = useCallback(async () => {
    const order: ThemeMode[] = ['auto', 'day', 'night'];
    const next = order[(order.indexOf(themeMode) + 1) % order.length];
    await setThemeMode(next);
  }, [themeMode, setThemeMode]);

  return (
    <AppContext.Provider
      value={{
        user,
        privateKeyJwk,
        counts,
        loading,
        clockOffsetMs,
        toast,
        socketVersion,
        themeMode,
        timePhase,
        dismissToast,
        showToast,
        refreshMe,
        setSession,
        unlockWithPassword,
        logout,
        updateSettings,
        toggleSound,
        setThemeMode,
        cycleThemeMode,
      }}
    >
      <div className={user?.readableFont ? 'readable-font-mode' : ''}>{children}</div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
