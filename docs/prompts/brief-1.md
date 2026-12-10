You are building a take-home project in the CURRENT directory (empty). Work fast; a working, clean core matters more than extras. Deadline: about 75 minutes of work. Do not ask questions; make reasonable decisions and note them in ARCHITECTURE.md.

PRODUCT: "Ajaia Docs" - a lightweight collaborative document editor inspired by Google Docs.

STACK (fixed):
- Single Node 22 app, TypeScript optional (plain JS ESM is fine for speed). npm workspaces NOT needed: one package.json at root.
- Frontend: Vite + React + TipTap (@tiptap/react, @tiptap/starter-kit, @tiptap/extension-underline). Built into /dist-web (configure vite outDir "web-dist") and served statically by Express.
- Backend: Express in server/. SQLite via better-sqlite3. DB file path from env DATA_DIR (default ./data), file app.db. Create tables + seed on startup (idempotent).
- File upload: multer (memory storage, 2 MB limit). Supported: .txt, .md (convert with `marked` to HTML), .docx (convert with `mammoth` to HTML). Reject others with 400 + clear message. Sanitize all stored HTML server-side (use `sanitize-html` with allowlist: p, h1, h2, h3, strong, b, em, i, u, ul, ol, li, br, blockquote, code, pre, a[href]).
- Tests: vitest + supertest against the Express app (export app factory createApp({dbPath}) from server/app.js; server/index.js listens on process.env.PORT || 3000).

DATA MODEL:
- users(id, email unique, name) seeded: alice@ajaia.test "Alice Owner", bob@ajaia.test "Bob Reviewer", carol@ajaia.test "Carol Editor".
- documents(id, title, content_html, owner_id, created_at, updated_at)
- document_shares(document_id, user_id, role 'editor'|'viewer', created_at, PK(document_id,user_id))
- Seed one welcome document owned by Alice, shared with Bob as editor (only if no documents exist).

AUTH (mocked, documented): POST /api/login {email} -> if seeded user exists, set signed httpOnly cookie "uid" (cookie-parser with secret from env SESSION_SECRET default 'dev-secret'); POST /api/logout; GET /api/me. Login page = list of seeded users to click ("Sign in as"). All /api/docs routes require auth -> 401.

API:
- GET /api/users (list seeded users for share dialog, requires auth)
- GET /api/docs -> {owned:[...], shared:[...]} each with id,title,updated_at, owner name, role
- POST /api/docs {title?} -> create (default "Untitled document")
- GET /api/docs/:id -> doc + my role ('owner'|'editor'|'viewer') + shares list (owner sees shares)
- PATCH /api/docs/:id {title?, content_html?} -> owner/editor only; viewer -> 403; title trimmed 1..200 chars else 400; content max 1 MB.
- DELETE /api/docs/:id -> owner only
- POST /api/docs/:id/shares {email, role} -> owner only; cannot share with self (400); unknown email 404; upsert role.
- DELETE /api/docs/:id/shares/:userId -> owner only
- POST /api/docs/import (multipart field "file") -> creates new doc titled from filename (without extension), returns doc.
- Non-access -> 404 (don't leak existence). Consistent JSON errors {error: "..."}. Global error handler (multer size error -> 413).
- GET /api/health -> {ok:true}

FRONTEND (clean, Google-Docs-like, plain CSS in one file, no UI framework):
- Login screen: pick a seeded user.
- Top bar: app name, current user name + "Switch user" button.
- Dashboard: "New document" button, "Import file" button (accepts .txt,.md,.docx; label says "Supports .txt, .md, .docx up to 2 MB"), two sections "Owned by me" and "Shared with me" (shared items show owner name and role badge). Click opens doc. Owner can delete from list (confirm()).
- Editor page: editable title input (saves on blur/Enter), toolbar buttons Bold, Italic, Underline, H1, H2, Paragraph, Bullet list, Numbered list, Undo, Redo with active states; TipTap editor area styled like a page. Autosave with 800ms debounce + visible status "Saving..." / "All changes saved" / "Save failed - retrying" ; also Ctrl/Cmd+S saves. Viewer role: read-only editor, toolbar hidden, banner "View only - shared by X".
- Share button (owner only) opens dialog: pick user (dropdown of other seeded users) + role (editor/viewer) -> add; list current shares with remove. Non-owners see "Shared by <owner>" badge.
- Back to documents link. Show error toasts/messages for failed API calls. Use hash or simple client-side routing (/ and /doc/:id) - use react-router-dom is fine; ensure Express serves index.html fallback for non-/api routes.
- Add data-testid attributes on key elements (login-user-<email>, new-doc, import-input, doc-title, editor, toolbar-bold etc., save-status, share-button, share-user-select, share-role-select, share-add, owned-list, shared-list, switch-user).

TESTS (server/__tests__/api.test.js, must pass with `npm test`): use temp db file. Cover: 401 without login; create/rename/save content and re-fetch preserves HTML formatting; script tags are stripped; sharing: bob cannot see alice's private doc (404), after share bob sees it in "shared", viewer gets 403 on PATCH, editor can PATCH; title validation 400; import .md creates doc with <h1>; unsupported file type 400.

SCRIPTS: "dev" (concurrently run vite dev with proxy /api -> 3000 and node --watch server/index.js) , "build" (vite build), "start" (node server/index.js), "test" (vitest run).
Also add: Dockerfile (node:22-slim, npm ci, npm run build, npm prune --omit=dev is optional, CMD npm start, ENV DATA_DIR=/data), .dockerignore, .gitignore (node_modules, data, web-dist), engines node>=22.

Then: run npm install, npm run build, npm test, and start the server briefly to curl /api/health. Fix everything until build and tests pass. Do NOT write README/ARCHITECTURE docs beyond a minimal README stub (they will be written later). Do not init git. At the end print a short summary of files and test results.
