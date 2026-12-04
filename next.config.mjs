/** @type {import('next').NextConfig} */
// Headers that stop the portal being embedded in someone else's page (clickjacking), stop browsers
// guessing file types, and limit what leaks to other sites. The CSP below only uses directives that
// cannot break pages: it forbids framing and plugins and locks base/form targets to this site.
const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
];

// The "Allow access" screen for connecting Claude posts to this site, which then redirects (303) back to the
// app's registered address. Browsers apply form-action to that redirect too, so here it must also list the
// addresses an app may register (same list as src/lib/oauthRedirects.ts), or the button silently does nothing.
const oauthRedirectHosts = ['claude.ai', 'claude.com', ...(process.env.OAUTH_ALLOWED_REDIRECT_HOSTS || '')
  .split(',').map((h) => h.trim().toLowerCase()).filter((h) => /^[a-z0-9.-]+$/.test(h))];
const oauthFormTargets = oauthRedirectHosts.flatMap((h) => [`https://${h}`, `https://*.${h}`]).join(' ');
const consentHeaders = [
  { key: 'Content-Security-Policy', value: `frame-ancestors 'none'; base-uri 'self'; form-action 'self' ${oauthFormTargets}${process.env.OAUTH_ALLOW_LOCALHOST === 'true' ? ' http://localhost:* http://127.0.0.1:*' : ''}; object-src 'none'` },
];

const nextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // Keep Vercel function bundles small: the musl query engines are only for the Alpine Docker
  // image, and the Prisma CLI / SWC binaries are build-time only.
  outputFileTracingExcludes: {
    '/**/*': [
      'node_modules/.prisma/client/libquery_engine-linux-musl*',
      'node_modules/prisma/**',
      'node_modules/@prisma/engines/**',
      'node_modules/@swc/**',
      'node_modules/@next/swc*/**',
    ],
  },
  async headers() {
    // Later rules win for the same header, so the consent page's wider form-action replaces the strict one.
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/oauth/authorize', headers: consentHeaders },
    ];
  },
  transpilePackages: [
    '@tiptap/extension-mention',
    '@tiptap/suggestion',
    '@react-pdf/renderer',
    '@react-pdf/reconciler',
    '@react-pdf/layout',
    '@react-pdf/primitives',
    '@react-pdf/font',
    '@react-pdf/image',
    '@react-pdf/textkit',
    '@react-pdf/fns',
  ],
};

export default nextConfig;
