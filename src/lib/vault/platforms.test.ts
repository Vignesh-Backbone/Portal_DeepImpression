import { describe, expect, it } from 'vitest';
import { PLATFORMS, PLATFORM_GROUPS, lookFor, matchPlatform } from './platforms';

describe('vault platforms', () => {
  it('has unique keys and only known groups', () => {
    expect(new Set(PLATFORMS.map((p) => p.key)).size).toBe(PLATFORMS.length);
    for (const p of PLATFORMS) expect(PLATFORM_GROUPS).toContain(p.group);
  });

  it('matches by service name, ignoring case and punctuation', () => {
    expect(matchPlatform('google ads')?.key).toBe('google-ads');
    expect(matchPlatform('Instagram')?.key).toBe('instagram');
    expect(matchPlatform('Meta Ads Manager!')?.key).toBe('meta-business');
  });

  it('prefers the more specific platform', () => {
    expect(matchPlatform('Google Ads account')?.key).toBe('google-ads');
    expect(matchPlatform('Google account')?.key).toBe('google-workspace');
    expect(matchPlatform('Google Analytics 4')?.key).toBe('ga4');
  });

  it('does not match inside other words', () => {
    expect(matchPlatform('Wixom intranet')).toBeNull();
    expect(matchPlatform('Metaverse club')).toBeNull();
  });

  it('falls back to the domain', () => {
    expect(matchPlatform('Our shop', 'shopify.com')?.key).toBe('shopify');
    expect(matchPlatform('Panel', 'hpanel.hostinger.com')?.key).toBe('hostinger');
  });

  it('can tell from "what it is for" when the service is generic', () => {
    expect(matchPlatform('Login', null, 'Search Console access')?.key).toBe('gsc');
  });

  it('gives unknown tools a steady look in the Other group', () => {
    const a = lookFor('Acme CRM');
    expect(a.group).toBe('Other');
    expect(a.known).toBe(false);
    expect(lookFor('Acme CRM').color).toBe(a.color);
    expect(a.mark).toBe('Ac');
  });
});
