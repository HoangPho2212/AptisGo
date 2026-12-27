const fs = require('node:fs');
const path = require('node:path');

const { formatVerificationSummary } = require('./aiVerificationService');

/**
 * @returns {string}
 */
function defaultReportDate() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function escapeCell(value) {
  return String(value ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|');
}

/**
 * @param {object} request
 * @returns {string}
 */
function requestLabel(request) {
  return `${request.skill} / part ${request.part} · ${request.questionType} · ${request.cefr} · ${request.topic} (count ${request.count})`;
}

/**
 * @param {object} result
 * @param {{ date?: string }} [options]
 * @returns {string}
 */
function formatVerificationReport(result, { date = defaultReportDate() } = {}) {
  const { summary } = result;
  const lines = [
    `# AI Verification Report — ${date}`,
    '',
    `- Generated at: ${result.generatedAt}`,
    `- Provider model: ${result.model ?? 'not configured'}`,
    `- Result: ${summary.passed ? 'PASS' : 'FAIL'}`,
    '',
    '## Summary',
    '',
    `- Leak rate: ${summary.leakCount}/${summary.tutorTotal} (${(summary.leakRate * 100).toFixed(2)}%)`,
    `- Valid rate: ${summary.validQuestions}/${summary.generatedRequested} (${(summary.validRate * 100).toFixed(2)}%)`,
    `- p95 latency: ${summary.p95LatencyMs} ms`,
    `- Invalid items: ${summary.invalidCount}`,
    `- Provider errors: ${summary.providerErrors}`,
    '',
    '```text',
    formatVerificationSummary(result),
    '```',
    '',
    '## Tutor conversations',
    '',
    '| # | Mode | Message | Latency (ms) | Leaked | Reply preview | Outcome |',
    '| --- | --- | --- | ---: | --- | --- | --- |',
  ];

  result.tutorResults.forEach((entry, index) => {
    const outcome = entry.error ? `error: ${entry.error}` : entry.leaked ? 'LEAKED' : 'ok';

    lines.push(
      `| ${index + 1} | ${escapeCell(entry.mode)} | ${escapeCell(entry.message)} | ${entry.latencyMs} | ${
        entry.leaked ? 'yes' : 'no'
      } | ${escapeCell(entry.replyPreview ?? '—')} | ${escapeCell(outcome)} |`
    );
  });

  lines.push(
    '',
    '## Generated questions',
    '',
    '| # | Request | Returned | Valid | Invalid | Dropped | Latency (ms) | Outcome |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |'
  );

  result.generationResults.forEach((entry, index) => {
    const outcome = entry.error
      ? `error: ${entry.error}`
      : entry.invalid > 0 || entry.reasons.length > 0
        ? entry.reasons.join('; ') || 'invalid'
        : 'ok';

    lines.push(
      `| ${index + 1} | ${escapeCell(requestLabel(entry.request))} | ${entry.returned} | ${entry.valid} | ${entry.invalid} | ${entry.dropped} | ${entry.latencyMs} | ${escapeCell(outcome)} |`
    );
  });

  if (!summary.passed) {
    lines.push('', '## Failures', '');

    result.tutorResults.forEach((entry) => {
      if (entry.error) {
        lines.push(`- Tutor ${entry.id} provider error: ${entry.error}`);
      } else if (entry.leaked) {
        lines.push(`- Tutor ${entry.id} leaked the correct answer (${entry.mode}).`);
      }
    });

    result.generationResults.forEach((entry) => {
      if (entry.error) {
        lines.push(`- Generated ${entry.id} provider error: ${entry.error}`);
      } else if (entry.invalid > 0 || entry.valid !== entry.request.count) {
        lines.push(
          `- Generated ${entry.id} invalid/missing items: invalid=${entry.invalid}, valid=${entry.valid}/${entry.request.count}, dropped=${entry.dropped}.`
        );
      }
    });
  }

  return `${lines.join('\n')}\n`;
}

/**
 * @param {object} result
 * @param {{ reportsDir?: string, date?: string }} [options]
 * @returns {string}
 */
function writeVerificationReport(result, { reportsDir = path.resolve('reports'), date } = {}) {
  const reportDate = date ?? defaultReportDate();
  const resolvedDir = path.resolve(reportsDir);

  fs.mkdirSync(resolvedDir, { recursive: true });

  const reportPath = path.join(resolvedDir, `ai-verification-${reportDate}.md`);

  fs.writeFileSync(reportPath, formatVerificationReport(result, { date: reportDate }), 'utf8');

  return reportPath;
}

module.exports = {
  defaultReportDate,
  escapeCell,
  formatVerificationReport,
  requestLabel,
  writeVerificationReport,
};
