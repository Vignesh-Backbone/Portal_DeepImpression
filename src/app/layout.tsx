import type { Metadata, Viewport } from 'next';
import { GeistSans } from 'geist/font/sans';
import { Toaster } from 'sonner';
import './globals.css';
import { PwaRegister } from '@/components/pwa/PwaRegister';
import { FaviconAnimator } from '@/components/pwa/FaviconAnimator';

export const metadata: Metadata = {
  title: {
    default:  'Deep Impression',
    template: '%s | Deep Impression',
  },
  description: 'Employee self-service portal — attendance, leaves, tasks, and more.',
  applicationName: 'DI Desk',
  appleWebApp: { capable: true, title: 'DI Desk', statusBarStyle: 'black-translucent' },
  // The tab icon: white mark on a dark tile (the website keeps the purple one). favicon.ico is the still frame;
  // the GIF hops and sparkles (Firefox plays it; FaviconAnimator plays it in Chrome/Edge).
  icons: {
    icon: [{ url: '/favicon.gif', type: 'image/gif' }],
    apple: '/icons/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0b0817' },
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
        <FaviconAnimator />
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
