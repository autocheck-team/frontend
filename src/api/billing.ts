import type { ApiRequester } from './problems'

export interface Plan {
  code: string
  name: string
  amountKopecks: string
  periodDays: number
  compilationLimit: number
  compilationWindowSeconds: number
  monthlyTestRunLimit: number
  hasMaterialAccess: boolean
  dailyTestGenerationLimit: number
  dailyAiHintLimit: number
}

export interface Subscription {
  plan?: Plan
  status: string
  startTime?: string
  endTime?: string
  testRunsUsed: string
  testRunsRemaining: string
  compilationsRemaining: string
  compilationRetryAfterSeconds: number
  checkoutEnabled: boolean
}

export interface Payment {
  id: string
  planCode: string
  amountKopecks: string
  status: 'pending' | 'succeeded' | 'canceled' | string
  createTime?: string
}

export async function listPlans(api: ApiRequester) {
  const response = await api.request<{ plans?: Plan[] }>('/v1/plans')
  return response.plans ?? []
}

export async function getMySubscription(api: ApiRequester) {
  const response = await api.request<Subscription>('/v1/subscriptions/me')
  if (!response.plan) throw new Error('Сервер не вернул текущий тариф.')
  return response
}

export async function checkoutSubscription(api: ApiRequester, planCode: string, requestId: string, returnUrl: string) {
  return api.request<{ payment?: Payment; confirmationUrl?: string }>('/v1/subscriptions:checkout', {
    method: 'POST',
    body: JSON.stringify({ planCode, requestId, returnUrl }),
  })
}

export async function listMyPayments(api: ApiRequester, pageToken?: string) {
  const query = new URLSearchParams({ pageSize: '100' })
  if (pageToken) query.set('pageToken', pageToken)
  return api.request<{ payments?: Payment[]; nextPageToken?: string }>(`/v1/payments/me?${query}`)
}

export async function listAllMyPayments(api: ApiRequester) {
  const payments: Payment[] = []
  let pageToken: string | undefined
  do {
    const page = await listMyPayments(api, pageToken)
    payments.push(...(page.payments ?? []))
    pageToken = page.nextPageToken || undefined
  } while (pageToken)
  return payments
}

