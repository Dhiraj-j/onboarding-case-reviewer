import { z } from 'zod';

const isoDate = z.iso.date('Enter a valid date');
const amount = z.number('Enter an amount').nonnegative('Enter zero or more');
const country = z.string().regex(/^[A-Z]{2}$/, 'Use a two-letter country code, for example GB');
const text = (max = 120) => z.string().trim().min(1, 'Required').max(max);

export const DocumentType = z.enum([
  'proof_of_identity',
  'proof_of_address',
  'proof_of_income',
  'bank_statement',
  'company_registration',
  'name_change_certificate',
]);
export type DocumentType = z.infer<typeof DocumentType>;

export const SupportingDocument = z.object({
  id: text(40),
  type: DocumentType,
  fileName: text(),
  legible: z.boolean(),
  issuedOn: isoDate,
  nameOnDocument: text(),
  /** Only on name change certificates. */
  previousName: text().optional(),
  /** Only on documents that carry an address. */
  postcodeOnDocument: text(12).optional(),
});
export type SupportingDocument = z.infer<typeof SupportingDocument>;

export const Employment = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('employed'),
    employerName: text(),
    jobTitle: text(),
    annualIncome: amount,
  }),
  z.object({
    status: z.literal('self_employed'),
    companyName: text(),
    registrationNumber: text(40),
    annualIncome: amount,
  }),
  z.object({
    status: z.literal('not_employed'),
    annualIncome: amount,
  }),
]);
export type Employment = z.infer<typeof Employment>;

export const RiskIndicators = z.object({
  sanctionsScreening: z.enum(['clear', 'possible_match', 'confirmed_match']),
  politicallyExposed: z.boolean(),
  adverseMedia: z.boolean(),
  highRiskJurisdiction: z.boolean(),
  sourceOfFunds: z.enum(['salary', 'business_income', 'savings', 'gift', 'unexplained']),
  expectedMonthlyTurnover: amount,
});
export type RiskIndicators = z.infer<typeof RiskIndicators>;

export const OnboardingCase = z
  .object({
    reference: z
      .string()
      .trim()
      .regex(/^[A-Z]{2,5}-\d{3,8}$/, 'Use letters, a dash and digits, for example ONB-2001'),
    submittedOn: isoDate,
    customer: z.object({
      fullName: text(),
      dateOfBirth: isoDate,
      nationality: country,
      countryOfResidence: country,
      email: z.email('Enter a valid email address'),
    }),
    identity: z.object({
      documentType: z.enum(['passport', 'driving_licence', 'national_id']),
      documentNumber: text(40),
      nameOnDocument: text(),
      dateOfBirth: isoDate,
      issuingCountry: country,
      expiresOn: isoDate,
    }),
    address: z.object({
      line1: text(),
      city: text(),
      postcode: text(12),
      country,
    }),
    employment: Employment,
    documents: z.array(SupportingDocument).max(20),
    riskIndicators: RiskIndicators,
  })
  .refine((c) => new Set(c.documents.map((d) => d.id)).size === c.documents.length, {
    path: ['documents'],
    message: 'Document ids must be unique within a case',
  });
export type OnboardingCase = z.infer<typeof OnboardingCase>;

export type CaseStatus =
  'submitted' | 'in_review' | 'awaiting_decision' | 'manual_review' | 'approved' | 'rejected';
