import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { createApp } from './app.js'

const dataDir = resolve(process.env.DATA_DIR || './data')
mkdirSync(dataDir, { recursive: true })
const app = createApp({ dbPath: resolve(dataDir, 'app.db') })
const port = process.env.PORT || 3000
app.listen(port, () => console.log(`Ajaia Docs listening on port ${port}`))
