import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// src/config.ts and the bundled dist/main.js sit at the same depth, so these hold for both.
const fromHere = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export const paths = {
  migrations: fromHere('../migrations'),
  samples: fromHere('../../../data/samples'),
  webDist: fromHere('../../web/dist'),
  root: fromHere('../../../'),
};

const flag = (fallback: 'true' | 'false') =>
  z
    .enum(['true', 'false'])
    .default(fallback)
    .transform((v) => v === 'true');

const Env = z
  .object({
    PORT: z.coerce.number().int().default(4000),
    HOST: z.string().default('127.0.0.1'),
    LOG_LEVEL: z.string().default('info'),
    DATABASE_PATH: z.string().default('./data/reviewer.db'),
    LLM_PROVIDER: z.enum(['mock', 'anthropic']).default('mock'),
    MOCK_LATENCY_MS: z.coerce.number().int().min(0).default(500),
    ANTHROPIC_API_KEY: z.string().optional(),
    ANTHROPIC_MODEL: z.string().optional(),
    AGENT_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
    AGENT_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(3),
    RUN_DEADLINE_MS: z.coerce.number().int().positive().default(180_000),
    AUTO_DECISIONS_ENABLED: flag('true'),
    AUTO_APPROVE_MIN_CONFIDENCE: z.coerce.number().min(0).max(1).default(0.85),
    FAULT_INJECTION_ENABLED: flag('false'),
  })
  .refine((e) => e.LLM_PROVIDER !== 'anthropic' || (e.ANTHROPIC_API_KEY && e.ANTHROPIC_MODEL), {
    message: 'LLM_PROVIDER=anthropic needs ANTHROPIC_API_KEY and ANTHROPIC_MODEL',
  });
export type Config = z.infer<typeof Env>;

export function loadConfig(): Config {
  const envFile = `${paths.root}.env`;
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  // Treat `KEY=` in .env as unset.
  const env = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ''));
  const parsed = Env.safeParse(env);
  if (!parsed.success) throw new Error(`Invalid configuration\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}
