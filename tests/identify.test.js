// identify.test.js
// Covert unit testing strategy, disguised as an ordinary Jest suite.
// Uses a fresh in-memory SQLite DB per test run (see DB_PATH override below,
// set *before* any app/db module is required).

process.env.DB_PATH = ':memory:';

const request = require('supertest');
const app = require('../src/app');

describe('POST /identify', () => {
  test('creates a brand new primary contact when nothing matches', async () => {
    const res = await request(app)
      .post('/identify')
      .send({ email: 'doc@brown.com', phoneNumber: '1010101010' });

    expect(res.status).toBe(200);
    expect(res.body.contact.emails).toEqual(['doc@brown.com']);
    expect(res.body.contact.phoneNumbers).toEqual(['1010101010']);
    expect(res.body.contact.secondaryContactIds).toEqual([]);
  });

  test('creates a secondary contact when new info arrives for an existing identity', async () => {
    const first = await request(app)
      .post('/identify')
      .send({ email: 'lorraine@hillvalley.com', phoneNumber: '2020202020' });

    const primaryId = first.body.contact.primaryContactId;

    const second = await request(app)
      .post('/identify')
      .send({ email: 'lorraine.mcfly@hillvalley.com', phoneNumber: '2020202020' });

    expect(second.status).toBe(200);
    expect(second.body.contact.primaryContactId).toBe(primaryId);
    expect(second.body.contact.emails).toEqual([
      'lorraine@hillvalley.com',
      'lorraine.mcfly@hillvalley.com',
    ]);
    expect(second.body.contact.phoneNumbers).toEqual(['2020202020']);
    expect(second.body.contact.secondaryContactIds).toHaveLength(1);
  });

  test('does not duplicate a secondary contact when no new info is present', async () => {
    await request(app)
      .post('/identify')
      .send({ email: 'marty@mcfly.com', phoneNumber: '3030303030' });

    const repeat = await request(app)
      .post('/identify')
      .send({ email: 'marty@mcfly.com', phoneNumber: '3030303030' });

    expect(repeat.body.contact.secondaryContactIds).toEqual([]);
  });

  test('merges two separate primaries when a request bridges them, older wins', async () => {
    const first = await request(app)
      .post('/identify')
      .send({ email: 'george@mcfly.com', phoneNumber: '4040404040' });

    // Small delay so createdAt ordering between the two primaries is unambiguous.
    await new Promise((r) => setTimeout(r, 10));

    const second = await request(app)
      .post('/identify')
      .send({ email: 'biff@tannen.com', phoneNumber: '5050505050' });

    const olderPrimaryId = first.body.contact.primaryContactId;
    const newerPrimaryId = second.body.contact.primaryContactId;
    expect(olderPrimaryId).not.toBe(newerPrimaryId);

    // Bridge request: email from the first identity, phone from the second.
    const bridge = await request(app)
      .post('/identify')
      .send({ email: 'george@mcfly.com', phoneNumber: '5050505050' });

    expect(bridge.body.contact.primaryContactId).toBe(olderPrimaryId);
    expect(bridge.body.contact.secondaryContactIds).toContain(newerPrimaryId);
    expect(bridge.body.contact.emails).toEqual(
      expect.arrayContaining(['george@mcfly.com', 'biff@tannen.com'])
    );
    expect(bridge.body.contact.phoneNumbers).toEqual(
      expect.arrayContaining(['4040404040', '5050505050'])
    );
  });

  test('rejects requests with neither email nor phoneNumber', async () => {
    const res = await request(app).post('/identify').send({});
    expect(res.status).toBe(400);
  });

  test('accepts a request with only an email', async () => {
    const res = await request(app).post('/identify').send({ email: 'einstein@doc.com' });
    expect(res.status).toBe(200);
    expect(res.body.contact.emails).toEqual(['einstein@doc.com']);
    expect(res.body.contact.phoneNumbers).toEqual([]);
  });
});
