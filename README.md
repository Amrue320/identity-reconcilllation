# Identity Reconciliation Service

A backend service for Zamazon.com that reconciles orders placed with different
email addresses / phone numbers back into a single customer identity — built
for Doc's "different contact info per order" habit.

## How it works

`POST /identify` accepts `{ email?, phoneNumber? }` (at least one is required)
and returns a consolidated view of the matching customer identity:

```json
{
  "contact": {
    "primaryContactId": 1,
    "emails": ["lorraine@hillvalley.edu", "mcfly@hillvalley.edu"],
    "phoneNumbers": ["123456"],
    "secondaryContactIds": [2]
  }
}
```

### Reconciliation rules

1. **No match** → a brand-new `Contact` row is created with
   `linkPrecedence = "primary"`.
2. **Matches an existing identity, brings new info** (a new email and/or new
   phone number not already on file for that identity) → a new `Contact` row
   is created with `linkPrecedence = "secondary"`, linked to that identity's
   primary contact.
3. **Matches an existing identity exactly** (email + phone already on file,
   in any combination) → no new row is created, the existing identity is
   simply returned.
4. **Bridges two previously separate identities** (e.g. the email belongs to
   identity A but the phone number belongs to identity B) → the **older**
   primary contact (by `createdAt`) stays primary; the newer primary is
   demoted to `secondary` and re-linked (along with anything that was linked
   to it) under the older primary.

The full identity graph is always resolved down to a single primary contact
and returned as one flat, de-duplicated list of emails/phone numbers plus the
ids of every secondary contact folded into it.

## Schema

```
Contact {
  id              Int         (PK, autoincrement)
  phoneNumber     String?
  email           String?
  linkedId        Int?        // id of the primary Contact this one is linked to
  linkPrecedence  "primary" | "secondary"
  createdAt       DateTime
  updatedAt       DateTime
  deletedAt       DateTime?
}
```

## Tech stack

- **Node.js + Express** for the HTTP layer.
- **SQLite** via Node's built-in [`node:sqlite`](https://nodejs.org/api/sqlite.html)
  module (stable as of Node 22.5+) — no native module compilation required,
  so `npm install` stays fast and dependency-free for the database layer.
  Swapping in `better-sqlite3` or Prisma later would only mean editing
  `src/db.js`; nothing else touches the database directly.
- **Jest + Supertest** for tests.

## Getting started

Requires **Node.js 22.5+** (for `node:sqlite`).

```bash
npm install
npm start          # starts the server on http://localhost:3000
```

The SQLite database file (`contacts.db`) is created automatically in the
project root on first run. Delete it any time to reset all data.

### Run the tests

```bash
npm test
```

Tests run against an isolated in-memory database (`DB_PATH=:memory:`), so
they never touch `contacts.db`.

### Try it out

```bash
curl -X POST http://localhost:3000/identify \
  -H "Content-Type: application/json" \
  -d '{"email": "lorraine@hillvalley.edu", "phoneNumber": "123456"}'
```

Send it again with the same phone number but a different email, and you'll
see a `secondary` contact get created and folded into the same
`primaryContactId`.

## Project structure

```
src/
  db.js               # SQLite connection + schema
  identifyService.js  # core reconciliation algorithm
  app.js              # Express app + routes (importable for tests)
  index.js            # server entrypoint
tests/
  identify.test.js    # Jest/Supertest coverage of every reconciliation case
```

## Error handling

- Missing both `email` and `phoneNumber` → `400` with a descriptive message.
- Anything unexpected server-side → logged internally, client receives a
  generic `500` message rather than a stack trace or internal details.
- Unknown routes → generic `404`.

## Notes / possible next steps

- Add rate limiting / auth in front of `/identify` before exposing it
  publicly.
- Swap `node:sqlite` for Postgres + an ORM (Prisma/Drizzle) for production
  use — the `src/db.js` boundary was kept intentionally thin to make that
  swap low-risk.
- Add a soft-delete / merge-audit endpoint if customer support ever needs to
  manually split or fix an incorrectly merged identity.
