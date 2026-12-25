import { apiClient } from '../auth/apiClient.js';

/**
 * @param {string} questionId
 * @param {Array<{ role: 'user' | 'assistant', content: string }>} messages
 * @returns {Promise<{ reply: string, source: 'ai' | 'fallback', blocked: boolean }>}
 */
export async function askTutor(questionId, messages) {
  const { data } = await apiClient.post('/api/ai/tutor/chat', {
    questionId,
    messages,
  });

  return data;
}
