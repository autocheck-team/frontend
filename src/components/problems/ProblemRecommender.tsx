import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { getProblem, listLanguages, type Language, type Problem } from '../../api/problems'
import { recommendProblems, type RecommendationResponse } from '../../api/recommendations'
import { useApiClient } from '../../api/useApiClient'
import { Button } from '../ui/Button'
import { Notice } from '../ui/Notice'

interface RecommendationResult extends RecommendationResponse {
  problems: Problem[]
}

function errorText(error: unknown) {
  return error instanceof ApiError || error instanceof Error ? error.message : 'Не удалось подобрать задания.'
}

export function ProblemRecommender() {
  const api = useApiClient()
  const [goal, setGoal] = useState('')
  const [languageId, setLanguageId] = useState('')
  const [difficulty, setDifficulty] = useState('')
  const [limit, setLimit] = useState(5)
  const [languages, setLanguages] = useState<Language[]>([])
  const [loadingLanguages, setLoadingLanguages] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [languageError, setLanguageError] = useState<string | null>(null)
  const [result, setResult] = useState<RecommendationResult | null>(null)

  useEffect(() => {
    let active = true
    void listLanguages(api)
      .then((items) => { if (active) setLanguages(items) })
      .catch(() => { if (active) setLanguageError('Список языков не загрузился; подбор будет выполнен без фильтра языка.') })
      .finally(() => { if (active) setLoadingLanguages(false) })
    return () => { active = false }
  }, [api])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const response = await recommendProblems(api, {
        goal: goal.trim(),
        ...(languageId ? { languageId } : {}),
        ...(difficulty.trim() ? { difficulty: difficulty.trim() } : {}),
        limit,
      })
      const matched = await Promise.all((response.recommendations ?? []).map(async (item) => {
        try { return await getProblem(api, item.problemId) } catch { return null }
      }))
      setResult({ ...response, problems: matched.filter((problem): problem is Problem => problem !== null) })
    } catch (requestError) {
      setError(errorText(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="recommendation-panel surface" aria-labelledby="recommendation-heading">
      <div>
        <span className="eyebrow">Персональный подбор</span>
        <h2 id="recommendation-heading">Что хотите изучить?</h2>
        <p className="muted-copy">Опишите учебную цель — подберём опубликованные задания по содержанию и сложности.</p>
      </div>
      <form className="recommendation-form" onSubmit={(event) => void submit(event)}>
        <label className="form-field recommendation-goal">
          <span className="field-label">Учебная цель</span>
          <textarea className="text-input recommendation-textarea" required minLength={1} maxLength={1000} value={goal} onChange={(event) => setGoal(event.target.value)} placeholder="Например: хочу научиться обходить графы в ширину и глубину" />
          <span className="field-hint">До 1000 символов. Не добавляйте сюда личные данные.</span>
        </label>
        <div className="recommendation-filters">
          <label className="form-field">
            <span className="field-label">Язык</span>
            <select className="text-input" value={languageId} disabled={loadingLanguages} onChange={(event) => setLanguageId(event.target.value)}>
              <option value="">Любой язык</option>
              {languages.map((language) => <option key={language.id} value={language.id}>{language.name}</option>)}
            </select>
          </label>
          <label className="form-field">
            <span className="field-label">Желаемая сложность</span>
            <input className="text-input" maxLength={100} value={difficulty} onChange={(event) => setDifficulty(event.target.value)} placeholder="Например, начальная" />
          </label>
          <label className="form-field recommendation-limit">
            <span className="field-label">Количество</span>
            <input className="text-input" type="number" min={1} max={10} value={limit} onChange={(event) => setLimit(Math.max(1, Math.min(10, Number(event.target.value))))} />
          </label>
        </div>
        {languageError && <p className="field-hint">{languageError}</p>}
        <Button type="submit" disabled={busy || !goal.trim()}>{busy ? 'Подбираем задания…' : 'Подобрать задания'}</Button>
      </form>
      {error && <Notice title="Подбор не выполнен" tone="error" role="alert">{error}</Notice>}
      {result?.isTextFallback && <Notice title="Использован текстовый поиск" role="status">{result.fallbackMessage || 'Семантический поиск временно недоступен. Результаты подобраны по тексту.'}</Notice>}
      {result && result.explanation && <p className="recommendation-explanation">{result.explanation}</p>}
      {result && (result.problems.length > 0 ? (
        <div className="recommendation-results">
          {result.problems.map((problem) => (
            <article className="recommendation-card" key={problem.id}>
              <div><span className="problem-slug">/{problem.slug}</span><h3><Link to={`/problems/${encodeURIComponent(problem.id)}`}>{problem.title}</Link></h3></div>
              <p>{problem.statement.replace(/[#*_`>]/g, '').slice(0, 170)}</p>
              <Link className="problem-open-link" to={`/problems/${encodeURIComponent(problem.id)}`}>Открыть задание <span aria-hidden="true">→</span></Link>
            </article>
          ))}
        </div>
      ) : <Notice title="Подходящих заданий не найдено" role="status">Попробуйте описать цель другими словами или изменить язык и сложность.</Notice>)}
      <span className="field-hint">Подбор доступен бесплатно. Дневной лимит общий для всех тарифов.</span>
    </section>
  )
}
