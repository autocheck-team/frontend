import type { ApiRequester } from './problems'

export interface ProblemRecommendation {
  problemId: string
  score: number
}

export interface RecommendationResponse {
  recommendations?: ProblemRecommendation[]
  explanation?: string
  isTextFallback?: boolean
  fallbackMessage?: string
}

export function recommendProblems(api: ApiRequester, request: {
  goal: string
  languageId?: string
  difficulty?: string
  limit: number
}) {
  return api.request<RecommendationResponse>('/v1/problems:recommend', {
    method: 'POST',
    body: JSON.stringify(request),
  })
}
