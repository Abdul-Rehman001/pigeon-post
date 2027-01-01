'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useApp } from '@/context/AppContext';
import { GAME_CONFIG } from '@/lib/config';
import { playTap } from '@/lib/sound';
import { AvatarSprite } from './Sprite';

const THEME_LABELS = {
  auto: 'AUTO',
  day: 'DAY',
  night: 'NIGHT',
};

export function TopBar() {
  const { user, counts, toast, themeMode, timePhase, dismissToast, toggleSound, cycleThemeMode, logout } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  if (!user) return null;

  const navItems = [
    { href: '/village', label: 'Village', shortLabel: 'Home', badge: counts.unopenedCount > 0 ? counts.unopenedCount : 0, alert: true },
    { href: '/write', label: 'Desk', shortLabel: 'Write', badge: 0, alert: false },
    {
      href: '/journey',
      label: 'Journey',
      shortLabel: 'Road',
      badge: counts.inTransitInCount + counts.inTransitOutCount,
      alert: false,
    },
    { href: '/keepsake', label: 'Keepsake', shortLabel: 'Box', badge: 0, alert: false },
    { href: '/settings', label: 'Settings', shortLabel: 'More', badge: 0, alert: false },
  ];

  const handleLogout = async () => {
    playTap(user.soundEnabled);
    await logout();
    router.push('/');
  };

  const currentPath = pendingHref || pathname;

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link
            href="/village"
            prefetch
            className="brand-link"
            onClick={() => {
              setPendingHref('/village');
              playTap(user.soundEnabled);
            }}
          >
            <AvatarSprite id="pigeon" scale={2} />
            <span className="brand-title">{GAME_CONFIG.appName}</span>
          </Link>

          <nav className="topbar-nav" aria-label="Village navigation">
            {navItems.map((item) => {
              const active = currentPath === item.href || (item.href === '/village' && currentPath === '/');
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch
                  onClick={() => {
                    setPendingHref(item.href);
                    playTap(user.soundEnabled);
                  }}
                  className={`nav-btn ${active ? 'nav-btn-active' : ''}`}
                >
                  <span>{item.label}</span>
                  {item.badge > 0 && (
                    <span className={`nav-badge ${item.alert ? 'nav-badge-alert' : ''}`}>
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="topbar-actions">
            <button
              type="button"
              onClick={() => {
                playTap(user.soundEnabled);
                void cycleThemeMode();
              }}
              className="icon-btn"
              title={`Sky theme: ${themeMode} (now ${timePhase})`}
              aria-label={`Change sky theme, currently ${themeMode}`}
            >
              {THEME_LABELS[themeMode]}
            </button>
            <button
              type="button"
              onClick={() => void toggleSound()}
              className="icon-btn"
              title={user.soundEnabled ? 'Mute sound' : 'Unmute sound'}
              aria-label={user.soundEnabled ? 'Mute sound' : 'Unmute sound'}
            >
              {user.soundEnabled ? 'SFX' : 'MUTE'}
            </button>
            <button type="button" onClick={() => void handleLogout()} className="icon-btn">
              Leave
            </button>
          </div>
        </div>
      </header>

      <nav className="bottom-nav" aria-label="Mobile navigation">
        {navItems.map((item) => {
          const active = currentPath === item.href || (item.href === '/village' && currentPath === '/');
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch
              onClick={() => {
                setPendingHref(item.href);
                playTap(user.soundEnabled);
              }}
              className={`bottom-nav-item ${active ? 'bottom-nav-active' : ''}`}
            >
              <span className="bottom-nav-label">{item.shortLabel}</span>
              {item.badge > 0 && (
                <span className={`bottom-nav-badge ${item.alert ? 'nav-badge-alert' : ''}`}>
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {toast && (
        <div className="arrival-toast" role="status" aria-live="polite">
          <div className="arrival-toast-body">
            <strong>{toast.title}</strong>
            <span>{toast.subtitle}</span>
          </div>
          <div className="arrival-toast-actions">
            {toast.href && (
              <Link href={toast.href} className="btn btn-primary btn-sm" onClick={dismissToast}>
                Open
              </Link>
            )}
            <button type="button" className="btn btn-paper btn-sm" onClick={dismissToast}>
              OK
            </button>
          </div>
        </div>
      )}
    </>
  );
}
