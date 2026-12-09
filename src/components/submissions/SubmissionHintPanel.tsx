import { useEffect, useState } from 'react'
import { getMyProfile } from '../../api/user'
import { getProblem } from '../../api/problems'
import { createSubmissionHint, listSubmissionHints, type SubmissionHint } from '../../api/submissionHints'
import type { Submission } from '../../api/submissions'
import type { ApiRequester } from '../../api/problems'
import { ApiError } from '../../api/client'
import { Button } from '../ui/Button'
import { Notice } from '../ui/Notice'

function errorMessage(error: unknown) {
  if (error instanceof ApiError && error.status === 429) {
    return 'Дневная квота подсказок исчерпана. Попробуйте снова после обновления квоты.'
  }
  return error instanceof ApiError || error instanceof Error
    ? error.message
    : 'Не удалось загрузить ИИ-подсказку.'
}

interface Props {
  api: ApiRequester
  submission: Submission
}

export function SubmissionHintPanel({ api, submission }: Props) {
  const [visible, setVisible] = useState(false)
  const [canRequest, setCanRequest] = useState(false)
  const [hints, setHints] = useState<SubmissionHint[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const profile = await getMyProfile(api)
        if (profile.id !== submission.userId) {
          if (active) setVisible(false)
          return
        }
        const [problem, savedHints] = await Promise.all([
          getProblem(api, submission.problemId),
          listSubmissionHints(api, submission.id),
        ])
        if (!active) return
        setVisible(true)
        setCanRequest(Boolean(problem.allowAiHints))
        setHints(savedHints)
      } catch (loadError) {
        if (active) setError(errorMessage(loadError))
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [api, retry, submission.id, submission.problemId, submission.userId])

  async function handleRequest() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const hint = await createSubmissionHint(api, submission.id)
      setHints([hint])
    } catch (requestError) {
      setError(errorMessage(requestError))
    } finally {
      setBusy(false)
    }
  }

  function retryLoad() {
    setLoading(true)
    setError(null)
    setRetry((value) => value + 1)
  }

  if (loading) return null
  if (!visible && !error) return null

  return (
    <section className="surface result-section hint-section" aria-labelledby="hint-heading">
      <div className="section-heading-row">
        <h2 id="hint-heading">ИИ-подсказка</h2>
        {!hints.length && canRequest && <Button onClick={() => void handleRequest()} disabled={busy || !['SUBMISSION_STATUS_DONE', 'DONE'].includes(submission.status)}>
          {busy ? 'Готовим подсказку…' : 'Получить подсказку'}
        </Button>}
      </div>
      {error && <Notice title="Не удалось загрузить подсказку" tone="error" role="alert">
        <p>{error}</p>
        <Button className="button-secondary" onClick={retryLoad}>Повторить загрузку</Button>
      </Notice>}
      {hints.map((hint) => (
        <article className="submission-hint" key={hint.id}>
          <p>{hint.text}</p>
          {hint.isFallback && <p className="field-hint">Модель не смогла безопасно сформировать индивидуальный ответ. Показана общая подсказка.</p>}
          {hint.createTime && <time className="field-hint" dateTime={hint.createTime}>{new Date(hint.createTime).toLocaleString('ru-RU')}</time>}
        </article>
      ))}
      {!canRequest && hints.length === 0 && !error && <p className="muted-copy">Автор задания отключил ИИ-подсказки для этой задачи.</p>}
      {canRequest && hints.length === 0 && !error && <>
        <p className="muted-copy">Подсказка доступна после завершения проверки. Для новой подсказки нужна активная подписка Pro.</p>
        <p className="field-hint">Исходный код посылки и результаты открытых тестов передаются настроенному ИИ-провайдеру. Не включайте в решения секреты или персональные данные.</p>
      </>}
    </section>
  )
}
