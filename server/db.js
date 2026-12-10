import Database from 'better-sqlite3'

export function openDb(dbPath) {
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, content_html TEXT NOT NULL,
      owner_id INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS document_shares (
      document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      role TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (document_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS document_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      content_html TEXT NOT NULL,
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS document_versions_document_id_id
      ON document_versions (document_id, id DESC);
  `)
  db.transaction(() => {
    const add = db.prepare('INSERT OR IGNORE INTO users (email, name) VALUES (?, ?)')
    add.run('alice@ajaia.test', 'Alice Owner')
    add.run('bob@ajaia.test', 'Bob Reviewer')
    add.run('carol@ajaia.test', 'Carol Editor')
    if (!db.prepare('SELECT 1 FROM documents LIMIT 1').get()) {
      const userId = db.prepare('SELECT id FROM users WHERE email = ?')
      const { lastInsertRowid } = db.prepare(
        'INSERT INTO documents (title, content_html, owner_id) VALUES (?, ?, ?)'
      ).run('Welcome to Ajaia Docs', '<h1>Welcome to Ajaia Docs</h1><p>Create or import a document, then share it with a teammate.</p>', userId.get('alice@ajaia.test').id)
      db.prepare("INSERT INTO document_shares (document_id, user_id, role) VALUES (?, ?, 'editor')")
        .run(lastInsertRowid, userId.get('bob@ajaia.test').id)
    }
  })()
  return db
}
