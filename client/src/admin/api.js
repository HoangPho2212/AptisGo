import { apiClient } from '../auth/apiClient.js';

/**
 * @param {{ skill: string, part: number, questionType: string, cefr: string, topic: string, count: number }} body
 * @returns {Promise<{ questions: Array<object>, dropped: number }>}
 */
export async function generateQuestions(body) {
  const { data } = await apiClient.post('/api/ai/questions', body);

  return data;
}

/**
 * @param {object} body
 * @returns {Promise<object>}
 */
export async function createDraftTest(body) {
  const { data } = await apiClient.post('/api/tests', body);

  return data;
}
