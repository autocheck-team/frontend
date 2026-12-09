import type { ApiRequester } from './problems'

export type TestGenerationStatus =
  | 'TEST_GENERATION_STATUS_QUEUED'
  | 'TEST_GENERATION_STATUS_RUNNING'
  | 'TEST_GENERATION_STATUS_DONE'
  | 'TEST_GENERATION_STATUS_FAILED'
  | string

export interface GeneratedTest {
  id: string
  input: string
  expected: string
  explanation: string
  rejectionReason: string
  isAccepted: boolean
}

export interface TestGeneration {
  id: string
  problemId: string
  status: TestGenerationStatus
  tests: GeneratedTest[]
  error: string
  createTime?: string
  updateTime?: string
}

export async function createTestGeneration(
  api: ApiRequester,
  problemId: string,
  request: { requestId: string; languageId: string; source: string; testCount: number; wishes: string },
) {
  const response = await api.request<{ generation?: TestGeneration }>(
    `/v1/problems/${encodeURIComponent(problemId)}/test-generations`,
    { method: 'POST', body: JSON.stringify(request) },
  )
  if (!response.generation?.id) throw new Error('Сервер не вернул идентификатор генерации.')
  return response.generation
}

export async function getTestGeneration(api: ApiRequester, problemId: string, generationId: string) {
  const response = await api.request<{ generation?: TestGeneration }>(
    `/v1/problems/${encodeURIComponent(problemId)}/test-generations/${encodeURIComponent(generationId)}`,
  )
  if (!response.generation) throw new Error('Сервер не вернул состояние генерации.')
  return response.generation
}

export async function acceptGeneratedTests(
  api: ApiRequester,
  problemId: string,
  generationId: string,
  testIds: string[],
) {
  const response = await api.request<{ generation?: TestGeneration }>(
    `/v1/problems/${encodeURIComponent(problemId)}/test-generations/${encodeURIComponent(generationId)}:accept`,
    { method: 'POST', body: JSON.stringify({ testIds }) },
  )
  if (!response.generation) throw new Error('Сервер не вернул обновлённую генерацию.')
  return response.generation
}
