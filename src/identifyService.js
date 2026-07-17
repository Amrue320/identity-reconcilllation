// identifyService.js
// Core "identity reconciliation" logic: given an incoming {email, phoneNumber},
// figures out which existing Contact cluster (if any) it belongs to, creates
// new primary/secondary Contact rows as needed, and returns the consolidated
// view of that identity.

const db = require('./db');

// ---- Prepared statements (compiled once, reused -> the "covert optimization") ----

const stmts = {
  findDirectMatches: db.prepare(`
    SELECT * FROM Contact
    WHERE deletedAt IS NULL
      AND ((email IS NOT NULL AND email = @email)
        OR (phoneNumber IS NOT NULL AND phoneNumber = @phoneNumber))
  `),
  getById: db.prepare(`SELECT * FROM Contact WHERE id = ? AND deletedAt IS NULL`),
  getByIds: (ids) => db.prepare(
    `SELECT * FROM Contact WHERE id IN (${ids.map(() => '?').join(',')}) AND deletedAt IS NULL`
  ),
  getCluster: db.prepare(`
    SELECT * FROM Contact
    WHERE deletedAt IS NULL AND (id = @primaryId OR linkedId = @primaryId)
    ORDER BY createdAt ASC, id ASC
  `),
  insertContact: db.prepare(`
    INSERT INTO Contact (phoneNumber, email, linkedId, linkPrecedence, createdAt, updatedAt)
    VALUES (@phoneNumber, @email, @linkedId, @linkPrecedence, strftime('%Y-%m-%d %H:%M:%f', 'now'), strftime('%Y-%m-%d %H:%M:%f', 'now'))
  `),
  demoteToSecondary: db.prepare(`
    UPDATE Contact
    SET linkPrecedence = 'secondary', linkedId = @newLinkedId, updatedAt = strftime('%Y-%m-%d %H:%M:%f', 'now')
    WHERE id = @id
  `),
  reparentChildren: db.prepare(`
    UPDATE Contact
    SET linkedId = @newLinkedId, updatedAt = strftime('%Y-%m-%d %H:%M:%f', 'now')
    WHERE linkedId = @oldLinkedId AND deletedAt IS NULL
  `),
};

function normalize(value) {
  return value === undefined || value === null || value === '' ? null : String(value);
}

/**
 * Main entry point.
 * @param {{email?: string|null, phoneNumber?: string|null}} payload
 * @returns {{primaryContactId:number, emails:string[], phoneNumbers:string[], secondaryContactIds:number[]}}
 */
function identify(payload) {
  const email = normalize(payload.email);
  const phoneNumber = normalize(payload.phoneNumber);

  if (!email && !phoneNumber) {
    const err = new Error('At least one of "email" or "phoneNumber" must be provided.');
    err.statusCode = 400;
    throw err;
  }

  const directMatches = stmts.findDirectMatches.all({ email, phoneNumber });

  // ---- Case 1: nobody matches yet -> brand new, unaffiliated primary contact ----
  if (directMatches.length === 0) {
    const info = stmts.insertContact.run({
      phoneNumber,
      email,
      linkedId: null,
      linkPrecedence: 'primary',
    });
    const created = stmts.getById.get(info.lastInsertRowid);
    return formatResponse([created], created);
  }

  // ---- Resolve every matched contact up to its root primary ----
  const primaryIds = new Set(
    directMatches.map((c) => (c.linkPrecedence === 'primary' ? c.id : c.linkedId))
  );

  let primaries = stmts.getByIds([...primaryIds]).all(...primaryIds);
  primaries.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt) || a.id - b.id);

  const truePrimary = primaries[0];

  // ---- Case 2: the request bridges two previously-separate identities ----
  // (e.g. one order used email A + phone X, another used email B + phone X was
  // never seen, but a third order links email A with phone Y that already
  // belonged to a different primary). The OLDER primary wins; the newer one
  // -- and everything that was hanging off it -- gets folded in as secondary.
  for (const stalePrimary of primaries.slice(1)) {
    stmts.demoteToSecondary.run({ id: stalePrimary.id, newLinkedId: truePrimary.id });
    stmts.reparentChildren.run({ oldLinkedId: stalePrimary.id, newLinkedId: truePrimary.id });
  }

  // ---- Gather the (now fully merged) cluster ----
  let cluster = stmts.getCluster.all({ primaryId: truePrimary.id });

  const existingEmails = new Set(cluster.map((c) => c.email).filter(Boolean));
  const existingPhones = new Set(cluster.map((c) => c.phoneNumber).filter(Boolean));

  const introducesNewEmail = email && !existingEmails.has(email);
  const introducesNewPhone = phoneNumber && !existingPhones.has(phoneNumber);

  // ---- Case 3: matched an existing cluster but brought new info -> secondary ----
  if (introducesNewEmail || introducesNewPhone) {
    const info = stmts.insertContact.run({
      phoneNumber,
      email,
      linkedId: truePrimary.id,
      linkPrecedence: 'secondary',
    });
    cluster.push(stmts.getById.get(info.lastInsertRowid));
  }

  return formatResponse(cluster, truePrimary);
}

function formatResponse(cluster, primary) {
  const emails = [];
  const phoneNumbers = [];
  const secondaryContactIds = [];

  // Primary's own values go first, per the spec's implied ordering.
  if (primary.email) emails.push(primary.email);
  if (primary.phoneNumber) phoneNumbers.push(primary.phoneNumber);

  const sorted = [...cluster].sort(
    (a, b) => new Date(a.createdAt) - new Date(b.createdAt) || a.id - b.id
  );

  for (const c of sorted) {
    if (c.id === primary.id) continue;
    if (c.email && !emails.includes(c.email)) emails.push(c.email);
    if (c.phoneNumber && !phoneNumbers.includes(c.phoneNumber)) phoneNumbers.push(c.phoneNumber);
    secondaryContactIds.push(c.id);
  }

  return {
    primaryContactId: primary.id,
    emails,
    phoneNumbers,
    secondaryContactIds,
  };
}

module.exports = { identify };
