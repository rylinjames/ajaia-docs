const { chromium } = require('playwright');
const path = require('path');
const U = process.env.U;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CAP_JS = `
(() => {
  if (window.__cap) return;
  const install = () => {
    if (document.getElementById('__capbar')) return;
    const d = document.createElement('div'); d.id='__capbar'; d.setAttribute('popover','manual');
    d.style.cssText='position:fixed;inset:auto 0 18px 0;margin:0 auto;width:fit-content;max-width:1100px;background:rgba(17,24,39,.92);color:#fff;font:600 21px/1.4 Inter,system-ui,sans-serif;padding:12px 22px;border-radius:12px;border:0;box-shadow:0 8px 30px rgba(0,0,0,.3);text-align:center;pointer-events:none';
    document.body.appendChild(d);
  };
  window.__cap = (t) => { install(); const d=document.getElementById('__capbar'); d.textContent=t; try{d.hidePopover()}catch(e){} try{d.showPopover()}catch(e){} };
})();`;
function card(title, lines, footer='') {
  return `<html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#1e3a8a,#2563eb);font-family:Inter,system-ui,sans-serif;color:#fff">
  <div style="max-width:1000px;padding:40px"><h1 style="font-size:44px;margin:0 0 24px">${title}</h1>
  <ul style="font-size:25px;line-height:1.55;padding-left:28px;margin:0">${lines.map(l=>`<li>${l}</li>`).join('')}</ul>
  <p style="opacity:.8;font-size:18px;margin-top:28px">${footer}</p></div></body></html>`;
}
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, recordVideo: { dir: 'raw', size: { width: 1280, height: 800 } }, acceptDownloads: true });
  await ctx.addInitScript(CAP_JS);
  const p = await ctx.newPage();
  p.on('dialog', d => d.accept());
  const cap = async (t, ms) => { await p.evaluate(x => window.__cap(x), t); if (ms) await sleep(Math.round(ms*1.5)); };

  await p.setContent(card('Ajaia Docs — walkthrough', [
    'Lightweight collaborative document editor (Google Docs–inspired)',
    'React + TipTap front end · Express API · SQLite on a Railway volume',
    'Covers: editing, file import, sharing, persistence, history, export',
  ], 'Romir Jain · Full Stack Product Engineer take-home · live at web-production-3e853f97.up.railway.app'));
  await sleep(11000);

  await p.goto(U); await p.waitForSelector('[data-testid^="login-user-"]');
  await cap('Sign-in is intentionally mocked: pick one of three seeded users. Sharing is the point, not auth.', 7000);
  await p.click('[data-testid="login-user-alice@ajaia.test"]');
  await p.waitForSelector('[data-testid="new-doc"]');
  await cap('Alice’s dashboard separates “Owned by me” from “Shared with me”.', 6000);

  await p.click('[data-testid="new-doc"]');
  await p.waitForSelector('[data-testid="doc-title"]');
  await cap('New document. The title is editable inline and saves on blur or Enter.', 2500);
  const t = p.locator('[data-testid="doc-title"]');
  await t.click(); await t.fill(''); await t.type('Q1 Rollout Plan', { delay: 60 }); await t.press('Enter');
  await sleep(1500);
  await cap('Rich text with TipTap: headings, bold, italic, underline, bulleted and numbered lists.', 1000);
  const ed = p.locator('[data-testid="editor"] .ProseMirror');
  await ed.click();
  await p.click('[data-testid="toolbar-h1"]'); await p.keyboard.type('Rollout plan', { delay: 40 }); await p.keyboard.press('Enter');
  await p.keyboard.type('This doc is ', { delay: 30 });
  await p.click('[data-testid="toolbar-bold"]'); await p.keyboard.type('bold', { delay: 40 }); await p.click('[data-testid="toolbar-bold"]');
  await p.keyboard.type(', ', { delay: 30 });
  await p.click('[data-testid="toolbar-italic"]'); await p.keyboard.type('italic', { delay: 40 }); await p.click('[data-testid="toolbar-italic"]');
  await p.keyboard.type(' and ', { delay: 30 });
  await p.click('[data-testid="toolbar-underline"]'); await p.keyboard.type('underlined', { delay: 40 }); await p.click('[data-testid="toolbar-underline"]');
  await p.keyboard.type('.', { delay: 30 }); await p.keyboard.press('Enter');
  await p.click('[data-testid="toolbar-h2"]'); await p.keyboard.type('Goals', { delay: 40 }); await p.keyboard.press('Enter');
  await p.click('[data-testid="toolbar-bullet-list"]');
  for (const s of ['Ship the pilot to two teams', 'Collect feedback weekly']) { await p.keyboard.type(s, { delay: 25 }); await p.keyboard.press('Enter'); }
  await p.keyboard.press('Enter');
  await p.click('[data-testid="toolbar-h2"]'); await p.keyboard.type('Steps', { delay: 40 }); await p.keyboard.press('Enter');
  await p.click('[data-testid="toolbar-numbered-list"]');
  for (const s of ['Draft', 'Review', 'Launch']) { await p.keyboard.type(s, { delay: 40 }); await p.keyboard.press('Enter'); }
  await p.keyboard.press('Enter');
  await cap('Autosave runs 800 ms after typing stops (Ctrl/Cmd+S also works). Watch the status next to Share.', 5500);
  await p.waitForSelector('[data-testid="save-status"]:has-text("All changes saved")');
  await cap('Refreshing the page: content and formatting come back from the server, stored as sanitized HTML.', 2500);
  await p.reload(); await p.waitForSelector('[data-testid="editor"] h1');
  await sleep(4500);

  await p.click('[data-testid="share-button"]');
  await p.waitForSelector('[data-testid="share-user-select"]');
  await cap('Only the owner can share. Grant per-user roles: editor or viewer.', 2500);
  await p.selectOption('[data-testid="share-user-select"]', 'carol@ajaia.test');
  await p.selectOption('[data-testid="share-role-select"]', 'viewer'); await sleep(800);
  await p.click('[data-testid="share-add"]'); await sleep(1500);
  await p.selectOption('[data-testid="share-user-select"]', 'bob@ajaia.test');
  await p.selectOption('[data-testid="share-role-select"]', 'editor'); await sleep(800);
  await p.click('[data-testid="share-add"]'); await sleep(1200);
  await cap('Carol is a viewer and Bob is an editor. Access can be changed or revoked here.', 5000);
  await p.keyboard.press('Escape'); await sleep(800);

  await p.click('[data-testid="switch-user"]'); await p.waitForSelector('[data-testid="login-user-carol@ajaia.test"]');
  await p.click('[data-testid="login-user-carol@ajaia.test"]'); await p.waitForSelector('[data-testid="new-doc"]');
  await cap('Switched to Carol. The doc shows under “Shared with me”, with the owner and her role.', 6000);
  await p.click('[data-testid="shared-list"] >> text=Q1 Rollout Plan'); await p.waitForSelector('[data-testid="editor"] h1');
  await cap('Viewers get a read-only editor and no toolbar. The API also returns 403 on any write attempt.', 6500);

  await p.click('[data-testid="switch-user"]'); await p.click('[data-testid="login-user-bob@ajaia.test"]'); await p.waitForSelector('[data-testid="new-doc"]');
  await p.click('[data-testid="shared-list"] >> text=Q1 Rollout Plan'); await p.waitForSelector('[data-testid="editor"] h1');
  await cap('Bob is an editor, so he can edit. Concurrent edits are last-write-wins: a deliberate scope cut.', 1500);
  await p.locator('[data-testid="editor"] .ProseMirror').click();
  await p.keyboard.press('Control+End'); await p.keyboard.type('Bob: reviewed, looks good.', { delay: 35 });
  await p.waitForSelector('[data-testid="save-status"]:has-text("All changes saved")'); await sleep(3500);

  await p.click('[data-testid="switch-user"]'); await p.click('[data-testid="login-user-alice@ajaia.test"]'); await p.waitForSelector('[data-testid="new-doc"]');
  await cap('File upload = import. A .docx (via mammoth), .md or .txt file becomes a new editable doc. Max 2 MB.', 2500);
  await p.setInputFiles('[data-testid="import-input"]', path.resolve('budget.pdf'));
  await sleep(1200);
  await cap('Validation: a .pdf is rejected with a clear message (the server checks type and size too).', 4500);
  await p.setInputFiles('[data-testid="import-input"]', path.resolve('Q1-launch-plan.docx'));
  await p.waitForSelector('[data-testid="editor"] h1'); await sleep(1000);
  await cap('The Word headings, bold text and bullets survive the conversion. Unsupported file types get a clear error.', 6500);

  await p.click('text=Back to documents'); await p.waitForSelector('[data-testid="owned-list"]');
  await p.click('[data-testid="owned-list"] >> text=Q1 Rollout Plan'); await p.waitForSelector('[data-testid="editor"] h1');
  await cap('Files can also be imported into an existing draft. Here a Markdown meeting note is appended.', 2000);
  await p.setInputFiles('[data-testid="import-into-doc"]', path.resolve('meeting-notes.md'));
  await sleep(3000); await p.locator('[data-testid="editor"]').evaluate(e => e.scrollIntoView({block:'end'}));
  await sleep(3000);
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.click('[data-testid="history-button"]'); await p.waitForSelector('[data-testid="version-item"]');
  await cap('Stretch: version history. Snapshots are automatic, and you can preview or restore any of them.', 1500);
  await p.locator('[data-testid="version-item"] >> text=Preview').first().click(); await sleep(4500);
  await cap('Restoring snapshots the current state first, so a restore can never lose work.', 4000);
  await p.keyboard.press('Escape'); await sleep(800);
  await p.click('[data-testid="export-button"]'); await sleep(700);
  await cap('Stretch: export to Markdown or HTML.', 1500);
  const dl = p.waitForEvent('download'); await p.click('[data-testid="export-md"]'); await dl; await sleep(2500);

  await p.setContent(card('Key implementation decisions', [
    'One Node service: Express serves the API and the Vite-built SPA. One deploy, no paid dependencies',
    'SQLite (better-sqlite3) on a Railway volume, with idempotent schema and seeds on boot',
    'Access is checked in SQL on every request. No access returns 404 (no leaking), viewers get 403 on writes',
    'HTML is the storage format, passed through an allowlist sanitizer on every write and import',
    'Autosave queue: one request in flight, retries on 5xx, visible status',
  ]));
  await sleep(19000);
  await p.setContent(card('Deliberately deprioritized', [
    'Real auth: seeded users and a signed cookie are enough to demo sharing',
    'Real-time co-editing (CRDT/Yjs) and presence: today it is last-write-wins',
    'Comments, images and tables in docs, attachments, and Postgres-scale storage',
  ], 'Next 2–4 hours: Yjs live collaboration + presence, Google SSO, comments'));
  await sleep(18000);
  await p.setContent(card('How AI supported the workflow', [
    'Codex CLI wrote the code from two scoped briefs: (1) core slice + API tests, (2) prioritized stretch list',
    'An orchestrating agent wrote the briefs, reviewed diffs, ran the tests and checked the live deploy',
    'Verified with 12 API tests, a Playwright run on the live URL, and this recording itself',
    'Details, prompts and what was changed: AI_WORKFLOW.md in the repo',
  ], 'github.com/rylinjames/ajaia-docs'));
  await sleep(19000);
  await ctx.close(); await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
