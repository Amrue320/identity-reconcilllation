// db.js
// Sets up a SQLite database (using Node's built-in `node:sqlite` module,
// so there is zero native-compile dependency to install) and the
// `Contact` table described in the assignment's schema reference.
//
// Note: node:sqlite is marked "experimental" by Node.js (stable since v22.5),
// but is fully synchronous, fast, and requires no extra native build tooling
// -- ideal for a self-contained assignment submission. Swapping this file
// for better-sqlite3 or Prisma would not require touching any other file,
// since everything else talks to the small `db` wrapper exported below.

const { DatabaseSync } = require('node:sqlite');
const path = require('path');

// Allow overriding the DB file location (handy for tests, which use ':memory:').
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'contacts.db');

const db = new DatabaseSync(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS Contact (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    phoneNumber     TEXT,
    email           TEXT,
    linkedId        INTEGER,
    linkPrecedence  TEXT NOT NULL CHECK (linkPrecedence IN ('primary', 'secondary')),
    createdAt       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    updatedAt       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    deletedAt       TEXT,
    FOREIGN KEY (linkedId) REFERENCES Contact(id)
  );
`);

// Helpful indexes since every /identify call filters by email / phoneNumber.
db.exec(`CREATE INDEX IF NOT EXISTS idx_contact_email ON Contact(email);`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_contact_phone ON Contact(phoneNumber);`);

module.exports = db;
