import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { ApiError } from '../../api/client'
import {
  acceptGeneratedTests,
  createTestGeneration,
  getTestGeneration,
  type TestGeneration,
} from '../../api/testGenerations'
import type { Language } from '../../api/problems'
import type { ApiRequester } from '../../api/problems'
import { Button } from '../ui/Button'
import { Notice } from '../ui/Notice'

const pollIntervalMs = 2500
const terminalStatuses = new Set([
  'TEST_GENERATION_STATUS_DONE',
  'TEST_GENERATION_STATUS_FAILED',
  'DONE',
  'FAILED',
])

function errorMessage(error: unknown) {
  if (error instanceof ApiError && error.status === 429) {
    return 'Дневная квота генераций исчерпана. Лимит обновится в 00:00 UTC.'
  }
  return error instanceof ApiError || error instanceof Error
    ? error.message
    : 'Не удалось выполнить запрос к генератору тестов.'
}

function decodeBytes(value: string) {
  try {
    const binary = atob(value)
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
    return new TextDecoder().decode(bytes)
  } catch {
    return 'Не удалось декодировать данные теста.'
  }
}

function statusLabel(status: string) {
  const value = status.replace(/^TEST_GENERATION_STATUS_/, '')
  return ({ QUEUED: 'В очереди', RUNNING: 'Генерируем и проверяем тесты', DONE: 'Генерация завершена', FAILED: 'Генерация завершилась ошибкой' } as Record<string, string>)[value] ?? value
}

interface Props {
  api: ApiRequester
  problemId: string
  languages: Language[]
  onAccepted: () => void
}

export function TestGenerationPanel({ api, problemId, languages, onAccepted }: Props) {
  const storageKey = `autocheck:test-generation:${problemId}`
  const [languageId, setLanguageId] = useState(languages[0]?.id ?? '')
  const [source, setSource] = useState('')
  const [fileName, setFileName] = useState('')
  const [testCount, setTestCount] = useState(8)
  const [wishes, setWishes] = useState('')
  const [generation, setGeneration] = useState<TestGeneration | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [requestError, setRequestError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [accepting, setAccepting] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const requestId = useRef<string | null>(null)

  const sourceBytes = useMemo(() => new TextEncoder().encode(source).byteLength, [source])
  const selectedLanguageId = languages.some((language) => language.id === languageId) ? languageId : (languages[0]?.id ?? '')
  const usableTests = generation?.tests.filter((test) => !test.rejectionReason) ?? []
  const pendingTests = usableTests.filter((test) => !test.isAccepted)
  const isPending = generation ? !terminalStatuses.has(generation.status) : false
  const generationId = generation?.id

  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const savedId = sessionStorage.getItem(storageKey)
    if (!savedId) return

    const refresh = async () => {
      try {
        const current = await getTestGeneration(api, problemId, savedId)
        if (!active) return
        setGeneration(current)
        setSelectedIds(current.tests.filter((test) => !test.rejectionReason && !test.isAccepted).map((test) => test.id))
        setLoadError(null)
        if (!terminalStatuses.has(current.status)) timer = setTimeout(() => void refresh(), pollIntervalMs)
      } catch (error) {
        if (active) setLoadError(errorMessage(error))
      }
    }
    void refresh()
    return () => {
      active = false
      if (timer) clearTimeout(timer)
    }
  }, [api, problemId, storageKey])

  useEffect(() => {
    if (!generationId || !isPending) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const refresh = async () => {
      try {
        const current = await getTestGeneration(api, problemId, generationId)
        if (!active) return
        setGeneration(current)
        setSelectedIds((ids) => ids.filter((id) => current.tests.some((test) => test.id === id && !test.rejectionReason && !test.isAccepted)))
        setLoadError(null)
        if (!terminalStatuses.has(current.status)) timer = setTimeout(() => void refresh(), pollIntervalMs)
      } catch (error) {
        if (active) {
          setLoadError(errorMessage(error))
          timer = setTimeout(() => void refresh(), pollIntervalMs * 2)
        }
      }
    }
    timer = setTimeout(() => void refresh(), pollIntervalMs)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [api, generationId, isPending, problemId])

  function handleSourceFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    void file.text().then((text) => {
      requestId.current = null
      setSource(text)
      setFileName(file.name)
      setRequestError(null)
    }).catch(() => setRequestError('Не удалось прочитать файл с эталонным решением.'))
  }

  async function handleGenerate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!source.trim() || sourceBytes > 65536 || !selectedLanguageId || creating) return
    setCreating(true)
    setRequestError(null)
    requestId.current ??= crypto.randomUUID()
    try {
      const created = await createTestGeneration(api, problemId, {
        requestId: requestId.current,
        languageId: selectedLanguageId,
        source,
        testCount,
        wishes,
      })
      requestId.current = null
      sessionStorage.setItem(storageKey, created.id)
      setGeneration(created)
      setSelectedIds([])
      setLoadError(null)
    } catch (error) {
      setRequestError(errorMessage(error))
    } finally {
      setCreating(false)
    }
  }

  function toggleTest(id: string) {
    setSelectedIds((ids) => ids.includes(id) ? ids.filter((current) => current !== id) : [...ids, id])
  }

  async function handleAccept() {
    if (!generation || selectedIds.length === 0 || accepting) return
    setAccepting(true)
    setRequestError(null)
    try {
      const updated = await acceptGeneratedTests(api, problemId, generation.id, selectedIds)
      setGeneration(updated)
      setSelectedIds([])
      onAccepted()
    } catch (error) {
      setRequestError(errorMessage(error))
    } finally {
      setAccepting(false)
    }
  }

  return (
    <section className="author-section surface" aria-labelledby="test-generation-heading">
      <div className="section-heading-row">
        <h2 id="test-generation-heading">ИИ-генерация тестов</h2>
      </div>
      <p className="muted-copy">ИИ предложит входные данные, а backend запустит эталонное решение и подготовит ожидаемые ответы. Проверьте черновики перед добавлением к закрытым тестам.</p>
      <p className="field-hint">Эталонный исходный код передаётся настроенному ИИ-провайдеру. Не включайте в него секреты или персональные данные.</p>

      <form className="generation-form" onSubmit={(event) => void handleGenerate(event)}>
        <label className="form-field">
          <span className="field-label">Язык эталонного решения</span>
          <select className="text-input" value={selectedLanguageId} onChange={(event) => { requestId.current = null; setLanguageId(event.target.value) }} disabled={creating || isPending} required>
            {languages.map((language) => <option value={language.id} key={language.id}>{language.name}</option>)}
          </select>
        </label>
        <label className="upload-picker">
          <span>{fileName || 'Загрузить эталонный исходный файл'}</span>
          <input type="file" accept=".go,.cpp,.cc,.cxx,.py,.java,.txt,text/plain" disabled={creating || isPending} onChange={handleSourceFile} />
        </label>
        <label className="form-field generation-source-field">
          <span className="field-label">Эталонное решение</span>
          <textarea className="text-input generation-source" value={source} onChange={(event) => { requestId.current = null; setSource(event.target.value); setFileName(''); setRequestError(null) }} maxLength={65536} disabled={creating || isPending} required />
          <span className={sourceBytes > 65536 ? 'field-hint form-error' : 'field-hint'}>{sourceBytes.toLocaleString('ru-RU')} / 65 536 байт UTF-8</span>
        </label>
        <div className="author-form-grid generation-options">
          <label className="form-field">
            <span className="field-label">Количество кандидатов</span>
            <input className="text-input" type="number" min={1} max={20} step={1} value={testCount} onChange={(event) => { requestId.current = null; setTestCount(Number(event.target.value)) }} disabled={creating || isPending} />
          </label>
          <label className="form-field">
            <span className="field-label">Пожелания к тестам (необязательно)</span>
            <input className="text-input" maxLength={4000} value={wishes} onChange={(event) => { requestId.current = null; setWishes(event.target.value) }} disabled={creating || isPending} />
          </label>
        </div>
        {requestError && <Notice title="Не удалось выполнить действие" tone="error" role="alert">{requestError}</Notice>}
        <div className="author-form-actions">
          <Button type="submit" disabled={creating || isPending || languages.length === 0 || !source.trim() || sourceBytes > 65536 || testCount < 1 || testCount > 20}>
            {creating ? 'Ставим в очередь…' : generation ? 'Запустить новую генерацию' : 'Сгенерировать черновики'}
          </Button>
          {generation && <span className="field-hint">Статус: {statusLabel(generation.status)}</span>}
        </div>
      </form>

      {loadError && <Notice title="Не удалось обновить состояние генерации" tone="error" role="alert">{loadError}</Notice>}
      {(generation?.status === 'TEST_GENERATION_STATUS_FAILED' || generation?.status === 'FAILED') && (
        <Notice title="Генерация не завершилась" tone="error" role="alert">
          Не удалось создать или проверить тесты. Попытка не списана. Проверьте эталонное решение и запустите новую генерацию.
        </Notice>
      )}
      {generation?.status === 'TEST_GENERATION_STATUS_DONE' && (
        <div className="generated-test-results">
          <div className="section-heading-row">
            <h3>Черновики тестов</h3>
            <span className="muted-copy">{usableTests.length} пригодных · {generation.tests.length - usableTests.length} отклонено</span>
          </div>
          {generation.tests.length === 0 && <Notice title="Кандидаты не получены" role="status">Запустите новую генерацию с другими пожеланиями.</Notice>}
          {generation.tests.map((test, index) => (
            <article className={`generated-test-card${test.rejectionReason ? ' generated-test-rejected' : ''}`} key={test.id}>
              <div className="generated-test-heading">
                {!test.rejectionReason && <label className="author-check-option">
                  <input type="checkbox" checked={test.isAccepted || selectedIds.includes(test.id)} disabled={test.isAccepted || accepting} onChange={() => toggleTest(test.id)} />
                  <span><strong>Кандидат {index + 1}</strong>{test.isAccepted ? ' · добавлен в задание' : ''}</span>
                </label>}
                {test.rejectionReason && <strong>Кандидат {index + 1} · отклонён</strong>}
              </div>
              {test.explanation && <p className="muted-copy">{test.explanation}</p>}
              {test.rejectionReason ? <p className="generation-rejection">{test.rejectionReason}</p> : (
                <div className="test-output-grid">
                  <div><h4>Входные данные</h4><pre className="result-log">{decodeBytes(test.input)}</pre></div>
                  <div><h4>Ожидаемый вывод эталона</h4><pre className="result-log">{decodeBytes(test.expected)}</pre></div>
                </div>
              )}
            </article>
          ))}
          {pendingTests.length > 0 && <Button onClick={() => void handleAccept()} disabled={accepting || selectedIds.length === 0}>
            {accepting ? 'Добавляем тесты…' : `Добавить выбранные тесты (${selectedIds.length})`}
          </Button>}
        </div>
      )}
    </section>
  )
}
