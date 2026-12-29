import type { DocumentType, Employment, SupportingDocument } from '@ocr/shared';

const DAY_MS = 86_400_000;
export const NAME_MATCH_THRESHOLD = 0.9;
export const PROOF_OF_ADDRESS_MAX_AGE_DAYS = 90;

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

export const normalisePostcode = (value: string) => value.replace(/\s+/g, '').toUpperCase();

function normaliseName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{Letter}]+/gu, ' ')
    .trim()
    .split(' ')
    .sort()
    .join(' ');
}

/** 1 for the same name in any order, falling towards 0 with each edit needed. */
export function nameSimilarity(a: string, b: string): number {
  const left = normaliseName(a);
  const right = normaliseName(b);
  const longest = Math.max(left.length, right.length);
  if (longest === 0) return 0;
  return Number((1 - editDistance(left, right) / longest).toFixed(2));
}

export const namesMatch = (a: string, b: string) => nameSimilarity(a, b) >= NAME_MATCH_THRESHOLD;

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const substitution = (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      current.push(Math.min(substitution, (previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1));
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

export function requiredDocuments(employment: Employment): DocumentType[] {
  const always: DocumentType[] = ['proof_of_identity', 'proof_of_address'];
  switch (employment.status) {
    case 'employed':
      return [...always, 'proof_of_income'];
    case 'self_employed':
      return [...always, 'company_registration', 'bank_statement'];
    case 'not_employed':
      return always;
  }
}

/** Age is measured at submission, so re-running an old case gives the same answer. */
export function documentProblem(doc: SupportingDocument, submittedOn: string): string | null {
  if (!doc.legible) return 'not legible';
  const age = daysBetween(doc.issuedOn, submittedOn);
  if (age < 0) return 'issued after the case was submitted';
  if (doc.type === 'proof_of_address' && age > PROOF_OF_ADDRESS_MAX_AGE_DAYS) {
    return `${age} days old, the limit is ${PROOF_OF_ADDRESS_MAX_AGE_DAYS}`;
  }
  return null;
}
