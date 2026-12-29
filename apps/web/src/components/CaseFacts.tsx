import type { OnboardingCase } from '@ocr/shared';
import type { ReactNode } from 'react';
import { date, money, sentence } from '../lib/format';

function Facts({ title, rows }: { title: string; rows: [string, ReactNode][] }) {
  return (
    <section>
      <h3>{title}</h3>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const yesNo = (value: boolean) => (value ? 'Yes' : 'No');

function employmentRows(employment: OnboardingCase['employment']): [string, ReactNode][] {
  const income: [string, ReactNode] = ['Annual income', money(employment.annualIncome)];
  switch (employment.status) {
    case 'employed':
      return [['Employer', employment.employerName], ['Job title', employment.jobTitle], income];
    case 'self_employed':
      return [
        ['Company', employment.companyName],
        ['Registration', employment.registrationNumber],
        income,
      ];
    case 'not_employed':
      return [['Status', 'Not employed'], income];
  }
}

export function CaseFacts({ payload }: { payload: OnboardingCase }) {
  const { customer, identity, address, employment, documents, riskIndicators: risk } = payload;
  return (
    <aside className="case-facts" aria-label="Case details">
      <h2>Case details</h2>
      <Facts
        title="Customer"
        rows={[
          ['Date of birth', date(customer.dateOfBirth)],
          ['Nationality', customer.nationality],
          ['Lives in', customer.countryOfResidence],
          ['Email', customer.email],
        ]}
      />
      <Facts
        title={sentence(identity.documentType)}
        rows={[
          ['Name', identity.nameOnDocument],
          ['Date of birth', date(identity.dateOfBirth)],
          ['Number', identity.documentNumber],
          ['Issued by', identity.issuingCountry],
          ['Expires', date(identity.expiresOn)],
        ]}
      />
      <Facts
        title="Address"
        rows={[
          ['Street', address.line1],
          ['City', address.city],
          ['Postcode', address.postcode],
          ['Country', address.country],
        ]}
      />
      <Facts title="Employment" rows={employmentRows(employment)} />
      <Facts
        title="Documents"
        rows={documents.map((d) => [
          `${sentence(d.type)} (${d.id})`,
          `${date(d.issuedOn)}${d.legible ? '' : ', not legible'}`,
        ])}
      />
      <Facts
        title="Risk indicators"
        rows={[
          ['Sanctions screening', sentence(risk.sanctionsScreening)],
          ['Politically exposed', yesNo(risk.politicallyExposed)],
          ['Adverse media', yesNo(risk.adverseMedia)],
          ['High-risk jurisdiction', yesNo(risk.highRiskJurisdiction)],
          ['Source of funds', sentence(risk.sourceOfFunds)],
          ['Monthly turnover', money(risk.expectedMonthlyTurnover)],
        ]}
      />
    </aside>
  );
}
