# Architecture note

## Shape

The app is one deployable Node service.

```
Browser (React 19 + TipTap SPA, built by Vite)
   │  JSON over /api, signed httpOnly cookie
Express 5 API (server/app.js)
   │  better-sqlite3 (synchronous, prepared statements)
SQLite file in DATA_DIR (a Railway volume mounted at /data)
```

- `server/app.js` holds the `createApp({ dbPath, versionIntervalMs })` factory with routes, access checks, upload/convert/sanitize, export and versions. The tests build it against a temp database.
- `server/db.js` holds the schema (idempotent `CREATE TABLE IF NOT EXISTS`) and the seed users and welcome doc.
- `web/main.jsx` holds the sign-in screen, the dashboard (owned vs shared), import and routing.
- `web/document.jsx` holds the editor, toolbar, autosave queue, share dialog, history panel and export.

### Data model

- `users(id, email, name)`: three users are seeded.
- `documents(id, title, content_html, owner_id, created_at, updated_at)`
- `document_shares(document_id, user_id, role: editor|viewer)`
- `document_versions(id, document_id, title, content_html, created_by, created_at)`

## What I prioritized and why

1. **The editing loop has to feel reliable.**
   - TipTap (ProseMirror) gives correct rich-text behavior, which a hand-rolled contenteditable would not.
   - The autosave is debounced and serialized: one request in flight, and later changes are merged.
   - It retries on 5xx errors and shows an error on 4xx.
   - The save status is always visible, because losing work is the worst failure in a docs product.
2. **Access logic is enforced on the server.**
   - Every document query joins on ownership or a share row. A document you can't access returns **404, not 403**, so its existence doesn't leak.
   - Viewers get a 403 on writes. Only the owner can share, unshare, delete or see the share list.
3. **Upload as "import", not as attachments.** Turning .txt/.md/.docx into an editable document (or appending one to a draft) is the most product-relevant upload for a docs tool. Unsupported types and files over 2 MB are rejected with clear messages.
4. **Content is stored as HTML and sanitized.**
   - The editor speaks HTML natively, export to Markdown and HTML is trivial, and formatting survives a refresh exactly.
   - Because content can come from uploads and clients, the server runs every write and import through an allowlist sanitizer (sanitize-html). Scripts and event handlers are stripped.
5. **One service, one database file.**
   - SQLite on a volume has no extra infrastructure, no cost for reviewers, and is trivial to run locally.
   - Prepared statements keep queries safe and fast.

## Deliberate scope cuts

| Cut | Why | What I'd do instead |
| --- | --- | --- |
| Real authentication | Mocked sign-in with seeded users demonstrates the sharing model without building auth flows. The cookie is signed and httpOnly, but anyone can pick any user. | OAuth/SSO (e.g. Google Workspace) with sessions in the DB |
| Real-time co-editing | CRDT syncing (Yjs + websockets) is its own project. Concurrent edits are **last write wins** today. | Yjs + y-prosemirror over a websocket, presence cursors |
| Attachments, images, tables, comments | Not core to the requested slice | Image upload to object storage, comment threads anchored to ranges |
| Horizontal scaling | SQLite = a single instance. That's fine for an internal pilot. | Postgres once more than one instance is needed |

## Stretch work included

- **Version history.**
  - When content changes and the latest snapshot is older than 60 s, the previous content is snapshotted.
  - Users can preview any version, and owners and editors can restore one. Restoring first snapshots the current state, so nothing is lost.
- **Export** to Markdown (turndown) or standalone HTML.

## Quality

- Tests use vitest + supertest against a fresh SQLite database (`npm test`). They cover:
  - auth required
  - CRUD with a formatting round-trip
  - sanitization
  - private/viewer/editor/revoked access
  - validation limits
  - imports (.md, .txt, unsupported type, size limits)
  - export
  - version snapshots and restore
  - import into a draft
- A browser smoke test (Playwright/Chromium) was run against local and live builds during development.
- Errors share one JSON shape (`{ "error": "..." }`) through a global handler: 400 / 401 / 403 / 404 / 413 / 500.
