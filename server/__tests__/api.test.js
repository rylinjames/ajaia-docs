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

  it('exports Markdown and standalone HTML with safe attachment filenames for viewers', async () => {
    const alice = await login('alice')
    const bob = await login('bob')
    const { body: doc } = await alice.post('/api/docs').send({ title: '../Résumé <Draft>' }).expect(201)
    const url = '/api/docs/' + doc.id
    const html = '<h1>Notes</h1><p><strong>Important</strong></p>'
    await alice.patch(url).send({ content_html: html }).expect(200)
    await request(app).get(url + '/export?format=md').expect(401)
    await bob.get(url + '/export?format=md').expect(404)
    await alice.post(url + '/shares').send({ email: 'bob@ajaia.test', role: 'viewer' }).expect(200)

    const markdown = await bob.get(url + '/export?format=md')
      .expect('Content-Disposition', /^attachment; filename=(?:"Resume-Draft\.md"|Resume-Draft\.md)$/)
      .expect('Content-Type', /^text\/markdown/)
      .expect(200)
    expect(markdown.text).toBe('# Notes\n\n**Important**')

    const exportedHtml = await bob.get(url + '/export?format=html')
      .expect('Content-Disposition', /^attachment; filename=(?:"Resume-Draft\.html"|Resume-Draft\.html)$/)
      .expect('Content-Type', /^text\/html/)
      .expect(200)
    expect(exportedHtml.text).toContain('<title>../Résumé &lt;Draft&gt;</title>')
    expect(exportedHtml.text).toContain('<body>' + html + '</body>')
    await bob.get(url + '/export?format=pdf').expect(400)
    await bob.get(url + '/export').expect(400)
  })

  it('snapshots previous content, skipping title-only, unchanged and recent content saves', async () => {
    const alice = await login('alice')
    const url = '/api/docs/1'
    const { body: original } = await alice.get(url).expect(200)
    await alice.patch(url).send({ title: 'Renamed' }).expect(200)
    await alice.patch(url).send({ content_html: original.content_html }).expect(200)
    await alice.get(url + '/versions').expect(200, [])

    await alice.patch(url).send({ content_html: '<p>First edit</p>' }).expect(200)
    await alice.patch(url).send({ content_html: '<p>Second edit</p>' }).expect(200)
    const { body: entries } = await alice.get(url + '/versions').expect(200)
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ title: 'Renamed', author_name: 'Alice Owner' })
    await alice.get(url + '/versions/' + entries[0].id).expect(200, {
      id: entries[0].id, title: 'Renamed', content_html: original.content_html
    })

    const older = new Date(Date.now() - 61_000).toISOString()
    app.locals.db.prepare('UPDATE document_versions SET created_at = ? WHERE id = ?').run(older, entries[0].id)
    await alice.patch(url).send({ content_html: '<p>Third edit</p>' }).expect(200)
    const { body: afterInterval } = await alice.get(url + '/versions').expect(200)
    expect(afterInterval).toHaveLength(2)
    await alice.get(url + '/versions/' + afterInterval[0].id).expect(200, {
      id: afterInterval[0].id, title: 'Renamed', content_html: '<p>Second edit</p>'
    })
  })

  it('lists newest versions first and lets editors restore while preserving the current draft', async () => {
    app.locals.db.close()
    app = createApp({ dbPath: join(dir, 'app.db'), versionIntervalMs: 0 })
    const alice = await login('alice')
    const bob = await login('bob')
    const url = '/api/docs/1'
    const { body: original } = await alice.get(url).expect(200)
    await alice.patch(url).send({ title: 'First title', content_html: '<p>First edit</p>' }).expect(200)
    await alice.patch(url).send({ title: 'Current title', content_html: '<p>Second edit</p>' }).expect(200)
    await alice.post(url + '/shares').send({ email: 'bob@ajaia.test', role: 'viewer' }).expect(200)

    const { body: entries } = await bob.get(url + '/versions').expect(200)
    expect(entries.map(entry => entry.title)).toEqual(['First title', original.title])
    const target = '/versions/' + entries[1].id
    await bob.get(url + target).expect(200)
    await bob.post(url + target + '/restore').expect(403)
    const { body: other } = await alice.post('/api/docs').expect(201)
    await alice.post('/api/docs/' + other.id + target + '/restore').expect(404)

    await alice.post(url + '/shares').send({ email: 'bob@ajaia.test', role: 'editor' }).expect(200)
    await bob.post(url + target + '/restore').expect(200)
    const { body: restored } = await alice.get(url).expect(200)
    expect(restored).toMatchObject({ title: original.title, content_html: original.content_html })
    const { body: history } = await alice.get(url + '/versions').expect(200)
    expect(history[0]).toMatchObject({ title: 'Current title', author_name: 'Bob Reviewer' })
    const { body: latest } = await alice.get(url + '/versions/' + history[0].id).expect(200)
    expect(latest.content_html).toBe('<p>Second edit</p>')
  })

  it('appends sanitized file content to an existing draft for editors only', async () => {
    const alice = await login('alice')
    const bob = await login('bob')
    const url = '/api/docs/1'
    const { body: original } = await alice.get(url).expect(200)
    const file = Buffer.from('# Appendix\n\n<script>bad()</script>')
    await alice.post(url + '/shares').send({ email: 'bob@ajaia.test', role: 'viewer' }).expect(200)
    await bob.post(url + '/import').attach('file', file, 'appendix.md').expect(403)
    await alice.post(url + '/shares').send({ email: 'bob@ajaia.test', role: 'editor' }).expect(200)
    await bob.post(url + '/import').attach('file', file, 'appendix.csv').expect(400)
    await bob.post(url + '/import')
      .attach('file', Buffer.alloc(2 * 1024 * 1024 + 1), 'too-big.txt').expect(413)
    const { body: updated } = await bob.post(url + '/import').attach('file', file, 'appendix.md').expect(200)
    expect(updated).toMatchObject({
      title: original.title, content_html: original.content_html + '<h1>Appendix</h1>\n'
    })
    await alice.get(url).expect(200).expect(({ body }) => {
      expect(body.content_html).toBe(updated.content_html)
    })
  })
})
