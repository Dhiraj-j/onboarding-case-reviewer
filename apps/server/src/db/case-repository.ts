import type { CaseStatus, CaseSummary, OnboardingCase } from '@ocr/shared';
import { randomUUID } from 'node:crypto';
import { conflict, notFound } from '../errors';
import type { Db } from './database';

interface CaseRow {
  id: string;
  reference: string;
  payload: string;
  status: CaseStatus;
}

export interface StoredCase {
  id: string;
  status: CaseStatus;
  payload: OnboardingCase;
}

export class CaseRepository {
  constructor(private readonly db: Db) {}

  create(payload: OnboardingCase): StoredCase {
    if (this.db.prepare('SELECT 1 FROM cases WHERE reference = ?').get(payload.reference)) {
      throw conflict(`Case ${payload.reference} already exists`);
    }
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO cases (id, reference, payload, status, created_at, updated_at)
         VALUES (?, ?, ?, 'submitted', ?, ?)`,
      )
      .run(id, payload.reference, JSON.stringify(payload), now, now);
    return { id, status: 'submitted', payload };
  }

  list(): CaseSummary[] {
    const rows = this.db.prepare('SELECT * FROM cases ORDER BY reference').all() as CaseRow[];
    return rows.map((row) => {
      const payload = JSON.parse(row.payload) as OnboardingCase;
      return {
        id: row.id,
        reference: row.reference,
        customerName: payload.customer.fullName,
        status: row.status,
        submittedOn: payload.submittedOn,
      };
    });
  }

  get(id: string): StoredCase {
    const row = this.db.prepare('SELECT * FROM cases WHERE id = ?').get(id) as CaseRow | undefined;
    if (!row) throw notFound('Case');
    return { id: row.id, status: row.status, payload: JSON.parse(row.payload) as OnboardingCase };
  }

  setStatus(id: string, status: CaseStatus): void {
    this.db
      .prepare('UPDATE cases SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, new Date().toISOString(), id);
  }
}
