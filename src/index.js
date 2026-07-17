// index.js
// Boots the HTTP server. Kept separate from app.js so tests can import
// the Express app without opening a real network port.

const app = require('./app');

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Identity reconciliation service listening on port ${PORT}`);
});
