import { useMemo, useState } from 'react'

type Persona = 'PN' | 'PJ'

type RequiredDocument = {
  code: string
  order: number
  document_type_id?: string
  name?: string
}

type ChecklistResponse = {
  submission_id: string
  items: RequiredDocument[]
}

type CreateSubmissionResponse = {
  submission_id: string
  solicitud_id: string
  checklist_id: string
  idempotent: boolean
}

type UploadCardState = {
  file: File | null
  documentTypeId: string
  status: 'idle' | 'uploading' | 'ok' | 'error'
  message: string
}

const DEFAULT_BASE_URL = 'http://127.0.0.1:3000'
const DEFAULT_UPLOAD_PATH = '/radicacion-write/commands'
const knownSectors = ['Todos', 'Comercio', 'Servicios', 'Manufactura', 'Agro']

function App() {
  const [baseUrl, setBaseUrl] = useState(DEFAULT_BASE_URL)
  const [uploadPath, setUploadPath] = useState(DEFAULT_UPLOAD_PATH)
  const [persona, setPersona] = useState<Persona>('PN')
  const [sector, setSector] = useState('Todos')
  const [subsector, setSubsector] = useState('')
  const [otherSubjects, setOtherSubjects] = useState('')
  const [solicitudId, setSolicitudId] = useState('')
  const [prospectoId, setProspectoId] = useState('')
  const [creditProcessId, setCreditProcessId] = useState('')
  const [submissionId, setSubmissionId] = useState('')
  const [checklistItems, setChecklistItems] = useState<RequiredDocument[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')
  const [uploadCards, setUploadCards] = useState<Record<string, UploadCardState>>({})

  const readableSubjects = useMemo(
    () =>
      otherSubjects
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean),
    [otherSubjects],
  )

  const generatedSolicitud = useMemo(() => crypto.randomUUID(), [])

  const effectiveSolicitudId = solicitudId || generatedSolicitud

  function getItemKey(item: RequiredDocument, index: number) {
    return item.document_type_id || `${item.code}-${item.order}-${index}`
  }

  function normalizeUrl(path: string) {
    const safeBase = baseUrl.replace(/\/$/, '')
    const safePath = path.startsWith('/') ? path : `/${path}`
    return `${safeBase}${safePath}`
  }

  function getUploadEndpoint() {
    return normalizeUrl(uploadPath)
  }

  async function createSubmission() {
    setIsLoading(true)
    setError('')

    try {
      const endpoint = normalizeUrl('/radicacion-write/commands')
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          intent: 'CreateSubmission',
          payload: {
            solicitud_id: effectiveSolicitudId,
            persona,
            sector,
            subsector: subsector.trim() || undefined,
            other_subjects: readableSubjects,
          },
        }),
      })

      if (!response.ok) {
        const text = await response.text()
        throw new Error(`CreateSubmission failed (${response.status}): ${text}`)
      }

      const data = (await response.json()) as CreateSubmissionResponse
      setSolicitudId(data.solicitud_id)
      setSubmissionId(data.submission_id)

      const queryUrl = `${normalizeUrl('/radicacion-read/queries/required_documents_for_submission')}?submission_id=${encodeURIComponent(data.submission_id)}`
      const checklistResponse = await fetch(queryUrl)
      if (!checklistResponse.ok) {
        const text = await checklistResponse.text()
        throw new Error(`Checklist query failed (${checklistResponse.status}): ${text}`)
      }

      const checklist = (await checklistResponse.json()) as ChecklistResponse
      const sorted = [...checklist.items].sort((a, b) => a.order - b.order)
      setChecklistItems(sorted)

      const cards = sorted.reduce<Record<string, UploadCardState>>((acc, item, index) => {
        const key = getItemKey(item, index)
        acc[key] = {
          file: null,
          documentTypeId: item.document_type_id || '',
          status: 'idle',
          message: '',
        }
        return acc
      }, {})

      setUploadCards(cards)
      setProspectoId((current) => current || data.solicitud_id)
      setCreditProcessId((current) => current || data.submission_id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unexpected error')
    } finally {
      setIsLoading(false)
    }
  }

  function updateCard(itemKey: string, update: Partial<UploadCardState>) {
    setUploadCards((current) => ({
      ...current,
      [itemKey]: {
        ...current[itemKey],
        ...update,
      },
    }))
  }

  function fileToBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        const value = String(reader.result || '')
        const commaIndex = value.indexOf(',')
        if (commaIndex === -1) {
          resolve(value)
          return
        }
        resolve(value.slice(commaIndex + 1))
      }
      reader.onerror = () => reject(new Error('Could not read file in Base64'))
      reader.readAsDataURL(file)
    })
  }

  async function uploadDocument(item: RequiredDocument, index: number) {
    const itemKey = getItemKey(item, index)
    const card = uploadCards[itemKey]

    if (!card?.file) {
      updateCard(itemKey, { status: 'error', message: 'Select a file first.' })
      return
    }

    if (!prospectoId || !creditProcessId || !card.documentTypeId) {
      updateCard(itemKey, {
        status: 'error',
        message: 'prospecto_id, credit_process_id and document_type_id are required.',
      })
      return
    }

    updateCard(itemKey, { status: 'uploading', message: '' })

    try {
      const file_base64 = await fileToBase64(card.file)

      const response = await fetch(getUploadEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command_type: 'SaveDocument',
          prospecto_id: prospectoId,
          credit_process_id: creditProcessId,
          document_type_id: card.documentTypeId,
          original_filename: card.file.name,
          file_base64,
        }),
      })

      if (!response.ok) {
        const text = await response.text()
        throw new Error(`Upload failed (${response.status}): ${text}`)
      }

      updateCard(itemKey, { status: 'ok', message: 'Document uploaded.' })
    } catch (err) {
      updateCard(itemKey, {
        status: 'error',
        message: err instanceof Error ? err.message : 'Unexpected upload error',
      })
    }
  }

  return (
    <main className="app-shell">
      <header className="top">
        <p className="eyebrow">radicacion test app</p>
        <h1>Create submission and upload required documents</h1>
        <p className="lead">
          This UI reproduces the Postman flow and prepares upload commands with the
          <strong> SaveDocumentCommand </strong>
          contract.
        </p>
      </header>

      <section className="panel">
        <h2>Connection</h2>
        <div className="grid two-col">
          <label>
            Base URL
            <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
          </label>
          <label>
            Upload command path
            <input value={uploadPath} onChange={(e) => setUploadPath(e.target.value)} />
          </label>
        </div>
      </section>

      <section className="panel">
        <h2>Step 1: Create submission</h2>
        <div className="grid two-col">
          <label>
            Persona
            <select value={persona} onChange={(e) => setPersona(e.target.value as Persona)}>
              <option value="PN">PN</option>
              <option value="PJ">PJ</option>
            </select>
          </label>
          <label>
            Sector
            <select value={sector} onChange={(e) => setSector(e.target.value)}>
              {knownSectors.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <label>
            Solicitud ID (optional)
            <input
              value={solicitudId}
              onChange={(e) => setSolicitudId(e.target.value)}
              placeholder={generatedSolicitud}
            />
          </label>
          <label>
            Subsector
            <input value={subsector} onChange={(e) => setSubsector(e.target.value)} />
          </label>
        </div>

        <label>
          Other subjects (comma separated)
          <textarea
            value={otherSubjects}
            onChange={(e) => setOtherSubjects(e.target.value)}
            placeholder="Independientes, pensionados, exportadores"
          />
        </label>

        <button type="button" onClick={createSubmission} disabled={isLoading}>
          {isLoading ? 'Creating...' : 'Create submission + load checklist'}
        </button>

        {error && <p className="error">{error}</p>}

        {submissionId && (
          <div className="metadata">
            <p>
              <strong>submission_id:</strong> {submissionId}
            </p>
            <p>
              <strong>solicitud_id:</strong> {effectiveSolicitudId}
            </p>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Step 2: Submission checklist</h2>
        <p className="muted">
          Cards are generated from
          {' '}
          <code>GET /radicacion-read/queries/required_documents_for_submission</code>.
        </p>

        <div className="grid two-col">
          <label>
            prospecto_id
            <input
              value={prospectoId}
              onChange={(e) => setProspectoId(e.target.value)}
              placeholder="UUID"
            />
          </label>
          <label>
            credit_process_id
            <input
              value={creditProcessId}
              onChange={(e) => setCreditProcessId(e.target.value)}
              placeholder="UUID"
            />
          </label>
        </div>

        {checklistItems.length === 0 && (
          <p className="muted">No checklist items yet. Create a submission first.</p>
        )}

        <div className="cards">
          {checklistItems.map((item, index) => {
            const itemKey = getItemKey(item, index)
            const card = uploadCards[itemKey]

            return (
              <article key={itemKey} className="card">
                <div className="card-head">
                  <p className="chip">Order {item.order}</p>
                  <h3>{item.name || item.code}</h3>
                  <p className="muted">code: {item.code}</p>
                </div>

                <label>
                  document_type_id
                  <input
                    value={card?.documentTypeId || ''}
                    onChange={(e) =>
                      updateCard(itemKey, { documentTypeId: e.target.value, status: 'idle', message: '' })
                    }
                    placeholder="UUID"
                  />
                </label>

                <label>
                  File
                  <input
                    type="file"
                    onChange={(e) => {
                      const selected = e.target.files?.[0] || null
                      updateCard(itemKey, { file: selected, status: 'idle', message: '' })
                    }}
                  />
                </label>

                <button
                  type="button"
                  onClick={() => void uploadDocument(item, index)}
                  disabled={!card || card.status === 'uploading'}
                >
                  {card?.status === 'uploading' ? 'Uploading...' : 'Upload document'}
                </button>

                {card?.message && (
                  <p className={card.status === 'ok' ? 'success' : 'error'}>{card.message}</p>
                )}
              </article>
            )
          })}
        </div>
      </section>
    </main>
  )
}

export default App
