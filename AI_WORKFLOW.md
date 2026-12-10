# AI workflow note

## Tools

- **Codex CLI (`codex exec`)**: wrote nearly all of the application code and tests, from two written briefs.
- **An orchestrating AI agent (my personal agent setup)**:
  - turned the assignment into the briefs
  - reviewed Codex's output
  - ran the verification
  - handled deployment (GitHub, Railway), the docs and the scripted walkthrough recording
- **Claude Code**: attempted first, but the account had hit its weekly usage limit, so the same brief went to Codex unchanged.
- **Playwright (Chromium)**: used for browser smoke tests and to record the captioned walkthrough.

I directed this as a delegated, agent-driven workflow. The briefs set the product decisions and scope. The tools did the typing, and every result was checked against tests and the live app before it shipped.

## How the work was decomposed

1. **Scope first (no code).**
   - Pick the 5 required capabilities and decide how to cut each one:
     - mocked auth with seeded users
     - upload as import
     - HTML storage with server-side sanitizing
     - SQLite on a volume
   - Write down the cuts (real-time co-editing, real auth) before building.
2. **Brief 1: core slice.** This was a single, very specific prompt:
   - stack, data model, every API route with its status codes
   - role rules (non-access returns 404, viewer writes return 403)
   - UI states (autosave status text, view-only banner)
   - `data-testid`s for automation
   - required test cases
   - an instruction to iterate until build and tests pass
3. **Infra in parallel.** While Codex built, the agent created the GitHub repo and the Railway project, service, volume and domain.
4. **Brief 2: prioritized stretch list.** Codex was told to stop after what fits and to test each item:
   - export
   - version history
   - import into an existing draft
   - UX polish
5. **Docs, deployment check and recording.** The agent wrote these from the actual code.

Prompts: the two briefs are reproduced in `docs/prompts/` (brief-1.md, brief-2.md).

## Where AI materially sped things up

- **Scaffolding a full stack slice:** API, schema, React/TipTap editor, share dialog and tests went from brief to green in about 8 minutes.
- **Edge-case tests:** exact 2 MB boundary, revoked access, title-only saves not creating versions.
- **Autosave state machine and history panel:** fiddly UI state that is slow to hand-write.

## What I changed or rejected

- **README.** The generated stub was replaced with a README written from the real code. My first draft described `.txt` import as "one paragraph per line". The code actually keeps line breaks inside one paragraph, so I corrected the doc to match the behavior.
- **Smoke-test command.** One of Codex's commands (an `rm -rf` cleanup in a trap) was blocked by the sandbox. Codex re-ran it with a safer variant.
- **Engines.** Codex wanted to verify on Node 22 specifically, because the box runs a newer Node. I kept that and pinned `engines` and the Docker base image to Node 22.
- **Scope.** I didn't ask for real-time collaboration or real auth. They are explicitly listed as cuts rather than half-built.
- **Walkthrough tooling.** The first caption-overlay approach would have been hidden behind the app's modal `<dialog>`s (browser top layer), so captions moved to a `popover` element.

## How correctness, UX and reliability were verified

- **Automated tests:** `npm test` runs 12 vitest + supertest API tests on a fresh SQLite DB:
  - auth required
  - formatting round-trip
  - XSS sanitization
  - private/viewer/editor/revoked access
  - validation
  - imports and size limits
  - export
  - version snapshot and restore
  - import into a draft
- **Independent re-run:** I re-ran the tests outside the generating session, and GitHub Actions CI runs them on every push.
- **Live checks:** after each deploy, `curl` checked health, login, listing, export and versions on the Railway URL.
- **End-to-end:** a Playwright script drives the whole flow on the live deployment:
  - create, rename and format a doc
  - refresh to confirm persistence
  - share as viewer and as editor
  - viewer is read-only, editor can edit
  - rejected `.pdf`, `.docx` import, `.md` import into a draft
  - history preview, Markdown export
  
  That same script produced the walkthrough video, so the video is itself evidence that the flow works.
- **UX review:** I reviewed screenshots and frame grids of each screen (dashboard, editor, share dialog, viewer banner, history) and adjusted the pacing of the recording.

## Honest limits

- Concurrent editors are last-write-wins. There is no CRDT or presence.
- Sign-in is a demo identity picker, not authentication.
