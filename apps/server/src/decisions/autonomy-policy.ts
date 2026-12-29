import type { AutonomyDecision, AutonomyMode } from '@ocr/shared';
import type { SupervisorResult } from '../workflow/supervisor';

export interface AutonomySettings {
  autoDecisionsEnabled: boolean;
  minConfidence: number;
}

/**
 * Decides whether a recommendation may be applied without a person. Plain code on purpose: no agent
 * can influence it beyond the findings it already reported.
 */
export function evaluateAutonomy(
  mode: AutonomyMode,
  { recommendation, source, results, followUps }: SupervisorResult,
  settings: AutonomySettings,
): AutonomyDecision {
  if (mode === 'human_approval_required') {
    return { autoApply: false, reasons: ['This run requires human approval.'] };
  }

  const specialists = [
    results['document-completeness'],
    results['identity-consistency'],
    results['risk-indicator'],
  ];
  const outputs = specialists.flatMap((r) => (r?.status === 'ok' ? [r.output] : []));
  const flagged = outputs.flatMap((o) => o.findings).filter((f) => f.severity !== 'info');
  const risk = results['risk-indicator'];
  const confidence = Math.min(recommendation.confidence, ...outputs.map((o) => o.confidence));

  const exceptions: string[] = [];
  if (!settings.autoDecisionsEnabled) {
    exceptions.push('Automatic decisions are switched off.');
  }
  if (source === 'supervisor') {
    exceptions.push('The recommendation agent did not finish.');
  }
  if (outputs.length < specialists.length) {
    exceptions.push('At least one assessment is unavailable.');
  }
  // Declining a customer is an adverse decision, so a person always makes it.
  if (recommendation.outcome !== 'approve') {
    exceptions.push('Only approvals can be applied automatically.');
  }
  if (risk?.status === 'ok' && risk.output.level !== 'low') {
    exceptions.push(`Risk is ${risk.output.level}.`);
  }
  if (flagged.length > 0) {
    exceptions.push(
      flagged.length === 1
        ? 'One finding needs attention.'
        : `${flagged.length} findings need attention.`,
    );
  }
  if (followUps.length > 0) {
    exceptions.push('Agents needed a follow-up to settle conflicting evidence.');
  }
  if (confidence < settings.minConfidence) {
    exceptions.push(
      `Lowest confidence is ${confidence.toFixed(2)}, below the ${settings.minConfidence} threshold.`,
    );
  }

  return exceptions.length > 0
    ? { autoApply: false, reasons: exceptions }
    : { autoApply: true, reasons: ['Every check passed and no exception was raised.'] };
}
