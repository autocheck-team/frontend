import type { ApiRequester } from './problems'

export interface UserProfile {
  id: string
  email: string
  displayName: string
  roles: string[]
}

export async function getMyProfile(api: ApiRequester) {
  const response = await api.request<{ user?: UserProfile }>('/v1/me')
  if (!response.user?.id) throw new Error('Сервер не вернул профиль пользователя.')
  return response.user
}
