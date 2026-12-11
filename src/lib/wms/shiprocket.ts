/**
 * Shiprocket: the Website orders shipped from the warehouse. Signs in with the API user Vineeth set in Vercel
 * (SHIPROCKET_EMAIL, SHIPROCKET_PASSWORD: an API user made in Shiprocket under Settings > API, not the main login).
 * The token lasts 10 days; it is kept for a day here and fetched again after.
 */
import { PoolError } from '@/lib/wms/poolSheet';
import { parseShiprocketOrders, parseShiprocketStatuses, type OrderLine, type OrderState } from '@/lib/wms/orderSync';

const API = 'https://apiv2.shiprocket.in/v1/external';
let token: { value: string; at: number } | null = null;

export const shiprocketReady = () => !!(process.env.SHIPROCKET_EMAIL && process.env.SHIPROCKET_PASSWORD);

async function signIn(): Promise<string> {
  if (token && Date.now() - token.at < 24 * 3600_000) return token.value;
  if (!shiprocketReady()) throw new PoolError('Shiprocket is not connected yet: SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD are not set in Vercel.');
  const res = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: process.env.SHIPROCKET_EMAIL, password: process.env.SHIPROCKET_PASSWORD }), signal: AbortSignal.timeout(20_000) });
  const json = await res.json().catch(() => ({})) as { token?: string; message?: string };
  if (!res.ok || !json.token) throw new PoolError(`Shiprocket refused the sign-in (${res.status}${json.message ? `: ${String(json.message).slice(0, 120)}` : ''}). Check the API user's email and password in Vercel.`);
  token = { value: json.token, at: Date.now() };
  return json.token;
}

async function page(from: string, to: string, n: number): Promise<{ json: unknown; count: number }> {
  const auth = await signIn();
  const url = `${API}/orders?from=${from}&to=${to}&per_page=100&page=${n}&sort=ASC&sort_by=id`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${auth}` }, signal: AbortSignal.timeout(30_000) });
  if (res.status === 401) token = null;
  if (!res.ok) throw new PoolError(`Shiprocket did not return the orders (${res.status}).`);
  const json = await res.json();
  const d = (json as { data?: unknown }).data;
  const count = Array.isArray(d) ? d.length : Array.isArray((d as { data?: unknown })?.data) ? (d as { data: unknown[] }).data.length : 0;
  return { json, count };
}

/** Every order created between the two dates (yyyy-MM-dd), as lines of parcels that left, and every order's current status. Up to 3,000 orders. */
export async function shiprocketShipped(from: string, to: string): Promise<{ lines: OrderLine[]; states: OrderState[]; orders: number }> {
  const lines: OrderLine[] = [], states: OrderState[] = [];
  let orders = 0;
  for (let n = 1; n <= 30; n++) {
    const { json, count } = await page(from, to, n);
    orders += count;
    lines.push(...parseShiprocketOrders(json));
    states.push(...parseShiprocketStatuses(json));
    if (count < 100) break;
  }
  return { lines, states, orders };
}

/**
 * A connection check for the admin: signs in, reads the first page and says what came back, without any customer
 * detail: how many orders, the statuses seen, and the field names of one order (names only, no values).
 */
export async function shiprocketCheck(from: string, to: string) {
  const { json, count } = await page(from, to, 1);
  const d = (json as { data?: unknown }).data;
  const list = (Array.isArray(d) ? d : ((d as { data?: unknown[] })?.data ?? [])) as Record<string, unknown>[];
  const first = list[0] ?? {};
  const sub = (k: string) => { const v = first[k]; const o = Array.isArray(v) ? v[0] : v; return o && typeof o === 'object' ? Object.keys(o as object).sort() : null; };
  return {
    orders: count,
    statuses: [...new Set(list.map((o) => String(o.status ?? '')))],
    orderFields: Object.keys(first).sort(),
    productFields: sub('products'),
    shipmentFields: sub('shipments'),
    shippedLines: parseShiprocketOrders(json).length,
  };
}

export interface Pickup { name: string; address: string; city: string; state: string; pincode: string; orders: number; known: boolean }
/**
 * The pickup addresses on the Shiprocket account (Settings > Pickup Address), with how many orders of the last 30 days
 * each shipped from. Business addresses only: no contact name, phone or email is read out. A location that orders name
 * but the list no longer has is shown too (known: false).
 */
export async function shiprocketPickups(from: string, to: string): Promise<Pickup[]> {
  const auth = await signIn();
  const res = await fetch(`${API}/settings/company/pickup`, { headers: { Authorization: `Bearer ${auth}` }, signal: AbortSignal.timeout(20_000) });
  if (res.status === 401) token = null;
  if (!res.ok) throw new PoolError(`Shiprocket did not return the pickup addresses (${res.status}).`);
  const json = await res.json() as { data?: { shipping_address?: Record<string, unknown>[] } };
  const s = (v: unknown) => String(v ?? '').trim();
  const list: Pickup[] = (json.data?.shipping_address ?? []).map((a) => ({
    name: s(a.pickup_location), address: [s(a.address), s(a.address_2)].filter(Boolean).join(', '), city: s(a.city), state: s(a.state), pincode: s(a.pin_code), orders: 0, known: true,
  })).filter((a) => a.name);
  const count = new Map<string, number>();
  for (let n = 1; n <= 10; n++) {
    const { json: page1, count: got } = await page(from, to, n);
    const d = (page1 as { data?: unknown }).data;
    const orders = (Array.isArray(d) ? d : ((d as { data?: unknown[] })?.data ?? [])) as Record<string, unknown>[];
    for (const o of orders) { const p = s(o.pickup_location); if (p) count.set(p.toLowerCase(), (count.get(p.toLowerCase()) ?? 0) + 1); }
    if (got < 100) break;
  }
  for (const a of list) { a.orders = count.get(a.name.toLowerCase()) ?? 0; count.delete(a.name.toLowerCase()); }
  for (const [name, orders] of count) list.push({ name, address: '', city: '', state: '', pincode: '', orders, known: false });
  return list.sort((a, b) => b.orders - a.orders);
}
