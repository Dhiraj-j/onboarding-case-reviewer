import type { AgentProfile } from '@ocr/shared';
import type { AgentRegistry } from './agent';
import { documentCompletenessAgent } from './document-completeness';
import { identityConsistencyAgent } from './identity-consistency';
import { recommendationAgent } from './recommendation';
import { riskIndicatorAgent } from './risk-indicator';

export const agents: AgentRegistry = {
  'document-completeness': documentCompletenessAgent,
  'identity-consistency': identityConsistencyAgent,
  'risk-indicator': riskIndicatorAgent,
  recommendation: recommendationAgent,
};

export const agentProfiles: AgentProfile[] = Object.values(agents).map(
  ({ id, name, goal, version, dependsOn }) => ({ id, name, goal, version, dependsOn }),
);

export type { Agent, AgentContext, AgentInputs, AgentRegistry } from './agent';
