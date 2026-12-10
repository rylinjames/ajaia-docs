# Ajaia Docs

A lightweight collaborative document editor inspired by Google Docs: create, format, import, share, export and version documents.

**Live demo:** https://web-production-3e853f97.up.railway.app  
**Repo:** https://github.com/rylinjames/ajaia-docs

## Test accounts (mocked sign-in)

There are no passwords. The sign-in screen lists the seeded users; click one to sign in, and use **Switch user** in the top bar to change identity.

| User | Email | Seeded state |
| --- | --- | --- |
| Alice Owner | alice@ajaia.test | Owns "Welcome to Ajaia Docs" |
| Bob Reviewer | bob@ajaia.test | Has editor access to Alice's welcome doc |
| Carol Editor | carol@ajaia.test | Nothing shared yet, so you can test granting access |

**Quick sharing check:** sign in as Alice, open a doc, click **Share** and give Carol the *viewer* role. Then switch to Carol. The doc shows under **Shared with me**, opens read-only, and has a "View only" banner.

## Features

- **Documents:** create, rename (inline title), edit, delete (owner only). Autosaves 800 ms after you stop typing, Ctrl/Cmd+S saves immediately, and a status indicator shows "Saving..." / "All changes saved" / "Save failed - retrying".
- **Rich text (TipTap):** bold, italic, underline, H1/H2, paragraph, bulleted and numbered lists, undo/redo, plus the usual keyboard shortcuts.
- **File upload:**
  - Import **.txt, .md or .docx** (max 2 MB) as a new document from the dashboard.
  - Use **Import file** inside a doc to append a file to the current draft.
  - Other file types get a clear error.
- **Sharing:**
  - The owner grants another user the *editor* or *viewer* role, and can change or revoke it.
  - The dashboard separates **Owned by me** from **Shared with me**, and shared items show the owner and your role.
  - Viewers get a read-only editor.
- **Persistence:** SQLite (a file on a Railway volume in production). Formatting is stored as sanitized HTML.
- **Stretch:**
  - **Version history:** automatic snapshots, preview, restore.
  - **Export** to Markdown or HTML.

## Run locally

Requirements: Node.js 22+ and npm.

```bash
npm install
npm run dev        # Vite on http://localhost:5173 (proxies /api to the API on :3000)
```

To run it in production mode:

```bash
npm run build && npm start   # http://localhost:3000
```

Run the tests with `npm test` (vitest + supertest API tests).

Or use Docker:

```bash
docker build -t ajaia-docs . && docker run -p 3000:3000 -v ajaia-data:/data ajaia-docs
```

Environment variables (all optional):

- `PORT` (default 3000)
- `DATA_DIR`: where `app.db` is stored (default `./data`)
- `SESSION_SECRET`: signs the session cookie (default is a dev value; set a real one in production)

The database and seed users are created automatically on first start.

## Supported file types

| Type | Conversion |
| --- | --- |
| .txt | Plain text, HTML-escaped, line breaks preserved |
| .md | Converted with `marked` |
| .docx | Converted with `mammoth` (headings, bold/italic, lists; images are dropped) |

Every imported or saved HTML document is passed through an allowlist sanitizer on the server.

## Docs

- [ARCHITECTURE.md](ARCHITECTURE.md): design, priorities and tradeoffs
- [AI_WORKFLOW.md](AI_WORKFLOW.md): how AI tools were used and verified
- [SUBMISSION.md](SUBMISSION.md): what is included
