import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { ProblemsPage } from '../../src/pages/ProblemsPage'

vi.mock('../../src/auth/useAuth', () => ({
  useAuth: () => ({ hasRole: () => false }),
}))

it('renders a single personal recommendation form in the catalog', () => {
  const html = renderToStaticMarkup(<ProblemsPage />)
  expect(html.match(/id="recommendation-heading"/g)).toHaveLength(1)
})
