import { apiClient } from '../auth/apiClient.js';

/**
 * @returns {Promise<{ submissions: Array<object>, count: number, currentLevel: string | null }>}
 */
export async function fetchSubmissionHistory() {
  const { data } = await apiClient.get('/api/submissions/student/history');

  return data;
}
