import React, { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { api } from './api.js'
import './style.css'

const DocumentPage = lazy(() => import('./document.jsx'))
const relativeTime = new Intl.RelativeTimeFormat('en', { numeric: 'always' })

function editedTime(timestamp) {
  const date = new Date(timestamp.replace(' ', 'T') + 'Z')
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000))
  if (minutes === 0) return 'Edited just now'
  for (const [unit, size] of [['year', 525600], ['month', 43200], ['day', 1440], ['hour', 60], ['minute', 1]]) {
    if (minutes >= size) return 'Edited ' + relativeTime.format(-Math.floor(minutes / size), unit)
  }
}

const identities = [
  { email: 'alice@ajaia.test', name: 'Alice Owner' },
  { email: 'bob@ajaia.test', name: 'Bob Reviewer' },
  { email: 'carol@ajaia.test', name: 'Carol Editor' }
]
function App() {
  const [user, setUser] = useState(undefined)
  const [path, setPath] = useState(location.pathname)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => setError(''), 6000)
    return () => clearTimeout(timer)
  }, [error])
  const flush = useRef(null)
  const currentPath = useRef(path)
  currentPath.current = path

  useEffect(() => {
    api('/me').then(setUser).catch(err => {
      setUser(null)
      if (err.status !== 401) setError(err.message)
    })
    const onPop = async () => {
      const next = location.pathname
      if (flush.current && !await flush.current()) {
        history.pushState(null, '', currentPath.current)
        return
      }
      setPath(next)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  async function navigate(next) {
    if (flush.current && !await flush.current()) return
    if (location.pathname !== next) history.pushState(null, '', next)
    setPath(next)
  }

  async function signIn(email) {
    try {
      setError('')
      setUser(await api('/login', 'POST', { email }))
    } catch (err) {
      setError(err.message)
    }
  }

  async function switchUser() {
    try {
      if (flush.current && !await flush.current()) return
      await api('/logout', 'POST')
      setUser(null)
      setError('')
      history.replaceState(null, '', '/')
      setPath('/')
    } catch (err) {
      setError(err.message)
    }
  }

  const id = /^\/doc\/(\d+)\/?$/.exec(path)?.[1]
  return <>
    <header className="topbar">
      <a href="/" className="brand" onClick={event => { event.preventDefault(); navigate('/') }}>
        <span className="logo" aria-hidden="true">▤</span> Ajaia Docs
      </a>
      {user && <div className="account">
        <span>{user.name}</span>
        <button data-testid="switch-user" onClick={switchUser}>Switch user</button>
      </div>}
    </header>
    {error && <aside className="toast" role="alert">{error}<button aria-label="Dismiss error" onClick={() => setError('')}>×</button></aside>}
    {user === undefined ? <main className="message">Loading…</main> : !user ? (
      <main className="login panel">
        <h1>Sign in as</h1>
        {identities.map(person => (
          <button key={person.email} className="identity" data-testid={'login-user-' + person.email} onClick={() => signIn(person.email)}>
            <span className="avatar" aria-hidden="true">{person.name[0]}</span>
            <span><strong>{person.name}</strong><small>{person.email}</small></span>
          </button>
        ))}
      </main>
    ) : id ? <Suspense fallback={<main className="message">Loading document…</main>}>
      <DocumentPage key={id} id={id} user={user} navigate={navigate} setError={setError} flush={flush} />
    </Suspense>
      : <Dashboard navigate={navigate} setError={setError} />}
  </>
}

function Dashboard({ navigate, setError }) {
  const [docs, setDocs] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    api('/docs').then(data => { if (active) setDocs(data) })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [setError])

  async function create(path, body) {
    setBusy(true)
    try {
      const doc = await api(path, 'POST', body)
      await navigate('/doc/' + doc.id)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function remove(doc) {
    if (!confirm('Delete “' + doc.title + '”?')) return
    try {
      await api('/docs/' + doc.id, 'DELETE')
      setDocs(current => ({ ...current, owned: current.owned.filter(item => item.id !== doc.id) }))
    } catch (err) {
      setError(err.message)
    }
  }

  return <main className="dashboard">
    <div className="dashboard-head">
      <h1>Documents</h1>
      <div className="actions">
        <button className="primary" data-testid="new-doc" disabled={busy} onClick={() => create('/docs')}>New document</button>
        <label className="button upload">
          Import file
          <input data-testid="import-input" type="file" accept=".txt,.md,.docx" disabled={busy} onChange={event => {
            const file = event.target.files[0]
            event.target.value = ''
            if (!file) return
            const form = new FormData()
            form.append('file', file)
            create('/docs/import', form)
          }} />
        </label>
        <small>Supports .txt, .md, .docx up to 2 MB</small>
      </div>
    </div>
    {[['owned', 'Owned by me'], ['shared', 'Shared with me']].map(([key, label]) => (
      <section key={key}>
        <h2>{label}</h2>
        <ul className="doc-list panel" data-testid={key + '-list'}>
          {!docs ? <li className="empty">Loading documents…</li> : !docs[key].length ?
            <li className="empty">{key === 'owned' ? 'No documents yet' : 'Nothing shared with you yet'}</li> :
            docs[key].map(doc => <li key={doc.id} className="doc-row">
              <a href={'/doc/' + doc.id} onClick={event => { event.preventDefault(); navigate('/doc/' + doc.id) }}>
                <span className="file-icon" aria-hidden="true">▤</span>
                <span>
                  <strong>{doc.title}</strong>
                  <small>{key === 'shared' && doc.owner_name + ' · '}{editedTime(doc.updated_at)}</small>
                </span>
              </a>
              {key === 'shared' ? <span className="badge">{doc.role}</span> :
                <button aria-label={'Delete ' + doc.title} onClick={() => remove(doc)}>Delete</button>}
            </li>)}
        </ul>
      </section>
    ))}
  </main>
}

createRoot(document.getElementById('root')).render(<App />)
