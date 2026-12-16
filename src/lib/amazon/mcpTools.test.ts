import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerMcpTools } from '../mcpTools';

// The Amazon change tools are thin wrappers: they must exist and must hit the Desk endpoints that enforce the rules.

type Handler = (args: Record<string, unknown>) => Promise<{ content: { text: string }[]; isError?: boolean }>;

function collect() {
  const tools = new Map<string, Handler>();
  const server = { tool: (name: string, ...rest: unknown[]) => { tools.set(name, rest[rest.length - 1] as Handler); } };
  registerMcpTools(server as never, { baseUrl: 'https://desk.test', token: 't' });
  return tools;
}

const calls: { method: string; url: string; body: unknown }[] = [];
function mockFetch() {
  calls.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify({ data: { ok: true } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
}
afterEach(() => vi.unstubAllGlobals());

describe('Amazon MCP tools', () => {
  it('registers read, change and admin tools', () => {
    const names = [...collect().keys()];
    for (const n of ['list_amazon_accounts', 'map_amazon_account', 'sync_amazon_account', 'hide_amazon_accounts', 'amazon_campaign_summary', 'amazon_search_terms',
      'amazon_keywords_targets', 'amazon_placements', 'amazon_budget_status', 'set_amazon_target_acos', 'amazon_preview_change',
      'amazon_apply_change', 'amazon_undo_change', 'amazon_change_log', 'amazon_changes_switch', 'set_amazon_approvers']) {
      expect(names).toContain(n);
    }
  });

  it('preview posts the change to Desk; apply and undo post to the change', async () => {
    const tools = collect();
    mockFetch();
    const change = { type: 'bid', items: [{ adType: 'SP', targetId: '123', changePercent: -20 }] };
    await tools.get('amazon_preview_change')!({ accountId: 'acc1', reason: 'ACOS 80%', change });
    await tools.get('amazon_apply_change')!({ changeId: 'ch1' });
    await tools.get('amazon_undo_change')!({ changeId: 'ch1' });
    expect(calls.map((c) => `${c.method} ${c.url.replace('https://desk.test', '')}`)).toEqual([
      'POST /api/amazon/changes', 'POST /api/amazon/changes/ch1/apply', 'POST /api/amazon/changes/ch1/undo',
    ]);
    expect(calls[0].body).toEqual({ accountId: 'acc1', reason: 'ACOS 80%', change });
  });

  it('kill switch and approvers read without arguments and write with them', async () => {
    const tools = collect();
    mockFetch();
    await tools.get('amazon_changes_switch')!({});
    await tools.get('amazon_changes_switch')!({ paused: true, reason: 'test' });
    await tools.get('set_amazon_approvers')!({ clientId: 'c1' });
    await tools.get('set_amazon_approvers')!({ clientId: 'c1', userIds: ['u1'] });
    expect(calls.map((c) => `${c.method} ${c.url.replace('https://desk.test', '')}`)).toEqual([
      'GET /api/amazon/changes/settings', 'PATCH /api/amazon/changes/settings', 'GET /api/amazon/approvers?clientId=c1', 'PUT /api/amazon/approvers',
    ]);
  });
});
