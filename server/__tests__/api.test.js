import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../app.js'

let dir
let app

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ajaia-docs-'))
  app = createApp({ dbPath: join(dir, 'app.db') })
})

afterEach(() => {
  app?.locals.db.close()
  rmSync(dir, { recursive: true, force: true })
})

async function login(name) {
  const agent = request.agent(app)
  await agent.post('/api/login').send({ email: name + '@ajaia.test' }).expect(200)
  return agent
}

describe('documents API', () => {
  it('requires sign-in for document and user routes', async () => {
    await request(app).get('/api/docs').expect(401, { error: 'Sign in to continue.' })
    await request(app).post('/api/docs/import').expect(401)
    await request(app).get('/api/users').expect(401)
  })

  it('creates, renames, and persists formatted content', async () => {
    const alice = await login('alice')
    const { body: doc } = await alice.post('/api/docs').expect(201)
    expect(doc.title).toBe('Untitled document')
    const html = '<h1>Draft</h1><p><strong>Bold</strong> and <u>underlined</u></p>'
    await alice.patch('/api/docs/' + doc.id).send({ title: '  Edited title ', content_html: html }).expect(200)
    const { body: saved } = await alice.get('/api/docs/' + doc.id).expect(200)
    expect(saved).toMatchObject({ title: 'Edited title', content_html: html, role: 'owner', shares: [] })
  })

  it('strips scripts and unsafe link attributes before storing HTML', async () => {
    const alice = await login('alice')
    const { body: doc } = await alice.post('/api/docs').expect(201)
    const url = '/api/docs/' + doc.id
    await alice.patch(url).send({
      content_html: '<p onclick="bad()">Hello<script>alert(1)</script> <a href="javascript:bad()">there</a></p>'
    }).expect(200)
    const { body: saved } = await alice.get(url).expect(200)
    expect(saved.content_html).toBe('<p>Hello <a>there</a></p>')
  })

  it('enforces private, viewer, editor, and revoked access', async () => {
    const alice = await login('alice')
    const bob = await login('bob')
    const { body: doc } = await alice.post('/api/docs').send({ title: 'Private draft' }).expect(201)
    const url = '/api/docs/' + doc.id
    const email = 'bob@ajaia.test'
    await bob.get(url).expect(404)
    await alice.post(url + '/shares').send({ email, role: 'viewer' }).expect(200)
    const { body: listing } = await bob.get('/api/docs').expect(200)
    expect(listing.shared).toContainEqual(expect.objectContaining({ id: doc.id, owner_name: 'Alice Owner', role: 'viewer' }))
    const { body: view } = await bob.get(url).expect(200)
    expect(view).not.toHaveProperty('shares')
    await bob.patch(url).send({ title: 'Blocked edit' }).expect(403)
    const { body: updated } = await alice.post(url + '/shares').send({ email, role: 'editor' }).expect(200)
    await bob.patch(url).send({ title: 'Editor revision' }).expect(200)
    await bob.delete(url).expect(403)
    await alice.delete(url + '/shares/' + updated.shares[0].user_id).expect(200)
    await bob.get(url).expect(404)
    await alice.delete(url).expect(200)
    await alice.get(url).expect(404)
  })

  it('rejects invalid titles and content over 1 MB', async () => {
    const alice = await login('alice')
    await alice.post('/api/docs').send({ title: '   ' }).expect(400)
    const { body: doc } = await alice.post('/api/docs').expect(201)
    const url = '/api/docs/' + doc.id
    await alice.patch(url).send({ title: 'x'.repeat(201) }).expect(400)
    await alice.patch(url).send({ content_html: 'é'.repeat(524289) }).expect(400)
  })

  it('imports Markdown as sanitized HTML and derives the title from the filename', async () => {
    const alice = await login('alice')
    const { body: doc } = await alice.post('/api/docs/import')
      .attach('file', Buffer.from('# Imported heading\n\n<script>bad()</script>'), 'Meeting notes.md').expect(201)
    expect(doc.title).toBe('Meeting notes')
    expect(doc.content_html).toContain('<h1>Imported heading</h1>')
    expect(doc.content_html).not.toContain('script')
  })

  it('imports plain text literally and accepts a file exactly 2 MB', async () => {
    const alice = await login('alice')
    const { body: doc } = await alice.post('/api/docs/import')
      .attach('file', Buffer.from('<h1>Literal</h1>\nNext line'), 'Résumé.txt').expect(201)
    expect(doc).toMatchObject({
      title: 'Résumé',
      content_html: '<p>&lt;h1&gt;Literal&lt;/h1&gt;<br />Next line</p>'
    })
    await alice.post('/api/docs/import')
      .attach('file', Buffer.alloc(2 * 1024 * 1024, 'a'), 'limit.txt').expect(201)
  })

  it('rejects unsupported file types and uploads over 2 MB', async () => {
    const alice = await login('alice')
    await alice.post('/api/docs/import')
      .attach('file', Buffer.from('a,b'), 'test.csv')
      .expect(400, { error: 'Unsupported file type. Use .txt, .md, or .docx.' })
    await alice.post('/api/docs/import')
      .attach('file', Buffer.alloc(2 * 1024 * 1024 + 1), 'too-big.txt')
      .expect(413, { error: 'Files must be 2 MB or smaller.' })
  })
})
