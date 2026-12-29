# Onboarding case reviewer

Four specialised agents review a synthetic banking onboarding case under a supervisor and produce one explained recommendation: approve, reject, or refer for manual review. A person, or a narrow policy, makes the actual decision.

All data in this repository is made up.

## Setup

Needs Node 22.13 or later. No API key is needed; the default model is a repeatable mock.

```bash
cp .env.example .env
npm install
npm run seed      # loads the six cases in data/samples
npm run dev       # UI on http://localhost:5173, API on http://localhost:4000
```

| Command                      | What it does                                             |
| ---------------------------- | -------------------------------------------------------- |
| `npm test`                   | Runs the tests                                           |
| `npm run check`              | Formatting, lint, types and tests, as CI does            |
| `npm run build && npm start` | Builds, then serves the UI and API together on port 4000 |
| `npm run seed -- --reset`    | Deletes the local database and loads the samples again   |

To use a real model, set `LLM_PROVIDER=anthropic`, `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL` in `.env`.

### Sample cases

| Case                       | What it shows                                       | Recommendation | Review on exception   |
| -------------------------- | --------------------------------------------------- | -------------- | --------------------- |
| ONB-1001 Hannah Whitlock   | Clean, salaried                                     | Approve        | Applied automatically |
| ONB-1002 Daniel Okoro-Webb | Proof of address can't be read                      | Refer          | Goes to a person      |
| ONB-1003 Priya Menon       | Passport in a previous name, settled by a follow-up | Approve        | Goes to a person      |
| ONB-1004 Lewis Garrick     | Confirmed sanctions match                           | Reject         | Goes to a person      |
| ONB-1005 Eleanor Voss      | Politically exposed, turnover well above income     | Refer          | Goes to a person      |
| ONB-1006 Callum Reid       | Passport describes someone else                     | Reject         | Goes to a person      |

Start with ONB-1003 to see agents collaborate. To see failure handling, open "Simulate an agent failure" on any unreviewed case. `data/upload-example/ONB-2001.json` is there for trying the upload.

## Architecture

```mermaid
flowchart LR
  UI[React console] -->|HTTP| API[Express API]
  API --> RS[ReviewService]
  RS --> S[Supervisor]
  S --> D[Document completeness]
  S --> I[Identity consistency]
  S --> R[Risk indicators]
  S --> N[Recommendation]
  RS -->|recommendation| P[Autonomy policy]
  P -->|no exceptions| DS[DecisionService]
  P -->|exceptions| H[Reviewer]
  H --> DS
  DS --> DB[(SQLite)]
```

```
packages/shared     Zod schemas and types used by both sides
apps/server
  migrations/       Database schema
  src/agents/       One file per agent: goal, input, output, checks
  src/llm/          Model providers: mock, Anthropic, fault injection
  src/workflow/     Planner, agent runner, supervisor, review service
  src/decisions/    Autonomy policy and the only code that changes a case
  src/db/ src/http/ Repositories and API
apps/web            React console
data/samples        Synthetic cases
```

Orchestration is custom TypeScript. The workflow is a small graph with one loop, and writing it directly keeps the stopping rules easy to read and test.

## Agents

| Agent                 | Goal                                                       | Receives                                                                 | Returns                                        |
| --------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------- |
| Document completeness | Does the case hold every document it needs, usable?        | Employment status and document list                                      | Missing and unusable documents                 |
| Identity consistency  | Do declared details and evidence describe the same person? | Names, dates of birth, postcodes. Name change certificates are held back | Verdict and discrepancies                      |
| Risk indicators       | How high is the financial crime risk, and why?             | Risk indicators, income, and the two verdicts above                      | Level, score and drivers                       |
| Recommendation        | Which outcome do the assessments support?                  | The three assessments only, never the case                               | A recommendation, or a request for a follow-up |

Every agent has a version, a typed input and a Zod output schema. No agent receives the document number or email address.

Each agent also has a `verify` step. Facts such as name similarity, document age and the baseline risk score are computed in code and given to the model. Output that contradicts them is refused, and the reason goes back to the model for another try. A model can't call a sanctions match low risk, or a case complete when a document is missing.

## Workflow

The supervisor asks a pure function, `planNextStep`, what to do next until it returns `finish`.

1. Document and identity agents run in parallel.
2. The risk agent runs once both have settled.
3. The recommendation agent weighs all three.
4. If identity has an open name mismatch and a name change certificate is on file, the recommendation agent asks a follow-up. The supervisor releases that certificate to the identity agent and re-runs whatever depended on the old answer.

Agents never call each other. Every hand-off passes through the supervisor.

**It always stops.** One follow-up, seven agent runs and an overall deadline are the limits. Reaching any of them ends in a referral.

**Failures.** Each attempt has a timeout. Timeouts, provider errors, malformed output and refused output are retried up to three times with increasing delays. Errors that can't succeed, such as a bad API key, are not. If an agent still fails, the next one is told it is `unavailable`, and the case is referred. If the recommendation agent itself fails, the supervisor refers the case.

**State.** A run is `running`, `awaiting_decision`, `completed` or `failed`. A unique index allows one open run per case. Runs cut off by a restart are closed as failed at startup, and no decision is made.

**Audit.** Every attempt is stored with its input, output, agent version and error. Events and decisions are append-only, enforced by database triggers.

## Recommendation and action are separate

Agents produce a recommendation and have no access to anything that changes a case. Only `DecisionService` can do that, and it takes requests from two places:

- **A reviewer.** Going against the recommendation needs a reason.
- **The autonomy policy**, in "review only on exception" mode. It is plain code, and applies an approval only if every agent finished, risk is low, there are no warnings, no follow-up was needed and every confidence score is at least 0.85.

Rejections are never automatic. A confirmed sanctions match can't be approved by anyone. `AUTO_DECISIONS_ENABLED=false` sends everything to a person.

## Assumptions

- Document reading and sanctions screening happen upstream. A case arrives with those results as structured data.
- Dates are checked against the submission date, so an old case gives the same answer when re-run.
- The rules (90 days for proof of address, risk points, 0.9 name similarity) are illustrative and are not any bank's policy.
- Amounts are in pounds.

## What is done

Case creation by form or JSON upload, four agents, supervisor, follow-up loop, both autonomy modes, retries and safe fallbacks, execution trace, audit trail, reviewer decisions, and reviewer agreement figures. Tests cover the workflow, wrong or failing models, stopping rules, autonomy policy, API and audit triggers.

## Known limitations

- There is no sign-in. The reviewer's name is typed, not verified.
- The Anthropic provider is tested against a stubbed API only. It has not been run against the live service, and prompts have not been evaluated on a real model.
- Runs live in the server process. A restart fails them rather than resuming.
- The UI polls for progress.
- The frontend has no automated tests.
- Name matching is edit distance, which is weak for transliterated names and nicknames.

## Security

- Input is validated at the API, bodies are limited to 100 KB, and SQL is parameterised.
- Case text is treated as untrusted in prompts. The real protection against prompt injection is that `verify` and the autonomy policy are code the model can't influence.
- Document numbers are masked in API responses, and agents get only the fields they need. The database is **not** encrypted, and stored agent inputs contain names and dates of birth.
- Keys are read from the environment. The server listens on localhost by default. Fault injection is off unless enabled; `.env.example` enables it for demos.

## Taking it to production

1. Single sign-on, reviewer roles, and a second approver for overrides.
2. PostgreSQL with encryption, retention rules and an audit store the application can't alter.
3. A durable queue or workflow engine so runs survive restarts, with idempotent steps.
4. An approved private model endpoint, pinned model and prompt versions, and an evaluation set that gates changes.
5. Metrics and alerts for failure rate, refused output, latency, cost and override rate.
6. Policy thresholds managed and versioned by risk owners, plus fairness testing across customer groups.

## Increasing autonomy safely

Each stage starts only when evidence from the one before supports it, and can be reversed with the switch.

| Stage         | What happens without a person                                       | Evidence needed to move on                                              |
| ------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| 1. Assist     | Nothing. "Human approval required" mode                             | Reviewers agree with the agents at an agreed rate over enough cases     |
| 2. Shadow     | Nothing. The policy records what it would have done                 | No would-be automatic approval that a reviewer rejected                 |
| 3. Exceptions | Clean, low-risk approvals. "Review only on exception" mode          | Sampled checks of automatic approvals stay within the agreed error rate |
| 4. Wider      | More case types, such as confirmed name changes, one rule at a time | The same evidence for each new type                                     |

Stages 1 and 3 exist today, and `/api/metrics/agreement` records how often reviewers follow the agents. Stage 2 and sampling are not built. Rejections and sanctions matches stay with people at every stage.

## AI tools used

Claude (Anthropic) was used to design and write the code, tests, sample data and this README. Commits it contributed to carry a `Co-Authored-By` line.

### Decisions I made personally

- **When an agent keeps failing, the case goes to a person.** The alternative was to stop the whole review, which is simpler but loses what the other agents found. This is how the code works.
- **I would prefer an orchestration framework, such as LangGraph, to the custom supervisor.** The code does not do this yet: it uses the custom TypeScript supervisor that Claude proposed. Moving to a framework is a next step.

### Decisions proposed by Claude

| Decision                                               | Alternative                           | Why                                                                                 |
| ------------------------------------------------------ | ------------------------------------- | ----------------------------------------------------------------------------------- |
| Custom supervisor with a pure planning function        | A framework such as LangGraph         | The workflow is small, and the stopping rules can be tested without running a model |
| Only clean, low-risk approvals are automatic           | Automatic rejections too              | Declining a customer is an adverse decision, so a person should make it             |
| Agents can only recommend; one service changes a case  | Letting an agent call an action       | A wrong or manipulated model can't approve anyone                                   |
| Model output is checked against facts computed in code | Trusting output that fits the schema  | Output can be well formed and still wrong                                           |
| Each agent sees only the fields it needs               | Passing the whole case to every agent | Less personal data is exposed, and each agent's role stays clear                    |
| SQLite, with PostgreSQL planned for production         | PostgreSQL from the start             | It runs with no setup, and the repositories keep SQL in one place                   |
