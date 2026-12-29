import { DocumentAssessment } from '@ocr/shared';
import type { DocumentType, Employment } from '@ocr/shared';
import type { Agent } from './agent';
import { documentProblem, requiredDocuments } from './checks';

export interface DocumentAgentInput {
  employmentStatus: Employment['status'];
  documents: { id: string; type: DocumentType; fileName: string; issuedOn: string }[];
  checks: {
    required: DocumentType[];
    missing: DocumentType[];
    unusable: { id: string; type: DocumentType; problem: string }[];
    nameChangeDocumentIds: string[];
  };
}

export const documentCompletenessAgent: Agent<'document-completeness'> = {
  id: 'document-completeness',
  name: 'Document completeness',
  goal: 'Decide whether the case holds every document it needs, in a usable state.',
  version: '1.0.0',
  dependsOn: [],
  outputSchema: DocumentAssessment,
  instructions: `Review the supporting documents for an onboarding case.
Report each required document that is missing and each one that cannot be used, and say what the customer should send instead.
A required type is satisfied only by a usable document. List name change certificates in nameChangeDocumentIds.
Do not comment on identity or risk; other agents cover those.`,

  buildInput({ case: c }) {
    const reviewed = c.documents.map((d) => ({
      ...d,
      problem: documentProblem(d, c.submittedOn),
    }));
    const usable = reviewed.filter((d) => d.problem === null);
    const required = requiredDocuments(c.employment);

    return {
      employmentStatus: c.employment.status,
      documents: c.documents.map(({ id, type, fileName, issuedOn }) => ({
        id,
        type,
        fileName,
        issuedOn,
      })),
      checks: {
        required,
        missing: required.filter((type) => !usable.some((d) => d.type === type)),
        unusable: reviewed.flatMap(({ id, type, problem }) =>
          problem ? [{ id, type, problem }] : [],
        ),
        nameChangeDocumentIds: usable
          .filter((d) => d.type === 'name_change_certificate')
          .map((d) => d.id),
      },
    };
  },

  verify(output, { checks }) {
    const problems: string[] = [];
    const omitted = checks.missing.filter((type) => !output.missing.includes(type));
    if (omitted.length > 0) problems.push(`missing must include ${omitted.join(', ')}`);
    if (output.status === 'complete' && checks.missing.length > 0) {
      problems.push('status cannot be complete while a required document is missing');
    }
    const unknown = output.nameChangeDocumentIds.filter(
      (id) => !checks.nameChangeDocumentIds.includes(id),
    );
    if (unknown.length > 0) {
      problems.push(`${unknown.join(', ')} is not a usable name change certificate`);
    }
    return problems;
  },
};
