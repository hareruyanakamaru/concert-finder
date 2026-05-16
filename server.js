const express = require("express");
const path = require("path");
const cron = require("node-cron");
const { initDb, getDb } = require("./db");
const { runAllScrapers, addSampleData } = require("./scrapers");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "static")));

// ─── 起動処理 ───────────────────────────────
async function startup() {
  initDb();
  const db = getDb();
  const count = db.prepare("SELECT COUNT(*) as c FROM concerts").get().c;
  if (count === 0) {
    addSampleData(db);
    console.log("サンプルデータを投入しました");
  }

  // 6時間ごとに自動スクレイピング
  cron.schedule("0 */6 * * *", () => {
    console.log("自動スクレイピング開始...");
    runAllScrapers(db).catch(console.error);
  });

  console.log("起動完了");
}

// ─── API: コンサート一覧 ─────────────────────
app.get("/api/concerts", (req, res) => {
  const db = getDb();
  const {
    q, orchestra, conductor, composer, venue, prefecture,
    genre, day_type, min_price, max_price, date_from, date_to,
    limit = 60, offset = 0,
  } = req.query;

  const today = new Date().toISOString().split("T")[0];
  let sql = "SELECT * FROM concerts WHERE date >= ?";
  const params = [today];

  if (q) {
    sql += " AND (title LIKE ? OR programs_text LIKE ?)";
    params.push(`%${q}%`, `%${q}%`);
  }
  if (orchestra) { sql += " AND orchestra LIKE ?"; params.push(`%${orchestra}%`); }
  if (conductor) { sql += " AND conductor LIKE ?"; params.push(`%${conductor}%`); }
  if (composer)  { sql += " AND programs_text LIKE ?"; params.push(`%${composer}%`); }
  if (venue)     { sql += " AND venue LIKE ?"; params.push(`%${venue}%`); }
  if (prefecture){ sql += " AND prefecture = ?"; params.push(prefecture); }
  if (genre)     { sql += " AND genres LIKE ?"; params.push(`%${genre}%`); }
  if (day_type)  { sql += " AND day_type = ?"; params.push(day_type); }
  if (min_price) { sql += " AND min_price >= ?"; params.push(Number(min_price)); }
  if (max_price) { sql += " AND min_price <= ?"; params.push(Number(max_price)); }
  if (date_from) { sql += " AND date >= ?"; params.push(date_from); }
  if (date_to)   { sql += " AND date <= ?"; params.push(date_to); }

  const total = db.prepare(sql.replace("SELECT *", "SELECT COUNT(*) as c")).get(...params).c;
  sql += " ORDER BY date ASC LIMIT ? OFFSET ?";
  params.push(Number(limit), Number(offset));

  const rows = db.prepare(sql).all(...params);
  const concerts = rows.map(r => ({
    ...r,
    genres: JSON.parse(r.genres || "[]"),
    programs: JSON.parse(r.programs_json || "[]"),
  }));

  res.json({ total, concerts });
});

// ─── API: フィルター選択肢 ───────────────────
app.get("/api/filter-options", (req, res) => {
  const db = getDb();
  const orchestras = db.prepare("SELECT DISTINCT orchestra FROM concerts WHERE orchestra IS NOT NULL ORDER BY orchestra").all().map(r => r.orchestra);
  const prefectures = db.prepare("SELECT DISTINCT prefecture FROM concerts WHERE prefecture IS NOT NULL ORDER BY prefecture").all().map(r => r.prefecture);
  const venues = db.prepare("SELECT DISTINCT venue FROM concerts WHERE venue IS NOT NULL ORDER BY venue").all().map(r => r.venue);
  const conductors = db.prepare("SELECT DISTINCT conductor FROM concerts WHERE conductor IS NOT NULL ORDER BY conductor").all().map(r => r.conductor);
  res.json({ orchestras, prefectures, venues, conductors });
});

// ─── API: 手動スクレイピング起動 ─────────────
app.post("/api/scrape", (req, res) => {
  const db = getDb();
  res.json({ message: "スクレイピングを開始しました" });
  runAllScrapers(db).then(() => {
    console.log("手動スクレイピング完了");
  }).catch(console.error);
});

// ─── API: ヘルスチェック ─────────────────────
app.get("/api/health", (req, res) => res.json({ status: "ok" }));

// ─── 起動 ───────────────────────────────────
const PORT = process.env.PORT || 8765;
startup().then(() => {
  app.listen(PORT, () => {
    console.log(`🎼 concert-finder listening on http://localhost:${PORT}`);
  });
});
