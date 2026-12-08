/** HR letters: what HR types in, and the four kinds of letter made from it. */
import { z } from 'zod';

export const KINDS = ['OFFER', 'LOA', 'NDA', 'RELIEVING'] as const;
export type LetterKind = (typeof KINDS)[number];

export const KIND_LABEL: Record<LetterKind, string> = {
  OFFER: 'Offer letter',
  LOA: 'Letter of appointment',
  NDA: 'Non-disclosure agreement',
  RELIEVING: 'Relieving letter',
};

/** DRAFT: only HR sees it. ISSUED: final, the employee it belongs to can see it. SENT: emailed from the portal. */
export const LETTER_STATUSES = ['DRAFT', 'ISSUED', 'SENT'] as const;
export type LetterStatus = (typeof LETTER_STATUSES)[number];

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date.');
const text = (max = 200) => z.string().trim().max(max);
const money = z.number().int().min(0).max(100_00_00_000);

export const DEFAULT_HOURS = '10 AM – 6PM Monday to Friday, Saturdays are Work from Home';
export const DEFAULT_LOCATION = 'Bengaluru, Karnataka, India';

export const letterDataSchema = z.object({
  kind: z.enum(KINDS),
  name: text(120).min(1, 'Enter the name.'),
  /** The letter's date. For the NDA this is its effective date. */
  date: iso,
  email: z.union([z.literal(''), z.string().trim().email('Check the email address.')]).default(''),
  phone: text(40).default(''),
  /** Home address, one line per row. */
  address: text(500).default(''),
  designation: text(120).default(''),
  department: text(120).default(''),
  reportingTo: text(120).default(''),
  workingHours: text(200).default(DEFAULT_HOURS),
  joiningDate: z.union([z.literal(''), iso]).default(''),
  ctc: money.default(0),
  variable: money.default(0),
  employeeId: text(40).default(''),
  gender: text(20).default(''),
  location: text(120).default(DEFAULT_LOCATION),
  /** Offer letter: the first two months are on contract, at a fixed take-home. */
  contract: z.boolean().default(true),
  contractTakeHome: money.default(0),
  /** Relieving letter: the last day of work. */
  lastWorkingDate: z.union([z.literal(''), iso]).default(''),
  signatoryName: text(120).default(''),
  signatoryTitle: text(120).default(''),
}).superRefine((d, ctx) => {
  const need = (key: keyof typeof d, message: string) => { if (!d[key]) ctx.addIssue({ code: 'custom', path: [key], message }); };
  if (d.kind === 'OFFER' || d.kind === 'LOA') {
    need('designation', 'Enter the designation.');
    need('joiningDate', 'Pick the joining date.');
    need('ctc', 'Enter the annual CTC.');
    if (d.variable > d.ctc) ctx.addIssue({ code: 'custom', path: ['variable'], message: 'Variable pay cannot be more than the CTC.' });
  }
  if (d.kind === 'OFFER') {
    need('department', 'Enter the department.');
    need('reportingTo', 'Enter who they report to.');
    if (d.contract) need('contractTakeHome', 'Enter the monthly take-home for the two contract months.');
  }
  if (d.kind === 'LOA' || d.kind === 'NDA') need('address', 'Enter the home address.');
  if (d.kind === 'RELIEVING') {
    need('designation', 'Enter the designation.');
    need('joiningDate', 'Pick the date they joined.');
    need('lastWorkingDate', 'Pick the last working day.');
    need('signatoryName', 'Enter who signs the letter.');
    need('signatoryTitle', 'Enter the signatory’s title.');
    if (d.joiningDate && d.lastWorkingDate && d.lastWorkingDate < d.joiningDate) ctx.addIssue({ code: 'custom', path: ['lastWorkingDate'], message: 'The last working day is before the joining date.' });
  }
});

export type LetterData = z.infer<typeof letterDataSchema>;
