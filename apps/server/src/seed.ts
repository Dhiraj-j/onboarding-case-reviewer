import { OnboardingCase } from '@ocr/shared';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadConfig, paths } from './config';
import { CaseRepository } from './db/case-repository';
import { openDatabase } from './db/database';

const { DATABASE_PATH } = loadConfig();

if (process.argv.includes('--reset')) {
  const file = resolve(paths.root, DATABASE_PATH);
  for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
}

const db = openDatabase(DATABASE_PATH);
const cases = new CaseRepository(db);
const existing = new Set(cases.list().map((c) => c.reference));

let added = 0;
for (const name of readdirSync(paths.samples).sort()) {
  const payload = OnboardingCase.parse(JSON.parse(readFileSync(join(paths.samples, name), 'utf8')));
  if (existing.has(payload.reference)) continue;
  cases.create(payload);
  added += 1;
}

db.close();
console.log(`Seeded ${added} case(s), ${existing.size} already present`);
