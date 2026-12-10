# Walkthrough / end-to-end script

`record.cjs` drives the full product flow in Chromium with Playwright and records the captioned walkthrough video. It doubles as an end-to-end smoke test, because it fails if any step's selector or expected state never appears.

```bash
npm i -D playwright && npx playwright install chromium
U=http://localhost:3000 node scripts/walkthrough/record.cjs   # writes a .webm to ./raw
```

Run it from this folder, so the sample files resolve.
