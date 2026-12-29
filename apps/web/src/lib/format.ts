import type { AutonomyMode, CaseStatus, Outcome } from '@ocr/shared';

export const caseStatusLabel: Record<CaseStatus, string> = {
  submitted: 'Not reviewed',
  in_review: 'In review',
  awaiting_decision: 'Needs a decision',
  manual_review: 'Manual review',
  approved: 'Approved',
  rejected: 'Rejected',
};

export const outcomeLabel: Record<Outcome, string> = {
  approve: 'Approve',
  reject: 'Reject',
  refer: 'Refer for manual review',
};

export const modeLabel: Record<AutonomyMode, string> = {
  human_approval_required: 'Human approval required',
  human_review_on_exception: 'Human review only on exception',
};

export const sentence = (value: string) => {
  const spaced = value.replaceAll('_', ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

export const date = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB');

export const money = (amount: number) =>
  amount.toLocaleString('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 });

export const duration = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
