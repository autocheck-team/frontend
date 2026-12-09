import type { ApiRequester } from './problems'

export interface SubmissionHint {
  id: string
  text: string
  isFallback: boolean
  createTime?: string
}

export async function listSubmissionHints(api: ApiRequester, submissionId: string) {
  const response = await api.request<{ hints?: SubmissionHint[] }>(
    `/v1/submissions/${encodeURIComponent(submissionId)}/hints`,
  )
  return response.hints ?? []
}

export async function createSubmissionHint(api: ApiRequester, submissionId: string) {
  const response = await api.request<{ hint?: SubmissionHint }>(
    `/v1/submissions/${encodeURIComponent(submissionId)}:hint`,
    { method: 'POST', body: JSON.stringify({}) },
  )
  if (!response.hint?.text) throw new Error('Сервер не вернул текст подсказки.')
  return response.hint
}
