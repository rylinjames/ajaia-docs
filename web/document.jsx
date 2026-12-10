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

  useEffect(() => {
    if (!editable) return
    async function saveNow() {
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

  return <main className="document">
    <div className="document-head">
      <BackLink navigate={navigate} />
      <div className="title-row">
        <input aria-label="Document title" data-testid="doc-title" readOnly={!editable} value={title}
          onChange={event => setTitle(event.target.value)} onBlur={editable ? commitTitle : undefined}
          onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} />
        {editable && <span className="save-status" role="status" data-testid="save-status">{status}</span>}
        {doc.role === 'owner' ? <button className="primary" data-testid="share-button" onClick={() => setShareOpen(true)}>Share</button> :
          <span className="badge">Shared by {doc.owner_name}</span>}
      </div>
      {!editable && <div className="view-banner">View only - shared by {doc.owner_name}</div>}
      {editable && editor && <div className="toolbar" role="group" aria-label="Formatting">
        {controls.map(([id, label, mark, command, attrs]) => <button key={id} data-testid={'toolbar-' + id}
          aria-pressed={mark ? editor.isActive(mark, attrs) : undefined}
          disabled={!editor.can().chain()[command](attrs).run()}
          onMouseDown={event => event.preventDefault()}
          onClick={() => editor.chain().focus()[command](attrs).run()}>{label}</button>)}
      </div>}
    </div>
    <EditorContent editor={editor} data-testid="editor" className="paper" />
    {shareOpen && <ShareDialog docId={doc.id} user={user} shares={shares} setShares={setShares} close={() => setShareOpen(false)} />}
  </main>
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
