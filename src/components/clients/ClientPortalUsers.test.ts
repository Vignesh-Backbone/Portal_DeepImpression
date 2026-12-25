import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { ClientPortalUsers } from './ClientPortalUsers';

const row = { id: 'u1', name: 'Priya', email: 'priya@example.com', isActive: true, invitedAt: null as string | null, lastLoginAt: null, hasPassword: false, regions: [] };

function html(over: Partial<typeof row>) {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  qc.setQueryData(['clients', 'c1', 'portal-users'], { data: [{ ...row, ...over }], countries: [] });
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(ClientPortalUsers, { clientId: 'c1', clientName: 'Dev Brand' })));
}

describe('ClientPortalUsers: Copy invite link', () => {
  it('is offered once the invite has been sent', () => {
    const out = html({ invitedAt: '2026-12-25T06:00:00Z' });
    expect(out).toContain('Copy invite link');
    expect(out).toContain('Send invite again');
  });
  it('is not offered before the invite is sent', () => expect(html({})).not.toContain('Copy invite link'));
  it('is not offered once the person has chosen a password', () => expect(html({ invitedAt: '2026-12-25T06:00:00Z', hasPassword: true })).not.toContain('Copy invite link'));
  it('is not offered for a login that is switched off', () => expect(html({ invitedAt: '2026-12-25T06:00:00Z', isActive: false })).not.toContain('Copy invite link'));
});
