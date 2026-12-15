import { apiClient } from '../auth/apiClient.js';

/**
 * @returns {Promise<{ submissions: Array<object>, count: number }>}
 */
export async function fetchPendingQueue() {
  const { data } = await apiClient.get('/api/submissions/lecturer/pending');

  return data;
}

/**
 * @param {string} submissionId
 * @param {Array<{ questionId: string, lecturerScore: number, lecturerFeedback: string | null }>} grades
 * @returns {Promise<object>}
 */
export async function gradeSubmission(submissionId, grades) {
  const { data } = await apiClient.patch(
    `/api/submissions/${encodeURIComponent(submissionId)}/grade`,
    { grades }
  );

  return data;
}
