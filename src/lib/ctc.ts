/**
 * Salary structure from an annual CTC, as in Backbone's "EPF revision to Salary structure" sheet.
 *
 *   Basic            half of the fixed CTC
 *   HRA              half of Basic
 *   EPF              12% of monthly Basic, on at most the PF wage ceiling, rounded to the rupee each month
 *   Gratuity         4.81% of Basic
 *   Professional tax Rs 200 a month
 *   Spl. Allowance   whatever is left, so the parts always add back to the CTC
 *
 * Used by the HR salary calculator, and the same figures go into the offer and appointment letters.
 */
export const CTC_RULES = { pfCeiling: 25_000, pfRate: 0.12, gratuityRate: 0.0481, professionalTax: 2_400 };

export interface CtcSplit {
  fixed: number; variable: number; ctc: number;
  basic: number; hra: number; special: number; grossA: number;   // A: paid every month
  grossB: number;                                                 // B: variable pay
  epf: number; gratuity: number; grossC: number;                  // C: retirals, paid by the company
  professionalTax: number; incomeTax: number;
  /** Fixed pay in hand: A less the employee's own PF (same amount as the company's) and income tax. */
  takeHome: number;
  /** False when the CTC is too small to leave anything for the allowance. */
  ok: boolean;
}

/** `ctc` is the whole annual CTC, `variable` the part of it that is variable pay, `incomeTax` the yearly TDS if known. */
export function splitCtc(ctc: number, variable = 0, incomeTax = 0, rules = CTC_RULES): CtcSplit {
  const n = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);
  ctc = Math.round(n(ctc)); variable = Math.min(Math.round(n(variable)), ctc); incomeTax = Math.round(n(incomeTax));
  const fixed = ctc - variable;
  const basic = Math.round(fixed / 2), hra = Math.round(basic / 2);
  const epf = Math.round(Math.min(basic / 12, rules.pfCeiling) * rules.pfRate) * 12;
  const gratuity = Math.round(basic * rules.gratuityRate);
  const professionalTax = ctc > 0 ? rules.professionalTax : 0;
  const special = ctc - basic - hra - variable - epf - gratuity - professionalTax;
  const grossA = basic + hra + special;
  return { fixed, variable, ctc, basic, hra, special, grossA, grossB: variable, epf, gratuity, grossC: epf + gratuity, professionalTax, incomeTax,
    takeHome: grossA - epf - incomeTax, ok: ctc > 0 && special >= 0 };
}

/** The rows of the structure, in the sheet's order, each with its yearly and monthly amount (whole rupees). */
export function ctcRows(s: CtcSplit): { key: string; label: string; annual: number; monthly: number; total?: boolean; note?: string }[] {
  const row = (key: string, label: string, annual: number, extra: { total?: boolean; note?: string } = {}) => ({ key, label, annual, monthly: Math.round(annual / 12), ...extra });
  return [
    row('basic', 'Basic', s.basic), row('hra', 'HRA', s.hra), row('special', 'Special Allowance', s.special),
    row('grossA', 'Gross CTC (A)', s.grossA, { total: true }),
    row('variable', 'Variable Pay', s.variable), row('grossB', 'Gross CTC (B)', s.grossB, { total: true }),
    row('epf', 'EPF (employer)', s.epf), row('gratuity', 'Gratuity', s.gratuity), row('grossC', 'Gross CTC (C)', s.grossC, { total: true }),
    row('pt', 'Professional Tax', s.professionalTax),
    ...(s.incomeTax ? [row('it', 'Income Tax (TDS)', s.incomeTax)] : []),
    row('ctc', 'Total CTC (A + B + C + PT)', s.ctc, { total: true }),
    row('takeHome', 'Net Take Home (Fixed)', s.takeHome, { total: true, note: 'A less employee PF' + (s.incomeTax ? ' and income tax' : '') }),
  ];
}
