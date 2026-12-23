import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { ApiError } from '../api/client'
import {
  checkoutSubscription,
  getMySubscription,
  listAllMyPayments,
  listPlans,
  type Payment,
  type Plan,
  type Subscription,
} from '../api/billing'
import { useApiClient } from '../api/useApiClient'
import { Button } from '../components/ui/Button'
import { Notice } from '../components/ui/Notice'
import { PageHeading } from '../components/ui/PageHeading'

interface BillingData {
  plans: Plan[]
  subscription: Subscription
  payments: Payment[]
}

function errorText(error: unknown) {
  return error instanceof ApiError || error instanceof Error ? error.message : 'Не удалось выполнить запрос.'
}

function formatPrice(kopecks: number) {
  return new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2 })
    .format(kopecks / 100)
}

function amountValue(value: string) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function formatDate(value?: string) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function dailyAiLimit(value = 0) {
  return value > 0 ? `${value} в день` : 'Недоступно'
}

function planFeatures(plan: Plan) {
  const testRuns = plan.monthlyTestRunLimit === 0 ? 'Без ограничения' : `${plan.monthlyTestRunLimit} в месяц`
  return [
    `Запуски тестов: ${testRuns}`,
    `Генерация тестов: ${dailyAiLimit(plan.dailyTestGenerationLimit)}`,
    `ИИ-подсказки: ${dailyAiLimit(plan.dailyAiHintLimit)}`,
    plan.hasMaterialAccess ? 'Доступ к учебным материалам' : 'Без доступа к учебным материалам',
  ]
}

function paymentStatus(status: string) {
  return ({ pending: 'Ожидает оплаты', succeeded: 'Оплачен', canceled: 'Отменён' } as Record<string, string>)[status] ?? status
}

export function BillingPage() {
  const api = useApiClient()
  const location = useLocation()
  const [data, setData] = useState<BillingData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyPlan, setBusyPlan] = useState<string | null>(null)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const requestIds = useRef<Record<string, string>>({})
  const returnedFromPayment = new URLSearchParams(location.search).has('payment_return')

  const refresh = useCallback(async () => {
    setError(null)
    try {
      const [plans, subscription, payments] = await Promise.all([
        listPlans(api),
        getMySubscription(api),
        listAllMyPayments(api),
      ])
      setData({ plans, subscription, payments })
    } catch (loadError) {
      setError(errorText(loadError))
    }
  }, [api])

  useEffect(() => { void Promise.resolve().then(refresh) }, [refresh, retry])

  async function beginCheckout(plan: Plan) {
    setBusyPlan(plan.code)
    setCheckoutError(null)
    try {
      const requestId = requestIds.current[plan.code] ?? crypto.randomUUID()
      requestIds.current[plan.code] = requestId
      const response = await checkoutSubscription(
        api,
        plan.code,
        requestId,
        `${window.location.origin}/billing?payment_return=1`,
      )
      delete requestIds.current[plan.code]
      if (response.confirmationUrl) {
        window.location.assign(response.confirmationUrl)
        return
      }
      await refresh()
    } catch (checkoutFailure) {
      setCheckoutError(errorText(checkoutFailure))
    } finally {
      setBusyPlan(null)
    }
  }

  const subscription = data?.subscription

  return (
    <main className="page-shell billing-page">
      <PageHeading eyebrow="Аккаунт" title="Тариф и оплата" />
      {returnedFromPayment && (
        <Notice title="Возврат от платёжной системы" role="status">
          Платёж может обрабатываться несколько секунд. Обновите данные, чтобы увидеть его текущий статус.
        </Notice>
      )}
      {error ? (
        <Notice title="Не удалось загрузить тарифы" tone="error" role="alert">
          <p>{error}</p>
          <Button onClick={() => setRetry((value) => value + 1)}>Попробовать ещё раз</Button>
        </Notice>
      ) : !data ? (
        <Notice title="Загружаем данные" role="status">Получаем тариф, доступные планы и историю платежей…</Notice>
      ) : (
        <>
          {subscription && (
            <section className="billing-current surface">
              <div>
                <span className="eyebrow">Текущий тариф</span>
                <h2>{subscription.plan?.name ?? 'Free'}</h2>
                <p className="muted-copy">Статус: {subscription.status === 'active' ? 'активен' : subscription.status === 'expired' ? 'истёк' : 'бесплатный тариф'}</p>
                {subscription.endTime && <p className="muted-copy">Доступ до {formatDate(subscription.endTime)}</p>}
              </div>
              <div className="billing-usage">
                <span>Запуски тестов в этом месяце</span>
                <strong>{subscription.testRunsUsed} · {Number(subscription.testRunsRemaining) < 0 ? 'без ограничения' : `осталось ${subscription.testRunsRemaining}`}</strong>
                <span>ИИ-генерация тестов</span>
                <strong>{dailyAiLimit(subscription.plan?.dailyTestGenerationLimit)}</strong>
                <span>ИИ-подсказки</span>
                <strong>{dailyAiLimit(subscription.plan?.dailyAiHintLimit)}</strong>
              </div>
            </section>
          )}

          {checkoutError && <Notice title="Не удалось оформить оплату" tone="error" role="alert">{checkoutError}</Notice>}

          <section className="billing-plans-section">
            <div className="section-heading-row"><h2>Тарифы</h2><Button className="button-secondary" onClick={() => setRetry((value) => value + 1)}>Обновить</Button></div>
            <p className="muted-copy">Лимиты генерации тестов и подсказок считаются отдельно и обновляются каждый день в 00:00 UTC.</p>
            <div className="billing-plan-grid">
              {data.plans.map((plan) => {
                const isCurrent = plan.code === subscription?.plan?.code
                const isPaid = amountValue(plan.amountKopecks) > 0
                return (
                  <article className={`billing-plan-card surface${isCurrent ? ' billing-plan-current' : ''}`} key={plan.code}>
                    <div className="billing-plan-heading">
                      <div><h3>{plan.name}</h3>{isCurrent && <span className="billing-current-badge">Текущий</span>}</div>
                      <strong>{isPaid ? formatPrice(amountValue(plan.amountKopecks)) : 'Бесплатно'}</strong>
                    </div>
                    {isPaid && <p className="muted-copy">за {plan.periodDays} дней</p>}
                    <ul>{planFeatures(plan).map((feature) => <li key={feature}>{feature}</li>)}</ul>
                    {isPaid && (
                      <Button disabled={isCurrent || busyPlan !== null || !subscription?.checkoutEnabled} onClick={() => void beginCheckout(plan)}>
                        {busyPlan === plan.code ? 'Переходим к оплате…' : isCurrent ? 'Тариф активен' : 'Оформить Pro'}
                      </Button>
                    )}
                  </article>
                )
              })}
            </div>
            {subscription && !subscription.checkoutEnabled && <p className="field-hint">Оплата сейчас недоступна в этом окружении.</p>}
          </section>

          <section className="billing-payments-section">
            <h2>История платежей</h2>
            {data.payments.length === 0 ? (
              <Notice title="Платежей пока нет" role="status">Здесь появятся платежи за подписку.</Notice>
            ) : (
              <div className="billing-payment-list">
                {data.payments.map((payment) => (
                  <article className="billing-payment-row" key={payment.id}>
                    <div><strong>{payment.planCode.toLocaleUpperCase()}</strong><span>{formatDate(payment.createTime)}</span></div>
                    <span className={`billing-payment-status billing-payment-${payment.status}`}>{paymentStatus(payment.status)}</span>
                    <strong>{formatPrice(amountValue(payment.amountKopecks))}</strong>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </main>
  )
}
