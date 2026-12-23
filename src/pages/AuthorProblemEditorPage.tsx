import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import {
  confirmChecker,
  confirmTestCase,
  createProblem,
  createTestCase,
  deleteTestCase,
  loadAllProblemSubmissions,
  requestCheckerUpload,
  updateProblem,
  uploadPresignedFile,
  type ProblemInput,
  type SubmissionSummary,
} from '../api/author'
import {
  getProblem,
  listLanguages,
  listProblemTestCases,
  type Language,
  type Problem,
  type TestCase,
} from '../api/problems'
import { useApiClient } from '../api/useApiClient'
import { Button, ButtonLink } from '../components/ui/Button'
import { Notice } from '../components/ui/Notice'
import { PageHeading } from '../components/ui/PageHeading'
import { TestGenerationPanel } from '../components/author/TestGenerationPanel'

const blankProblem: ProblemInput = {
  slug: '',
  title: '',
  statement: '',
  timeLimitMs: 1000,
  memoryLimitKb: 262144,
  checker: 'tokens',
  languageIds: [],
  allowAiHints: false,
  isPublished: false,
  stopOnFirstFailure: false,
}

interface TestUpload {
  id: string
  inputUrl: string
  expectedUrl: string
  inputFile: File
  expectedFile: File
  inputUploaded: boolean
  expectedUploaded: boolean
  error?: string
}

interface LoadedData {
  problem?: Problem
  languages: Language[]
  testCases: TestCase[]
}

function errorMessage(error: unknown) {
  return error instanceof ApiError || error instanceof Error
    ? error.message
    : 'Не удалось выполнить запрос.'
}

function formatBytes(value?: string) {
  if (value === undefined) return 'размер не указан'
  const bytes = Number(value)
  return Number.isFinite(bytes) ? `${bytes.toLocaleString('ru-RU')} байт` : `${value} байт`
}

function verdictLabel(verdict: string) {
  const key = verdict.replace(/^VERDICT_/, '')
  return ({ OK: 'принято', COMPILATION_ERROR: 'ошибка компиляции', WRONG_ANSWER: 'неверный ответ', TIME_LIMIT_EXCEEDED: 'лимит времени', MEMORY_LIMIT_EXCEEDED: 'лимит памяти', RUNTIME_ERROR: 'ошибка выполнения', SYSTEM_ERROR: 'сбой проверки', UNSPECIFIED: 'не завершена' } as Record<string, string>)[key] ?? key
}

function summarizeSubmissions(submissions: SubmissionSummary[]) {
  const inProgress = submissions.filter((submission) =>
    ['QUEUED', 'COMPILING', 'RUNNING'].some((status) => submission.status.endsWith(status)),
  ).length
  const verdicts = new Map<string, number>()
  for (const submission of submissions) {
    const key = submission.verdict.replace(/^VERDICT_/, '')
    if (key && key !== 'UNSPECIFIED') verdicts.set(key, (verdicts.get(key) ?? 0) + 1)
  }
  return { inProgress, verdicts: [...verdicts.entries()] }
}

export function AuthorProblemEditorPage() {
  const { problemId } = useParams()
  const navigate = useNavigate()
  const api = useApiClient()
  const isNew = !problemId
  const [draft, setDraft] = useState<ProblemInput>(blankProblem)
  const [sampleExamples, setSampleExamples] = useState([{ input: '', output: '' }])
  const [loaded, setLoaded] = useState<LoadedData | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [testUpload, setTestUpload] = useState<TestUpload | null>(null)
  const [testBusy, setTestBusy] = useState(false)
  const [testError, setTestError] = useState<string | null>(null)
  const [selectedTestFiles, setSelectedTestFiles] = useState<{ input: File | null; expected: File | null }>({
    input: null,
    expected: null,
  })
  const [checkerBusy, setCheckerBusy] = useState(false)
  const [checkerMessage, setCheckerMessage] = useState<string | null>(null)
  const [stats, setStats] = useState<SubmissionSummary[] | null>(null)
  const [statsBusy, setStatsBusy] = useState(false)
  const [statsError, setStatsError] = useState<string | null>(null)

  async function reloadData(id: string) {
    const [problem, languages, testCases] = await Promise.all([
      getProblem(api, id),
      listLanguages(api),
      listProblemTestCases(api, id),
    ])
    setDraft({
      slug: problem.slug,
      title: problem.title,
      statement: problem.statement,
      timeLimitMs: problem.timeLimitMs,
      memoryLimitKb: problem.memoryLimitKb,
      checker: (problem.checker.replace(/^CHECKER_/, '').toLocaleLowerCase() || 'tokens') as ProblemInput['checker'],
      ...(problem.floatEpsilon === undefined ? {} : { floatEpsilon: problem.floatEpsilon }),
      languageIds: problem.languageIds,
      allowAiHints: problem.allowAiHints ?? false,
      isPublished: problem.isPublished,
      stopOnFirstFailure: problem.stopOnFirstFailure ?? false,
    })
    setLoaded({ problem, languages, testCases })
  }

  useEffect(() => {
    let active = true
    setLoadError(null)
    const load = async () => {
      try {
        if (!problemId) {
          const languages = await listLanguages(api)
          if (active) setLoaded({ languages, testCases: [] })
        } else {
          const [problem, languages, testCases] = await Promise.all([
            getProblem(api, problemId),
            listLanguages(api),
            listProblemTestCases(api, problemId),
          ])
          if (!active) return
          setDraft({
            slug: problem.slug,
            title: problem.title,
            statement: problem.statement,
            timeLimitMs: problem.timeLimitMs,
            memoryLimitKb: problem.memoryLimitKb,
            checker: (problem.checker.replace(/^CHECKER_/, '').toLocaleLowerCase() || 'tokens') as ProblemInput['checker'],
            ...(problem.floatEpsilon === undefined ? {} : { floatEpsilon: problem.floatEpsilon }),
            languageIds: problem.languageIds,
            allowAiHints: problem.allowAiHints ?? false,
            isPublished: problem.isPublished,
            stopOnFirstFailure: problem.stopOnFirstFailure ?? false,
          })
          setLoaded({ problem, languages, testCases })
        }
      } catch (error) {
        if (active) setLoadError(errorMessage(error))
      }
    }
    void load()
    return () => { active = false }
  }, [api, problemId])

  function setField<K extends keyof ProblemInput>(field: K, value: ProblemInput[K]) {
    setDraft((current) => ({ ...current, [field]: value }))
    setSaveMessage(null)
    setFormError(null)
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!loaded) return
    setSaving(true)
    setFormError(null)
    setSaveMessage(null)
    try {
      const examples = isNew
        ? sampleExamples.filter((example) => example.input.trim() || example.output.trim())
        : []
      if (examples.some((example) => !example.input.trim() || !example.output.trim())) {
        setFormError('Заполните входные данные и вывод для каждого примера или оставьте оба поля пустыми.')
        setSaving(false)
        return
      }
      const body: ProblemInput = {
        ...draft,
        ...(draft.checker === 'float' ? {} : { floatEpsilon: undefined }),
      }
      if (isNew) {
        const created = await createProblem(api, { ...body, isPublished: false })
        for (const [index, example] of examples.entries()) {
          const testCase = await createTestCase(api, created.id, { isSample: true, points: 0 })
          if (!testCase.testCase?.id || !testCase.inputUploadUrl || !testCase.expectedUploadUrl) {
            throw new Error('Задание создано, но API не вернул данные для загрузки примера. Откройте задание и добавьте пример в разделе тестов.')
          }
          await uploadPresignedFile(testCase.inputUploadUrl, new File([example.input], `sample-${index + 1}-input.txt`, { type: 'text/plain' }))
          await uploadPresignedFile(testCase.expectedUploadUrl, new File([example.output], `sample-${index + 1}-output.txt`, { type: 'text/plain' }))
          await confirmTestCase(api, created.id, testCase.testCase.id)
        }
        navigate(`/author/problems/${encodeURIComponent(created.id)}`, { replace: true })
      } else {
        const updated = await updateProblem(api, { ...loaded.problem!, ...body })
        setLoaded((current) => current ? { ...current, problem: updated } : current)
        setSaveMessage('Изменения сохранены.')
      }
    } catch (error) {
      setFormError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  async function handleCreateTest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!problemId || !loaded) return
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const inputFile = formElement.querySelector<HTMLInputElement>('input[name="inputFile"]')?.files?.item(0) ?? null
    const expectedFile = formElement.querySelector<HTMLInputElement>('input[name="expectedFile"]')?.files?.item(0) ?? null
    setFormError(null)
    setTestError(null)
    if (!inputFile || !expectedFile) {
      setTestError('Выберите оба файла: входные данные и ожидаемый вывод.')
      return
    }
    setTestBusy(true)
    setTestError(null)
    try {
      const pointsValue = Number(form.get('points') || 1)
      const created = await createTestCase(api, problemId, {
        isSample: form.get('isSample') === 'on',
        points: pointsValue,
      })
      if (!created.testCase?.id || !created.inputUploadUrl || !created.expectedUploadUrl) {
        await reloadData(problemId)
        throw new Error('API не вернул идентификатор теста или ссылки для загрузки.')
      }
      const createdTestCase = created.testCase
      setLoaded((current) => current
        ? { ...current, testCases: [...current.testCases, createdTestCase] }
        : current)
      setTestUpload({
        id: createdTestCase.id,
        inputUrl: created.inputUploadUrl,
        expectedUrl: created.expectedUploadUrl,
        inputFile,
        expectedFile,
        inputUploaded: false,
        expectedUploaded: false,
      })
      formElement.reset()
      setSelectedTestFiles({ input: null, expected: null })
      await uploadAndConfirmTest({
        id: createdTestCase.id,
        inputUrl: created.inputUploadUrl,
        expectedUrl: created.expectedUploadUrl,
        inputFile,
        expectedFile,
        inputUploaded: false,
        expectedUploaded: false,
      })
    } catch (error) {
      setTestError(errorMessage(error))
    } finally {
      setTestBusy(false)
    }
  }

  async function uploadAndConfirmTest(upload: TestUpload) {
    if (!problemId) return
    setTestUpload((current) => current ? { ...current, error: undefined } : current)
    let progress = upload
    if (!progress.inputUploaded) {
      await uploadPresignedFile(progress.inputUrl, progress.inputFile)
      progress = { ...progress, inputUploaded: true }
      setTestUpload(progress)
    }
    if (!progress.expectedUploaded) {
      await uploadPresignedFile(progress.expectedUrl, progress.expectedFile)
      progress = { ...progress, expectedUploaded: true }
      setTestUpload(progress)
    }
    await confirmTestCase(api, problemId, progress.id)
    setTestUpload(null)
    try {
      await reloadData(problemId)
    } catch {
      setTestError('Тест загружен и подтверждён, но список не обновился. Перезагрузите страницу.')
    }
  }

  async function retryTestUpload() {
    if (!testUpload || testBusy) return
    setTestBusy(true)
    setTestError(null)
    try {
      await uploadAndConfirmTest(testUpload)
    } catch (error) {
      setTestUpload((current) => current ? { ...current, error: errorMessage(error) } : current)
    } finally {
      setTestBusy(false)
    }
  }

  async function removeTest(testCaseId: string) {
    if (!problemId || testBusy) return
    setTestBusy(true)
    setFormError(null)
    try {
      await deleteTestCase(api, problemId, testCaseId)
      if (testUpload?.id === testCaseId) setTestUpload(null)
      await reloadData(problemId)
    } catch (error) {
      setFormError(errorMessage(error))
    } finally {
      setTestBusy(false)
    }
  }

  async function uploadChecker(file: File) {
    if (!problemId) return
    setCheckerBusy(true)
    setCheckerMessage(null)
    try {
      const { uploadUrl } = await requestCheckerUpload(api, problemId)
      await uploadPresignedFile(uploadUrl, file)
      await confirmChecker(api, problemId)
      setCheckerMessage('Чекер загружен и подтверждён.')
    } catch (error) {
      setCheckerMessage(errorMessage(error))
    } finally {
      setCheckerBusy(false)
    }
  }

  async function loadStats() {
    if (!problemId) return
    setStatsBusy(true)
    setStatsError(null)
    try {
      setStats(await loadAllProblemSubmissions(api, problemId))
    } catch (error) {
      setStatsError(errorMessage(error))
    } finally {
      setStatsBusy(false)
    }
  }

  if (!loaded && !loadError) {
    return <main className="page-shell author-page"><Notice title="Загружаем редактор" role="status">Получаем данные задания и доступные языки…</Notice></main>
  }
  if (loadError || !loaded) {
    return (
      <main className="page-shell author-page">
        <PageHeading eyebrow="Кабинет автора" title="Не удалось открыть задание" />
        <Notice title="Ошибка загрузки" tone="error" role="alert">{loadError ?? 'Данные задания недоступны.'}</Notice>
        <Link className="text-link" to="/author/problems">Вернуться к списку</Link>
      </main>
    )
  }

  const readyCount = loaded.testCases.filter((testCase) => testCase.isReady).length
  const statsSummary = stats ? summarizeSubmissions(stats) : null

  return (
    <main className="page-shell author-page">
      <Link className="back-link" to="/author/problems">← Все мои задания</Link>
      <div className="author-heading-row">
        <PageHeading eyebrow={isNew ? 'Новое задание' : 'Кабинет автора'} title={isNew ? 'Создать задание' : (loaded.problem?.title ?? 'Редактирование задания')} />
        {!isNew && <ButtonLink to={`/problems/${encodeURIComponent(problemId!)}`}>Открыть страницу задания</ButtonLink>}
      </div>

      <form className="author-form surface" onSubmit={(event) => void handleSave(event)}>
        <div className="author-form-grid">
          <label className="form-field">
            <span className="field-label">Короткий адрес</span>
            <input className="text-input" required minLength={3} maxLength={64} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={draft.slug} onChange={(event) => setField('slug', event.target.value)} />
            <span className="field-hint">Латинские строчные буквы, цифры и дефисы.</span>
          </label>
          <label className="form-field">
            <span className="field-label">Название</span>
            <input className="text-input" required maxLength={200} value={draft.title} onChange={(event) => setField('title', event.target.value)} />
          </label>
        </div>
        <label className="form-field">
          <span className="field-label">Условие (Markdown)</span>
          <textarea className="text-input author-statement" required maxLength={100000} value={draft.statement} onChange={(event) => setField('statement', event.target.value)} />
        </label>

        {isNew && (
          <section className="author-samples-editor" aria-labelledby="author-samples-title">
            <div className="section-heading-row">
              <div>
                <h2 id="author-samples-title">Примеры</h2>
                <p className="field-hint">Необязательно. Эти данные будут показаны на странице задания и доступны как открытые тесты.</p>
              </div>
              <Button className="button-secondary" type="button" onClick={() => setSampleExamples((current) => [...current, { input: '', output: '' }])}>
                Добавить пример
              </Button>
            </div>
            <div className="author-samples-list">
              {sampleExamples.map((example, index) => (
                <article className="author-sample-editor" key={index}>
                  <div className="author-sample-editor-heading">
                    <strong>Пример {index + 1}</strong>
                    {sampleExamples.length > 1 && <Button className="button-secondary" type="button" onClick={() => setSampleExamples((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Удалить</Button>}
                  </div>
                  <div className="author-sample-fields">
                    <label className="form-field">
                      <span className="field-label">Входные данные</span>
                      <textarea className="text-input author-sample-input" value={example.input} onChange={(event) => setSampleExamples((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, input: event.target.value } : item))} />
                    </label>
                    <label className="form-field">
                      <span className="field-label">Вывод</span>
                      <textarea className="text-input author-sample-input" value={example.output} onChange={(event) => setSampleExamples((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, output: event.target.value } : item))} />
                    </label>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        <div className="author-form-grid author-form-grid-three">
          <label className="form-field">
            <span className="field-label">Лимит времени на тест (мс)</span>
            <input className="text-input" type="number" required min={100} max={30000} step={1} value={draft.timeLimitMs} onChange={(event) => setField('timeLimitMs', Number(event.target.value))} />
            <span className="field-hint">От 100 до 30 000 мс.</span>
          </label>
          <label className="form-field">
            <span className="field-label">Лимит памяти (КБ)</span>
            <input className="text-input" type="number" required min={6144} max={2097152} step={1} value={draft.memoryLimitKb} onChange={(event) => setField('memoryLimitKb', Number(event.target.value))} />
            <span className="field-hint">От 6144 КБ (6 МБ) до 2 ГБ. Для Python рекомендуем 262144 КБ (256 МБ).</span>
          </label>
          <label className="form-field">
            <span className="field-label">Способ проверки</span>
            <select className="text-input" value={draft.checker} onChange={(event) => setField('checker', event.target.value as ProblemInput['checker'])}>
              <option value="exact">Точное совпадение</option>
              <option value="tokens">Сравнение токенов</option>
              <option value="float">Вещественные числа с погрешностью</option>
              <option value="custom">Собственный Python-чекер</option>
            </select>
          </label>
        </div>

        {draft.checker === 'float' && (
          <label className="form-field author-epsilon">
            <span className="field-label">Погрешность float</span>
            <input className="text-input" type="number" required min="0.000000000001" max="0.999999999999" step="any" value={draft.floatEpsilon ?? ''} onChange={(event) => setField('floatEpsilon', Number(event.target.value))} />
            <span className="field-hint">Значение должно быть больше 0 и меньше 1.</span>
          </label>
        )}

        <fieldset className="author-language-fieldset">
          <legend className="field-label">Разрешённые языки</legend>
          <div className="author-language-grid">
            {loaded.languages.map((language) => (
              <label className="author-check-option" key={language.id}>
                <input type="checkbox" checked={draft.languageIds.includes(language.id)} onChange={(event) => {
                  const next = event.target.checked
                    ? [...draft.languageIds, language.id]
                    : draft.languageIds.filter((id) => id !== language.id)
                  setField('languageIds', next)
                }} />
                <span>{language.name}</span>
              </label>
            ))}
          </div>
          {loaded.languages.length === 0 && <span className="field-hint">API не вернул доступные языки.</span>}
        </fieldset>

        <label className="author-check-option author-inline-option">
          <input type="checkbox" checked={draft.stopOnFirstFailure} onChange={(event) => setField('stopOnFirstFailure', event.target.checked)} />
          <span>Останавливать проверку после первого непройденного теста</span>
        </label>
        <label className="author-check-option author-inline-option">
          <input type="checkbox" checked={draft.allowAiHints} onChange={(event) => setField('allowAiHints', event.target.checked)} />
          <span>Разрешить ИИ-подсказки</span>
        </label>

        {!isNew && (
          <div className="author-publish-row">
            <label className="author-check-option">
              <input type="checkbox" checked={draft.isPublished} disabled={readyCount === 0 && !draft.isPublished} onChange={(event) => setField('isPublished', event.target.checked)} />
              <span>Опубликовать задание</span>
            </label>
            {readyCount === 0 && <span className="field-hint">Добавьте хотя бы один подтверждённый тест, чтобы опубликовать задание.</span>}
          </div>
        )}

        {formError && <Notice title="Не удалось сохранить" tone="error" role="alert">{formError}</Notice>}
        {saveMessage && <Notice title="Сохранено" role="status">{saveMessage}</Notice>}
        <div className="author-form-actions">
          <Button type="submit" disabled={saving || loaded.languages.length === 0 || draft.languageIds.length === 0}>
            {saving ? 'Сохраняем…' : isNew ? 'Создать черновик' : 'Сохранить изменения'}
          </Button>
          {!isNew && <span className="field-hint">Сервер проверит право изменения и готовность задания перед публикацией.</span>}
        </div>
      </form>

      {!isNew && problemId && (
        <>
          <TestGenerationPanel
            api={api}
            problemId={problemId}
            languages={loaded.languages.filter((language) => draft.languageIds.includes(language.id))}
            onAccepted={() => { void reloadData(problemId) }}
          />

          {draft.checker === 'custom' && (
            <section className="author-section surface">
              <div className="section-heading-row">
                <h2>Python-чекер</h2>
                <span className="checker-chip">custom</span>
              </div>
              <p className="muted-copy">Загрузите .py-файл и подтвердите его. Состояние чекера отдельно не возвращается API; backend проверит его при публикации.</p>
              <label className="upload-picker">
                <span>{checkerBusy ? 'Загружаем и подтверждаем…' : 'Выбрать файл чекера'}</span>
                <input type="file" accept=".py,text/x-python" disabled={checkerBusy} onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) void uploadChecker(file)
                  event.currentTarget.value = ''
                }} />
              </label>
              {checkerMessage && <p className="field-hint" role="status">{checkerMessage}</p>}
            </section>
          )}

          <section className="author-section surface">
            <div className="section-heading-row">
              <h2>Тесты</h2>
              <span className="sample-count">{readyCount} готовы</span>
            </div>
            <p className="muted-copy">После создания теста файлы отправляются в хранилище по временным ссылкам. Тест участвует в проверке только после подтверждения.</p>
            <p className="field-hint">Выбирается сохранённая версия файла с диска. Сохраните изменения в редакторе файла, затем выберите его здесь.</p>
            {testError && <Notice title="Не удалось создать или загрузить тест" tone="error" role="alert">{testError}</Notice>}
            <form className="test-upload-form" onSubmit={(event) => void handleCreateTest(event)}>
              <label className="form-field">
                <span className="field-label">Входные данные</span>
                <input className="text-input file-input" type="file" name="inputFile" required disabled={testBusy || Boolean(testUpload)} onChange={(event) => {
                  const file = event.currentTarget.files?.[0] ?? null
                  setSelectedTestFiles((current) => ({ ...current, input: file }))
                }} />
                {selectedTestFiles.input && <span className="field-hint">{selectedTestFiles.input.size.toLocaleString('ru-RU')} байт{selectedTestFiles.input.size === 0 ? ' — файл пустой' : ''}</span>}
              </label>
              <label className="form-field">
                <span className="field-label">Ожидаемый вывод</span>
                <input className="text-input file-input" type="file" name="expectedFile" required disabled={testBusy || Boolean(testUpload)} onChange={(event) => {
                  const file = event.currentTarget.files?.[0] ?? null
                  setSelectedTestFiles((current) => ({ ...current, expected: file }))
                }} />
                {selectedTestFiles.expected && <span className="field-hint">{selectedTestFiles.expected.size.toLocaleString('ru-RU')} байт{selectedTestFiles.expected.size === 0 ? ' — файл пустой' : ''}</span>}
              </label>
              <label className="form-field points-field">
                <span className="field-label">Баллы</span>
                <input className="text-input" type="number" name="points" min={0} max={1000} step={1} defaultValue={1} disabled={testBusy || Boolean(testUpload)} />
              </label>
              <label className="author-check-option sample-option">
                <input type="checkbox" name="isSample" disabled={testBusy || Boolean(testUpload)} />
                <span>Открытый пример</span>
              </label>
              <Button type="submit" disabled={testBusy || Boolean(testUpload)}>{testBusy ? 'Создаём и загружаем…' : 'Создать и загрузить тест'}</Button>
            </form>

            {testUpload && (
              <div className="pending-upload" role="status">
                <div>
                  <strong>Тест создан, загрузка не завершена</strong>
                  <p>{testUpload.inputFile.name} ({testUpload.inputFile.size.toLocaleString('ru-RU')} байт) · {testUpload.expectedFile.name} ({testUpload.expectedFile.size.toLocaleString('ru-RU')} байт)</p>
                  {testUpload.error && <p className="form-error">{testUpload.error}</p>}
                  <span className="field-hint">Уже загруженный файл повторно отправлен не будет. Если временные ссылки истекли, удалите неподтверждённый тест ниже и создайте его заново.</span>
                </div>
                <Button onClick={() => void retryTestUpload()} disabled={testBusy}>
                  {testBusy ? 'Загружаем…' : 'Повторить загрузку и подтвердить'}
                </Button>
              </div>
            )}

            {loaded.testCases.length === 0 ? (
              <Notice title="Тестов пока нет" role="status">Загрузите пару файлов, чтобы добавить первый тест.</Notice>
            ) : (
              <div className="author-test-list">
                {loaded.testCases.map((testCase) => (
                  <article className="author-test-row" key={testCase.id}>
                    <div>
                      <strong>Тест {testCase.ordinal}</strong>
                      <span>{testCase.isSample ? 'Открытый пример' : 'Закрытый тест'}{testCase.isGenerated ? ' · сгенерирован ИИ' : ''} · {testCase.points} б. · {testCase.isReady
                        ? `готов · вход ${formatBytes(testCase.inputSizeBytes)} · вывод ${formatBytes(testCase.expectedSizeBytes)}`
                        : 'не подтверждён'}</span>
                    </div>
                    <Button className="button-secondary" disabled={testBusy} onClick={() => void removeTest(testCase.id)}>Удалить</Button>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="author-section surface">
            <div className="section-heading-row">
              <h2>Посылки студентов</h2>
              <Button className="button-secondary" disabled={statsBusy} onClick={() => void loadStats()}>
                {statsBusy ? 'Загружаем все страницы…' : stats ? 'Обновить статистику' : 'Загрузить статистику'}
              </Button>
            </div>
            <p className="muted-copy">Статистика собирается из всех страниц списка посылок. Отдельного агрегатного API нет.</p>
            {statsError && <Notice title="Не удалось загрузить посылки" tone="error" role="alert">{statsError}</Notice>}
            {stats && statsSummary && (
              stats.length === 0 ? <Notice title="Посылок пока нет" role="status">Для этого задания ещё не отправляли решения.</Notice> :
                <div className="author-stats" aria-live="polite">
                  <div><strong>{stats.length}</strong><span>всего посылок</span></div>
                  <div><strong>{statsSummary.inProgress}</strong><span>в очереди или проверяются</span></div>
                  {statsSummary.verdicts.map(([verdict, count]) => (
                    <div key={verdict}><strong>{count}</strong><span>{verdictLabel(verdict)}</span></div>
                  ))}
                  <span className="field-hint">Данные обновлены запросом к API; статистика не обновляется автоматически.</span>
                </div>
            )}
          </section>
        </>
      )}
    </main>
  )
}
