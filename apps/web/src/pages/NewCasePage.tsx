import { DocumentType } from '@ocr/shared';
import type { ChangeEvent, FormEvent } from 'react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../App';
import type { FormBinding } from '../components/FormField';
import { FormField } from '../components/FormField';
import { api, errorMessage, RequestError } from '../lib/api';
import type { Draft, DraftValue, Issues } from '../lib/case-draft';
import { emptyDraft, newDocument, read, validate, write } from '../lib/case-draft';

const employmentFields: Record<string, Draft> = {
  employed: { employerName: '', jobTitle: '' },
  self_employed: { companyName: '', registrationNumber: '' },
  not_employed: {},
};

export function NewCasePage() {
  const { reloadCases } = useApp();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [issues, setIssues] = useState<Issues>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const form: FormBinding = {
    draft,
    issues,
    onChange: (path, value) => {
      setDraft((current) => write(current, path, value));
      setIssues(({ [path]: _cleared, ...rest }) => rest);
    },
  };

  const stored = read(draft, 'documents');
  const documents: DraftValue[] = Array.isArray(stored) ? stored : [];
  const employment = String(read(draft, 'employment.status') ?? 'employed');

  function showIssues(found: Issues) {
    setIssues(found);
    const count = Object.keys(found).length;
    setError(
      `${count === 1 ? 'One detail needs' : `${count} details need`} correcting before the case can be created.`,
    );
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error();
      // Missing sections fall back to empty ones, so the form can show what is wrong.
      const next = { ...emptyDraft(), ...(parsed as Draft) };
      setDraft(next);
      setIssues({});
      setError(null);
      const result = validate(next);
      if (!result.ok) showIssues(result.issues);
    } catch {
      setError(`${file.name} is not a JSON case file. Try data/upload-example/ONB-2001.json.`);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const result = validate(draft);
    if (!result.ok) {
      showIssues(result.issues);
      return;
    }
    setBusy(true);
    setError(null);
    api
      .createCase(result.payload)
      .then((created) => {
        reloadCases();
        void navigate(`/cases/${created.id}`);
      })
      .catch((e: unknown) => {
        if (e instanceof RequestError && e.issues.length > 0) {
          showIssues(Object.fromEntries(e.issues.map((i) => [i.path, i.message])));
        } else setError(errorMessage(e));
      })
      .finally(() => setBusy(false));
  }

  return (
    <form className="case-form" onSubmit={submit} noValidate>
      <header className="case-header">
        <div>
          <h1>New case</h1>
          <p>Use made-up details only. Fill in the form, or load a JSON file and check it here.</p>
        </div>
        <label className="button button-quiet file-button">
          Load JSON file
          <input type="file" accept="application/json,.json" onChange={(e) => void upload(e)} />
        </label>
      </header>

      <fieldset className="panel">
        <legend>Case</legend>
        <div className="grid">
          <FormField form={form} path="reference" label="Reference" />
          <FormField form={form} path="submittedOn" label="Submitted on" type="date" />
        </div>
      </fieldset>

      <fieldset className="panel">
        <legend>Customer</legend>
        <div className="grid">
          <FormField form={form} path="customer.fullName" label="Full name" />
          <FormField form={form} path="customer.dateOfBirth" label="Date of birth" type="date" />
          <FormField form={form} path="customer.email" label="Email" type="email" />
          <FormField form={form} path="customer.nationality" label="Nationality (code)" />
          <FormField form={form} path="customer.countryOfResidence" label="Lives in (code)" />
        </div>
      </fieldset>

      <fieldset className="panel">
        <legend>Identity document</legend>
        <div className="grid">
          <FormField
            form={form}
            path="identity.documentType"
            label="Type"
            options={['passport', 'driving_licence', 'national_id']}
          />
          <FormField form={form} path="identity.documentNumber" label="Number" />
          <FormField form={form} path="identity.nameOnDocument" label="Name shown" />
          <FormField
            form={form}
            path="identity.dateOfBirth"
            label="Date of birth shown"
            type="date"
          />
          <FormField form={form} path="identity.issuingCountry" label="Issued by (code)" />
          <FormField form={form} path="identity.expiresOn" label="Expires on" type="date" />
        </div>
      </fieldset>

      <fieldset className="panel">
        <legend>Address</legend>
        <div className="grid">
          <FormField form={form} path="address.line1" label="Street" />
          <FormField form={form} path="address.city" label="City" />
          <FormField form={form} path="address.postcode" label="Postcode" />
          <FormField form={form} path="address.country" label="Country (code)" />
        </div>
      </fieldset>

      <fieldset className="panel">
        <legend>Employment</legend>
        <div className="grid">
          <FormField
            form={{
              ...form,
              onChange: (_path, status) =>
                form.onChange('employment', {
                  status,
                  annualIncome: read(draft, 'employment.annualIncome'),
                  ...employmentFields[String(status)],
                }),
            }}
            path="employment.status"
            label="Status"
            options={Object.keys(employmentFields)}
          />
          {employment === 'employed' && (
            <>
              <FormField form={form} path="employment.employerName" label="Employer" />
              <FormField form={form} path="employment.jobTitle" label="Job title" />
            </>
          )}
          {employment === 'self_employed' && (
            <>
              <FormField form={form} path="employment.companyName" label="Company" />
              <FormField
                form={form}
                path="employment.registrationNumber"
                label="Registration number"
              />
            </>
          )}
          <FormField
            form={form}
            path="employment.annualIncome"
            label="Annual income (£)"
            type="number"
          />
        </div>
      </fieldset>

      <fieldset className="panel">
        <legend>Supporting documents</legend>
        {issues.documents && <p className="field-issue">{issues.documents}</p>}
        {documents.map((doc, index) => {
          const base = `documents.${index}`;
          const type = read(doc, 'type');
          return (
            <div key={String(read(doc, 'id'))} className="document-row">
              <div className="grid">
                <FormField
                  form={form}
                  path={`${base}.type`}
                  label="Type"
                  options={DocumentType.options}
                />
                <FormField form={form} path={`${base}.fileName`} label="File name" />
                <FormField form={form} path={`${base}.issuedOn`} label="Issued on" type="date" />
                <FormField form={form} path={`${base}.nameOnDocument`} label="Name shown" />
                {type === 'proof_of_address' && (
                  <FormField
                    form={form}
                    path={`${base}.postcodeOnDocument`}
                    label="Postcode shown"
                  />
                )}
                {type === 'name_change_certificate' && (
                  <FormField form={form} path={`${base}.previousName`} label="Previous name" />
                )}
                <FormField form={form} path={`${base}.legible`} label="Legible" />
              </div>
              <button
                type="button"
                className="button button-quiet"
                onClick={() =>
                  form.onChange(
                    'documents',
                    documents.filter((_, i) => i !== index),
                  )
                }
              >
                Remove
              </button>
            </div>
          );
        })}
        <button
          type="button"
          className="button button-quiet"
          onClick={() => form.onChange('documents', [...documents, newDocument(documents)])}
        >
          Add document
        </button>
      </fieldset>

      <fieldset className="panel">
        <legend>Risk indicators</legend>
        <div className="grid">
          <FormField
            form={form}
            path="riskIndicators.sanctionsScreening"
            label="Sanctions screening"
            options={['clear', 'possible_match', 'confirmed_match']}
          />
          <FormField
            form={form}
            path="riskIndicators.sourceOfFunds"
            label="Source of funds"
            options={['salary', 'business_income', 'savings', 'gift', 'unexplained']}
          />
          <FormField
            form={form}
            path="riskIndicators.expectedMonthlyTurnover"
            label="Expected monthly turnover (£)"
            type="number"
          />
          <FormField
            form={form}
            path="riskIndicators.politicallyExposed"
            label="Politically exposed person"
          />
          <FormField form={form} path="riskIndicators.adverseMedia" label="Adverse media found" />
          <FormField
            form={form}
            path="riskIndicators.highRiskJurisdiction"
            label="High-risk jurisdiction"
          />
        </div>
      </fieldset>

      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      <button className="button" disabled={busy}>
        Create case
      </button>
    </form>
  );
}
