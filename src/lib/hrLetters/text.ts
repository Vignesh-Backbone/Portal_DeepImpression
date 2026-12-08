/**
 * The words of the four HR letters. The fixed wording is copied from Backbone's own formats
 * (Google Drive › Backbone HR Letter Formats). Only the person's details change.
 * If HR changes a format, change the matching text here.
 *
 * Each letter is a list of blocks that the Word and PDF writers draw. Inside a text, <b>…</b> is bold.
 */
import { ctcRows, splitCtc } from '@/lib/ctc';
import { fileSafe, inr, shortDate } from '@/lib/agreements/format';
import { KIND_LABEL, type LetterData } from './types';

export type Row = { cells: string[]; bold?: boolean; band?: boolean; small?: boolean };

export type LBlock =
  | { t: 'title'; text: string }
  /** Justified unless `align` says otherwise. `tight` leaves no gap after it. */
  | { t: 'p'; text: string; align?: 'left' | 'center' | 'right'; tight?: boolean }
  /** One line with text at both edges, e.g. "Dear Name … date". */
  | { t: 'split'; left: string; right: string }
  | { t: 'h'; text: string }
  | { t: 'list'; style: 'bullet' | 'roman'; items: string[] }
  /** Three columns (50 / 25 / 25). A row with one cell spans all three, with two cells the second spans two. */
  | { t: 'table'; rows: Row[] }
  | { t: 'gap' }
  | { t: 'break' };

export const COMPANY = {
  short: 'BBONE Global Marketing Solutions Pvt Ltd',
  dotted: 'BBONE Global Marketing Solutions Pvt. Ltd.',
  caps: 'BBONE GLOBAL MARKETING SOLUTIONS PVT LTD',
  full: 'BBONE GLOBAL MARKETING SOLUTIONS PRIVATE LIMITED',
  address: ['No.161, Ground Floor, Puttaiah Compound, 80 Ft Road,', 'Ashwath Nagar, Bengaluru, Karnataka 560094'],
};

// ── dates and amounts ─────────────────────────────────────────────────────────
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const parts = (isoDate: string) => isoDate.split('-').map(Number) as [number, number, number];
const two = (n: number) => String(n).padStart(2, '0');
const ord = (d: number) => (d % 100 >= 11 && d % 100 <= 13 ? `${d}th` : `${d}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[d % 10] ?? 'th'}`);

/** "2026-12-07" → "07.12.2026" (offer letter). */
export const dotDate = (d: string) => { const [y, m, day] = parts(d); return `${two(day)}.${two(m)}.${y}`; };
/** "2026-11-07" → "07/11/2026" (relieving letter). */
export const slashDate = (d: string) => { const [y, m, day] = parts(d); return `${two(day)}/${two(m)}/${y}`; };
/** "2025-11-01" → "November 01, 2025" (letter of appointment). */
export const monthDate = (d: string) => { const [y, m, day] = parts(d); return `${MONTHS[m - 1]} ${two(day)}, ${y}`; };
/** "2025-11-01" → "November 1st, 2025" (NDA). */
export const ordinalDate = (d: string) => { const [y, m, day] = parts(d); return `${MONTHS[m - 1]} ${ord(day)}, ${y}`; };

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const below100 = (n: number) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`);
const below1000 = (n: number) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', below100(n % 100)].filter(Boolean).join(' ');

/** 330000 → "Three Lakh Thirty Thousand" (Indian counting); `plural` gives "Three Lakhs Thirty Thousand". */
export function rupeeWords(n: number, plural = false): string {
  n = Math.round(Math.abs(n));
  if (!n) return 'Zero';
  const crore = Math.floor(n / 1_00_00_000), lakh = Math.floor(n / 1_00_000) % 100, thousand = Math.floor(n / 1000) % 100, rest = n % 1000;
  const unit = (v: number, name: string) => (v ? `${below1000(v)} ${name}${plural && v > 1 ? 's' : ''}` : '');
  return [unit(crore, 'Crore'), unit(lakh, 'Lakh'), thousand ? `${below100(thousand)} Thousand` : '', below1000(rest)].filter(Boolean).join(' ');
}

const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);

// ── salary annexure (figures from the salary calculator) ──────────────────────
const TAX_NOTE = '**Income tax amount will be recovered from the salary (if applicable) based on the income tax slab of the respective year, and tax savings under Chapter VIA, actual rent payment and interest on housing loan submission from the employee.';
const TAX_NOTE_LOA = '**Income tax amount will be recovered from the salary based on the income tax slab of the respective year, and tax savings under Chapter VIA, actual rent payment and interest on housing loan submission from the employee.';

function annexure(d: LetterData, loa: boolean): LBlock {
  const r = Object.fromEntries(ctcRows(splitCtc(d.ctc, d.variable)).map((x) => [x.key, x]));
  const amt = (key: string, label: string, bold = false): Row => ({ cells: [label, String(r[key].annual), String(r[key].monthly)], bold });
  return {
    t: 'table',
    rows: [
      { cells: ['ANNEXURE: CTC COMPONENTS'], band: true },
      { cells: ['NAME', d.name] },
      { cells: ['DESIGNATION', d.designation] },
      ...(loa ? [] : [{ cells: ['Employee ID', d.employeeId || '-'] }]),
      { cells: ['Gender', d.gender || '-'] },
      { cells: ['Location', d.location] },
      { cells: ['Salary Structure'], band: true },
      { cells: ['Elements of Compensation', 'Annual', 'Monthly'], bold: true },
      amt('basic', 'Basic Salary'), amt('hra', 'House Rent Allowance'), amt('special', 'Special Allowance'),
      amt('grossA', 'Total Gross CTC (A)', true),
      { cells: [loa ? 'Variable Pay*' : 'Variable Pay'], band: true },
      amt('variable', 'Variable Pay'), amt('grossB', 'Total Gross CTC (B)', true),
      { cells: ['Retirement Benefits (C)'], band: true },
      amt('epf', 'Employer Part PF'), amt('gratuity', 'Gratuity'), amt('grossC', 'Total Of Retirals', true),
      amt('pt', 'Professional Tax'),
      { cells: ['Income Tax**', '-', '-'] },
      amt('ctc', 'Final Cost to Company', true),
      { cells: [loa ? `*The variable component will be paid quarterly.\n${TAX_NOTE_LOA}` : TAX_NOTE], small: true },
    ],
  };
}

// ── offer letter ──────────────────────────────────────────────────────────────
function offer(d: LetterData): LBlock[] {
  const co = COMPANY.short;
  const probation = d.contract
    ? `<b>Probation</b>: Your employment will be subject to a probationary period of six (6) months, during which your performance will be evaluated. The first two (2) months of your employment will be on contract basis. Upon successful completion of these 2 months period, you will be transitioned to On-role position with ${co}. Upon satisfactory completion of the probationary period, your employment will be confirmed by the Company.`
    : '<b>Probation</b>: Your employment will be subject to a probationary period of six (6) months, during which your performance will be evaluated. Upon satisfactory completion of the probationary period, your employment will be confirmed by the Company.';
  return [
    { t: 'title', text: 'Job Offer Letter' },
    { t: 'split', left: `Dear ${d.name}`, right: dotDate(d.date) },
    { t: 'gap' },
    { t: 'p', text: `We are pleased to offer you the position of “<b>${d.designation}”</b> at our firm ${co}. Your total CTC will be <b>INR ${inr(d.ctc)}/- (${rupeeWords(d.ctc, true)} Rupees Only),</b> which will have the breakup as per Annexure I. The initial place of work is at the office of ${co}, Bengaluru.` },
    { t: 'p', tight: true, text: `<b>Position</b>: ${d.designation}` },
    { t: 'p', tight: true, text: `<b>Department</b>: ${d.department}` },
    { t: 'p', tight: true, text: `<b>Working Hours</b>: ${d.workingHours}` },
    { t: 'p', tight: true, text: `<b>Reporting to</b>: ${d.reportingTo}` },
    { t: 'p', tight: true, text: `<b>Employment Start Date</b>: ${dotDate(d.joiningDate)}` },
    { t: 'p', text: '<b>Salary Details</b>: Please find Annexure 1' },
    { t: 'p', text: probation },
    { t: 'p', text: `<b>Non-Disclosure Agreement:</b> You will be required to sign a Non-Disclosure Agreement (NDA) as a condition of your employment. This agreement is to ensure the confidentiality of all proprietary information related to ${co}.` },
    { t: 'p', text: '<b>Company Policies:</b> You are expected to adhere to all company policies and procedures, which will be provided to you upon your commencement.' },
    { t: 'p', tight: true, text: '<b>Leaves</b>: You are entitled to a total of 30 leaves annually, Casual Leave (CL): 5 days, Sick Leave (SL): 5 days and Privilege Leave (PL): 8 days. Holidays: 12 days as per the Holiday Calendar (mandatory holidays). All leave entitlements are calculated on a pro-rata basis.' },
    { t: 'p', text: 'Your appointment will be governed by the terms and conditions of employment at our firm as well as any rules, regulations and practices currently in place at the time of employment. The offer is valid for 15 Days from the date of offer. Any extension shall be at the discretion of the Company and shall be communicated to you in writing.' },
    { t: 'p', text: '<b>Salary Deductions</b>: Employee Provident Fund (EPF) Employee State Insurance (ESI), Professional Tax (PT) and Tax Deducted at Source (TDS) will be deducted from your salary on a monthly basis, as per the prevailing laws and regulations if applicable. These deductions will be reflected in your monthly pay slip.' },
    { t: 'p', text: `<b>Notice Period</b>: The employment of the Employee with the ${co} may be terminated by the firm by giving 40 (forty) days written notice (“Notice Period”) or salary in lieu of such notice period. The Employee shall have a right to terminate the employment with the ${co} by giving 40 days advance notice.` },
    { t: 'p', text: 'During the probationary period, if you choose to resign from the Company, you are required to provide 30 days\' prior written notice or salary in lieu of the notice period, subject to the Company\'s applicable policies. In the event of failure to serve the required notice period, the Company reserves the right to recover the applicable notice pay from your final settlement, to the extent permitted under applicable laws.' },
    { t: 'p', tight: true, text: `We are excited about the prospect of you joining our team and contributing to the growth and success of ${co}. Please sign and return a copy of this letter or reply to the email to confirm your acceptance of this offer.` },
    { t: 'p', text: `If you have any questions or need further information, please do not hesitate to contact us. We look forward to welcoming you to ${co}.` },
    { t: 'gap' },
    { t: 'p', text: 'Best Regards' },
    { t: 'p', text: `<b>For ${COMPANY.caps}</b>` },
    { t: 'p', text: 'HR' },
    { t: 'break' },
    { t: 'p', text: '<b>Annexure 1</b>' },
    annexure(d, false),
    { t: 'gap' },
    ...(d.contract ? [{ t: 'p', text: `For the initial two (2) months of your employment, during the contract period, your monthly take-home salary will be ₹${inr(d.contractTakeHome)}. From the third month onwards, your salary will be governed by the CTC structure detailed in Annexure I, with applicable statutory deductions such as Employee Provident Fund (EPF), Professional Tax (PT) and other deductions, as applicable under prevailing laws.` } as LBlock] : []),
    { t: 'h', text: 'Acceptance of Offer:' },
    { t: 'p', text: `I, ${d.name}, accept the offer of employment from ${co} for the position of ${d.designation} under the terms and conditions stated above.` },
  ];
}

// ── letter of appointment ─────────────────────────────────────────────────────
function loa(d: LetterData): LBlock[] {
  let n = 0;
  const h = (text: string): LBlock => ({ t: 'h', text: `${++n}. ${text}` });
  const p = (text: string): LBlock => ({ t: 'p', text });
  const sub = (label: string, text: string): LBlock => ({ t: 'p', align: 'left', text: `<b>${label}</b>\n${text}` });
  const roman = (...items: string[]): LBlock => ({ t: 'list', style: 'roman', items });
  const joined = monthDate(d.joiningDate);
  return [
    { t: 'p', align: 'left', text: '<u>Personal & Confidential</u>' },
    { t: 'p', align: 'left', text: [`<b>${d.name}</b>`, ...lines(d.address), `<b>${monthDate(d.date)}</b>`, d.phone, d.email].filter(Boolean).join('\n') },
    { t: 'title', text: 'LETTER OF APPOINTMENT' },
    p(`We are pleased to offer you the position of <b>“${d.designation}”</b> at <b>${COMPANY.dotted}</b> This Letter of Appointment outlines the terms and conditions of your employment and shall remain valid throughout your engagement with the Company, its subsidiaries, affiliates, successors, or assigns.`),
    h('Designation and Employment'),
    p(`The Employee is appointed as <b>${d.designation}</b>, effective from the date of joining <b>${joined}</b>.`),
    h('Commencement of Employment'),
    p(`Your employment shall commence on <b>${joined}</b> at the Company’s office in Bengaluru.`),
    h('Place of Business'),
    p('Your initial place of work will be the Company’s office in Bengaluru. The Company may transfer your services to any office, affiliate, partner, or entity in India or abroad, provided your remuneration and facilities are not adversely affected.'),
    h('Verification of Credentials'),
    p('By accepting this offer, you authorize the Company to conduct background verification through a third-party agency. Any discrepancy or falsification may result in immediate termination.'),
    h('Remuneration'),
    p(`The total Cost to Company (CTC) will be <b>INR ${d.ctc} (Rupees ${rupeeWords(d.ctc)} Only)</b>, with detailed components provided in <b>Annexure I</b>. No additional commitments or compensation shall apply beyond what is stated.`),
    h('Expense Reimbursement'),
    p('All authorized business expenses incurred on behalf of the Company will be reimbursed upon submission of supporting documents, in accordance with Company policies.'),
    h('Income Tax Liability'),
    p('All taxes applicable to your salary and benefits shall be your responsibility, as per Indian tax laws.'),
    h('Duties'),
    sub('a) Specific Duties:', 'You shall perform the functions and responsibilities assigned to you by the Company from time to time.'),
    { t: 'p', align: 'left', tight: true, text: '<b>b) General Duties:</b>' },
    roman(
      'During working hours, and at other times as necessary, you shall diligently devote your full time, attention, and skills to the Company’s business.',
      'You shall perform all duties assigned by the Board or management and comply with all instructions.',
      'Any omission or breach of duties shall constitute a material breach of this Agreement.',
      'If you are permitted to work remotely, you are expected to maintain the same standards of discipline, availability, responsiveness, and confidentiality as when working from the office. This includes following the designated login and logout process, remaining accessible during working hours, providing advance notice for remote work requirements, and ensuring a secure and uninterrupted work environment.',
    ),
    h('Inventions and Intellectual Property'),
    sub('a) Definition:', '“Intellectual Property” includes ideas, inventions, software, research, trade secrets, processes, methods, and all works related to the Company’s actual or expected business.'),
    sub('b) Disclosure:', 'You shall promptly disclose all Intellectual Property created or developed during employment and maintain accurate records of the same. Any invention, data, or related material developed in the course of your employment shall be the exclusive property of the Company.'),
    h('Other Employment'),
    p('You shall not, during your employment, directly or indirectly engage in or undertake any other business, trade, or profession, paid or unpaid, without prior written approval. Engaging in activities conflicting with the Company’s interests shall constitute a material breach.'),
    h('Asset Issuance and Return'),
    p('All Company property, equipment, and materials issued to you during employment will be documented at the time of assignment and must be returned in good working condition upon separation. Loss, damage, or non-return of Company property may result in recovery of costs or appropriate action as determined by the Company.'),
    h('Conflict of Interest Guidelines'),
    { t: 'p', tight: true, text: 'You must avoid all actual or perceived conflicts of interest. The following activities are prohibited:' },
    roman(
      'Disclosing confidential information to outsiders.',
      'Participation in external organizations where confidential information may be shared.',
      'Engaging in or enabling harassment.',
      'Holding investments, roles, or directorships in suppliers, customers, or competitors where such involvement may influence decisions.',
      'Sharing proprietary information or trade secrets from any former employer.',
      'Discussing prices, markets, or client information with competitors.',
      'Any conduct not in the Company’s best interest.',
    ),
    p('Violations shall be treated as a material breach and may result in termination.'),
    h('Leave Entitlement'),
    p('Your leave entitlement, types of leave, and procedures for availing leave shall be communicated to you separately and will apply as part of your employment terms.'),
    h('Performance'),
    roman(
      'Your performance will be reviewed periodically in alignment with the Company’s review cycle. Any revision in salary or benefits will be discretionary and will depend on multiple factors, including your individual performance, business needs, Company performance, and overall economic conditions. There is no obligation on the Company to grant an increment every year.',
      'Any variable pay, performance bonus, or incentive component (if applicable) will depend on the achievement of individual, team, and Company performance goals, awarded solely at Company’s discretion.',
    ),
    h('Workplace Conduct & Harassment Prevention'),
    p('The Company is committed to providing a safe, respectful, and professional work environment. You are required to conduct yourself in a manner that upholds dignity, safety, and mutual respect at all times. Any form of inappropriate behaviour, harassment, or misconduct will be dealt with strictly in accordance with applicable law, including responsibilities and standards prescribed under the Prevention of Sexual Harassment (POSH) Act, along with the Company’s internal disciplinary processes.'),
    h('Employee Non-Disclosure Agreement'),
    p('You shall be required to sign an NDA. Compliance with confidentiality obligations is mandatory throughout and after employment.'),
    h('Data Handling, Confidentiality & Use of Company Systems'),
    roman(
      'You are required to handle all Company information, digital systems, devices, communication tools, data, and business records with the highest standard of confidentiality, care, and security. You shall not copy, share, transmit, modify, or store Company information or digital material except for legitimate work purposes.',
      'All devices, systems, software, and communication channels provided to you must be used responsibly and strictly for official work. Any misuse, unauthorized access, or negligent handling of Company information or digital assets will be treated as a serious violation and may lead to disciplinary action, including termination.',
    ),
    h('Probation Period'),
    { t: 'p', tight: true, text: 'You will be on probation for a period of 6 (six) months from your date of joining. During this period:' },
    roman(
      'Your performance, conduct, learning curve, and cultural alignment will be assessed.',
      'Confirmation of employment is not automatic and will depend on successful completion of probation.',
      'The Company may extend the probation period if your performance does not meet expected standards.',
      'During probation, either party may terminate employment with 15 days’ written notice or salary in lieu of notice, unless terminated for misconduct.',
    ),
    h('Termination'),
    sub('a) By the Company:', 'The Company may terminate employment with <b>40 days’ written notice</b> or basic salary in lieu thereof. In case of breach, termination may be immediate.'),
    sub('b) By the Employee:', 'You may resign with <b>40 days’ written notice</b>.'),
    { t: 'p', align: 'left', tight: true, text: '<b>c) Additional Conditions:</b>' },
    roman(
      'The resignation date shall be the date mentioned in your written resignation.',
      'The Company may waive the notice period at its discretion without payment.',
      'Accrued leave may be adjusted against the notice period if all deliverables are completed.',
      'Based on business needs, the Company may require you to extend your notice period.',
      'If you leave within <b>1 month</b> of joining, you shall reimburse the Company for hiring, relocation, training, and related expenses.',
    ),
    h('Absenteeism Without Notice'),
    p('Absence without written permission or intimation will be considered voluntary abandonment of employment, allowing the Company to terminate services.'),
    h('Returning Company Property'),
    p('Upon separation, you must return all Company property, including devices, data, documents, and materials. Failure to do so may result in indemnification for losses or damages.'),
    h('Non-Solicitation and Competition'),
    { t: 'p', tight: true, text: 'During employment and for <b>12 months post-termination</b>, you shall not:' },
    roman(
      'Solicit or induce Company employees to leave.',
      'Attempt to solicit or divert clients or customers.',
      'Associate with former employees undertaking competing business activities.',
    ),
    p('Any violation shall constitute a material breach.'),
    h('Survival'),
    p('Certain provisions, including confidentiality, IP, and non-solicitation, shall survive termination.'),
    h('General Rules & Regulations'),
    { t: 'p', align: 'left', tight: true, text: 'You shall:' },
    roman(
      'Devote your full working time and attention to Company duties.',
      'Not engage in external work without prior management approval.',
      'Maintain a high standard of initiative, efficiency, integrity, and discipline.',
      'Comply with all Company policies and rules.',
      'Inform the Company promptly of any change in address, civil status, or contact information.',
      'Accept that any notice sent to your last known postal or email address shall be deemed duly served.',
    ),
    h('Statutory Compliance & Jurisdiction'),
    p('Your employment, service conditions, working hours, and related obligations shall be subject to and compliant with all applicable statutory requirements in force from time to time. Any matters arising from or connected to your employment shall be governed in accordance with the laws of India, and any disputes shall fall under the jurisdiction of the competent courts located in Bengaluru.'),
    { t: 'break' },
    { t: 'p', align: 'left', text: '<b>ANNEXURE – I</b>' },
    annexure(d, true),
    { t: 'gap' },
    p('We wish you continued success.'),
    p('You are requested to confirm acceptance by signing and returning the duplicate copy of this letter.'),
    p(`<b>For ${COMPANY.dotted}</b>`),
    { t: 'p', align: 'left', text: 'Authorized Signatory: ____________________' },
    { t: 'gap' },
    { t: 'p', align: 'left', text: `<b>Employee Acceptance</b>\nI, <b>${d.name}</b>, have read, understood, and agree to the terms stated herein.` },
    { t: 'gap' },
    { t: 'p', align: 'left', text: 'Signature: ____________________\nDate & Place: ___________________' },
  ];
}

// ── NDA ───────────────────────────────────────────────────────────────────────
function nda(d: LetterData): LBlock[] {
  let n = 0;
  const h = (text: string): LBlock => ({ t: 'h', text: `${++n}) ${text}` });
  const p = (text: string): LBlock => ({ t: 'p', text });
  const co = COMPANY.dotted;
  return [
    { t: 'title', text: 'EMPLOYEE NON-DISCLOSURE AND CONFIDENTIALITY AGREEMENT' },
    { t: 'p', align: 'left', text: `This Employee Non-Disclosure and Confidentiality Agreement (“Agreement”) is made on ${ordinalDate(d.date)} (“Effective Date”) by and between:` },
    { t: 'p', align: 'left', text: `Employer: ${co}, located at Bengaluru, Karnataka, India (“Employer”)\nEmployee: ${d.name}, residing at ${lines(d.address).join(', ')} (“Employee”)` },
    p('The Employer and Employee are collectively referred to as the “Parties.”'),
    p('WHEREAS, during the course of employment, the Employee will have access to certain confidential, proprietary, and sensitive information belonging to the Employer;'),
    p('NOW, THEREFORE, in consideration of employment and other good and valuable consideration, the Parties agree as follows:'),
    h('Definition of Confidential Information'),
    { t: 'p', tight: true, text: '“Confidential Information” includes all non-public information, whether written, oral, electronic, or in any other form, disclosed to or accessed by the Employee. This includes but is not limited to:' },
    { t: 'list', style: 'bullet', items: [
      'Business plans, strategies, and operations',
      'Financial data',
      'Employee and client information',
      'Intellectual property, trade secrets, technical data',
      'Processes, know-how, formulas, software, source code',
      'Any other information that would reasonably be considered confidential',
    ] },
    p('Confidential Information does not include information that is publicly known through no fault of the Employee.'),
    h('Obligations of Non-Disclosure and Non-Use'),
    p([
      '2.1 The Employee agrees not to disclose, publish, or disseminate any Confidential Information to any third party without prior written consent of the Employer.',
      '2.2 The Employee agrees not to use Confidential Information for any purpose other than performing job duties.',
      '2.3 These obligations survive termination of employment, whether voluntary or involuntary.',
      '2.4 If Confidential Information is lost or disclosed accidentally, the Employee must notify the Employer within <b>12 hours</b> and take all necessary steps to mitigate further disclosure.',
      '2.5 If the Employee is legally required to disclose Confidential Information, the Employee must notify the Employer in writing within <b>24 hours</b> of receiving such notice.',
    ].join('\n')),
    h('Ownership of Confidential Information'),
    p('All Confidential Information remains the sole and exclusive property of the Employer. No rights or licenses are granted by this Agreement.'),
    h('Return or Destruction of Materials'),
    p('Upon termination of employment—or earlier upon Employer’s request—the Employee must return or permanently destroy (with written confirmation) all materials containing Confidential Information within <b>24 hours</b>.'),
    h('Term'),
    p('This Agreement is effective from the Effective Date and remains binding <b>indefinitely</b>, regardless of the duration or termination of employment.'),
    h('Miscellaneous'),
    p('6.1 Assignment: Neither Party may assign or transfer its rights or obligations under this Agreement.'),
    p('6.2 Governing Law: This Agreement shall be governed by and interpreted in accordance with the laws of the State of Karnataka. Any disputes shall be brought exclusively before courts having jurisdiction in Karnataka.'),
    p('6.3 Entire Agreement: This Agreement constitutes the complete understanding and supersedes all prior agreements relating to confidentiality.'),
    p('6.4 Disclaimer: The Employer makes no warranties regarding accuracy or completeness of the Confidential Information.'),
    p('6.5 Relationship: This Agreement does not create any partnership, joint venture, or agency relationship.'),
    p('6.6 Severability: If any provision is deemed invalid, the remainder shall continue in full force.'),
    p('6.7 Waiver: A waiver of any right must be in writing and applies only to the specific instance.'),
    h('Non-Solicitation'),
    p('For a period of twelve (12) months following the termination of employment, the Employee agrees:'),
    p('7.1 Not to solicit, induce, or attempt to solicit any current employee, consultant, contractor, intern, or vendor of the Employer to terminate or alter their relationship with the Employer.'),
    p('7.2 Not to solicit or attempt to solicit any client, customer, or business partner of the Employer with whom the Employee had direct or indirect contact during employment.'),
    p('7.3 Not to engage in any activity that could reasonably cause loss of business, employees, or vendor relationships for the Employer.'),
    p('This restriction shall apply only to relationships the Employee became aware of or engaged with during employment.'),
    h('Intellectual Property Assignment'),
    p('8.1 Any work product, deliverables, documents, software code, designs, inventions, ideas, concepts, materials, research, or any intellectual property (“Work Product”) created or contributed to by the Employee during employment—whether during working hours or outside working hours, and whether using company resources or personal resources—shall be the <b>exclusive property of the Employer</b>.'),
    p('8.2 The Employee hereby assigns all rights, title, interest, and ownership in such Work Product to the Employer, including copyrights, trademarks, patents, and all related intellectual property rights.'),
    p('8.3 The Employee agrees to sign any additional documents required to perfect or enforce such intellectual property rights.'),
    h('Data Protection & IT Security'),
    p('The Employee agrees to adhere to the Employer’s data protection, cybersecurity, and information security standards, including:'),
    p('9.1 Using only authorized devices, systems, and software for accessing or storing Employer data.'),
    p('9.2 Maintaining strong passwords, avoiding shared credentials, and immediately reporting any suspected compromise.'),
    p('9.3 Not emailing, uploading, or transferring company data to personal accounts, cloud services, or devices without written permission.'),
    p('9.4 Complying with all applicable privacy laws (including applicable Indian IT and data protection regulations).'),
    p('9.5 Ensuring physical and digital safeguards (encryption, access controls, secure storage) for all Confidential Information.'),
    p('Any misuse, negligent handling, or unauthorized disclosure will be treated as a breach.'),
    h('Consequences of Breach'),
    p('In the event of a breach of this Agreement:'),
    p('10.1 The Employer may take disciplinary action up to and including termination of employment.'),
    p('10.2 The Employer may seek injunctive relief, damages, and any other legal remedies available under applicable law.'),
    p('10.3 The Employee may be required to compensate the Employer for all losses, legal costs, and damages arising from the breach.'),
    p('10.4 The obligations under this Agreement are continuing, and violation after termination will still result in enforceable legal action.'),
    h('Notices'),
    p('All notices under this Agreement must be sent by email with return receipt requested or certified or registered mail with return receipt requested. Notices should be sent to:'),
    { t: 'p', align: 'left', text: `<b>To Employee:</b>\n${d.name}` },
    { t: 'p', align: 'left', text: `<b>To Employer:</b>\n${co}` },
    p('The Parties agree to the terms and conditions set forth above as demonstrated by their signatures as follows:'),
    { t: 'p', align: 'left', text: `<b>Employee</b>\n\nSigned:   _____________________________________\nName:   <b>${d.name}</b>\nDate:` },
    { t: 'gap' },
    { t: 'p', align: 'left', text: `<b>Employer</b>\n\nSigned:   _____________________________________\nName:   <b>${co}</b>\nDate:` },
  ];
}

// ── relieving letter ──────────────────────────────────────────────────────────
function relieving(d: LetterData): LBlock[] {
  const co = COMPANY.full, last = slashDate(d.lastWorkingDate);
  return [
    { t: 'p', align: 'right', text: slashDate(d.date) },
    { t: 'gap' },
    { t: 'title', text: 'Relieving letter' },
    { t: 'p', align: 'left', text: `Dear ${d.name},` },
    { t: 'p', align: 'left', text: `You are hereby relieved from your duties as on <b>${last}</b>. We confirm that you have been working with ${co}, as ${d.designation} from ${slashDate(d.joiningDate)} to ${last}.` },
    { t: 'p', align: 'left', text: `We would like to thank you for your service with ${co} & wish you the best in your future endeavours.` },
    { t: 'p', align: 'left', text: `For <b>${co}</b>` },
    { t: 'gap' }, { t: 'gap' },
    { t: 'p', align: 'left', text: `<b>${d.signatoryName}</b>\n<b>${d.signatoryTitle}</b>` },
  ];
}

export function buildLetter(raw: LetterData): LBlock[] {
  // Typed details never carry the bold/underline marks the masters use.
  const d = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, typeof v === 'string' ? v.replace(/[<>]/g, '') : v])) as LetterData;
  if (d.kind === 'OFFER') return offer(d);
  if (d.kind === 'LOA') return loa(d);
  if (d.kind === 'NDA') return nda(d);
  return relieving(d);
}

/** "Offer letter - Asha Rao - 07 Dec 2026". */
export const letterFileName = (d: LetterData) => fileSafe(`${KIND_LABEL[d.kind]} - ${d.name} - ${shortDate(d.date)}`);

/** Plain text of every block, for tests and checks. */
export function letterPlainText(blocks: LBlock[]): string {
  const strip = (s: string) => s.replace(/<\/?[bu]>/g, '');
  return blocks.map((b) => {
    if (b.t === 'title' || b.t === 'p' || b.t === 'h') return strip(b.text);
    if (b.t === 'split') return `${strip(b.left)} ${strip(b.right)}`;
    if (b.t === 'list') return b.items.map(strip).join('\n');
    if (b.t === 'table') return b.rows.map((r) => r.cells.join(' | ')).join('\n');
    return '';
  }).filter(Boolean).join('\n');
}

/** Splits "a <b>b</b> c" into runs for the writers. <u>…</u> underlines. */
export function richRuns(text: string): { text: string; bold: boolean; underline: boolean }[] {
  const out: { text: string; bold: boolean; underline: boolean }[] = [];
  let bold = false, underline = false;
  for (const part of text.split(/(<\/?[bu]>)/)) {
    if (part === '<b>') bold = true; else if (part === '</b>') bold = false;
    else if (part === '<u>') underline = true; else if (part === '</u>') underline = false;
    else if (part) out.push({ text: part, bold, underline });
  }
  return out;
}

export const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
