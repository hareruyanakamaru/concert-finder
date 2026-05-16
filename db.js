const Database = require("better-sqlite3");
const path = require("path");

let db;

function initDb() {
  db = new Database(path.join(__dirname, "concerts.db"));
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS concerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      orchestra TEXT,
      conductor TEXT,
      venue TEXT,
      prefecture TEXT,
      date TEXT,
      time TEXT,
      day_type TEXT,
      min_price INTEGER,
      max_price INTEGER,
      price_text TEXT,
      genres TEXT,
      programs_text TEXT,
      programs_json TEXT,
      soloists TEXT,
      url TEXT UNIQUE,
      ticket_url TEXT,
      source TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `);
  return db;
}

function getDb() {
  if (!db) initDb();
  return db;
}

module.exports = { initDb, getDb };
