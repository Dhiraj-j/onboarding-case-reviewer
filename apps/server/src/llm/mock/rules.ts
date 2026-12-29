import type { AgentId, AgentOutputs, Finding, RecommendationOutput } from '@ocr/shared';
import type { AgentInputs } from '../../agents';

type Rules = { [K in AgentId]: (input: AgentInputs[K]) => AgentOutputs[K] };

const words = (value: string) => value.replaceAll('_', ' ');
const list = (values: string[]) => values.map(words).join(', ');

/** Stand-ins for the model. Same input and output contracts as a real one, but repeatable. */
export const mockRules: Rules = {
  'document-completeness': ({ checks }) => {
    const { required, missing, unusable, nameChangeDocumentIds } = checks;
    const findings: Finding[] = [
      ...unusable.map((d): Finding => ({
        code: 'document_unusable',
        severity: 'warning',
        message: `The ${words(d.type)} (${d.id}) cannot be used: ${d.problem}.`,
        evidence: [d.id],
      })),
      ...missing.map((type): Finding => ({
        code: 'document_missing',
        severity: 'warning',
        message: `There is no usable ${words(type)}.`,
        evidence: ['documents'],
      })),
      ...nameChangeDocumentIds.map((id): Finding => ({
        code: 'name_change_on_file',
        severity: 'info',
        message: `A name change certificate is on file (${id}).`,
        evidence: [id],
      })),
    ];
    return {
      status: missing.length === 0 ? 'complete' : 'incomplete',
      missing,
      unusableDocumentIds: unusable.map((d) => d.id),
      nameChangeDocumentIds,
      findings,
      summary:
        missing.length === 0
          ? `All ${required.length} required documents are present and usable.`
          : `Still needed: ${list(missing)}.`,
      confidence: 0.97,
    };
  },

  'identity-consistency': ({ declared, identityDocument, checks, followUp }) => {
    const discrepancies: AgentOutputs['identity-consistency']['discrepancies'] = [];
    const findings: Finding[] = [];
    const explanation = followUp?.evidence.find((e) => e.explainsNameDifference);

    if (!checks.nameMatches) {
      discrepancies.push({
        field: 'name',
        declared: declared.fullName,
        observed: identityDocument.nameOnDocument,
        resolved: Boolean(explanation),
      });
      findings.push(
        explanation
          ? {
              code: 'name_change_confirmed',
              severity: 'info',
              message: `${explanation.documentId} links ${explanation.from} to ${explanation.to}, which explains the name difference.`,
              evidence: ['identity.nameOnDocument', explanation.documentId],
            }
          : {
              code: 'name_mismatch',
              severity: 'warning',
              message: `Declared name ${declared.fullName} does not match ${identityDocument.nameOnDocument} on the ${words(identityDocument.type)}.`,
              evidence: ['customer.fullName', 'identity.nameOnDocument'],
            },
      );
    }
    if (!checks.dateOfBirthMatches) {
      discrepancies.push({
        field: 'date_of_birth',
        declared: declared.dateOfBirth,
        observed: identityDocument.dateOfBirth,
        resolved: false,
      });
      findings.push({
        code: 'date_of_birth_mismatch',
        severity: 'critical',
        message: `Declared date of birth ${declared.dateOfBirth} differs from ${identityDocument.dateOfBirth} on the ${words(identityDocument.type)}.`,
        evidence: ['customer.dateOfBirth', 'identity.dateOfBirth'],
      });
    }
    if (checks.documentExpired) {
      discrepancies.push({
        field: 'document_expiry',
        declared: 'Valid at submission',
        observed: `Expired ${identityDocument.expiresOn}`,
        resolved: false,
      });
      findings.push({
        code: 'identity_document_expired',
        severity: 'warning',
        message: `The ${words(identityDocument.type)} expired on ${identityDocument.expiresOn}.`,
        evidence: ['identity.expiresOn'],
      });
    }
    for (const mismatch of checks.postcodeMismatches) {
      discrepancies.push({
        field: 'postcode',
        declared: declared.postcode,
        observed: mismatch.postcode,
        resolved: false,
      });
      findings.push({
        code: 'postcode_mismatch',
        severity: 'warning',
        message: `${mismatch.documentId} shows postcode ${mismatch.postcode}, not ${declared.postcode}.`,
        evidence: ['address.postcode', mismatch.documentId],
      });
    }

    const open = discrepancies.filter((d) => !d.resolved);
    const nameOpen = open.some((d) => d.field === 'name');
    const verdict =
      nameOpen && !checks.dateOfBirthMatches
        ? 'inconsistent'
        : open.length > 0
          ? 'discrepancies'
          : 'consistent';
    return {
      verdict,
      discrepancies,
      findings,
      summary:
        verdict === 'consistent'
          ? explanation
            ? 'The name difference is explained by the certificate and all other details match.'
            : 'Declared details match the identity document.'
          : `Unresolved differences: ${list(open.map((d) => d.field))}.`,
      confidence: explanation ? 0.88 : 0.95,
    };
  },

  'risk-indicator': ({ baseline }) => ({
    level: baseline.level,
    score: baseline.score,
    drivers: baseline.drivers,
    findings: baseline.drivers.map((d) => ({
      code: `risk_${d.indicator}`,
      severity: d.points >= 50 ? 'critical' : 'warning',
      message: `${d.note}.`,
      evidence: ['documents', 'identity'].includes(d.indicator)
        ? [`upstream.${d.indicator}`]
        : ['riskIndicators'],
    })),
    summary:
      baseline.drivers.length === 0
        ? 'No risk indicators were raised.'
        : `Rated ${baseline.level} with a score of ${baseline.score}, driven by ${list(baseline.drivers.map((d) => d.indicator))}.`,
    confidence: 0.92,
  }),

  recommendation: recommend,
};

function recommend(input: AgentInputs['recommendation']): RecommendationOutput {
  const { documents, identity, risk, followUpsRemaining } = input;

  if (documents.status === 'ok' && identity.status === 'ok' && followUpsRemaining > 0) {
    const openName = identity.output.discrepancies.find((d) => d.field === 'name' && !d.resolved);
    const evidence = documents.output.nameChangeDocumentIds;
    if (openName && evidence.length > 0) {
      return {
        kind: 'follow_up',
        targetAgent: 'identity-consistency',
        question: `Does the name change certificate explain why the identity document says ${openName.observed}?`,
        evidenceDocumentIds: evidence,
      };
    }
  }

  const basis = [
    { agent: 'document-completeness' as const, result: documents },
    { agent: 'identity-consistency' as const, result: identity },
    { agent: 'risk-indicator' as const, result: risk },
  ].flatMap(({ agent, result }) =>
    result.status === 'ok' ? [{ agent, statement: result.output.summary }] : [],
  );

  if (documents.status !== 'ok' || identity.status !== 'ok' || risk.status !== 'ok') {
    return {
      kind: 'recommendation',
      outcome: 'refer',
      rationale: 'At least one assessment is unavailable, so the case needs a person to review it.',
      basis,
      nextSteps: ['Complete the missing assessment by hand, or run the review again.'],
      confidence: 0.4,
    };
  }

  const confidence = Math.min(
    documents.output.confidence,
    identity.output.confidence,
    risk.output.confidence,
  );
  const result = { kind: 'recommendation', basis, confidence } as const;

  if (risk.output.level === 'prohibited') {
    return {
      ...result,
      outcome: 'reject',
      rationale: 'A confirmed sanctions match prohibits onboarding.',
      nextSteps: ['Confirm the match with the financial crime team before telling the customer.'],
    };
  }
  if (identity.output.verdict === 'inconsistent') {
    return {
      ...result,
      outcome: 'reject',
      rationale: 'Name and date of birth both differ, so the evidence describes someone else.',
      nextSteps: ['Consider an impersonation referral to the fraud team.'],
    };
  }

  const nextSteps = [
    ...documents.output.missing.map((type) => `Ask the customer for a usable ${words(type)}.`),
    ...(identity.output.verdict === 'consistent'
      ? []
      : ['Resolve the identity discrepancies with the customer.']),
    ...(risk.output.level === 'low' ? [] : ['Carry out enhanced due diligence.']),
  ];
  if (nextSteps.length > 0) {
    return {
      ...result,
      outcome: 'refer',
      rationale: 'The case cannot be approved until the open points are settled.',
      nextSteps,
    };
  }
  return {
    ...result,
    outcome: 'approve',
    rationale: 'Documents are complete, identity is consistent and risk is low.',
    nextSteps: [],
  };
}
