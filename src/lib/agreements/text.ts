/**
 * The words of the agreement. The fixed clauses are copied from Backbone's two masters
 * (Google Drive › Backbone Client Agreements › 01 Master Agreement, INDIA and UAE).
 * Only the client details, the scope and the commercials change from client to client.
 * If Backbone changes a master, change the matching text here.
 *
 * The result is a simple list of blocks that both the Word and the PDF writers draw.
 */
import type { AgreementData, IndiaData, Platform, UaeData } from './types';
import { fileSafe, inr, joinAnd, longDate, pctWords, rs, shortDate } from './format';

export type Block =
  | { t: 'title'; text: string }
  | { t: 'p'; text: string; bold?: boolean; center?: boolean; indent?: boolean }
  /** Numbered clause heading, e.g. "3. DURATION OF THE AGREEMENT & TERMINATION". */
  | { t: 'h'; text: string }
  /** Lettered or numbered list: each item is drawn as "(a) text". */
  | { t: 'list'; items: string[]; style: 'alpha' | 'upper' | 'num' }
  | { t: 'table'; head: string[]; rows: string[][]; widths: number[] }
  | { t: 'sign'; left: string[]; right: string[] }
  | { t: 'break' };

/** "(a)", "(B)" or "3." for item i of a list. */
export const listLabel = (style: 'alpha' | 'upper' | 'num', i: number) =>
  style === 'num' ? `${i + 1}.` : `(${String.fromCharCode((style === 'upper' ? 65 : 97) + (i % 26))})`;

export const CONSULTANT = {
  name: 'BBONE Global Marketing Solutions Pvt Ltd',
  address: ['No.161, Ground Floor, Puttaiah Compound', '80 Ft Road, Ashwath Nagar', 'Bengaluru 560094'],
  oneLine: 'No.161, Ground Floor, Puttaiah Compound, 80Ft Road, Ashwath Nagar, Bengaluru 560094, India',
  pan: 'AANCB9862B',
  phone: '9947290006',
  email: 'vineethayyappan@backboneindia.com',
  signatory: 'Vineeth T A',
  designation: 'MD',
  bank: 'A/c no. 50200114280464, HDFC Bank, Brooke Fields, Bengaluru Branch, IFSC: HDFC0002870',
};

const RECITALS_BC = [
  'Consultant has represented to the company that it has expertise in managing the brands/products of the company at online portals/platforms and agree to help the company in managing their sales on online portals/platforms.',
  'The purpose of the agreement is to establish the conditions under which consultant will provide services to the Company on the terms and conditions as defined hereunder.',
];
const CONFIDENTIALITY = 'All documents produced during the agreement are the property of the Company and are to be handed over to the Company. The Consultant is forbidden from publishing, communicating to third parties or any of the information or report, without written authorization from the company.';
const DISPUTE = 'The parties agreed that they will attempt to reach amicable settlement of their differences, if any, arising under this agreement. Courts at Bangalore, Karnataka shall have exclusive jurisdiction over any dispute arising under this agreement.';
const FM_1 = 'If either Party is temporarily rendered unable, wholly or in part, by Force Majeure to perform its duties or accept performance by the other Party under this Agreement, it is agreed that the affected Party shall give notice to the other Party with immediate effect giving full particulars of such Force majeure. The duties of such Parties as are affected by such Force Majeure shall be suspended during the period of disability.';
const FM_DEF = 'The “Force majeure” as employed herein shall mean acts of God, strikes, lockouts, lockdown by central/State or local authorities, industrial disturbances, war, blockades, insurrections, riots, epidemics, civil disturbances, explosions, fire, floods, earthquakes, storms, lightning and any other causes similar to the kind herein enumerate which are beyond the control of any Party and which by the exercise of due care and diligence any party is unable to overcome.';
const NO_PO = 'There shall be no Purchase Order (PO) issued against which invoices will be raised. Invoices shall be generated as per the scope of work and agreed commercial terms.';
const WITNESS = 'AS WITNESS, the hands of the Parties hereto or there duly authorized representatives the day and year first above written.';
const ENTIRE = 'This Agreement constitutes the entire understanding between the Parties relating to the subject matter hereof and supersedes all prior representations, writings, negotiations or understandings with respect hereto.';

function consultantParty(panLabel: string): Block {
  return { t: 'p', text: `${CONSULTANT.name}, having registered office at ${CONSULTANT.oneLine}, having ${panLabel} ${CONSULTANT.pan} (hereinafter referred to as the “Consultant”) which expression shall unless excluded by or repugnant to the context be deemed to include his or her heirs, successors, legal representatives and assigns of the one part.` };
}

function noticeBlocks(d: AgreementData): Block[] {
  return [
    { t: 'p', text: 'If to the Consultant:', bold: true },
    { t: 'p', text: [CONSULTANT.name, ...CONSULTANT.address, `Contact No.: ${CONSULTANT.phone}`, `E-mail: ${CONSULTANT.email}`].join('\n'), indent: true },
    { t: 'p', text: 'If to the Company:', bold: true },
    { t: 'p', text: [d.client.legalName, d.client.address, `Contact No.: ${d.client.phone}`, `E-mail: ${d.client.email}`].join('\n'), indent: true },
  ];
}

function signature(d: AgreementData): Block[] {
  return [
    { t: 'p', text: WITNESS },
    { t: 'sign', left: [`For ${CONSULTANT.name}`, '', '', CONSULTANT.signatory, CONSULTANT.designation], right: [`For ${d.client.legalName}`, '', '', d.client.signatoryName, d.client.signatoryDesignation] },
    { t: 'p', text: 'Witness:\n1.\n\n2.' },
  ];
}

// ── India ─────────────────────────────────────────────────────────────────────

/** "Amazon.in - Clicktech (Vendor / 1P)" → "Amazon.in"; the bit before " - ". */
const channel = (p: Platform) => p.name.split(' - ')[0].trim();
/** "Amazon.in - Clicktech (Vendor / 1P)" → "Clicktech". */
const partner = (p: Platform) => (p.name.split(' - ')[1] ?? p.name).replace(/\(.*?\)/g, '').trim();
const isAmazon = (p: Platform) => /amazon/i.test(p.name);
const isFlipkartMarket = (p: Platform) => /flipkart/i.test(p.name) && !/minutes/i.test(p.name);

function adChannels(p: Platform): string {
  if (isAmazon(p)) return 'Sponsored Products, Sponsored Brands, Sponsored Brands Video, Sponsored Display and Brand Store traffic campaigns';
  if (isFlipkartMarket(p)) return 'Product Listing Ads and event-linked visibility and banner placements';
  return 'category, banner and keyword-led advertising placements';
}

/** Hands out sub-clause numbers A1.1, A1.2… so none are skipped. */
const counter = (prefix: string) => { let i = 0; return () => `${prefix}.${++i}`; };

function india(d: IndiaData): Block[] {
  const c = d.client;
  const full = d.platforms.filter((p) => p.level === 'full');
  const ads = d.platforms.filter((p) => p.level === 'ads');
  const vendors = full.filter((p) => p.vendor);
  const adsNames = joinAnd(ads.map((p) => p.name));
  const hasFull = full.length > 0;
  const variable = d.variablePct > 0;
  const floors = variable && full.some((p) => p.floor != null && p.floor > 0);
  const start = longDate(d.commencementDate);

  const out: Block[] = [
    { t: 'title', text: 'CONSULTANCY AGREEMENT' },
    { t: 'p', text: `This consultancy agreement is made and executed on ${longDate(d.agreementDate)} BY AND BETWEEN` },
    consultantParty('PAN-'),
    { t: 'p', text: 'AND', bold: true, center: true },
    { t: 'p', text: `${c.legalName}, a company incorporated under the Companies Act 1956/2013, having its registered office at ${c.address}, India, having PAN- ${c.registration} (hereafter referred to as the ‘Company’) which expression shall mean and include its successors, successors in office and assigns) of the other Part;` },
    { t: 'p', text: 'Consultant and Company are hereinafter individually referred to as the ‘Party’ and collectively referred to as the ‘Parties’.' },
    { t: 'p', text: 'WHEREAS:', bold: true },
    { t: 'list', style: 'upper', items: [`Company is engaged in the business of selling ${c.business} products online and offline`, ...RECITALS_BC] },
    { t: 'p', text: 'NOW THIS AGREEMENT IS WITNESSETH AS FOLLOWS:', bold: true },
    { t: 'h', text: '1. SCOPE OF WORK: As per Annexure I' },
    { t: 'h', text: '2. CONSULTANCY FEES: As per Annexure I' },
    { t: 'h', text: '3. DURATION OF THE AGREEMENT & TERMINATION' },
    { t: 'p', text: `The period of service shall commence from ${start} and continue until terminated by either party, subject to a one (1) month prior written notice/email from either party. Notwithstanding anything contained herein to the contrary, either party may terminate this agreement for convenience, upon 30 days written notice to the other party.` },
    { t: 'h', text: '4. INDEPENDENT CONTRACTOR STATUS' },
    { t: 'p', text: 'The Consultant agrees that this Agreement creates an independent contractor relationship, not an employment relationship. The Consultant acknowledges and agrees that the Company will not provide the Consultant with any employee benefits, including without limitation any social security, medical, or pension payments, and that income tax withholding is Consultant’s responsibility. The Consultant shall be solely responsible for its employees and all related statutory liabilities. Such employees shall not be deemed employees of the Company, and the Consultant shall indemnify the Company against any claims or liabilities arising from their acts or omissions.' },
    { t: 'h', text: '5. CONFIDENTIALITY' },
    { t: 'p', text: CONFIDENTIALITY },
    { t: 'h', text: '6. NOTICE' },
    { t: 'p', text: 'Any notice which may be given by a Party under this Agreement shall be deemed to have been duly delivered if delivered by hand, first class post, or electronic mail to the address specified in this Agreement or any other address notified in writing to the other Party. Subject to any applicable local law provisions to the contrary, any such communication shall be deemed to have been made to the other Party, if delivered by:' },
    { t: 'list', style: 'alpha', items: ['First class post, 2 days from the date of posting;', 'Hand or by facsimile transmission, on the date of such delivery or transmission; and', 'Electronic mail, when the Party sending such communication receives confirmation of such delivery by electronic mail.'] },
    ...noticeBlocks(d),
    { t: 'h', text: '7. OTHER CONDITIONS' },
    { t: 'list', style: 'alpha', items: [
      'The Consultant shall be solely responsible for its employees and all related statutory liabilities. Such employees shall not be deemed employees of the Company, and the Consultant shall indemnify the Company against any related claims or liabilities.',
      'This Agreement does not grant either party any exclusive rights.',
      'This Agreement may not be amended for any other reason without the prior written consent of both the Parties.',
      'Neither party shall be liable for indirect or consequential losses. The Consultant’s liability shall be limited to the last one month’s payment received from the Company.',
      'If any provision is found invalid or unenforceable, the remaining provisions shall remain effective. Neither party may assign or transfer its rights under this Agreement without the other party’s prior written consent.',
      'Any changes to the remuneration shall be mutually agreed upon by both parties, formally communicated via email, and documented through a separate Annexure forming part of this Agreement.',
      ENTIRE,
    ] },
    { t: 'h', text: '8. DISPUTE AND APPLICABLE LAW' },
    { t: 'p', text: DISPUTE },
    { t: 'h', text: '9. FORCE MAJEURE' },
    { t: 'p', text: FM_1 },
    { t: 'p', text: `${FM_DEF} If Force Majeure continues for more than one month, the Agreement may be terminated by mutual consent, with accounts settled accordingly.` },
    { t: 'h', text: '10. SERVICE TERMS & PAYMENT CONDITIONS' },
    { t: 'p', text: `Service Period: The period of service shall commence from ${start} and continue until terminated by either party, subject to a one (1) month prior written notice/email from either party. If the termination becomes effective in the middle of a month, the company shall clear all pending payments immediately upon termination, without any delay.` },
    { t: 'p', text: `Invoices: All invoices will be billed to ${c.invoiceEntity}, any change in the address or bank account of the company to be intimated to the other party via email.` },
    { t: 'p', text: 'Payment Terms:', bold: true },
    { t: 'list', style: 'alpha', items: [`All payments for the services rendered shall be made in INR to ${CONSULTANT.name} bank account: ${CONSULTANT.bank}. Any changes in the bank account shall be intimated time to time.`, NO_PO] },
    ...signature(d),
    { t: 'break' },
    { t: 'title', text: 'ANNEXURE - I' },
    { t: 'p', text: 'SCOPE OF WORK AND COMMERCIALS', bold: true, center: true },
    { t: 'p', text: 'This Annexure forms an integral part of the Consultancy Agreement and is referred to at Clause 1 (Services) and Clause 2 (Consultancy Fees) of that Agreement.' },
    { t: 'p', text: 'PART A - SCOPE OF WORK', bold: true },
  ];

  // A1 Platforms
  const a1 = counter('A1');
  out.push({ t: 'h', text: 'A1. Platforms and Level of Engagement' });
  out.push({ t: 'p', text: `${a1()} Consultant shall provide services on the following platforms, at the level of engagement stated against each:` });
  out.push({ t: 'table', head: ['SL.', 'PLATFORM', 'LEVEL OF ENGAGEMENT', 'SERVICES COVERED'], widths: [8, 42, 25, 25],
    rows: d.platforms.map((p, i) => [String(i + 1), p.name, p.level === 'full' ? 'Full management' : 'Advertising only', p.level === 'full' ? 'Clauses A2 to A7' : 'Clause A3 only']) });
  if (ads.length) out.push({ t: 'p', text: `${a1()} On ${adsNames}, Consultant’s scope is limited to the advertising services described at Clause A3. Catalogue creation, purchase orders, inventory, pricing, order operations and reconciliation on ${ads.length > 1 ? 'those platforms' : 'that platform'} shall remain the responsibility of the Company.` });

  // A2 KAM
  const a2 = counter('A2');
  out.push({ t: 'h', text: 'A2. Key Account Management and Platform Coordination' });
  out.push({ t: 'p', text: `${a2()} Consultant shall assign a dedicated Key Account Manager ("KAM") to the Company. The KAM shall be the single point of contact between the Company and Consultant, and shall be accountable for all deliverables under this Annexure.` });
  if (hasFull) {
    out.push({ t: 'p', text: `${a2()} Day-to-day account management on the fully managed platforms, comprising:` });
    out.push({ t: 'list', style: 'alpha', items: [
      `Daily monitoring of ${vendors.length ? 'purchase orders, ' : ''}order status, inventory, listing health and pricing;`,
      'Stock cover and replenishment tracking, with stock-out risk reported in advance;',
      'Resolution of listing suppressions, catalogue errors and account-health issues;',
      'Handling of returns, refunds, customer complaints and platform tickets through to closure;',
      'Execution of pricing within the agreed price architecture, and monitoring of price parity across platforms.',
    ] });
    const events = [
      ...(full.some(isAmazon) ? ['Great Indian Festival'] : []),
      ...(full.some(isFlipkartMarket) ? ['Big Billion Days'] : []),
      ...(full.some(isAmazon) ? ['Prime Day'] : []),
    ];
    out.push({ t: 'p', text: `${a2()} Platform and category-team coordination, comprising:` });
    out.push({ t: 'list', style: 'alpha', items: [
      ...(vendors.length ? [`Purchase order management with ${joinAnd(vendors.map(partner))} - raising, tracking and follow-through, fill-rate control, and resolution of short supply and appointments;`] : []),
      vendors.length ? 'Cost price and CCOGS submissions, revisions and negotiation with platform category teams;' : 'Cost price submissions, revisions and negotiation with platform category teams;',
      `Deal tags, event nominations and promotional slot bookings${events.length ? `, including ${joinAnd(events)}` : ''};`,
      'Category manager relationship management, including periodic reviews and joint business planning;',
      'New programme enrolments, platform approvals, brand registry and compliance follow-ups.',
    ] });
  }
  out.push({ t: 'p', text: `${a2()} The KAM shall coordinate all Consultant functions engaged on the Brand’s account - advertising, cataloguing and listing operations, design and reconciliation - and shall consolidate their output into a single monthly plan and a single monthly report.` });

  // A3 Advertising
  const a3 = counter('A3');
  const seen = new Set<string>();
  const adItems: string[] = [];
  for (const p of d.platforms) {
    const ch = isAmazon(p) ? channel(p) : p.name;
    if (seen.has(ch)) continue;
    seen.add(ch);
    adItems.push(`${ch} - ${adChannels(p)};`);
  }
  if (adItems.length) adItems[adItems.length - 1] = adItems[adItems.length - 1].replace(/;$/, '.');
  out.push({ t: 'h', text: 'A3. Advertising Management' });
  out.push({ t: 'p', text: `${a3()} Consultant shall plan, execute, optimise and report advertising on the following channels:` });
  out.push({ t: 'list', style: 'alpha', items: adItems });
  out.push({ t: 'p', text: `${a3()} Consultant shall issue a monthly advertising report covering spend, advertising sales, ACOS, TACOS, wasted spend eliminated, keyword and placement movement, and the advertising plan for the following month.` });
  out.push({ t: 'p', text: `${a3()} All advertising budgets shall be funded by the Company directly to the respective platform. Consultant shall not hold, route or invoice advertising spend, and shall charge no commission or percentage on advertising spend.` });

  // A4–A7 only when something is fully managed. Numbers follow on without gaps.
  let sec = 4;
  const secNo: Record<string, number> = {};
  if (hasFull) {
    const n = sec++; secNo.launch = n; const k = counter(`A${n}`);
    out.push({ t: 'h', text: `A${n}. Product Launches - Benchmarking and Pre-Launch P&L` });
    out.push({ t: 'p', text: `${k()} Prior to the launch of any new product on a fully managed platform, Consultant shall complete and submit to the Company:` });
    out.push({ t: 'list', style: 'alpha', items: [
      'Category and competitor benchmarking;',
      'Demand sizing, including search volume, seasonality and estimated volumes for month one, month three and month six;',
      'A pre-launch profit and loss working covering landed cost, platform commission, fulfilment and shipping, returns provision and advertising allowance at target ACOS, with contribution margin modelled at three price scenarios;',
      'A written go / no-go recommendation stating the recommended launch price, platform sequence and advertising investment required.',
    ] });
    out.push({ t: 'p', text: `${k()} On approval by the Company, Consultant shall execute the launch.` });
    out.push({ t: 'p', text: `${k()} Cost of goods sold and landed cost data required for the pre-launch working shall be provided by the Company.` });
  }
  {
    const n = sec++; const k = counter(`A${n}`);
    out.push({ t: 'h', text: `A${n}. Monthly Sales and Advertising Plan` });
    out.push({ t: 'p', text: `${k()} Consultant shall issue a written plan before the commencement of each calendar month, covering:` });
    out.push({ t: 'list', style: 'alpha', items: [
      'Sales plan - platform-wise and SKU-wise targets, split between organic and advertising-driven revenue;',
      'Advertising plan - budget by platform, campaign type and objective, with target ACOS and ROAS per campaign group;',
      'Event calendar - platform events and promotional cycles mapped against stock cover and budget;',
      ...(hasFull ? ['Inventory plan - days of cover per platform, replenishment triggers and SKUs at stock-out risk;', 'Pricing and promotion plan - everyday operating price, promotional floor and approved discount events for the month.'] : []),
    ].map((s, i, a) => (i === a.length - 1 ? s.replace(/;$/, '.') : s)) });
    out.push({ t: 'p', text: `${k()} Consultant shall track performance against plan on a weekly basis and shall provide a written variance note where actual performance deviates materially from plan.` });
  }
  if (hasFull) {
    const n = sec++; const k = counter(`A${n}`);
    out.push({ t: 'h', text: `A${n}. Listing of New Products` });
    out.push({ t: 'p', text: `${k()} On the fully managed platforms, Consultant shall carry out listing creation and go-live.` });
    out.push({ t: 'p', text: `${k()} Creation of listing content - copywriting, keyword research deliverables, image design, A+ / EBC design, infographics and video - is not included in the monthly retainer and shall be quoted and charged separately, per SKU or per batch, on the Company’s written request.` });
    const m = sec++; const r = counter(`A${m}`);
    out.push({ t: 'h', text: `A${m}. Account Reconciliation and Consolidated P&L` });
    out.push({ t: 'p', text: `${r()} On the fully managed platforms, Consultant shall carry out monthly settlement reconciliation, matching payouts against orders, commissions, fees and deductions.` });
    out.push({ t: 'p', text: `${r()} Consultant shall identify and file recoverable claims, including lost and damaged inventory, incorrect fee charges, short payments, return and refund discrepancies, and chargeback disputes.` });
    out.push({ t: 'p', text: `${r()} Consultant shall prepare a consolidated monthly profit and loss statement at platform and SKU level, stating contribution margin after cost of goods sold, commission, fulfilment, returns, storage and advertising, together with variance commentary and recommended corrective actions.` });
    out.push({ t: 'p', text: `${r()} Cost of goods sold, landed cost and GST input data shall be provided by the Company. Consultant’s reporting is dependent on, and limited by, the accuracy of the cost data provided.` });
  }
  const lastScope = sec - 1;
  // Fix the "Clauses A2 to A7" references in the A1 table to the real last scope clause
  const a1Table = out.find((b): b is Extract<Block, { t: 'table' }> => b.t === 'table');
  if (a1Table) a1Table.rows = a1Table.rows.map((r) => (r[3].startsWith('Clauses') ? [...r.slice(0, 3), `Clauses A2 to A${lastScope}`] : r));

  {
    const n = sec++;
    out.push({ t: 'h', text: `A${n}. Deliverables and Reporting Cadence` });
    out.push({ t: 'table', head: ['DELIVERABLE', 'FREQUENCY / TIMING'], widths: [50, 50], rows: [
      ['Monthly Sales & Advertising Plan', 'Issued before the 2nd working day of each calendar month'],
      ['Weekly Performance Tracker', 'Weekly - actual against plan, with written variance note'],
      ['Monthly Advertising Report', 'Monthly - all advertising channels'],
      ...(hasFull ? [['Settlement Reconciliation & Claims File', 'Within 10 working days of release of platform settlement reports'], ['Consolidated P&L (platform and SKU level)', 'Monthly']] : []),
      ...(vendors.length ? [['PO & Fill-Rate Tracker', `Ongoing, reviewed weekly - ${joinAnd(vendors.map(partner))}`]] : []),
      ...(hasFull ? [['Launch P&L Working', 'Prior to each new product launch']] : []),
      ['Monthly Business Review', 'Monthly scheduled call'],
    ] });
    const x = sec++;
    out.push({ t: 'h', text: `A${x}. Exclusions` });
    out.push({ t: 'p', text: 'The following are not included in the monthly retainer and shall be borne by the Company or quoted separately:' });
    out.push({ t: 'list', style: 'alpha', items: [
      'Advertising spend and advertising creative cost (if any) on all platforms;',
      'Listing content creation - copy, images, A+ / EBC design, infographics and video;',
      'Product photography and videography;',
      'Platform subscription, storage, fulfilment and shipping fees;',
      'Influencer, affiliate and third-party agency fees;',
      'Warehousing, packaging material and logistics;',
      ...(ads.length ? [`Catalogue, purchase order, inventory, pricing and reconciliation activity on ${adsNames};`] : []),
      'Goods and Services Tax, statutory levies and payment gateway charges.',
    ] });
  }

  // ── Part B
  out.push({ t: 'p', text: 'PART B - COMMERCIALS', bold: true });
  out.push({ t: 'p', text: 'All amounts stated in this Part are in Indian Rupees and are exclusive of Goods and Services Tax and any other applicable taxes and levies.' });
  out.push({ t: 'p', text: `Company shall pay to the consultant on monthly basis within ${d.paymentDays} days from the date of Invoice. All payments shall be subject to Tax Deducted at Source (TDS) as per the Income Tax Act, 1961. If the company is registered in India, it shall be responsible for deducting and remitting TDS as required by law timely.` });
  out.push({ t: 'h', text: 'B1. Monthly Retainer' });
  out.push({ t: 'p', text: `B1.1 The Company shall pay Consultant a fixed monthly retainer as follows:` });
  out.push({ t: 'table', head: ['PERIOD', 'MONTHLY RETAINER'], widths: [60, 40], rows: d.retainer.map((r) => [r.period, `${rs(r.amount)} per month`]) });

  let b = 2;
  out.push({ t: 'h', text: `B${b}. Variable Fee` });
  const b2 = counter(`B${b}`);
  if (!variable) {
    out.push({ t: 'p', text: `${b2()} No variable fee is payable under this Agreement. The monthly retainer at Clause B1 is the only fee for the services in Part A.` });
  } else {
    out.push({ t: 'p', text: `${b2()} In addition to the monthly retainer, the Company shall pay Consultant a variable fee of ${pctWords(d.variablePct)} of the Chargeable Base for each calendar month, calculated separately for each platform in accordance with Clause B4.` });
    if (ads.length) out.push({ t: 'p', text: `${b2()} No variable fee shall be payable in respect of ${adsNames}.` });
  }
  b++;

  const ref: Record<string, string> = {};
  if (variable) {
    const k = counter(`B${b}`);
    out.push({ t: 'h', text: `B${b}. Definitions` });
    const byBasis = (basis: string) => full.filter((p) => p.basis === basis);
    const niv = byBasis('Net Invoice Value');
    if (niv.length) { ref.niv = k(); out.push({ t: 'p', text: `${ref.niv} "Net Invoice Value" means, in respect of ${joinAnd(niv.map((p) => p.name))}, the total value of invoices raised on the platform in the relevant calendar month, excluding taxes, less all returns${niv.some((p) => p.vendor) ? ', being both UHI returns and USI returns' : ''}. The same formula shall be applied both in measuring the monthly billing value and in setting the Floor for ${niv.length > 1 ? 'those platforms' : 'that platform'}.` }); }
    const npr = byBasis('Net Payment Receipts');
    if (npr.length) out.push({ t: 'p', text: `${k()} "Net Payment Receipts" means, in respect of ${joinAnd(npr.map((p) => p.name))}, the actual payments received from the platform in the relevant calendar month, excluding taxes. Advertising payments and advertising-spend deductions shall not be taken into account in this calculation.` });
    const ns = byBasis('Net Sales');
    if (ns.length) out.push({ t: 'p', text: `${k()} "Net Sales" means, in respect of ${joinAnd(ns.map((p) => p.name))}, the value of sales on the platform in the relevant calendar month, excluding taxes, less returns and cancellations.` });
    if (floors) out.push({ t: 'p', text: `${k()} "Floor" means the fixed monthly threshold stated against a platform at Clause B${b + 1}.1, below which no variable fee accrues in respect of that platform.` });
    out.push({ t: 'p', text: `${k()} "Chargeable Base" means, for each platform, the monthly billing value of that platform${floors ? ' less its Floor, subject to a minimum of nil. Where no Floor is stated, the Chargeable Base is the full monthly billing value of that platform' : ''}. The total Chargeable Base for a month is the sum of the Chargeable Base of each platform.` });
    b++;

    const basisNo = b;
    const k4 = counter(`B${b}`);
    out.push({ t: 'h', text: `B${b}. Basis${floors ? ', Floor' : ''} and Rate by Platform` });
    out.push({ t: 'p', text: `${k4()} The variable fee shall be computed on the following basis:` });
    out.push({ t: 'table', head: floors ? ['PLATFORM', 'BASIS OF MONTHLY BILLING VALUE', 'MONTHLY FLOOR', 'VARIABLE FEE'] : ['PLATFORM', 'BASIS OF MONTHLY BILLING VALUE', 'VARIABLE FEE'],
      widths: floors ? [30, 28, 18, 24] : [36, 34, 30],
      rows: d.platforms.map((p) => {
        if (p.level === 'ads') return floors ? [p.name, 'Not applicable - advertising only', '-', 'Nil'] : [p.name, 'Not applicable - advertising only', 'Nil'];
        const hasFloor = p.floor != null && p.floor > 0;
        const fee = hasFloor ? `${d.variablePct}% of value above the Floor` : `${d.variablePct}% of the full billing value`;
        return floors ? [p.name, p.basis, hasFloor ? rs(p.floor!) : 'Nil', fee] : [p.name, p.basis, fee];
      }) });
    if (floors) out.push({ t: 'p', text: `${k4()} Each Floor applies to its own platform alone. A shortfall on one platform shall not be set off against billing value on another, and billing value on one platform shall not be aggregated with that of another in order to cross a Floor.` });
    out.push({ t: 'p', text: `${k4()} Advertising payments and advertising-spend deductions shall be excluded from the monthly billing value on every platform.` });
    b++;

    if (floors) {
      const k5 = counter(`B${b}`);
      out.push({ t: 'h', text: `B${b}. Verification and Locking of Floors` });
      out.push({ t: 'p', text: `${k5()} The Floors stated at Clause B${basisNo}.1 are the values agreed in principle between the Parties as at the date of the Agreement.` });
      out.push({ t: 'p', text: `${k5()} Upon Consultant being granted access to the Company’s platform accounts, the Floors shall be verified against the Company’s own platform data${ref.niv ? `, applying in the case of ${joinAnd(niv.map(channel).filter((v, i, a) => a.indexOf(v) === i))} the same Net Invoice Value formula set out at Clause ${ref.niv}` : ''}.` });
      const verified = k5();
      out.push({ t: 'p', text: `${verified} The verified Floors shall be recorded in writing and signed by both Parties before commencement of services.` });
      out.push({ t: 'p', text: `${k5()} Once set in accordance with Clause ${verified}, the Floor values shall remain fixed for the entire duration of the Agreement and shall not be varied on account of performance, seasonality, growth or renegotiation.` });
      b++;
    }
  }

  out.push({ t: 'h', text: `B${b}. Billing and Payment` });
  out.push({ t: 'table', head: ['TERM', 'PARTICULARS'], widths: [28, 72], rows: [
    ['Retainer billing', 'Invoiced in advance, on or before the 1st of each calendar month.'],
    ...(variable ? [['Variable fee billing', 'Invoiced in the month following the month to which it relates, once invoice records, returns registers and platform settlement reports for that month are final.']] : []),
    ['Payment terms', variable ? `Retainer payable in advance. Variable fee payable within ${d.paymentDays} days of the date of invoice, in accordance with Clause 2 of the Agreement.` : `Retainer payable in advance, within ${d.paymentDays} days of the date of invoice.`],
    ['Taxes', 'All fees are exclusive of GST and other applicable taxes, which shall be charged additionally at prevailing rates.'],
    ...(variable ? [['Supporting data', `Consultant shall provide the workings supporting each variable fee invoice, showing billing value${floors ? ', Floor' : ''} and Chargeable Base for each platform.`]] : []),
  ] });
  b++;

  // B Company dependencies
  const access: string[] = [];
  if (vendors.some(isAmazon)) access.push(`Amazon Vendor Central for ${joinAnd(vendors.filter(isAmazon).map(partner))}`);
  if (full.some((p) => isAmazon(p) && !p.vendor)) access.push('Amazon Seller Central');
  if (d.platforms.some(isAmazon)) access.push('Amazon Ads');
  if (full.some(isFlipkartMarket)) access.push('Flipkart Seller Hub');
  for (const p of full) if (!isAmazon(p) && !isFlipkartMarket(p)) access.push(`the ${p.name} seller account`);
  if (ads.length) access.push(`the ${adsNames} advertising console${ads.length > 1 ? 's' : ''}`);
  const registers: string[] = [];
  if (variable) {
    const niv = full.filter((p) => p.basis === 'Net Invoice Value');
    const npr = full.filter((p) => p.basis === 'Net Payment Receipts');
    const ns = full.filter((p) => p.basis === 'Net Sales');
    if (niv.length) registers.push(`monthly invoice registers and returns registers${niv.some((p) => p.vendor) ? ' (UHI and USI)' : ''} for ${joinAnd(niv.map((p) => p.name))}`);
    if (npr.length) registers.push(`payment receipt statements for ${joinAnd(npr.map((p) => p.name))}`);
    if (ns.length) registers.push(`monthly sales and returns reports for ${joinAnd(ns.map((p) => p.name))}`);
  }
  out.push({ t: 'h', text: `B${b}. Company Dependencies` });
  out.push({ t: 'p', text: 'The Brand shall provide, and keep current, the following, without which Consultant’s obligations under Part A of this Annexure shall be suspended to the extent affected:' });
  out.push({ t: 'list', style: 'alpha', items: [
    `Access to ${joinAnd(access)};`,
    ...(registers.length ? [`${registers.join('; ').replace(/^./, (ch) => ch.toUpperCase())};`] : []),
    'Cost of goods sold and landed cost data by SKU;',
    `Timely approvals on ${joinAnd(['pricing', 'promotions', 'advertising budgets', ...(vendors.length ? ['CCOGS revisions'] : []), 'new product launches'])}.`,
  ] });
  out.push({ t: 'p', text: 'Agreed and accepted as an integral part of the Consultancy Agreement:' });
  out.push({ t: 'sign', left: [`For ${CONSULTANT.name}`, '', '', CONSULTANT.signatory, CONSULTANT.designation], right: [`For ${c.legalName}`, '', '', c.signatoryName, c.signatoryDesignation] });
  return out;
}

// ── UAE ───────────────────────────────────────────────────────────────────────

function uae(d: UaeData): Block[] {
  const c = d.client;
  const start = longDate(d.commencementDate);
  const usd = d.retainerUsd ? ` ($${d.retainerUsd.toLocaleString('en-US')})` : '';
  return [
    { t: 'title', text: 'CONSULTANCY AGREEMENT' },
    { t: 'p', text: `This consultancy agreement is made and executed on ${longDate(d.agreementDate)} BY AND BETWEEN` },
    consultantParty('PAN Number'),
    { t: 'p', text: 'AND', bold: true, center: true },
    { t: 'p', text: `${c.legalName}, a company incorporated at ${c.registration}, having its registered office at ${c.address}, acting through ${c.signatoryName}, ${c.signatoryDesignation} (hereafter referred to as the ‘Company’) which expression shall mean and include its successors, successors in office and assigns) of the other Part;` },
    { t: 'p', text: 'Consultant and Company are hereinafter individually referred to as the ‘Party’ and collectively referred to as the ‘Parties’.' },
    { t: 'p', text: 'WHEREAS:', bold: true },
    { t: 'list', style: 'upper', items: [`Company is engaged in the business of ${c.business}`, ...RECITALS_BC] },
    { t: 'p', text: 'NOW THIS AGREEMENT IS WITNESSETH AS FOLLOWS:', bold: true },
    { t: 'h', text: '1. SERVICES TO BE PROVIDED BY THE CONSULTANT TO THE COMPANY:' },
    { t: 'list', style: 'alpha', items: [`To handle the sales and back-end operations of e-commerce business for the Company only for the brands ${c.brand} in ${d.territory} for all possible online platforms/portals as and when mutually agreed. (Inventory management, PO execution and reconciliations are excluded)`, ...d.scope] },
    { t: 'h', text: '2. CONSULTANCY FEES' },
    { t: 'p', text: 'As per Annexure I' },
    { t: 'p', text: `(Net sales will be calculated based on the Net invoice value to the Online partner) for above services provided to the company, GST to be paid extra, as applicable. Company shall pay to the consultant on advance monthly basis within ${d.paymentDays} days from the date of Invoice. All payments will be subject to deduction of TDS as per Income Tax Act, 1961. (Applicable if the company is registered in INDIA.)` },
    { t: 'h', text: '3. TERMINATION TERMS' },
    { t: 'p', text: `The period of service shall commence from ${start} and continue until terminated by either party, subject to a one (1) month prior written notice/email from either party. Notwithstanding anything contained herein to the contrary, either party may terminate this agreement for convenience, upon 30 days written notice to the other party.` },
    { t: 'h', text: '4. INDEPENDENT CONTRACTOR STATUS' },
    { t: 'p', text: 'The Consultant agrees that this Agreement creates an independent contractor relationship, not an employment relationship. The Consultant acknowledges and agrees that the Company will not provide the Consultant with any employee benefits, including without limitation any social security, medical, or pension payments, and that income tax withholding is Consultant’s responsibility.' },
    { t: 'p', text: 'Consultant shall be wholly and solely responsible for its employee’s activities and in no circumstances shall the Company directly or indirectly be liable for any claims / demands made by the employees appointed by the consultant, including the liability, if any, under the Employees Provident Fund, Gratuity, ESI and such other enactments of Central Government, State Government and Local Authorities concerned. Such employees shall not be considered as employees of the Company and for whose act, default and omission, consultant shall be responsible and keep the Company indemnified at all times.' },
    { t: 'h', text: '5. CONFIDENTIALITY' },
    { t: 'p', text: CONFIDENTIALITY },
    { t: 'h', text: '6. NOTICE' },
    { t: 'p', text: 'Any notice which may be given by a Party under this Agreement shall be deemed to have been duly delivered if delivered by hand, first class post, facsimile transmission or electronic mail to the address specified in this Agreement or any other address notified in writing to the other Party. Subject to any applicable local law provisions to the contrary, any such communication shall be deemed to have been made to the other Party, if delivered by:' },
    { t: 'list', style: 'alpha', items: ['First class post, 2 days from the date of posting, by hand;', 'Electronic mail, when the Party sending such communication receives confirmation of such delivery by electronic mail.'] },
    ...noticeBlocks(d),
    { t: 'h', text: '7. OTHER CONDITIONS' },
    { t: 'list', style: 'alpha', items: [
      'Consultant shall be wholly and solely responsible for its employee’s activities and in no circumstances shall the Company directly or indirectly be liable for any claims / demands made by the employees appointed by the consultant.',
      'The Company and consultant agreed this agreement shall not confer any exclusive right to other party.',
      'In no event shall either party be liable for any loss of profits, goodwill, loss of business, loss of data or any other indirect or consequential loss or damage whatsoever. Consultant’s liability shall be limited to aggregate of last one month’s payment received from the company.',
      'If any part, term or provision of this Agreement is held to be illegal or unenforceable neither the validity nor enforceability of the remainder of this Agreement shall be affected.',
      'Neither party shall be entitled to assign or transfer all or any of its rights, benefits or remedies under this Agreement at any time and from time to time to any other company without the prior written consent of the other, such consent not being unreasonably withheld',
      'This Agreement may not be amended for any other reason without the prior written agreement of both the Parties.',
      ENTIRE,
    ] },
    { t: 'h', text: '8. DISPUTE AND APPLICABLE LAW' },
    { t: 'p', text: DISPUTE },
    { t: 'h', text: '9. FORCE MAJEURE' },
    { t: 'p', text: FM_1 },
    { t: 'p', text: FM_DEF },
    { t: 'p', text: 'If the situation of Force Majeure lasts for a continuous period of more than one month, this Agreement can be terminated by mutual consent with immediate effect and in such event the Party frustrated from performing its obligations shall be absolved from performing the balance portion of its obligations under this Agreement and their accounts will be settled on that date.' },
    { t: 'h', text: '10. PAYMENT' },
    { t: 'p', text: `All invoices will be processed and paid by ${c.invoiceEntity}. Payment terms are set at ${d.paymentDays} days from the invoice date.` },
    { t: 'p', text: 'Service Terms & Payment Conditions', bold: true },
    { t: 'p', text: `Service Period: The period of service shall commence from ${start} and continue until terminated by either party, subject to a one (1) month prior written notice/email from either party.` },
    { t: 'p', text: `Invoices: All invoices will be issued under “Export of Services without IGST”. All invoices will be billed to ${c.invoiceEntity}. Any change in the address or bank account of the company to be intimated to the other party via email.` },
    { t: 'p', text: 'Payment Terms:', bold: true },
    { t: 'list', style: 'alpha', items: [`All payments for the services rendered shall be made in INR to ${CONSULTANT.name} bank account: ${CONSULTANT.bank}. Any changes in the bank account shall be intimated time to time, BBONE will not bear the bank exchange charges if any.`, NO_PO] },
    ...signature(d),
    { t: 'break' },
    { t: 'title', text: 'ANNEXURE - I' },
    { t: 'table', head: ['Services', 'Description', 'Amount (Monthly)', 'Remarks'], widths: [26, 18, 30, 26], rows: [
      ['Ecommerce management', 'Retainer fee', `INR ${inr(d.retainerInr)}${usd}`, d.retainerRemarks],
      ...(d.variablePct > 0 ? [['Variable', `${d.variablePct}%`, d.variableNote, '']] : []),
    ] },
    { t: 'p', text: 'Content creation services and the charges shall be communicated via email periodically once the company opts into the service.' },
  ];
}

export function buildAgreement(d: AgreementData): Block[] {
  return d.country === 'IN' ? india(d) : uae(d);
}

/** "Consultancy Agreement - BBONE x Sri Krishna Sweets - 07 Dec 2026 - v2" (no extension). */
export function agreementFileName(d: AgreementData, version: number): string {
  const who = fileSafe(d.client.brand || d.client.legalName);
  return `Consultancy Agreement - BBONE x ${who} - ${shortDate(d.agreementDate)}${version > 1 ? ` - v${version}` : ''}`;
}

/** Words that must never survive from the masters' sample text. Returns any hits. */
export function leftovers(blocks: Block[]): string[] {
  const all = blocks.map((b) => {
    if (b.t === 'table') return [...b.head, ...b.rows.flat()].join(' ');
    if (b.t === 'list') return b.items.join(' ');
    if (b.t === 'sign') return [...b.left, ...b.right].join(' ');
    if (b.t === 'break') return '';
    return b.text;
  }).join('\n');
  return ['XX', 'STRIFF', 'TPV', 'Add Scope', 'undefined', 'null', 'NaN'].filter((w) => all.includes(w));
}
