import { RecommendationOutput } from '@ocr/shared';
import type {
  AgentResult,
  DocumentAssessment,
  IdentityAssessment,
  RiskAssessment,
} from '@ocr/shared';
import type { Agent } from './agent';

export interface RecommendationAgentInput {
  documents: AgentResult<DocumentAssessment>;
  identity: AgentResult<IdentityAssessment>;
  risk: AgentResult<RiskAssessment>;
  followUpsRemaining: number;
}

const notRun = { status: 'unavailable', reason: 'The agent did not run' } as const;

export const recommendationAgent: Agent<'recommendation'> = {
  id: 'recommendation',
  name: 'Recommendation',
  goal: 'Weigh the specialist assessments and recommend one outcome with its reasons.',
  version: '1.0.0',
  dependsOn: ['document-completeness', 'identity-consistency', 'risk-indicator'],
  outputSchema: RecommendationOutput,
  instructions: `Recommend approve, reject or refer from the three specialist assessments. You do not see the case itself.
Approve only when documents are complete, identity is consistent and risk is low.
Reject when risk is prohibited or identity is inconsistent. Refer in every other case, and always refer if an assessment is unavailable.
If identity has an open name discrepancy, the documents agent listed a name change certificate, and followUpsRemaining is above zero, return a follow_up for the identity agent instead of a recommendation.
Cite each assessment you relied on in basis. This is advice to a reviewer; nothing is executed from it.`,

  // Works only from what the specialists reported, never from the raw case.
  buildInput: ({ results, followUpsRemaining }) => ({
    documents: results['document-completeness'] ?? notRun,
    identity: results['identity-consistency'] ?? notRun,
    risk: results['risk-indicator'] ?? notRun,
    followUpsRemaining,
  }),

  verify(output, { documents, identity, risk, followUpsRemaining }) {
    if (output.kind === 'follow_up') {
      const known = documents.status === 'ok' ? documents.output.nameChangeDocumentIds : [];
      const problems: string[] = [];
      if (followUpsRemaining === 0) problems.push('no follow-ups remain, return a recommendation');
      if (output.evidenceDocumentIds.some((id) => !known.includes(id))) {
        problems.push('evidenceDocumentIds must come from nameChangeDocumentIds');
      }
      return problems;
    }

    const problems: string[] = [];
    const unavailable = new Set(
      [
        documents.status === 'ok' ? null : 'document-completeness',
        identity.status === 'ok' ? null : 'identity-consistency',
        risk.status === 'ok' ? null : 'risk-indicator',
      ].filter((id) => id !== null),
    );

    if (unavailable.size > 0 && output.outcome !== 'refer') {
      problems.push('outcome must be refer while an assessment is unavailable');
    }
    if (output.outcome === 'approve') {
      if (documents.status === 'ok' && documents.output.status !== 'complete') {
        problems.push('cannot approve with incomplete documents');
      }
      if (identity.status === 'ok' && identity.output.verdict !== 'consistent') {
        problems.push('cannot approve while identity is not consistent');
      }
      if (risk.status === 'ok' && risk.output.level !== 'low') {
        problems.push('cannot approve unless risk is low');
      }
    }
    if (output.basis.length === 0 && unavailable.size < 3) {
      problems.push('basis must cite the assessments relied on');
    }
    if (output.basis.some((b) => unavailable.has(b.agent) || b.agent === 'recommendation')) {
      problems.push('basis may only cite specialists that reported');
    }
    return problems;
  },
};
