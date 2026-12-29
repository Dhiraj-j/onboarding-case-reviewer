import { OnboardingCase } from '@ocr/shared';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { paths } from '../src/config';

/** Loads a sample by the descriptive part of its file name, for example `clean-salaried`. */
export function sample(name: string): OnboardingCase {
  const file = readdirSync(paths.samples).find((f) => f.endsWith(`-${name}.json`));
  if (!file) throw new Error(`No sample called ${name}`);
  return OnboardingCase.parse(JSON.parse(readFileSync(join(paths.samples, file), 'utf8')));
}
