import type { Metadata, Viewport } from 'next';
import { GeistSans } from 'geist/font/sans';
import { Toaster } from 'sonner';
import './globals.css';
import { PwaRegister } from '@/components/pwa/PwaRegister';

export const metadata: Metadata = {
  title: {
    default:  'Backbone Dungeon',
    template: '%s | Backbone Dungeon',
  },
  description: 'Employee self-service portal — attendance, leaves, tasks, and more.',
  applicationName: 'Backbone',
  appleWebApp: { capable: true, title: 'Backbone', statusBarStyle: 'black-translucent' },
  // Backbone mark on a white tile.
  icons: {
    icon: [{ url: '/favicon.ico', sizes: 'any' }, { url: '/favicon.png', type: 'image/png', sizes: '32x32' }],
    apple: '/icons/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#16123A' },
  ],
};

/**
 * Runs before React hydration — reads localStorage and applies the .dark
 * class immediately so there is zero flash of wrong theme on load.
 */
function ThemeScript() {
  const script = `
    (function() {
      try {
        var t = localStorage.getItem('di-theme');
        if (t === 'dark') {
          document.documentElement.classList.add('dark');
        }
      } catch(e) {}
    })();
  `;
  // dangerouslySetInnerHTML is intentional here — this must be an inline script
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      <body className="min-h-full font-sans">
        {children}
        <PwaRegister />
        <Toaster
          richColors
          position="top-right"
          duration={4000}
          toastOptions={{ style: { fontFamily: 'var(--font-geist-sans)' } }}
        />
      </body>
    </html>
  );
}
