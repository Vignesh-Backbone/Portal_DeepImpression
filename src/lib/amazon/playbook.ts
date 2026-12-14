import { ratios, type Totals } from './metrics';

// The Backbone AMS playbook: the rules Claude uses to suggest changes, kept in code so the flags on each row and the
// words in the tool descriptions say the same thing. Suggestions only - nothing here changes an account.

export const DEFAULT_TARGET_ACOS = 30;

export const PLAYBOOK = [
  'Backbone AMS playbook (suggest; never change anything without the person confirming):',
  '1. Negatives: a search term or target with spend and 0 orders (at least ~10 clicks, or spend above the account\'s average cost per order) -> suggest adding it as a negative (exact for a search term, ASIN for a product). Check it is not the brand\'s own term first.',
  '2. Bid cuts: a keyword/target with ACOS above the account\'s target ACOS (and 10+ clicks) -> cut the bid towards target (new bid ~ current bid x target ACOS / actual ACOS), at most 30% per step.',
  '3. Bid raises / harvest: good ACOS (at or below ~70% of target) with 2+ orders but few impressions -> raise the bid up to 30%. A converting search term that is not yet a keyword -> harvest it as an exact keyword in a manual campaign (and negate it in the auto/broad source).',
  '4. Budget-capped winners: a campaign at or above ~90% of its daily budget with ACOS at or below target -> suggest raising the budget (at most 50% per step).',
  'Always use the account\'s own target ACOS (flag "targetAcos"); if none is set, say so and use 30% as a placeholder. Never add money across currencies. Recent sales keep arriving for up to 14 days (SP), so judge the last few days gently.',
].join('\n');

export type Signal = 'negative_candidate' | 'bid_cut' | 'bid_raise' | 'harvest_candidate' | 'budget_capped_winner';

export interface SignalInput extends Totals { kind: 'search_term' | 'target'; isExactKeyword?: boolean; lowImpressions?: boolean }

/** Average cost per order for the whole account over the range: the "too much spend without an order" line. */
export function costPerOrder(t: Totals): number | null {
  return t.orders > 0 ? t.cost / t.orders : null;
}

export function signalsFor(row: SignalInput, targetAcos: number, accountCostPerOrder: number | null): Signal[] {
  const out: Signal[] = [];
  const { acos } = ratios(row);
  if (row.orders === 0 && row.cost > 0 && (row.clicks >= 10 || (accountCostPerOrder !== null && row.cost >= accountCostPerOrder))) out.push('negative_candidate');
  if (acos !== null && row.clicks >= 10 && acos > targetAcos) out.push('bid_cut');
  const good = acos !== null && acos <= targetAcos * 0.7 && row.orders >= 2;
  if (row.kind === 'target' && good && row.lowImpressions) out.push('bid_raise');
  if (row.kind === 'search_term' && good && !row.isExactKeyword) out.push('harvest_candidate');
  return out;
}

/** A campaign spending (nearly) all its budget at a good ACOS. */
export function budgetCapped(usagePercent: number | null, acos: number | null, targetAcos: number): boolean {
  return usagePercent !== null && usagePercent >= 90 && acos !== null && acos <= targetAcos;
}

/** Suggested new bid for a bid cut, capped at 30% down. */
export function suggestedBidCut(bid: number, acos: number, targetAcos: number): number {
  const ideal = bid * (targetAcos / acos);
  return Math.round(Math.max(ideal, bid * 0.7) * 100) / 100;
}
