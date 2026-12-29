import { RiskAssessment } from '@ocr/shared';
import type { AgentResults, OnboardingCase, RiskDriver, RiskLevel } from '@ocr/shared';
import type { Agent } from './agent';

export interface RiskAgentInput {
  employment: { status: string; annualIncome: number };
  indicators: OnboardingCase['riskIndicators'];
  upstream: {
    documents: 'complete' | 'incomplete' | 'unavailable';
    identity: 'consistent' | 'discrepancies' | 'inconsistent' | 'unavailable';
  };
  /** The scorecard result. The agent may raise the level but not go below it. */
  baseline: { score: number; level: RiskLevel; drivers: RiskDriver[] };
}

const LEVELS: RiskLevel[] = ['low', 'medium', 'high', 'prohibited'];
const MEDIUM_FROM = 20;
const HIGH_FROM = 50;
const TURNOVER_TO_INCOME_LIMIT = 1.5;

function scoreRisk(c: OnboardingCase, upstream: RiskAgentInput['upstream']) {
  const { riskIndicators: r, employment } = c;
  const drivers: RiskDriver[] = [];
  const add = (indicator: string, points: number, note: string) =>
    drivers.push({ indicator, points, note });

  if (r.sanctionsScreening === 'confirmed_match') {
    add('sanctions', 100, 'Sanctions screening returned a confirmed match');
  } else if (r.sanctionsScreening === 'possible_match') {
    add('sanctions', 50, 'Sanctions screening returned a possible match');
  }
  if (r.politicallyExposed) add('pep', 35, 'Customer is a politically exposed person');
  if (r.adverseMedia) add('adverse_media', 25, 'Adverse media was found');
  if (r.highRiskJurisdiction) add('jurisdiction', 25, 'Linked to a high-risk jurisdiction');
  if (r.sourceOfFunds === 'unexplained') add('source_of_funds', 20, 'Source of funds unexplained');

  const monthlyIncome = employment.annualIncome / 12;
  if (r.expectedMonthlyTurnover > monthlyIncome * TURNOVER_TO_INCOME_LIMIT) {
    add(
      'turnover',
      20,
      `Expected turnover of £${r.expectedMonthlyTurnover} a month against income of £${Math.round(monthlyIncome)}`,
    );
  }

  if (upstream.identity === 'inconsistent') add('identity', 50, 'Identity evidence conflicts');
  if (upstream.identity === 'discrepancies') add('identity', 20, 'Identity has open discrepancies');
  if (upstream.identity === 'unavailable') add('identity', 20, 'Identity could not be assessed');
  if (upstream.documents === 'incomplete') add('documents', 10, 'Required documents are missing');
  if (upstream.documents === 'unavailable') add('documents', 10, 'Documents were not assessed');

  const score = Math.min(
    100,
    drivers.reduce((sum, d) => sum + d.points, 0),
  );
  let level: RiskLevel = score >= HIGH_FROM ? 'high' : score >= MEDIUM_FROM ? 'medium' : 'low';
  if (r.sanctionsScreening === 'confirmed_match') level = 'prohibited';
  return { score, level, drivers };
}

function readUpstream(results: AgentResults): RiskAgentInput['upstream'] {
  const documents = results['document-completeness'];
  const identity = results['identity-consistency'];
  return {
    documents: documents?.status === 'ok' ? documents.output.status : 'unavailable',
    identity: identity?.status === 'ok' ? identity.output.verdict : 'unavailable',
  };
}

export const riskIndicatorAgent: Agent<'risk-indicator'> = {
  id: 'risk-indicator',
  name: 'Risk indicators',
  goal: 'Rate the financial crime risk of the case and name what drives it.',
  version: '1.0.0',
  dependsOn: ['document-completeness', 'identity-consistency'],
  outputSchema: RiskAssessment,
  instructions: `Assess financial crime risk from the indicators and the upstream verdicts.
Start from the baseline scorecard. You may raise the level if a combination of drivers is worse than the sum, and must explain why. You may never return a level or score below the baseline.
Return one finding per driver. Do not recommend an outcome.`,

  buildInput({ case: c, results }) {
    const upstream = readUpstream(results);
    return {
      employment: { status: c.employment.status, annualIncome: c.employment.annualIncome },
      indicators: c.riskIndicators,
      upstream,
      baseline: scoreRisk(c, upstream),
    };
  },

  verify(output, { baseline }) {
    const problems: string[] = [];
    if (LEVELS.indexOf(output.level) < LEVELS.indexOf(baseline.level)) {
      problems.push(`level cannot be below the baseline of ${baseline.level}`);
    }
    if (output.score < baseline.score) {
      problems.push(`score cannot be below the baseline of ${baseline.score}`);
    }
    return problems;
  },
};
