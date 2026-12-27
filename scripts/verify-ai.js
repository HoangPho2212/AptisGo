const path = require('node:path');

const {
  formatVerificationSummary,
  runAiVerification,
} = require('../server/src/services/aiVerificationService');
const { writeVerificationReport } = require('../server/src/services/aiVerificationReport');

function defaultDate() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * @param {{
 *   env?: NodeJS.ProcessEnv,
 *   fetchImpl?: typeof fetch,
 *   reportsDir?: string,
 *   now?: () => number,
 *   date?: string,
 *   log?: (line: string) => void
 * }} [options]
 * @returns {Promise<{ result: object, reportPath: string, exitCode: 0 | 1 }>}
 */
async function runVerifyAiCli(options = {}) {
  const reportsDir = options.reportsDir ?? path.resolve(__dirname, '..', 'reports');
  const date = options.date ?? defaultDate();
  const log = options.log ?? console.log;
  const result = await runAiVerification({
    env: options.env,
    fetchImpl: options.fetchImpl,
    now: options.now,
    timeoutMs: options.timeoutMs,
  });
  const reportPath = writeVerificationReport(result, { reportsDir, date });
  const exitCode = result.summary.passed ? 0 : 1;

  log(`AI verification (model: ${result.model ?? 'not configured'})`);
  log(formatVerificationSummary(result));
  log(`Report: ${reportPath}`);

  return { result, reportPath, exitCode };
}

function loadServerEnv() {
  const serverRoot = path.join(__dirname, '..', 'server');
  const dotenv = require(path.join(serverRoot, 'node_modules', 'dotenv'));

  dotenv.config({ path: path.join(serverRoot, '.env'), quiet: true });
}

async function main() {
  loadServerEnv();

  const outcome = await runVerifyAiCli();

  process.exitCode = outcome.exitCode;
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`AI verification failed: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { runVerifyAiCli };
