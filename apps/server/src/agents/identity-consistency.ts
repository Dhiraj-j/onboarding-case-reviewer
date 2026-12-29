import { IdentityAssessment } from '@ocr/shared';
import type { DocumentType } from '@ocr/shared';
import type { Agent } from './agent';
import { NAME_MATCH_THRESHOLD, nameSimilarity, namesMatch, normalisePostcode } from './checks';

export interface IdentityAgentInput {
  declared: { fullName: string; dateOfBirth: string; postcode: string };
  identityDocument: {
    type: string;
    nameOnDocument: string;
    dateOfBirth: string;
    expiresOn: string;
  };
  supportingDocuments: {
    id: string;
    type: DocumentType;
    nameOnDocument: string;
    postcodeOnDocument?: string | undefined;
  }[];
  checks: {
    nameSimilarity: number;
    nameMatches: boolean;
    dateOfBirthMatches: boolean;
    documentExpired: boolean;
    postcodeMismatches: { documentId: string; postcode: string }[];
  };
  /** Null on the first pass. The supervisor fills it in when it accepts a follow-up. */
  followUp: {
    question: string;
    evidence: { documentId: string; from: string; to: string; explainsNameDifference: boolean }[];
  } | null;
}

export const identityConsistencyAgent: Agent<'identity-consistency'> = {
  id: 'identity-consistency',
  name: 'Identity consistency',
  goal: 'Establish whether the declared details and the identity evidence describe the same person.',
  version: '1.0.0',
  dependsOn: [],
  outputSchema: IdentityAssessment,
  instructions: `Compare what the customer declared with their identity document and supporting documents.
Record every difference in name, date of birth, postcode or document validity as a discrepancy.
Use "inconsistent" only when both the name and the date of birth differ, "discrepancies" when anything is unresolved, and "consistent" otherwise.
If followUp is present, answer its question using only the evidence supplied, and mark the name discrepancy resolved only if that evidence links both names.`,

  buildInput({ case: c, followUp }) {
    const isWithheld = (type: DocumentType) => type === 'name_change_certificate';

    return {
      declared: {
        fullName: c.customer.fullName,
        dateOfBirth: c.customer.dateOfBirth,
        postcode: c.address.postcode,
      },
      identityDocument: {
        type: c.identity.documentType,
        nameOnDocument: c.identity.nameOnDocument,
        dateOfBirth: c.identity.dateOfBirth,
        expiresOn: c.identity.expiresOn,
      },
      supportingDocuments: c.documents
        .filter((d) => d.legible && !isWithheld(d.type))
        .map(({ id, type, nameOnDocument, postcodeOnDocument }) => ({
          id,
          type,
          nameOnDocument,
          postcodeOnDocument,
        })),
      checks: {
        nameSimilarity: nameSimilarity(c.customer.fullName, c.identity.nameOnDocument),
        nameMatches: namesMatch(c.customer.fullName, c.identity.nameOnDocument),
        dateOfBirthMatches: c.customer.dateOfBirth === c.identity.dateOfBirth,
        documentExpired: c.identity.expiresOn < c.submittedOn,
        postcodeMismatches: c.documents.flatMap((d) =>
          d.legible &&
          d.postcodeOnDocument &&
          normalisePostcode(d.postcodeOnDocument) !== normalisePostcode(c.address.postcode)
            ? [{ documentId: d.id, postcode: d.postcodeOnDocument }]
            : [],
        ),
      },
      followUp: followUp && {
        question: followUp.question,
        evidence: c.documents
          .filter((d) => followUp.evidenceDocumentIds.includes(d.id))
          .map((d) => ({
            documentId: d.id,
            from: d.previousName ?? '',
            to: d.nameOnDocument,
            explainsNameDifference:
              namesMatch(d.previousName ?? '', c.identity.nameOnDocument) &&
              namesMatch(d.nameOnDocument, c.customer.fullName),
          })),
      },
    };
  },

  verify(output, { checks, followUp }) {
    const problems: string[] = [];
    const explained = followUp?.evidence.some((e) => e.explainsNameDifference) ?? false;
    const unresolved = (field: string) =>
      output.discrepancies.some((d) => d.field === field && !d.resolved);

    if (!checks.nameMatches && !explained && !unresolved('name')) {
      problems.push(
        `name similarity is ${checks.nameSimilarity} (needs ${NAME_MATCH_THRESHOLD}), so an unresolved name discrepancy is required`,
      );
    }
    if (!checks.dateOfBirthMatches && !unresolved('date_of_birth')) {
      problems.push('the dates of birth differ, so an unresolved discrepancy is required');
    }
    if (checks.documentExpired && !unresolved('document_expiry')) {
      problems.push('the identity document has expired, so an unresolved discrepancy is required');
    }
    if (checks.postcodeMismatches.length > 0 && !unresolved('postcode')) {
      problems.push('a postcode differs, so an unresolved discrepancy is required');
    }
    if (output.verdict === 'consistent' && output.discrepancies.some((d) => !d.resolved)) {
      problems.push('verdict cannot be consistent with an unresolved discrepancy');
    }
    return problems;
  },
};
