import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { listLanguages, listProblems, type ApiRequester, type Language, type Problem } from '../../api/problems'
import { useApiClient } from '../../api/useApiClient'
import { Button } from '../ui/Button'
import { Notice } from '../ui/Notice'

interface RecommendationResult {
  problems: Problem[]
}

function errorText(error: unknown) {
  return error instanceof ApiError || error instanceof Error ? error.message : 'Не удалось подобрать задания.'
}

const ignoredWords = new Set([
  'хочу', 'хотел', 'хотела', 'изучить', 'изучать', 'изучаю', 'изучении', 'изучение',
  'учить', 'учиться', 'научиться', 'освоить', 'понять', 'разобраться', 'мне',
  'задача', 'задачи', 'задание', 'задания', 'тема', 'тему', 'про', 'для', 'как',
  'the', 'and', 'for', 'learn', 'study', 'about', 'want', 'to',
])

function stem(token: string) {
  const value = token.toLocaleLowerCase().replaceAll('ё', 'е')
  const suffixes = ['иями', 'ями', 'ами', 'ого', 'его', 'ому', 'ему', 'ыми', 'ими', 'ая', 'яя', 'ое', 'ее', 'ый', 'ий', 'ые', 'ие', 'ую', 'юю', 'ом', 'ем', 'ам', 'ям', 'ах', 'ях', 'ов', 'ев', 'ы', 'и', 'а', 'я', 'у', 'ю', 'е', 'о', 'ing', 'ed', 'es', 's']
  const suffix = suffixes.find((item) => value.length > item.length + 2 && value.endsWith(item))
  return suffix ? value.slice(0, -suffix.length) : value
}

function tokenize(value: string) {
  const words = value.toLocaleLowerCase().replaceAll('ё', 'е').match(/[\p{L}\p{N}]+/gu) ?? []
  return [...new Set(words.filter((token) => token.length > 1 && !ignoredWords.has(token)).map(stem))]
}

function rankProblems(problems: Problem[], goal: string, difficulty: string, languageId: string, limit: number) {
  const goalTerms = tokenize(goal)
  const difficultyTerms = tokenize(difficulty)
  return problems
    .filter((problem) => !languageId || problem.languageIds.includes(languageId))
    .map((problem) => {
      const titleTerms = new Set(tokenize(problem.title))
      const allTerms = new Set(tokenize(`${problem.slug} ${problem.title} ${problem.statement}`))
      const matched = goalTerms.filter((term) => allTerms.has(term))
      const titleMatches = goalTerms.filter((term) => titleTerms.has(term)).length
      const difficultyMatches = difficultyTerms.filter((term) => allTerms.has(term)).length
      return { problem, matched: matched.length, score: matched.length * 3 + titleMatches * 4 + difficultyMatches }
    })
    .filter((item) => item.matched > 0)
    .sort((left, right) => right.score - left.score || left.problem.title.localeCompare(right.problem.title, 'ru'))
    .slice(0, limit)
    .map((item) => item.problem)
}

async function loadCatalog(api: ApiRequester) {
  const problems: Problem[] = []
  let pageToken: string | undefined
  do {
    const page = await listProblems(api, { pageSize: 100, ...(pageToken ? { pageToken } : {}) })
    problems.push(...(page.problems ?? []))
    pageToken = page.nextPageToken || undefined
  } while (pageToken)
  return problems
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
      const catalog = await loadCatalog(api)
      setResult({ problems: rankProblems(catalog, goal, difficulty, languageId, limit) })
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
        <p className="muted-copy">Опишите учебную цель — найдём подходящие опубликованные задания по названию и условию.</p>
      </div>
      <form className="recommendation-form" onSubmit={(event) => void submit(event)}>
        <label className="form-field recommendation-goal">
          <span className="field-label">Учебная цель</span>
          <textarea className="text-input recommendation-textarea" required minLength={1} maxLength={1000} value={goal} onChange={(event) => setGoal(event.target.value)} placeholder="Например: хочу научиться обходить графы в ширину и глубину" />
          <span className="field-hint">До 1000 символов. Поиск выполняется в браузере, текст никуда не отправляется.</span>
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
      {result && <p className="recommendation-explanation">Подбор выполнен локально по названиям и условиям. ИИ-провайдер не вызывается.</p>}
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
      <span className="field-hint">Подбор работает без запросов к ИИ и расхода токенов.</span>
    </section>
  )
}
