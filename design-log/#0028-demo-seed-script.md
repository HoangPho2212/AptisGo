# #0028 — Reproducible demo accounts and question bank (AG-401)

- Ticket: `AG-401 [Setup]: Seed script for demo accounts + question bank`
- Branch: `feature/AG-401`
- Date: 2026-12-09

## 1. Background

Every demo this project has shown so far depended on documents that were created by hand in a
single `aptis-go-demo` database: three demo accounts, one `Placement Diagnostic (demo)` test, one
goal, and a generated study plan. None of that exists in source control, so:

- a fresh Atlas database (or a teammate's laptop) has no accounts and no tests;
- the exact demo password and question text live only in one person's memory;
- every QA run has to rebuild fixtures by hand;
- the screens that render `sentence_order`, `short_fields`, `dropdown_match`, or multiple dropdown
  sets have never had a seeded paper that exercises them end to end.

The QA integration suites already seed their own fixtures, but those documents are deleted
afterwards and are not usable by a person clicking through the demo.

## 2. Problem

1. **Zero reproducibility.** `git clone` + `npm install` produces a working API with an empty
   database. Nothing in the repository explains how to get a demo-ready one.
2. **Password drift.** If a demo password is changed or mistyped, the lecturer demo fails on
   Screen 1. There is no single source of truth to reset it from.
3. **Incomplete question coverage.** The one hand-made diagnostic contains two MCQs, one
   single-gap cloze, one listening MCQ, one essay, and one speaking task. `sentence_order`,
   `short_fields`, `dropdown_match`, and multi-gap cloze exist in code but not in the demo data.
4. **Non-idempotent hand edits.** Re-running a manual setup duplicates tests and question ids,
   which breaks saved attempts and makes "which diagnostic is live?" ambiguous.
5. **No deep links.** `/tests/:id` needs a Test id. The id currently has to be copied out of the
   database by hand before Screen 4 can be opened.

## 3. Questions and Answers

**Q1. A seed script or a `mongodump` archive?**

A: A script. A dump is opaque, platform-specific, and cannot be reviewed in a pull request. A
script states the accounts, tests, answers, and media paths as code, and the same values can be
asserted in tests.

**Q2. What makes the seed idempotent?**

A: Two natural keys that already exist in the schema:

| Entity | Upsert key | Why |
| --- | --- | --- |
| Account | `email` (unique index) | Already unique; case-normalised by the schema |
| Test | `{ title, type }` | Stable constants; no schema change is needed |

Upserting the placement test by its **existing** title (`Placement Diagnostic (demo)`) updates the
document the demo already uses instead of creating a second diagnostic, so
`GET /api/tests/placement` (which sorts by `createdAt`) keeps returning one paper.

The seed also assigns **deterministic question `_id`s** derived from a SHA-1 of
`aptis-go-demo:<test>:question:<n>` (and `:set:<n>`, `:sentence:<n>`, `:field:<n>`). A second run
therefore rewrites the same question ids, so an in-progress attempt in `sessionStorage` still
resolves to the same items instead of silently losing answers.

**Q3. Does the seed delete anything?**

A: No. It only upserts the three demo accounts and three seeded tests. It never deletes tests,
submissions, goals, or study plans, and it never touches non-demo users. If more than one
document matches a seeded `{ title, type }` (possible only after a manual duplicate), the script
reports the duplication as a warning instead of guessing which attempt history to destroy.

**Q4. What happens to the demo password?**

A:

- The default is `Placement2026!`, the password every existing demo note uses.
- `DEMO_SEED_PASSWORD` overrides it without putting a weaker secret in the source.
- The script re-hashes and re-sets the password on **every** run, with one bcrypt hash per account.
  That is deliberate: a demo account whose password was changed by hand is repaired by re-seeding.
- The plaintext is never stored in MongoDB and never logged when supplied through the environment.
- The password is validated before any write: string, at least 8 characters, at most 72 bytes
  (bcrypt's effective input limit).

**Q5. Which accounts are seeded?**

A: One per role, so the three guarded workspaces can be demonstrated:

| Email | Role | Name | Student id |
| --- | --- | --- | --- |
| `student@aptisgo.demo` | `student` | Amina Yusuf | `STU-2026-001` |
| `lecturer@aptisgo.demo` | `lecturer` | Dr. Hana Saleh | `null` |
| `admin@aptisgo.demo` | `admin` | Omar Idris | `null` |

`currentLevel` is set to `UNTESTED` only when the account is created; re-seeding does not reset a
level earned by taking the placement, so demo progress survives.

**Q6. What makes up the “question bank”?**

A: Three published papers that together exercise all seven question renderers:

| Key | Title | Type | Target | Minutes | Items |
| --- | --- | --- | --- | --- | --- |
| `placement` | `Placement Diagnostic (demo)` | `diagnostic` | B2 | 25 | 6 |
| `mock-b2` | `Mock Exam B2 (demo)` | `mock` | B2 | 40 | 8 |
| `practice-b1` | `Practice Booster B1 (demo)` | `practice` | B1 | 20 | 4 |

Type coverage:

| Question type | Placement | Mock B2 | Practice B1 |
| --- | --- | --- | --- |
| `mcq_single` | ✅ 2 core, 1 listening | ✅ 1 core, 1 listening | ✅ 2 core, 1 listening |
| `dropdown_cloze` | ✅ 1 (1 gap) | ✅ 1 (2 gaps) | ✅ 1 (2 gaps) |
| `dropdown_match` | — | ✅ 1 (2 sets) | — |
| `sentence_order` | — | ✅ 1 (4 sentences, first fixed) | — |
| `short_fields` | — | ✅ 1 (2 fields) | — |
| `essay_text` | ✅ 1 | ✅ 1 | — |
| `audio_record` | ✅ 1 | ✅ 1 | — |

The placement paper keeps the **exact questions already in the demo database** so the screen the
user has reviewed does not change. The mock paper carries every renderer; the practice paper is
entirely auto-marked so submitting it reaches `completed` instead of `pending_review`.

**Q7. Where does the listening audio come from?**

A: The existing local asset `client/public/audio/demo-listening.wav`, served by Vite at
`/audio/demo-listening.wav`. Every listening question in the seed points at it, so the player has
a real source and the two-play limit can be demonstrated without a network dependency.

**Q8. What stops the script from hitting production?**

A: A host allowlist. The script refuses any URI whose host is not `localhost`, `127.0.0.1`, or
`::1` unless `--allow-remote` is passed explicitly. That makes `npm run seed:demo` with
`server/.env` pointing at a shared Atlas cluster a deliberate act rather than an accident.

**Q9. What is intentionally not seeded?**

A: Goals, study plans, submissions, and reviewer queues. They are user-generated state, they are
already generated by the product flows, and seeding them would fabricate history (and, for
submissions, answer details that only auto-marking should write). The seeded accounts therefore
start with an empty dashboard, which is the honest first-run state.

**Q10. How is the data tested?**

A:

1. **Pure data tests** (no database): validate every account, every question shape, the type
   coverage matrix, deterministic ids, argument parsing, and the remote-host guard.
2. **Integration tests** (opt-in through `MONGODB_TEST_URI`): run the seed twice into the test
   database, assert counts, roles, bcrypt-verifiable passwords, published tests, unchanged ids,
   and that re-running reports updates rather than inserts. `--dry-run` is asserted to write
   nothing. Everything the test created is removed afterwards.

**Q11. Does this change the API or the schema?**

A: No. `Test`, `User`, `Submission`, controllers, routes, and serializers are untouched. The only
non-test changes are two npm scripts and documentation. No new schema field is introduced, which
also means existing documents and indexes stay valid.

## 4. Design

### 4.1 Files

| Path | Change |
| --- | --- |
| `server/src/seeds/demoData.js` | pure account + question-bank definitions, semantic validation, deterministic ids |
| `server/src/seeds/seedDemo.js` | CLI: argument parsing, host guard, upserts, summary, `--dry-run` |
| `tests/seed-demo-data.test.js` | data, validation, id determinism, CLI parsing and host guard |
| `tests/seed-demo.integration.test.js` | opt-in double-run against MongoDB, cleanup |
| `server/package.json` | `seed:demo` script |
| `package.json` | root `seed:demo` passthrough |
| `README.md` | seed instructions, seeded inventory, layout, testing table, roadmap |
| `design-log/#0028-demo-seed-script.md` | this document |

### 4.2 Modules and signatures

```js
// server/src/seeds/demoData.js
const DEMO_PASSWORD = 'Placement2026!';
const DEMO_USERS = Object.freeze([{ name, email, role, studentId, currentLevel }, ...]);
const DEMO_TESTS = Object.freeze([{ key, title, description, type, targetCefr,
                                   skillModules, durationMinutes, isPublished, questions }, ...]);

function resolveDemoPassword(env = process.env): string
// env.DEMO_SEED_PASSWORD when non-empty, else DEMO_PASSWORD

function assertDemoPassword(password: unknown): string
// throws TypeError unless a string of 8..72 bytes

function stableObjectId(seed: string): string
// SHA-1 hex of `seed`, first 24 characters (a valid ObjectId string)

function buildDemoTestDocuments(): Array<object>
// deep clone of DEMO_TESTS, with deterministic `_id`s for questions,
// dropdown sets, sentences, and form fields

function validateDemoData({ users, tests } = {}): void
// throws SeedValidationError with every violated rule listed

class SeedValidationError extends Error
```

```js
// server/src/seeds/seedDemo.js
function parseSeedArgs(argv: string[]): { dryRun: boolean, allowRemote: boolean, help: boolean }
// throws SeedArgumentError on an unknown flag or a positional argument

function mongoHostIsLocal(uri: unknown): boolean

function describeMongoTarget(uri: unknown): string
// `host/database` with credentials removed; never echoes a password

async function seedDemo({
  uri = process.env.MONGODB_URI,
  password = resolveDemoPassword(),
  dryRun = false,
  allowRemote = false,
  log = null,
} = {}): Promise<{
  dryRun: boolean,
  target: string,
  usesDefaultPassword: boolean,
  users: { created: string[], updated: string[] },
  tests: { created: string[], updated: string[] },
  duplicates: Array<{ title: string, count: number }>,
}>
```

### 4.3 Data rules (enforced by `validateDemoData`)

| Rule | Failure |
| --- | --- |
| Emails are unique, lowercase, `name@host.tld`, roles are `student`/`lecturer`/`admin` | `SeedValidationError` |
| The student account has a `studentId` matching `/^[A-Za-z0-9-]{4,20}$/`; staff accounts use `null` | `SeedValidationError` |
| Test titles are unique, `type` ∈ `diagnostic|mock|practice`, `targetCefr` ∈ `B1|B2|C1`, `durationMinutes > 0`, `isPublished === true` | `SeedValidationError` |
| `mcq_single`: ≥ 2 options and `correctAnswer` is one of them | `SeedValidationError` |
| `dropdown_*`: ≥ 1 set, each with ≥ 2 options and a `correctAnswer` inside its options | `SeedValidationError` |
| `sentence_order`: ≥ 3 sentences, unique `order` values `1..n`, first sentence `isFixed` | `SeedValidationError` |
| `short_fields`: ≥ 1 field, unique `fieldId`, `minWords ≤ maxWords` | `SeedValidationError` |
| `essay_text`: `minWords < maxWords` | `SeedValidationError` |
| `audio_record`: `recordTimeSeconds` between 10 and 120 | `SeedValidationError` |
| Every listening question has `mediaUrl` starting with `/audio/` | `SeedValidationError` |
| Manual types (`essay_text`, `audio_record`, `short_fields`) do not define `correctAnswer` | `SeedValidationError` |
| The bank covers all seven question types | `SeedValidationError` |

Validation runs **before** the database connection is opened, so a typo cannot leave a half-seeded
database.

### 4.4 Seed flow

```mermaid
flowchart TD
    A[main: load .env, parse argv] --> B{--help?}
    B -- yes --> Z[print usage, exit 0]
    B -- no --> C[resolve password, validate demo data]
    C --> D{URI host local or --allow-remote?}
    D -- no --> E[refuse with exit code 1]
    D -- yes --> F[connect to MongoDB]
    F --> G[dry-run?]
    G -- yes --> H[report created/updated, write nothing]
    G -- no --> I[upsert 3 accounts, re-hash password]
    I --> J[upsert 3 tests with deterministic question ids]
    J --> K[count duplicates per title]
    H --> L[print summary + credentials + deep links]
    K --> L
    L --> M[disconnect, exit 0]
```

### 4.5 CLI contract

```bash
# local demo database (the normal case)
$env:MONGODB_URI="mongodb://127.0.0.1:27017/aptis-go-demo"
npm run seed:demo

# show what would change, without writing
npm run seed:demo -- --dry-run

# a non-local host is refused unless this is explicit
npm run seed:demo -- --allow-remote
```

`npm run seed:demo -- --dry-run` is required from the repository root because npm consumes the
first `--`. The server script also accepts the same flags when run directly.

### 4.6 Output

The summary prints the target host/database, whether anything was created or updated, the demo
accounts, the test titles with their deep links, and the duplicate warnings. It prints the default
demo password only when the default is in use; an environment override is reported as
`password: set via DEMO_SEED_PASSWORD`.

## 5. Implementation Plan

1. Branch `feature/AG-401` from `develop`.
2. Write `tests/seed-demo-data.test.js` first; run it and confirm it fails because
   `server/src/seeds/demoData.js` does not exist.
3. Implement `server/src/seeds/demoData.js`; re-run until the unit suite is green.
4. Write `tests/seed-demo.integration.test.js`; run it with `MONGODB_TEST_URI` and confirm it
   fails before `seedDemo` exists.
5. Implement `server/src/seeds/seedDemo.js` and the two npm scripts; re-run unit and integration
   tests until green.
6. Run every gate: `npm test` with and without `MONGODB_TEST_URI`, `npm run test:ui`,
   `npm run test:jest`, `npm run lint`, `npm run format` then `format:check`,
   `npm --prefix client run build`.
7. Run the seed against `aptis-go-demo` and verify the three accounts, three papers, and the
   printed deep links; confirm a second run updates instead of duplicating.
8. Update `README.md`, append `## 8. Implementation Results`, commit, merge into `develop`, push.

## 6. Examples

**Idempotent placement test**

✅ Run the seed twice; the test keeps the id the demo bookmarked, and question ids are identical,
so `sessionStorage` attempts still resolve.

❌ `Test.create(...)` on every run, producing two diagnostics and a placement endpoint that may
return the wrong one.

**Deterministic ids**

✅ `stableObjectId('aptis-go-demo:mock-b2:question:3')` →
`0b…` (same value on every machine and every run).

❌ `new mongoose.Types.ObjectId()` inside the seed, new ids on every run, saved answers orphaned.

**Password handling**

✅ Hash the demo password with bcrypt per account and re-set it on each run; print the value only
when the documented demo default is in use.

❌ Storing `Placement2026!` as the `password` field, or logging a `DEMO_SEED_PASSWORD` value.

**Remote safety**

✅ `mongodb://127.0.0.1:27017/aptis-go-demo` runs; `mongodb+srv://…@cluster.mongodb.net/…` is
refused until `--allow-remote` is present.

❌ A copied command silently resetting the passwords of three accounts on a shared cluster.

**Destructive cleanup**

✅ Upsert only, and warn when a duplicate `{ title, type }` exists.

❌ `deleteMany({ type: 'mock' })` to "start clean", erasing attempts the reviewer is about to
inspect.

**Manual question types**

✅ An `essay_text` item carries `minWords: 80, maxWords: 120` and no `correctAnswer`.

❌ A `short_fields` item with a `correctAnswer`, which the schema would accept but auto-marking
treats as lecturer-graded.

## 7. Trade-offs

- **Natural keys instead of a schema `slug`.** No model change and no index migration, but renaming
  a seeded test makes the next run create a new document. Titles are constants in this script, so
  the risk is confined to hand edits.
- **Passwords are reset on every run.** That is right for a demo and wrong for real accounts. The
  script only touches the three `@aptisgo.demo` addresses and refuses non-local hosts by default.
- **Deterministic question ids are synthetic.** They do not encode a creation timestamp, so the
  ids look older than they are. Nothing in the product reads timestamps from question ids.
- **No goals, plans, or submissions.** A freshly seeded account lands on an empty dashboard rather
  than a populated one. That is honest and keeps auto-marking as the only writer of submission
  details, but a full demo still needs the student to click through a flow.
- **No test-list endpoint yet.** The script prints direct `/tests/:id` links because the product
  cannot list papers; the roadmap ticket for a test list remains open.
- **The demo listening asset is synthetic.** `demo-listening.wav` is a generated tone, not speech,
  so the listening questions demonstrate the player and play-limit rather than comprehension.
- **No Postman coverage.** Seeding is a setup concern, not an API contract; the Postman collection
  continues to cover auth only.

## 8. Implementation Results

Implemented on `feature/AG-401` from `develop` (`8a3a23c`). No model, controller, route, validator,
or client change was needed.

### Files delivered

| Path | Result |
| --- | --- |
| `server/src/seeds/demoData.js` | three accounts, three papers, deterministic ids, semantic validation |
| `server/src/seeds/seedDemo.js` | CLI, host guard, upserts, dry-run, summary, deep links |
| `tests/seed-demo-data.test.js` | 17 unit tests (red first: module missing) |
| `tests/seed-demo.integration.test.js` | 2 opt-in tests (red first: `seedDemo` not exported) |
| `package.json` / `server/package.json` | `seed:demo` scripts |
| `README.md` | seed section, account/paper tables, layout, testing table, refreshed counts, roadmap |

### Seeded inventory

| Paper | Type | Target | Minutes | Items | Id in the local demo database |
| --- | --- | --- | --- | --- | --- |
| `Placement Diagnostic (demo)` | `diagnostic` | B2 | 25 | 6 | `6af2ba7e4d51845a81047e51` (preserved) |
| `Mock Exam B2 (demo)` | `mock` | B2 | 40 | 8 | `6b18c0034ec3d013d176d5dc` |
| `Practice Booster B1 (demo)` | `practice` | B1 | 20 | 4 | `6b18c0034ec3d013d176d5dd` |

- The mock paper covers all seven question types; the placement paper keeps its previous six
  questions so the screen already reviewed does not change; the practice paper is entirely
  auto-marked and reaches `completed`.
- Listening items use `client/public/audio/demo-listening.wav`.
- Accounts: `student@aptisgo.demo`, `lecturer@aptisgo.demo`, `admin@aptisgo.demo`; the default
  password `Placement2026!` verifies against all three stored bcrypt hashes.
- The placement document kept its original `_id`, so existing bookmarked `/tests/:id` links still
  resolve.

### Evidence from the real demo database

```text
$env:MONGODB_URI="mongodb://127.0.0.1:27017/aptis-go-demo"
npm run seed:demo -- --dry-run
  ~ Placement Diagnostic (demo) -> .../tests/6af2ba7e4d51845a81047e51
  + Mock Exam B2 (demo)
  + Practice Booster B1 (demo)
  No writes were made.

npm run seed:demo        # first write
npm run seed:demo        # second write
  ~ Placement Diagnostic (demo)
  ~ Mock Exam B2 (demo)
  ~ Practice Booster B1 (demo)
```

After both runs: 3 seeded users, 3 seeded tests, no duplicate papers, identical question ids and
test ids, and all three passwords still verify. The first run created the mock/practice papers;
every later run updates in place.

### Test evidence

| Gate | Command | Result |
| --- | --- | --- |
| Red step (data) | `node --test tests/seed-demo-data.test.js` | Failed: `server/src/seeds/demoData` missing |
| Red step (round-trip) | `MONGODB_TEST_URI=... node --test tests/seed-demo.integration.test.js` | Failed: `seedDemo is not a function` |
| Seed unit suite | `node --test tests/seed-demo-data.test.js` | 17/17 passed |
| Seed round-trip | `MONGODB_TEST_URI=... node --test tests/seed-demo.integration.test.js` | 2/2 passed |
| Node suite (no DB) | `npm test` | 279 tests, 264 pass, 15 skipped |
| Node suite (local DB) | `$env:MONGODB_TEST_URI=...; npm test` | 279/279 passed |
| UI suite | `npm run test:ui` | 16 files, 197/197 passed |
| Jest | `npm run test:jest` | 7/7 passed |
| Lint / Format | `npm run lint`, `npm run format:check` | Clean |
| Build | `npm --prefix client run build` | Unchanged: JS 419.90 kB (127.76 kB gzip), CSS 40.09 kB |

One UI run executed concurrently with the Node/DB suites failed 15 workers with environment errors
and reported only one file; re-running `npm run test:ui` alone on an idle machine passed 197/197.
That is a machine-resource limit (7 GB RAM, generator + API + Mongo sharing the laptop), not a test
regression.

### Deviations from the plan

1. **`seedDemo` does not print by default.** Its `log` parameter defaults to `null`; the CLI
   `printSummary` owns console output. The design snippet was corrected to match. This keeps the
   integration test output quiet.
2. **The summary also returns `tests.ids`.** The extra map lets the CLI print `/tests/:id` deep
   links, which the original summary shape did not carry.
3. **Tests are pre-validated with `new Test(...).validate()` before connecting.** `validateDemoData`
   already covers semantics; the schema validation adds a second guard so a schema-level mistake
   cannot leave the three accounts written but a paper missing.
4. **`returnDocument: 'after'` instead of `new: true`.** Mongoose 9 deprecates `new` and printed a
   warning during the first green run.
5. **A scheme check runs before the host check**, so `postgres://…` reports "must start with
   mongodb" instead of a misleading loopback refusal. Covered by the round-trip test.
6. **The root script ends with `--`.** Without it, `npm run seed:demo -- --dry-run` lets the inner
   npm consume `--dry-run` as its own flag instead of forwarding it to the seed.
7. **The default password is trimmed only when it comes from `DEMO_SEED_PASSWORD`.** Leading and
   trailing whitespace in an environment override is treated as accidental.
8. **README gate counts refreshed** from `260/247/13` to `279/264/15`; UI counts were already
   correct.

### Known gaps (unchanged by this ticket)

- No test-list endpoint exists, so the mock and practice papers are reachable only through the
  printed deep links.
- The listening asset is a generated tone, not speech.
- Goals, study plans, submissions, and lecturer review queues are not seeded; they remain
  product-generated state.
- Atlas remains the default `server/.env` target; the seed refuses it without `--allow-remote`, and
  local MongoDB is still required for an offline demo.
