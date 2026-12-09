const TEST_LIST_TYPES = Object.freeze(['diagnostic', 'mock', 'practice']);

/**
 * The ADS calls the first paper "placement"; the schema enum calls it
 * "diagnostic". Map the alias explicitly instead of accepting it downstream.
 */
const TEST_TYPE_ALIASES = Object.freeze({ placement: 'diagnostic' });

const INVALID_TYPE_MESSAGE = `type must be one of: ${TEST_LIST_TYPES.join(', ')} (placement is an alias for diagnostic)`;
const MULTIPLE_TYPE_MESSAGE = 'type must be a single value';

/**
 * Validate the `GET /api/tests` query. Only `type` is supported; anything that
 * is not exactly one lowercase canonical value is rejected before the database.
 *
 * @param {unknown} query
 * @returns {{
 *   value: { type: 'diagnostic' | 'mock' | 'practice' | null },
 *   errors: string[]
 * }}
 */
function validateTestListQuery(query) {
  const source = typeof query === 'object' && query !== null && !Array.isArray(query) ? query : {};
  const raw = source.type;

  if (raw === undefined) {
    return { value: { type: null }, errors: [] };
  }

  if (typeof raw !== 'string') {
    return { value: { type: null }, errors: [MULTIPLE_TYPE_MESSAGE] };
  }

  const canonical = TEST_TYPE_ALIASES[raw] ?? raw;

  if (!TEST_LIST_TYPES.includes(canonical)) {
    return { value: { type: null }, errors: [INVALID_TYPE_MESSAGE] };
  }

  return { value: { type: canonical }, errors: [] };
}

module.exports = {
  TEST_LIST_TYPES,
  TEST_TYPE_ALIASES,
  INVALID_TYPE_MESSAGE,
  MULTIPLE_TYPE_MESSAGE,
  validateTestListQuery,
};
