import { describe, expect, it } from 'vitest';
import { documentProblem, namesMatch } from '../src/agents/checks';
import { sample } from './fixtures';

describe('namesMatch', () => {
  it.each([
    ['Hannah Whitlock', 'WHITLOCK, Hannah'],
    ['Zoë Brontë', 'Zoe Bronte'],
    ['Jonathan Smith', 'Jonathon Smith'],
  ])('treats %s and %s as the same name', (a, b) => {
    expect(namesMatch(a, b)).toBe(true);
  });

  it.each([
    ['Priya Menon', 'Priya Nair'],
    ['Callum Reid', 'Owen Hartley'],
    ['Callum Reid', ''],
  ])('treats %s and "%s" as different names', (a, b) => {
    expect(namesMatch(a, b)).toBe(false);
  });
});

describe('documentProblem', () => {
  const bill = sample('clean-salaried').documents[1];
  if (!bill) throw new Error('fixture changed');

  it('accepts proof of address up to 90 days old and refuses it after that', () => {
    expect(documentProblem({ ...bill, issuedOn: '2026-01-01' }, '2026-04-01')).toBeNull();
    expect(documentProblem({ ...bill, issuedOn: '2026-01-01' }, '2026-04-02')).toMatch(/91 days/);
  });

  it('refuses illegible and post-dated documents', () => {
    expect(documentProblem({ ...bill, legible: false }, '2026-12-07')).toBe('not legible');
    expect(documentProblem({ ...bill, issuedOn: '2027-01-01' }, '2026-12-07')).toMatch(/after/);
  });
});
