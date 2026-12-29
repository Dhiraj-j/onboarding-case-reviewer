import { OnboardingCase } from '@ocr/shared';

/** What the form holds while someone is typing: the shape of a case, with nothing validated yet. */
export type Draft = { [key: string]: DraftValue };
export type DraftValue = string | number | boolean | Draft | DraftValue[] | undefined;

export const emptyDraft = (): Draft => ({
  reference: '',
  submittedOn: new Date().toISOString().slice(0, 10),
  customer: {
    fullName: '',
    dateOfBirth: '',
    nationality: 'GB',
    countryOfResidence: 'GB',
    email: '',
  },
  identity: {
    documentType: 'passport',
    documentNumber: '',
    nameOnDocument: '',
    dateOfBirth: '',
    issuingCountry: 'GB',
    expiresOn: '',
  },
  address: { line1: '', city: '', postcode: '', country: 'GB' },
  employment: { status: 'employed', employerName: '', jobTitle: '', annualIncome: '' },
  documents: [],
  riskIndicators: {
    sanctionsScreening: 'clear',
    politicallyExposed: false,
    adverseMedia: false,
    highRiskJurisdiction: false,
    sourceOfFunds: 'salary',
    expectedMonthlyTurnover: '',
  },
});

export function newDocument(existing: DraftValue[]): Draft {
  const used = new Set(existing.map((d) => read(d, 'id')));
  let n = 1;
  while (used.has(`doc-${n}`)) n += 1;
  return {
    id: `doc-${n}`,
    type: 'proof_of_identity',
    fileName: '',
    legible: true,
    issuedOn: '',
    nameOnDocument: '',
  };
}

export function read(value: DraftValue, path: string): DraftValue {
  return path
    .split('.')
    .reduce<DraftValue>(
      (node, key) =>
        Array.isArray(node) ? node[Number(key)] : typeof node === 'object' ? node[key] : undefined,
      value,
    );
}

/** Returns a copy with one value replaced. An undefined value removes the key. */
export function write(draft: Draft, path: string, value: DraftValue): Draft {
  const copy = structuredClone(draft);
  const keys = path.split('.');
  const last = keys.pop() ?? '';
  const parent = keys.length > 0 ? read(copy, keys.join('.')) : copy;
  if (Array.isArray(parent)) parent[Number(last)] = value;
  else if (typeof parent === 'object') {
    if (value === undefined) Reflect.deleteProperty(parent, last);
    else parent[last] = value;
  }
  return copy;
}

export type Issues = Record<string, string>;

export function validate(
  draft: Draft,
): { ok: true; payload: OnboardingCase } | { ok: false; issues: Issues } {
  const parsed = OnboardingCase.safeParse(draft);
  if (parsed.success) return { ok: true, payload: parsed.data };
  const issues: Issues = {};
  for (const issue of parsed.error.issues) issues[issue.path.join('.')] ??= issue.message;
  return { ok: false, issues };
}
