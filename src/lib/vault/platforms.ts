// The tools a digital marketing agency keeps logins for. Used to pick a platform when adding a login (it fills in the
// name, site and login page) and to give each login a coloured tile and a group, so the list is easy to scan.
// Pure data and string matching: no database, easy to test.

export type PlatformGroup = 'Ads' | 'Social media' | 'Analytics & SEO' | 'Website & hosting' | 'Email & messaging' | 'Design & files' | 'Other';

export const PLATFORM_GROUPS: PlatformGroup[] = ['Ads', 'Social media', 'Analytics & SEO', 'Website & hosting', 'Email & messaging', 'Design & files', 'Other'];

export interface Platform {
  key: string;
  name: string;          // what goes in the "service" field
  group: PlatformGroup;
  domain: string;        // the site, shown to everyone
  loginUrl: string;      // where the sign-in page is
  mark: string;          // 1-2 letters shown in the tile
  color: string;         // tile colour (hex)
  /** extra words in a service name that mean this platform */
  match: string[];
}

export const PLATFORMS: Platform[] = [
  // Ads
  { key: 'meta-business', name: 'Meta Business Suite',  group: 'Ads', domain: 'business.facebook.com', loginUrl: 'https://business.facebook.com', mark: 'M', color: '#1877F2', match: ['meta business', 'business manager', 'business suite', 'ads manager', 'meta ads', 'facebook ads', 'meta'] },
  { key: 'google-ads',    name: 'Google Ads',           group: 'Ads', domain: 'ads.google.com', loginUrl: 'https://ads.google.com', mark: 'Ad', color: '#4285F4', match: ['google ads', 'adwords'] },
  { key: 'linkedin-ads',  name: 'LinkedIn Ads',         group: 'Ads', domain: 'linkedin.com', loginUrl: 'https://www.linkedin.com/campaignmanager', mark: 'in', color: '#0A66C2', match: ['linkedin ads', 'campaign manager'] },
  { key: 'tiktok-ads',    name: 'TikTok Ads',           group: 'Ads', domain: 'ads.tiktok.com', loginUrl: 'https://ads.tiktok.com', mark: 'Tk', color: '#111111', match: ['tiktok'] },
  { key: 'x-ads',         name: 'X Ads',                group: 'Ads', domain: 'ads.x.com', loginUrl: 'https://ads.x.com', mark: 'X', color: '#222222', match: ['x ads', 'twitter ads'] },
  // Social media
  { key: 'instagram',     name: 'Instagram',            group: 'Social media', domain: 'instagram.com', loginUrl: 'https://www.instagram.com/accounts/login', mark: 'Ig', color: '#E1306C', match: ['instagram', 'insta'] },
  { key: 'facebook',      name: 'Facebook Page',        group: 'Social media', domain: 'facebook.com', loginUrl: 'https://www.facebook.com/login', mark: 'f', color: '#1877F2', match: ['facebook'] },
  { key: 'youtube',       name: 'YouTube',              group: 'Social media', domain: 'youtube.com', loginUrl: 'https://studio.youtube.com', mark: 'Yt', color: '#E62117', match: ['youtube', 'yt studio'] },
  { key: 'linkedin',      name: 'LinkedIn Page',        group: 'Social media', domain: 'linkedin.com', loginUrl: 'https://www.linkedin.com/login', mark: 'in', color: '#0A66C2', match: ['linkedin'] },
  { key: 'x',             name: 'X (Twitter)',          group: 'Social media', domain: 'x.com', loginUrl: 'https://x.com/i/flow/login', mark: 'X', color: '#222222', match: ['twitter', 'x.com'] },
  { key: 'pinterest',     name: 'Pinterest',            group: 'Social media', domain: 'pinterest.com', loginUrl: 'https://www.pinterest.com/login', mark: 'P', color: '#E60023', match: ['pinterest'] },
  { key: 'threads',       name: 'Threads',              group: 'Social media', domain: 'threads.net', loginUrl: 'https://www.threads.net/login', mark: '@', color: '#222222', match: ['threads'] },
  { key: 'google-business', name: 'Google Business Profile', group: 'Social media', domain: 'business.google.com', loginUrl: 'https://business.google.com', mark: 'G', color: '#34A853', match: ['google business', 'gmb', 'my business', 'business profile'] },
  // Analytics & SEO
  { key: 'ga4',           name: 'Google Analytics',     group: 'Analytics & SEO', domain: 'analytics.google.com', loginUrl: 'https://analytics.google.com', mark: 'GA', color: '#E37400', match: ['analytics', 'ga4'] },
  { key: 'gsc',           name: 'Search Console',       group: 'Analytics & SEO', domain: 'search.google.com', loginUrl: 'https://search.google.com/search-console', mark: 'Sc', color: '#34A853', match: ['search console', 'webmaster'] },
  { key: 'gtm',           name: 'Tag Manager',          group: 'Analytics & SEO', domain: 'tagmanager.google.com', loginUrl: 'https://tagmanager.google.com', mark: 'Tm', color: '#4285F4', match: ['tag manager', 'gtm'] },
  { key: 'looker',        name: 'Looker Studio',        group: 'Analytics & SEO', domain: 'lookerstudio.google.com', loginUrl: 'https://lookerstudio.google.com', mark: 'Ls', color: '#4285F4', match: ['looker', 'data studio'] },
  { key: 'semrush',       name: 'Semrush',              group: 'Analytics & SEO', domain: 'semrush.com', loginUrl: 'https://www.semrush.com/login', mark: 'Se', color: '#FF642D', match: ['semrush'] },
  { key: 'ahrefs',        name: 'Ahrefs',               group: 'Analytics & SEO', domain: 'ahrefs.com', loginUrl: 'https://app.ahrefs.com/user/login', mark: 'Ah', color: '#FF7A00', match: ['ahrefs'] },
  { key: 'hotjar',        name: 'Hotjar',               group: 'Analytics & SEO', domain: 'hotjar.com', loginUrl: 'https://insights.hotjar.com', mark: 'Hj', color: '#FD3A5C', match: ['hotjar', 'clarity'] },
  // Website & hosting
  { key: 'wordpress',     name: 'WordPress admin',      group: 'Website & hosting', domain: 'wordpress.org', loginUrl: 'https://', mark: 'Wp', color: '#21759B', match: ['wordpress', 'wp admin', 'wp-admin'] },
  { key: 'shopify',       name: 'Shopify',              group: 'Website & hosting', domain: 'shopify.com', loginUrl: 'https://accounts.shopify.com/store-login', mark: 'Sh', color: '#5E8E3E', match: ['shopify'] },
  { key: 'wix',           name: 'Wix',                  group: 'Website & hosting', domain: 'wix.com', loginUrl: 'https://users.wix.com/signin', mark: 'Wx', color: '#0C6EFC', match: ['wix'] },
  { key: 'webflow',       name: 'Webflow',              group: 'Website & hosting', domain: 'webflow.com', loginUrl: 'https://webflow.com/dashboard/login', mark: 'Wf', color: '#146EF5', match: ['webflow'] },
  { key: 'hostinger',     name: 'Hostinger',            group: 'Website & hosting', domain: 'hostinger.com', loginUrl: 'https://hpanel.hostinger.com', mark: 'H', color: '#673DE6', match: ['hostinger', 'hpanel'] },
  { key: 'godaddy',       name: 'GoDaddy',              group: 'Website & hosting', domain: 'godaddy.com', loginUrl: 'https://sso.godaddy.com', mark: 'Gd', color: '#1BDBDB', match: ['godaddy'] },
  { key: 'namecheap',     name: 'Namecheap',            group: 'Website & hosting', domain: 'namecheap.com', loginUrl: 'https://www.namecheap.com/myaccount/login', mark: 'Nc', color: '#DE3723', match: ['namecheap'] },
  { key: 'cloudflare',    name: 'Cloudflare',           group: 'Website & hosting', domain: 'cloudflare.com', loginUrl: 'https://dash.cloudflare.com/login', mark: 'Cf', color: '#F38020', match: ['cloudflare'] },
  // Email & messaging
  { key: 'google-workspace', name: 'Google account',    group: 'Email & messaging', domain: 'google.com', loginUrl: 'https://accounts.google.com', mark: 'G', color: '#4285F4', match: ['google account', 'google workspace', 'gmail', 'google'] },
  { key: 'whatsapp',      name: 'WhatsApp Business',    group: 'Email & messaging', domain: 'business.whatsapp.com', loginUrl: 'https://business.whatsapp.com', mark: 'Wa', color: '#25D366', match: ['whatsapp', 'wati', 'interakt'] },
  { key: 'mailchimp',     name: 'Mailchimp',            group: 'Email & messaging', domain: 'mailchimp.com', loginUrl: 'https://login.mailchimp.com', mark: 'Mc', color: '#E8A400', match: ['mailchimp'] },
  { key: 'brevo',         name: 'Brevo',                group: 'Email & messaging', domain: 'brevo.com', loginUrl: 'https://app.brevo.com', mark: 'Br', color: '#0B996E', match: ['brevo', 'sendinblue'] },
  { key: 'hubspot',       name: 'HubSpot',              group: 'Email & messaging', domain: 'hubspot.com', loginUrl: 'https://app.hubspot.com/login', mark: 'Hs', color: '#FF7A59', match: ['hubspot'] },
  { key: 'zoho',          name: 'Zoho',                 group: 'Email & messaging', domain: 'zoho.com', loginUrl: 'https://accounts.zoho.in', mark: 'Zo', color: '#C8202B', match: ['zoho'] },
  { key: 'klaviyo',       name: 'Klaviyo',              group: 'Email & messaging', domain: 'klaviyo.com', loginUrl: 'https://www.klaviyo.com/login', mark: 'Kl', color: '#222222', match: ['klaviyo'] },
  // Design & files
  { key: 'canva',         name: 'Canva',                group: 'Design & files', domain: 'canva.com', loginUrl: 'https://www.canva.com/login', mark: 'Cv', color: '#00B4C4', match: ['canva'] },
  { key: 'adobe',         name: 'Adobe Creative Cloud', group: 'Design & files', domain: 'adobe.com', loginUrl: 'https://account.adobe.com', mark: 'Ad', color: '#FA0F00', match: ['adobe', 'photoshop', 'premiere', 'illustrator'] },
  { key: 'figma',         name: 'Figma',                group: 'Design & files', domain: 'figma.com', loginUrl: 'https://www.figma.com/login', mark: 'Fg', color: '#A259FF', match: ['figma'] },
  { key: 'drive',         name: 'Google Drive',         group: 'Design & files', domain: 'drive.google.com', loginUrl: 'https://drive.google.com', mark: 'Dr', color: '#1FA463', match: ['google drive', 'drive'] },
  { key: 'dropbox',       name: 'Dropbox',              group: 'Design & files', domain: 'dropbox.com', loginUrl: 'https://www.dropbox.com/login', mark: 'Db', color: '#0061FF', match: ['dropbox'] },
];

const OTHER_COLORS = ['#7C5CFF', '#0EA5A4', '#D97706', '#DB2777', '#4F46E5', '#059669', '#DC2626', '#0284C7'];

export interface PlatformLook { key: string; group: PlatformGroup; mark: string; color: string; known: boolean }

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9. ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Which platform a login is for, from its service name and domain. The longest, most specific match wins ("Google Ads" beats "Google"). */
export function matchPlatform(service: string | null | undefined, domain?: string | null, label?: string | null): Platform | null {
  const s = norm(service);
  const d = norm(domain);
  const l = norm(label);
  let best: { p: Platform; score: number } | null = null;
  for (const p of PLATFORMS) {
    for (const w of [p.name.toLowerCase(), ...p.match]) {
      const word = norm(w);
      if (!word) continue;
      const wordRe = new RegExp(`(^| )${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`);
      let score = 0;
      if (s === word) score = 1000 + word.length;
      else if (wordRe.test(s)) score = 500 + word.length;
      else if (word.length > 4 && wordRe.test(l)) score = 100 + word.length; // "what it is for": "Google Account & Google Ads"
      if (score && (!best || score > best.score)) best = { p, score };
    }
    if (d && (d === p.domain || d.endsWith(`.${p.domain}`)) && (!best || best.score < 50)) best = { p, score: 50 };
  }
  return best?.p ?? null;
}

/** How to draw a login: a known platform gets its colour and mark; anything else gets a steady colour from its name. */
export function lookFor(service: string | null | undefined, domain?: string | null, label?: string | null): PlatformLook {
  const p = matchPlatform(service, domain, label);
  if (p) return { key: p.key, group: p.group, mark: p.mark, color: p.color, known: true };
  const name = (service ?? '?').trim() || '?';
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { key: `other:${name.toLowerCase()}`, group: 'Other', mark: name.slice(0, 2).replace(/^./, (c) => c.toUpperCase()), color: OTHER_COLORS[h % OTHER_COLORS.length], known: false };
}
