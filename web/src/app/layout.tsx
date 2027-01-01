import type { Metadata, Viewport } from 'next';
import { AppProvider } from '@/context/AppContext';
import { GAME_CONFIG } from '@/lib/config';
import './globals.css';

export const metadata: Metadata = {
  title: GAME_CONFIG.appName,
  description: GAME_CONFIG.tagline,
  manifest: '/manifest.webmanifest',
  icons: {
    icon: '/pigeon.ico',
    shortcut: '/pigeon.ico',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#8B5A3C',
};

const themeInitScript = `
(function(){
  try {
    var mode = localStorage.getItem('pp_theme_mode') || 'auto';
    var h = new Date().getHours();
    var phase = mode === 'day' ? 'day' : mode === 'night' ? 'night'
      : (h >= 5 && h < 8) ? 'dawn'
      : (h >= 8 && h < 17) ? 'day'
      : (h >= 17 && h < 20) ? 'dusk' : 'night';
    document.documentElement.dataset.phase = phase;
    document.documentElement.dataset.theme = phase === 'night' ? 'dark' : 'light';
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700&family=Press+Start+2P&family=VT323&display=swap"
          rel="stylesheet"
        />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  );
}
