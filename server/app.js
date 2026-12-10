import express from 'express'
import cookieParser from 'cookie-parser'
import multer from 'multer'
import { marked } from 'marked'
import mammoth from 'mammoth'
import sanitizeHtml from 'sanitize-html'
import TurndownService from 'turndown'
import { basename, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openDb } from './db.js'

const webDist = fileURLToPath(new URL('../web-dist/', import.meta.url))
const maxFileSize = 2 * 1024 * 1024
const upload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: 'utf8',
  limits: { fileSize: maxFileSize + 1, files: 1 }
})
const cookie = { signed: true, httpOnly: true, sameSite: 'lax' }
const defaultTitle = 'Untitled document'
const turndown = new TurndownService({ headingStyle: 'atx' })
const fail = (res, status, error) => res.status(status).json({ error })
const clean = html => sanitizeHtml(html, {
  allowedTags: ['p', 'h1', 'h2', 'h3', 'strong', 'b', 'em', 'i', 'u', 'ul', 'ol', 'li', 'br', 'blockquote', 'code', 'pre', 'a'],
  allowedAttributes: { a: ['href'] }
})

function readTitle(value) {
  if (typeof value !== 'string') return null
  const title = value.trim()
  return title.length > 0 && title.length <= 200 ? title : null
}

export function createApp({ dbPath, versionIntervalMs = 60_000 }) {
  const db = openDb(dbPath)
  const app = express()
  app.locals.db = db
  app.use(express.json({ limit: '7mb' }))
  app.use(cookieParser(process.env.SESSION_SECRET || 'dev-secret'))
  const userByEmail = db.prepare('SELECT * FROM users WHERE email = ?')
  const userById = db.prepare('SELECT * FROM users WHERE id = ?')
  const list = db.prepare(`
    SELECT d.id, d.title, d.updated_at, u.name AS owner_name,
      CASE WHEN d.owner_id = @uid THEN 'owner' ELSE s.role END AS role
    FROM documents d JOIN users u ON u.id = d.owner_id
    LEFT JOIN document_shares s ON s.document_id = d.id AND s.user_id = @uid
    WHERE d.owner_id = @uid OR s.role IS NOT NULL
    ORDER BY d.updated_at DESC, d.id DESC
  `)
  const accessible = db.prepare(`
    SELECT d.*, u.name AS owner_name,
      CASE WHEN d.owner_id = @uid THEN 'owner' ELSE s.role END AS role
    FROM documents d JOIN users u ON u.id = d.owner_id
    LEFT JOIN document_shares s ON s.document_id = d.id AND s.user_id = @uid
    WHERE d.id = @id AND (d.owner_id = @uid OR s.role IS NOT NULL)
  `)
  const shares = db.prepare(`
    SELECT u.id AS user_id, u.email, u.name, s.role, s.created_at
    FROM document_shares s JOIN users u ON u.id = s.user_id
    WHERE s.document_id = ? ORDER BY u.name
  `)
  const create = db.prepare('INSERT INTO documents (title, content_html, owner_id) VALUES (?, ?, ?)')
  const update = db.prepare(`
    UPDATE documents SET title = ?, content_html = ?, updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now')
    WHERE id = ?
  `)
  const snapshot = db.prepare(`
    INSERT INTO document_versions (document_id, title, content_html, created_by, created_at)
    VALUES (?, ?, ?, ?, ?)
  `)
  const latestVersion = db.prepare(`
    SELECT created_at FROM document_versions WHERE document_id = ? ORDER BY id DESC LIMIT 1
  `)
  const versions = db.prepare(`
    SELECT v.id, v.title, v.created_at, v.created_by, u.name AS author_name
    FROM document_versions v JOIN users u ON u.id = v.created_by
    WHERE v.document_id = ? ORDER BY v.id DESC LIMIT 50
  `)
  const version = db.prepare(`
    SELECT id, title, content_html FROM document_versions WHERE document_id = ? AND id = ?
  `)

  function saveSnapshot(doc, userId, now) {
    snapshot.run(doc.id, doc.title, doc.content_html, userId, new Date(now).toISOString())
  }
  function saveDocument(req, title, html) {
    if (html !== req.doc.content_html) {
      const latest = latestVersion.get(req.doc.id)
      const now = Date.now()
      if (!latest || now - Date.parse(latest.created_at) >= versionIntervalMs) {
        saveSnapshot(req.doc, req.user.id, now)
      }
    }
    update.run(title, html, req.doc.id)
  }
  function writeDoc(handler) {
    const write = db.transaction(req => {
      const params = { id: req.params.id, uid: req.user.id }
      req.doc = accessible.get(params)
      if (!req.doc) return { status: 404, error: 'Document not found.' }
      if (req.doc.role === 'viewer') return { status: 403, error: 'Viewers cannot edit documents.' }
      return handler(req) || { doc: withShares(accessible.get(params)) }
    })
    return (req, res) => {
      const { status, error, doc } = write.immediate(req)
      return error ? fail(res, status, error) : res.json(doc)
    }
  }

  function authenticate(req, res, next) {
    const uid = req.signedCookies.uid
    req.user = uid ? userById.get(uid) : null
    if (!req.user) return fail(res, 401, 'Sign in to continue.')
    next()
  }
  function loadDoc(req, res, next) {
    req.doc = accessible.get({ id: req.params.id, uid: req.user.id })
    if (!req.doc) return fail(res, 404, 'Document not found.')
    next()
  }
  function ownerOnly(req, res, next) {
    if (req.doc.role !== 'owner') return fail(res, 403, 'Only the owner can do that.')
    next()
  }
  function editorOnly(req, res, next) {
    if (req.doc.role === 'viewer') return fail(res, 403, 'Viewers cannot edit documents.')
    next()
  }
  function withShares(doc) {
    return doc.role === 'owner' ? { ...doc, shares: shares.all(doc.id) } : doc
  }
  function insertDoc(res, uid, title, html) {
    const { lastInsertRowid: id } = create.run(title, html, uid)
    return res.status(201).json(withShares(accessible.get({ id, uid })))
  }

  app.get('/api/health', (_req, res) => res.json({ ok: true }))
  app.post('/api/login', (req, res) => {
    const email = req.body?.email
    const user = typeof email === 'string' && userByEmail.get(email.trim().toLowerCase())
    if (!user) return fail(res, 404, 'User not found.')
    res.cookie('uid', String(user.id), cookie).json(user)
  })
  app.post('/api/logout', (_req, res) => res.clearCookie('uid', cookie).json({ ok: true }))
  app.get('/api/me', authenticate, (req, res) => res.json(req.user))
  app.get('/api/users', authenticate, (_req, res) => {
    res.json(db.prepare('SELECT * FROM users ORDER BY id').all())
  })

  const docs = express.Router()
  app.use('/api/docs', authenticate, docs)
  docs.get('/', (req, res) => {
    const rows = list.all({ uid: req.user.id })
    res.json({
      owned: rows.filter(doc => doc.role === 'owner'),
      shared: rows.filter(doc => doc.role !== 'owner')
    })
  })
  docs.post('/', (req, res) => {
    const title = req.body?.title === undefined ? defaultTitle : readTitle(req.body.title)
    if (!title) return fail(res, 400, 'Title must be 1 to 200 characters.')
    insertDoc(res, req.user.id, title, '')
  })
  async function convertUpload(req, res, next) {
    if (!req.file) return fail(res, 400, 'Choose a file to import.')
    if (req.file.size > maxFileSize) return fail(res, 413, 'Files must be 2 MB or smaller.')
    const filename = basename(req.file.originalname)
    const extension = extname(filename)
    let html
    switch (extension.toLowerCase()) {
      case '.txt': {
        const escaped = req.file.buffer.toString('utf8').replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;').replaceAll('>', '&gt;')
        html = '<p>' + escaped.replace(/\r\n|\r|\n/g, '<br>') + '</p>'
        break
      }
      case '.md':
        html = marked.parse(req.file.buffer.toString('utf8'))
        break
      case '.docx':
        try {
          html = (await mammoth.convertToHtml({ buffer: req.file.buffer }, {
            convertImage: mammoth.images.imgElement(() => ({}))
          })).value
        } catch {
          return fail(res, 400, 'This .docx file could not be read.')
        }
        break
      default:
        return fail(res, 400, 'Unsupported file type. Use .txt, .md, or .docx.')
    }
    req.imported = {
      title: filename.slice(0, -extension.length).trim().slice(0, 200) || defaultTitle,
      html: clean(html)
    }
    next()
  }
  docs.post('/import', upload.single('file'), convertUpload, (req, res) => {
    insertDoc(res, req.user.id, req.imported.title, req.imported.html)
  })
  docs.get('/:id', loadDoc, (req, res) => res.json(withShares(req.doc)))
  docs.get('/:id/export', loadDoc, (req, res) => {
    const { format } = req.query
    if (format !== 'md' && format !== 'html') return fail(res, 400, 'Choose md or html.')
    const stem = req.doc.title.normalize('NFKD').replace(/\p{Mark}/gu, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 100).replace(/^-+|-+$/g, '')
    const filename = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(stem) ? 'doc-' + stem : stem || 'document'
    res.attachment(filename + '.' + format)
    if (format === 'md') return res.type('text/markdown').send(turndown.turndown(req.doc.content_html))
    const title = req.doc.title.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${req.doc.content_html}</body></html>`)
  })
  docs.get('/:id/versions', loadDoc, (req, res) => {
    res.json(versions.all(req.doc.id))
  })
  docs.get('/:id/versions/:versionId', loadDoc, (req, res) => {
    const entry = version.get(req.doc.id, req.params.versionId)
    if (!entry) return fail(res, 404, 'Version not found.')
    res.json(entry)
  })
  docs.post('/:id/versions/:versionId/restore', writeDoc(req => {
    const entry = version.get(req.doc.id, req.params.versionId)
    if (!entry) return { status: 404, error: 'Version not found.' }
    saveSnapshot(req.doc, req.user.id, Date.now())
    update.run(entry.title, entry.content_html, req.doc.id)
  }))
  docs.post('/:id/import', loadDoc, editorOnly, upload.single('file'), convertUpload, writeDoc(req => {
    if (req.imported.html) saveDocument(req, req.doc.title, req.doc.content_html + req.imported.html)
  }))
  docs.patch('/:id', writeDoc(req => {
    const { title, content_html: html } = req.body ?? {}
    const nextTitle = title === undefined ? req.doc.title : readTitle(title)
    if (!nextTitle) return { status: 400, error: 'Title must be 1 to 200 characters.' }
    if (html !== undefined && (typeof html !== 'string' || Buffer.byteLength(html) > 1024 * 1024)) {
      return { status: 400, error: 'Content must be HTML up to 1 MB.' }
    }
    if (title !== undefined || html !== undefined) {
      saveDocument(req, nextTitle, html === undefined ? req.doc.content_html : clean(html))
    }
  }))
  docs.delete('/:id', loadDoc, ownerOnly, (req, res) => {
    db.prepare('DELETE FROM documents WHERE id = ?').run(req.doc.id)
    res.json({ ok: true })
  })
  docs.post('/:id/shares', loadDoc, ownerOnly, (req, res) => {
    const { email, role } = req.body ?? {}
    if (!['editor', 'viewer'].includes(role)) return fail(res, 400, 'Choose editor or viewer.')
    const user = typeof email === 'string' && userByEmail.get(email.trim().toLowerCase())
    if (!user) return fail(res, 404, 'User not found.')
    if (user.id === req.user.id) return fail(res, 400, 'You already own this document.')
    db.prepare(`
      INSERT INTO document_shares (document_id, user_id, role) VALUES (?, ?, ?)
      ON CONFLICT (document_id, user_id) DO UPDATE SET role = excluded.role
    `).run(req.doc.id, user.id, role)
    res.json({ shares: shares.all(req.doc.id) })
  })
  docs.delete('/:id/shares/:userId', loadDoc, ownerOnly, (req, res) => {
    db.prepare('DELETE FROM document_shares WHERE document_id = ? AND user_id = ?').run(req.doc.id, req.params.userId)
    res.json({ shares: shares.all(req.doc.id) })
  })

  app.use('/api', (_req, res) => fail(res, 404, 'API route not found.'))
  app.use(express.static(webDist))
  app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: webDist }))
  app.use((err, _req, res, next) => {
    if (res.headersSent) return next(err)
    if (err.code === 'LIMIT_FILE_SIZE') return fail(res, 413, 'Files must be 2 MB or smaller.')
    if (err instanceof multer.MulterError) return fail(res, 400, 'Upload one file using the file field.')
    if (err.type === 'entity.too.large') return fail(res, 413, 'Request is too large.')
    if (err.type === 'entity.parse.failed') return fail(res, 400, 'Invalid JSON request.')
    if (err.status === 404) return fail(res, 404, 'Page not found.')
    console.error(err)
    return fail(res, 500, 'Something went wrong.')
  })
  return app
}
