import { apiClient } from '../auth/apiClient.js';

/**
 * @returns {Promise<object>} the published placement diagnostic without answers
 */
export async function fetchPlacementTest() {
  const { data } = await apiClient.get('/api/tests/placement');

  return data;
}

/**
 * @param {string} testId
 * @param {Array<{ questionId: string, submittedAnswer: unknown }>} answers
 * @returns {Promise<object>} the marked submission, including `cefr`
 */
export async function submitPlacement(testId, answers) {
  const { data } = await apiClient.post('/api/submissions', { testId, answers });

  return data;
}
