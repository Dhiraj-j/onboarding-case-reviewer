import { z } from 'zod';
import { DocumentType } from './case';

export const AgentId = z.enum([
  'document-completeness',
  'identity-consistency',
  'risk-indicator',
  'recommendation',
]);
export type AgentId = z.infer<typeof AgentId>;

export const Finding = z.object({
  code: z.string().min(1),
  severity: z.enum(['info', 'warning', 'critical']),
  message: z.string().min(1),
  /** Paths or document ids in the case that support the finding. */
  evidence: z.array(z.string()),
});
export type Finding = z.infer<typeof Finding>;

const assessment = {
  summary: z.string().min(1),
  findings: z.array(Finding),
  confidence: z.number().min(0).max(1),
};

export const DocumentAssessment = z.object({
  status: z.enum(['complete', 'incomplete']),
  missing: z.array(DocumentType),
  unusableDocumentIds: z.array(z.string()),
  nameChangeDocumentIds: z.array(z.string()),
  ...assessment,
});
export type DocumentAssessment = z.infer<typeof DocumentAssessment>;

export const IdentityAssessment = z.object({
  verdict: z.enum(['consistent', 'discrepancies', 'inconsistent']),
  discrepancies: z.array(
    z.object({
      field: z.enum(['name', 'date_of_birth', 'postcode', 'document_expiry']),
      declared: z.string(),
      observed: z.string(),
      resolved: z.boolean(),
    }),
  ),
  ...assessment,
});
export type IdentityAssessment = z.infer<typeof IdentityAssessment>;

export const RiskLevel = z.enum(['low', 'medium', 'high', 'prohibited']);
export type RiskLevel = z.infer<typeof RiskLevel>;

export const RiskDriver = z.object({ indicator: z.string(), points: z.number(), note: z.string() });
export type RiskDriver = z.infer<typeof RiskDriver>;

export const RiskAssessment = z.object({
  level: RiskLevel,
  score: z.number().min(0).max(100),
  drivers: z.array(RiskDriver),
  ...assessment,
});
export type RiskAssessment = z.infer<typeof RiskAssessment>;

export const Outcome = z.enum(['approve', 'reject', 'refer']);
export type Outcome = z.infer<typeof Outcome>;

export const Recommendation = z.object({
  kind: z.literal('recommendation'),
  outcome: Outcome,
  rationale: z.string().min(1),
  basis: z.array(z.object({ agent: AgentId, statement: z.string().min(1) })),
  /** What a reviewer should do or obtain next. */
  nextSteps: z.array(z.string()),
  confidence: z.number().min(0).max(1),
});
export type Recommendation = z.infer<typeof Recommendation>;

/**
 * Raised by the recommendation agent when specialists' outputs conflict and there is evidence that
 * could settle it. The supervisor decides whether to act on it.
 */
export const FollowUpRequest = z.object({
  kind: z.literal('follow_up'),
  targetAgent: z.literal('identity-consistency'),
  question: z.string().min(1),
  evidenceDocumentIds: z.array(z.string()).min(1),
});
export type FollowUpRequest = z.infer<typeof FollowUpRequest>;

export const RecommendationOutput = z.discriminatedUnion('kind', [Recommendation, FollowUpRequest]);
export type RecommendationOutput = z.infer<typeof RecommendationOutput>;

export interface AgentOutputs {
  'document-completeness': DocumentAssessment;
  'identity-consistency': IdentityAssessment;
  'risk-indicator': RiskAssessment;
  recommendation: RecommendationOutput;
}

/** What one agent hands to the next. A failed agent is passed on as a fact, never as a guess. */
export type AgentResult<T> =
  { status: 'ok'; output: T } | { status: 'unavailable'; reason: string };

export type AgentResults = { [K in AgentId]?: AgentResult<AgentOutputs[K]> };

export interface AgentProfile {
  id: AgentId;
  name: string;
  goal: string;
  version: string;
  dependsOn: AgentId[];
}
