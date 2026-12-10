import React, { useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Underline from '@tiptap/extension-underline'
import { api } from './api.js'

const extensions = [
  StarterKit.configure({
    underline: false,
    strike: false,
    horizontalRule: false,
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false }
  }),
  Underline
]

function BackLink({ navigate }) {
  return <a className="back" href="/" onClick={event => { event.preventDefault(); navigate('/') }}>← Back to documents</a>
}

export default function DocumentPage({ id, user, navigate, setError, flush }) {
  const [doc, setDoc] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    api('/docs/' + id).then(data => { if (active) setDoc(data) })
      .catch(err => { if (active) { setFailed(true); setError(err.message) } })
    return () => { active = false }
  }, [id, setError])
  if (!doc) return <main className="document"><BackLink navigate={navigate} /><p>{failed ? 'Document unavailable.' : 'Loading document…'}</p></main>
  return <DocumentEditor doc={doc} user={user} navigate={navigate} setError={setError} flush={flush} />
}

function useAutosave(id, setError) {
  const [status, setStatus] = useState('All changes saved')
  const queue = useRef({ pending: {}, timer: null, request: null, active: true })

  async function save() {
    const state = queue.current
    clearTimeout(state.timer)
    if (state.request) {
      if (!await state.request) return false
      return save()
    }
    if (!Object.keys(state.pending).length) return true
    const changes = state.pending
    state.pending = {}
    setStatus('Saving...')
    state.request = api('/docs/' + id, 'PATCH', changes).then(() => {
      if (state.active && !Object.keys(state.pending).length) setStatus('All changes saved')
      return true
    }).catch(err => {
      state.pending = { ...changes, ...state.pending }
      if (state.active) {
        if (err.status >= 400 && err.status < 500) {
          setStatus('Save failed')
          setError(err.message)
        } else {
          setStatus('Save failed - retrying')
          clearTimeout(state.timer)
          state.timer = setTimeout(save, 2000)
        }
      }
      return false
    }).finally(() => { state.request = null })
    return state.request
  }

  function enqueue(changes, delay = 800) {
    const state = queue.current
    Object.assign(state.pending, changes)
    setStatus('Saving...')
    clearTimeout(state.timer)
    state.timer = setTimeout(save, delay)
  }

  useEffect(() => {
    const state = queue.current
    state.active = true
    const onUnload = event => {
      if (state.request || Object.keys(state.pending).length) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', onUnload)
    return () => {
      state.active = false
      clearTimeout(state.timer)
      window.removeEventListener('beforeunload', onUnload)
    }
  }, [])

  return { status, enqueue, save }
}

const controls = [
  ['bold', 'Bold', 'bold', 'toggleBold'],
  ['italic', 'Italic', 'italic', 'toggleItalic'],
  ['underline', 'Underline', 'underline', 'toggleUnderline'],
  ['h1', 'H1', 'heading', 'toggleHeading', { level: 1 }],
  ['h2', 'H2', 'heading', 'toggleHeading', { level: 2 }],
  ['paragraph', 'Paragraph', 'paragraph', 'setParagraph'],
  ['bullet-list', 'Bullet list', 'bulletList', 'toggleBulletList'],
  ['numbered-list', 'Numbered list', 'orderedList', 'toggleOrderedList'],
  ['undo', 'Undo', null, 'undo'],
  ['redo', 'Redo', null, 'redo']
]

function DocumentEditor({ doc, user, navigate, setError, flush }) {
  const [title, setTitle] = useState(doc.title)
  const committedTitle = useRef(doc.title)
  const [shareOpen, setShareOpen] = useState(false)
  const [shares, setShares] = useState(doc.shares || [])
  const [exportOpen, setExportOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const operation = useRef(false)
  const path = '/docs/' + doc.id
  const editable = doc.role !== 'viewer'
  const { status, enqueue, save } = useAutosave(doc.id, setError)
  const editor = useEditor({
    extensions, content: doc.content_html, editable,
    shouldRerenderOnTransaction: true,
    onUpdate: ({ editor }) => enqueue({ content_html: editor.getHTML() })
  })

  function commitTitle() {
    const trimmed = title.trim()
    if (!trimmed || trimmed.length > 200) {
      setError('Title must be 1 to 200 characters.')
      setTitle(committedTitle.current)
      return
    }
    setTitle(trimmed)
    if (trimmed !== committedTitle.current) {
      committedTitle.current = trimmed
      enqueue({ title: trimmed }, 0)
    }
  }

  async function afterSave(action, reportError = setError) {
    if (!editor || operation.current) return
    operation.current = true
    setBusy(true)
    editor.setEditable(false, false)
    try {
      if (editable) {
        commitTitle()
        if (!await save()) throw new Error('Save the document before continuing.')
      }
      await action()
    } catch (err) {
      reportError(err.message)
    } finally {
      operation.current = false
      editor.setEditable(editable, false)
      setBusy(false)
    }
  }

  function download(format) {
    setExportOpen(false)
    afterSave(() => {
      const link = document.createElement('a')
      link.href = '/api' + path + '/export?format=' + format
      link.download = ''
      link.click()
    })
  }

  function applyDocument(updated) {
    committedTitle.current = updated.title
    setTitle(updated.title)
    editor.commands.setContent(updated.content_html, { emitUpdate: false })
  }

  function importFile(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    const form = new FormData()
    form.append('file', file)
    afterSave(async () => applyDocument(await api(path + '/import', 'POST', form)))
  }

  useEffect(() => {
    const previous = document.title
    document.title = title.trim() || committedTitle.current
    return () => { document.title = previous }
  }, [title])

  useEffect(() => {
    if (!editable) return
    async function saveNow() {
      if (operation.current) return false
      commitTitle()
      return save()
    }
    flush.current = saveNow
    const onKey = event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        saveNow()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      flush.current = null
      window.removeEventListener('keydown', onKey)
    }
  }, [title, editable])

  const words = editor?.getText().match(/\S+/g)?.length || 0

  return <main className="document">
    <div className="document-head">
      <BackLink navigate={navigate} />
      <div className="title-row">
        <input aria-label="Document title" data-testid="doc-title" readOnly={!editable || busy} value={title}
          onChange={event => setTitle(event.target.value)} onBlur={editable ? commitTitle : undefined}
          onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} />
        {editable && <span className="save-status" role="status" data-testid="save-status">{status}</span>}
        {doc.role === 'owner' ? <button className="primary" data-testid="share-button" disabled={busy} onClick={() => setShareOpen(true)}>Share</button> :
          <span className="badge">Shared by {doc.owner_name}</span>}
      </div>
      <div className="actions document-actions">
        <div className="export-control" onKeyDown={event => {
          if (event.key === 'Escape' && exportOpen) {
            setExportOpen(false)
            event.currentTarget.querySelector('button').focus()
          }
        }} onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setExportOpen(false)
        }}>
          <button data-testid="export-button" aria-expanded={exportOpen} disabled={busy || !editor}
            onClick={() => setExportOpen(open => !open)}>Export</button>
          {exportOpen && <div className="export-options panel">
            <button data-testid="export-md" onClick={() => download('md')}>Markdown (.md)</button>
            <button data-testid="export-html" onClick={() => download('html')}>HTML (.html)</button>
          </div>}
        </div>
        <button data-testid="history-button" disabled={busy || !editor}
          onClick={() => afterSave(() => setHistoryOpen(true))}>History</button>
        {editable && <label className="button upload">
          Import file
          <input data-testid="import-into-doc" aria-label="Import file" type="file"
            accept=".txt,.md,.docx" disabled={busy || !editor} onChange={importFile} />
        </label>}
      </div>
      {!editable && <div className="view-banner">View only - shared by {doc.owner_name}</div>}
      {editable && editor && <div className="toolbar" role="group" aria-label="Formatting">
        {controls.map(([id, label, mark, command, attrs]) => <button key={id} data-testid={'toolbar-' + id}
          aria-pressed={mark ? editor.isActive(mark, attrs) : undefined}
          disabled={busy || !editor.can().chain()[command](attrs).run()}
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus()[command](attrs).run()}>{label}</button>)}
      </div>}
    </div>
    <EditorContent editor={editor} data-testid="editor" className="paper" />
    <footer className="document-footer muted">{words} {words === 1 ? 'word' : 'words'}</footer>
    {historyOpen && <HistoryPanel path={path + '/versions'} editable={editable} busy={busy}
      close={() => setHistoryOpen(false)} restore={(versionId, reportError) => afterSave(async () => {
        applyDocument(await api(path + '/versions/' + versionId + '/restore', 'POST'))
        setHistoryOpen(false)
      }, reportError)} />}
    {shareOpen && <ShareDialog docId={doc.id} user={user} shares={shares} setShares={setShares} close={() => setShareOpen(false)} />}
  </main>
}

function HistoryPanel({ path, editable, busy, close, restore }) {
  const dialog = useRef(null)
  const [versions, setVersions] = useState(null)
  const [selected, setSelected] = useState(null)
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    dialog.current.showModal()
    api(path).then(setVersions).catch(err => setError(err.message))
  }, [path])

  useEffect(() => {
    if (!selected) return
    let active = true
    api(path + '/' + selected.id).then(data => {
      if (active) setPreview(data)
    }).catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [path, selected])

  return <dialog className="history-panel" ref={dialog} onClose={close} aria-labelledby="history-heading"
    onCancel={event => { if (busy) event.preventDefault() }}>
    <div className="dialog-head">
      <h2 id="history-heading">Version history</h2>
      <button aria-label="Close history" disabled={busy} onClick={() => dialog.current.close()}>×</button>
    </div>
    {error && <p role="alert" className="inline-error">{error}</p>}
    {!versions && !error && <p className="muted">Loading versions…</p>}
    {versions?.length === 0 && <p className="muted">No versions yet.</p>}
    <ul className="version-list">
      {versions?.map(entry => <li key={entry.id} data-testid="version-item">
        <div>
          <time dateTime={entry.created_at}>{new Date(entry.created_at).toLocaleString()}</time>
          <small>{entry.author_name}</small>
        </div>
        <div className="actions">
          <button aria-pressed={selected?.id === entry.id} disabled={busy} onClick={() => {
            if (selected?.id === entry.id && !error) return
            setError('')
            setSelected({ id: entry.id })
          }}>Preview</button>
          {editable && <button data-testid="version-restore" disabled={busy} onClick={() => {
            setError('')
            restore(entry.id, setError)
          }}>Restore</button>}
        </div>
      </li>)}
    </ul>
    {selected && (preview?.id === selected.id ? <section className="version-preview paper">
      <h3>{preview.title}</h3>
      <div dangerouslySetInnerHTML={{ __html: preview.content_html }} />
    </section> : !error && <p className="muted">Loading preview…</p>)}
  </dialog>
}

function ShareDialog({ docId, user, shares, setShares, close }) {
  const dialog = useRef(null)
  const [users, setUsers] = useState([])
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('editor')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    dialog.current.showModal()
    api('/users').then(people => setUsers(people.filter(person => person.id !== user.id)))
      .catch(err => setError(err.message))
  }, [user.id])

  async function change(method, userId) {
    setBusy(true)
    setError('')
    try {
      const path = '/docs/' + docId + '/shares'
      const result = method === 'POST' ? await api(path, method, { email, role }) :
        await api(path + '/' + userId, method)
      setShares(result.shares)
      if (method === 'POST') setEmail('')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return <dialog ref={dialog} onClose={close} aria-labelledby="share-heading">
    <div className="dialog-head">
      <h2 id="share-heading">Share document</h2>
      <button aria-label="Close sharing" onClick={() => dialog.current.close()}>×</button>
    </div>
    <form className="share-form" onSubmit={event => { event.preventDefault(); change('POST') }}>
      <label>Person
        <select data-testid="share-user-select" required value={email} onChange={event => setEmail(event.target.value)}>
          <option value="">Select a person</option>
          {users.map(person => <option key={person.id} value={person.email}>{person.name}</option>)}
        </select>
      </label>
      <label>Role
        <select data-testid="share-role-select" value={role} onChange={event => setRole(event.target.value)}>
          <option value="editor">Editor</option>
          <option value="viewer">Viewer</option>
        </select>
      </label>
      <button className="primary" data-testid="share-add" disabled={busy || !email}>Add</button>
    </form>
    {error && <p role="alert" className="inline-error">{error}</p>}
    <h3>People with access</h3>
    {!shares.length && <p className="muted">Only you have access.</p>}
    <ul className="share-list">
      {shares.map(person => <li key={person.user_id}>
        <span><strong>{person.name}</strong><small>{person.email}</small></span>
        <span className="badge">{person.role}</span>
        <button disabled={busy} onClick={() => change('DELETE', person.user_id)}>Remove</button>
      </li>)}
    </ul>
  </dialog>
}
