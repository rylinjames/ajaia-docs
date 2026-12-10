# Submission: Ajaia Docs (Romir Jain, Full Stack Product Engineer)

## Links

- **Live app:** https://web-production-3e853f97.up.railway.app
- **Source:** https://github.com/rylinjames/ajaia-docs (also zipped in the Drive folder)
- **Walkthrough video (3:55):** https://drive.google.com/file/d/1EhPn7rT7n_FaeeAV7CFZ8YPBbUdQrYWD/view (mirror: https://web-production-3e853f97.up.railway.app/walkthrough.mp4)

## Test accounts

Sign-in is mocked: click a user on the sign-in screen, and use **Switch user** in the top bar to change.

- alice@ajaia.test: owns the seeded welcome doc and the demo docs
- bob@ajaia.test: editor on Alice's docs
- carol@ajaia.test: viewer on the "Q1 Rollout Plan" demo doc

## What's included

| Item | Where |
| --- | --- |
| Source code | `ajaia-docs-source.zip` in Drive, or the GitHub repo |
| Setup and run instructions | `README.md` |
| Architecture note | `ARCHITECTURE.md` |
| AI workflow note | `AI_WORKFLOW.md` (the original prompts are in `docs/prompts/`) |
| This list | `SUBMISSION.md` |
| Live URL | `LIVE_URL.txt` |
| Walkthrough video URL | `VIDEO_URL.txt`, plus `walkthrough.mp4` in the Drive folder |
| Walkthrough/E2E script | `scripts/walkthrough/record.cjs` (Playwright; produced the video) |
| Automated tests | `server/__tests__/api.test.js` (`npm test`, 12 tests), CI in `.github/workflows/test.yml` |
| Resume | `Romir_Jain_FullStack.pdf` (Drive folder only) |

No extra setup is needed to review: the live app is seeded. Local setup is `npm install && npm run dev` (Node 22+).

## Status

**Working end to end:**
- create, rename, edit, autosave, reopen and delete documents
- rich text: bold, italic, underline, H1/H2, bulleted and numbered lists, undo/redo
- importing .txt/.md/.docx as a new document or into an existing draft, with type and size validation
- owner/editor/viewer sharing, with owned and shared lists and a read-only view for viewers
- persistence on a Railway volume
- version history with preview and restore
- Markdown and HTML export

**Incomplete or deliberately cut:**
- real authentication
- real-time co-editing and presence (edits are last-write-wins)
- comments
- images and tables
- attachments that aren't imported

**Next 2–4 hours:**
1. Yjs + y-prosemirror live collaboration, with presence avatars and cursors.
2. Google SSO with sessions in the DB.
3. Comment threads anchored to text ranges.
4. Playwright e2e tests in CI.
