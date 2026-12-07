/**
 * Client consultancy agreements (Backbone ⇄ client), built from the India and UAE masters.
 * The form fills in an AgreementData; the text of every clause comes from src/lib/agreements/text.ts.
 */
import { z } from 'zod';

export const LEVELS = ['full', 'ads'] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_LABEL: Record<Level, string> = { full: 'Full management', ads: 'Advertising only' };

export const BASES = ['Net Invoice Value', 'Net Payment Receipts', 'Net Sales'] as const;

const text = (max = 300) => z.string().trim().max(max);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date');

export const platformSchema = z.object({
  name: text(80).min(1, 'Name the platform'),
  level: z.enum(LEVELS),
  /** Amazon Vendor (1P) partner such as Clicktech or Cocoblu: brings in the purchase-order duties and PO tracker. */
  vendor: z.boolean().default(false),
  basis: text(80).default('Net Payment Receipts'),
  /** Monthly floor in rupees; null = no floor. */
  floor: z.number().nonnegative().nullable().default(null),
});
export type Platform = z.infer<typeof platformSchema>;

export const retainerRowSchema = z.object({
  period: text(200).min(1, 'Describe the period'),
  amount: z.number().positive('Enter the amount'),
});

const client = z.object({
  legalName: text(200).min(1, 'Enter the client company name'),
  address: text(500).min(1, 'Enter the registered address'),
  /** India: PAN. UAE: place of incorporation. */
  registration: text(120).min(1, 'Enter this'),
  signatoryName: text(120).min(1, 'Enter the signatory'),
  signatoryDesignation: text(120).min(1, 'Enter the designation'),
  phone: text(60).min(1, 'Enter a contact number'),
  email: z.string().trim().email('Enter a valid email'),
  brand: text(200).min(1, 'Enter the brand'),
  /** What the company sells (India: "selling ___ products online and offline"; UAE: "engaged in the business of ___"). */
  business: text(300).min(1, 'Describe what the company sells'),
  invoiceEntity: text(200).min(1, 'Who are invoices billed to?'),
});

const common = {
  agreementDate: day,
  commencementDate: day,
  client,
  paymentDays: z.number().int().min(1).max(120),
};

export const indiaSchema = z.object({
  country: z.literal('IN'),
  ...common,
  platforms: z.array(platformSchema).min(1, 'Add at least one platform').max(15),
  retainer: z.array(retainerRowSchema).min(1, 'Add the monthly retainer').max(6),
  /** Variable fee, % of the chargeable base. 0 = no variable fee. */
  variablePct: z.number().min(0).max(50),
});

export const uaeSchema = z.object({
  country: z.literal('UAE'),
  ...common,
  /** Country the brand is managed in, e.g. "the UAE". */
  territory: text(120).min(1, 'Enter the country'),
  scope: z.array(text(400).min(1)).min(1, 'Add at least one service').max(20),
  retainerInr: z.number().positive('Enter the retainer'),
  retainerUsd: z.number().nonnegative().nullable().default(null),
  retainerRemarks: text(200).default(''),
  variablePct: z.number().min(0).max(50),
  /** e.g. "On incremental sales above INR 35 Lakhs". */
  variableNote: text(200).default(''),
});

export const agreementDataSchema = z.discriminatedUnion('country', [indiaSchema, uaeSchema]);
export type IndiaData = z.infer<typeof indiaSchema>;
export type UaeData = z.infer<typeof uaeSchema>;
export type AgreementData = z.infer<typeof agreementDataSchema>;

export const STATUSES = ['DRAFT', 'SENT', 'SIGNED', 'ENDED'] as const;
export type AgreementStatus = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<AgreementStatus, string> = { DRAFT: 'Draft', SENT: 'Sent to client', SIGNED: 'Signed', ENDED: 'Ended' };

/** Default UAE scope bullets, taken from the UAE master. The first one is rewritten with the brand and country. */
export const UAE_DEFAULT_SCOPE = [
  'Handling the E-commerce platform stakeholders on behalf of the Company.',
  'New Listings, Listing Audit and Optimizations',
  'Daily Sales monitoring, Inventory planning/forecasting',
  'Managing AMS, VPC and Deal configurations. (AMS Budget to be borne by the Company)',
  'New Product launch planning and execution',
  'Weekly and monthly review and reports submission',
];
