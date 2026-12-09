const test = require('node:test');
const assert = require('node:assert/strict');

const {
  TEST_LIST_TYPES,
  TEST_TYPE_ALIASES,
  validateTestListQuery,
} = require('../server/src/validators/testListQueryValidator');

const INVALID_TYPE_MESSAGE =
  'type must be one of: diagnostic, mock, practice (placement is an alias for diagnostic)';

test('test list validator: exports the accepted values and the placement alias', () => {
  assert.deepEqual(TEST_LIST_TYPES, ['diagnostic', 'mock', 'practice']);
  assert.deepEqual(TEST_TYPE_ALIASES, { placement: 'diagnostic' });
});

test('test list validator: an absent type means every published test', () => {
  assert.deepEqual(validateTestListQuery({}), { value: { type: null }, errors: [] });
  assert.deepEqual(validateTestListQuery(undefined), { value: { type: null }, errors: [] });
  assert.deepEqual(validateTestListQuery(null), { value: { type: null }, errors: [] });
});

test('test list validator: accepts every canonical type unchanged', () => {
  for (const type of TEST_LIST_TYPES) {
    assert.deepEqual(validateTestListQuery({ type }), { value: { type }, errors: [] });
  }
});

test('test list validator: maps the ADS placement word to diagnostic', () => {
  assert.deepEqual(validateTestListQuery({ type: 'placement' }), {
    value: { type: 'diagnostic' },
    errors: [],
  });
});

test('test list validator: rejects unknown, empty, and casing variants', () => {
  for (const type of ['essay', '', 'Mock', ' mock ', 'DIAGNOSTIC']) {
    assert.deepEqual(validateTestListQuery({ type }), {
      value: { type: null },
      errors: [INVALID_TYPE_MESSAGE],
    });
  }
});

test('test list validator: rejects repeated and non-string query shapes', () => {
  for (const type of [['mock', 'practice'], { mock: 'practice' }, 42, true]) {
    assert.deepEqual(validateTestListQuery({ type }), {
      value: { type: null },
      errors: ['type must be a single value'],
    });
  }
});

test('test list validator: does not mutate the query object', () => {
  const query = { type: 'placement' };

  validateTestListQuery(query);

  assert.deepEqual(query, { type: 'placement' });
});
