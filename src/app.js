// app.js
// Express app definition, separated from server startup (src/index.js) so
// tests can import the app directly without binding to a real port.

const express = require('express');
const { identify } = require('./identifyService');

const app = express();
app.use(express.json());

// Health check -- handy for container orchestration / smoke tests.
app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.post('/identify', (req, res) => {
  try {
    const { email, phoneNumber } = req.body || {};
    const result = identify({ email, phoneNumber });
    return res.status(200).json({ contact: result });
  } catch (err) {
    if (err.statusCode === 400) {
      return res.status(400).json({ error: err.message });
    }
    // Bonus: don't leak internals to the outside world -- log the real
    // error server-side, but hand back a deliberately vague response.
    console.error('[identify] unexpected failure:', err);
    return res.status(500).json({ error: 'Unable to process request at this time.' });
  }
});

// Catch-all 404 -- deliberately generic, doesn't reveal the route table.
app.use((req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

module.exports = app;
