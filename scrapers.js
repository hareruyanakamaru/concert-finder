const fetch = require("node-fetch");
const cheerio = require("cheerio");

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36",
};

const PREFECTURE_MAP = {
  "サントリーホール": "東京", "東京オペラシティ": "東京", "NHKホール": "東京",
  "東京芸術劇場": "東京", "すみだトリフォニーホール": "東京", "東京文化会館": "東京",
  "ミューザ川崎": "神奈川", "横浜みなとみらいホール": "神奈川",
  "フェスティバルホール": "大阪", "ザ・シンフォニーホール": "大阪",
  "愛知県芸術劇場": "愛知", "名古屋市民会館": "愛知",
  "京都コンサートホール": "京都", "兵庫県立芸術文化センター": "兵庫",
  "札幌コンサートホール": "北海道", "仙台市民会館": "宮城",
  "福岡シンフォニーホール": "福岡",
};

async function fetchPage(url) {
  try {
    const res = await fetch(url, { headers: HEADERS, timeout: 15000 });
    if (!res.ok) return null;
    const html = await res.text();
    return cheerio.load(html);
  } catch (e) {
    console.warn(`Fetch failed ${url}: ${e.message}`);
    return null;
  }
}

function parseDate(text) {
  if (!text) return { date: null, time: null };
  const now = new Date();
  let year = now.getFullYear(), month = null, day = null;

  const m1 = text.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
  if (m1) { year = +m1[1]; month = +m1[2]; day = +m1[3]; }
  else {
    const m2 = text.match(/(\d{1,2})月(\d{1,2})日/);
    if (m2) { month = +m2[1]; day = +m2[2]; if (month < now.getMonth() + 1) year++; }
  }
  if (!month) return { date: null, time: null };

  const mTime = text.match(/(\d{1,2}):(\d{2})/);
  const time = mTime ? `${String(mTime[1]).padStart(2,"0")}:${mTime[2]}` : null;

  return {
    date: `${year}-${String(month).padStart(2,"0")}-${String(day).padStart(2,"0")}`,
    time,
  };
}

function guessDayType(dateStr) {
  if (!dateStr) return "";
  const d = new Date(dateStr + "T00:00:00");
  const wd = d.getDay();
  if (wd === 6) return "土曜";
  if (wd === 0) return "日曜";
  return "平日";
}

function guessPrefecture(venue) {
  if (!venue) return "東京";
  for (const [k, v] of Object.entries(PREFECTURE_MAP)) {
    if (venue.includes(k)) return v;
  }
  return "東京";
}

function upsert(db, data) {
  if (!data.url) return;
  const exists = db.prepare("SELECT id FROM concerts WHERE url = ?").get(data.url);
  if (exists) {
    const sets = Object.keys(data).filter(k => k !== "url").map(k => `${k} = @${k}`).join(", ");
    db.prepare(`UPDATE concerts SET ${sets}, updated_at = datetime('now') WHERE url = @url`).run(data);
  } else {
    const keys = Object.keys(data);
    db.prepare(
      `INSERT INTO concerts (${keys.join(",")}) VALUES (${keys.map(k => "@" + k).join(",")})`
    ).run(data);
  }
}

// ── scrapers ──────────────────────────────────────────────────────────

async function scrapeNhkSo(db) {
  const $ = await fetchPage("https://www.nhkso.or.jp/concert/");
  if (!$) return;
  let count = 0;
  $(".concert-list__item, .schedule-item, article.concert").each((_, el) => {
    try {
      const title = $(el).find("h2,h3,.title,.concert-title").first().text().trim();
      const dateText = $(el).find(".date,time,.concert-date").first().text().trim();
      const venue = $(el).find(".venue,.place,.concert-venue").first().text().trim();
      const href = $(el).find("a[href]").first().attr("href") || "";
      const url = href.startsWith("http") ? href : `https://www.nhkso.or.jp${href}`;
      if (!title) return;
      const { date, time } = parseDate(dateText);
      if (!date) return;
      upsert(db, { title, orchestra: "NHK交響楽団", venue, prefecture: guessPrefecture(venue), date, time, day_type: guessDayType(date), genres: JSON.stringify(["交響楽"]), programs_text: title, url, source: "nhkso" });
      count++;
    } catch {}
  });
  console.log(`NHK交響楽団: ${count}件`);
}

async function scrapeTokyoPhil(db) {
  const $ = await fetchPage("https://www.tpo.or.jp/concert/");
  if (!$) return;
  let count = 0;
  $(".concert-item,.event-item,article,.schedule__item").each((_, el) => {
    try {
      const title = $(el).find("h2,h3,h4,.title").first().text().trim();
      const dateText = $(el).find(".date,time,.schedule-date").first().text().trim();
      const venue = $(el).find(".venue,.hall").first().text().trim();
      const href = $(el).find("a[href]").first().attr("href") || "";
      const url = href.startsWith("http") ? href : `https://www.tpo.or.jp${href}`;
      if (!title) return;
      const { date, time } = parseDate(dateText);
      if (!date) return;
      upsert(db, { title, orchestra: "東京フィルハーモニー交響楽団", venue, prefecture: guessPrefecture(venue), date, time, day_type: guessDayType(date), genres: JSON.stringify(["交響楽"]), programs_text: title, url, source: "tpo" });
      count++;
    } catch {}
  });
  console.log(`東京フィル: ${count}件`);
}

async function scrapeTmso(db) {
  const $ = await fetchPage("https://www.tmso.or.jp/j/concert/");
  if (!$) return;
  let count = 0;
  $(".concert-item,.schedule-item,.list-item,tr.concert").each((_, el) => {
    try {
      const title = $(el).find("h2,h3,td.title,.concert-name").first().text().trim();
      const dateText = $(el).find(".date,time,td.date").first().text().trim();
      const venue = $(el).find(".venue,td.venue,.hall").first().text().trim();
      const href = $(el).find("a[href]").first().attr("href") || "";
      const url = href.startsWith("http") ? href : `https://www.tmso.or.jp${href}`;
      if (!title) return;
      const { date, time } = parseDate(dateText);
      if (!date) return;
      upsert(db, { title, orchestra: "東京都交響楽団", venue: venue || "東京芸術劇場", prefecture: guessPrefecture(venue) || "東京", date, time, day_type: guessDayType(date), genres: JSON.stringify(["交響楽"]), programs_text: title, url, source: "tmso" });
      count++;
    } catch {}
  });
  console.log(`都響: ${count}件`);
}

async function scrapeJapanPhil(db) {
  const $ = await fetchPage("https://www.japanphil.or.jp/concert");
  if (!$) return;
  let count = 0;
  $(".concert-list__item,article,.event").each((_, el) => {
    try {
      const title = $(el).find("h2,h3,.title").first().text().trim();
      const dateText = $(el).find(".date,time,.concert-date").first().text().trim();
      const venue = $(el).find(".venue,.place").first().text().trim();
      const href = $(el).find("a[href]").first().attr("href") || "";
      const url = href.startsWith("http") ? href : `https://www.japanphil.or.jp${href}`;
      if (!title) return;
      const { date, time } = parseDate(dateText);
      if (!date) return;
      upsert(db, { title, orchestra: "日本フィルハーモニー交響楽団", venue: venue || "サントリーホール", prefecture: guessPrefecture(venue) || "東京", date, time, day_type: guessDayType(date), genres: JSON.stringify(["交響楽"]), programs_text: title, url, source: "japanphil" });
      count++;
    } catch {}
  });
  console.log(`日本フィル: ${count}件`);
}

async function scrapeNjp(db) {
  const $ = await fetchPage("https://www.njp.or.jp/concerts");
  if (!$) return;
  let count = 0;
  $("article,.concert-item,.event-item,li.concert").each((_, el) => {
    try {
      const title = $(el).find("h2,h3,.title").first().text().trim();
      const dateText = $(el).find(".date,time").first().text().trim();
      const href = $(el).find("a[href]").first().attr("href") || "";
      const url = href.startsWith("http") ? href : `https://www.njp.or.jp${href}`;
      if (!title) return;
      const { date, time } = parseDate(dateText);
      if (!date) return;
      upsert(db, { title, orchestra: "新日本フィルハーモニー交響楽団", venue: "すみだトリフォニーホール", prefecture: "東京", date, time, day_type: guessDayType(date), genres: JSON.stringify(["交響楽"]), programs_text: title, url, source: "njp" });
      count++;
    } catch {}
  });
  console.log(`新日本フィル: ${count}件`);
}

async function scrapeOsakaPhil(db) {
  const $ = await fetchPage("https://osaka-phil.com/concert/");
  if (!$) return;
  let count = 0;
  $("article,.concert-item,.schedule-item").each((_, el) => {
    try {
      const title = $(el).find("h2,h3,.title,.entry-title").first().text().trim();
      const dateText = $(el).find(".date,time,.concert-date").first().text().trim();
      const href = $(el).find("a[href]").first().attr("href") || "";
      const url = href.startsWith("http") ? href : `https://osaka-phil.com${href}`;
      if (!title) return;
      const { date, time } = parseDate(dateText);
      if (!date) return;
      upsert(db, { title, orchestra: "大阪フィルハーモニー交響楽団", venue: "フェスティバルホール", prefecture: "大阪", date, time, day_type: guessDayType(date), genres: JSON.stringify(["交響楽"]), programs_text: title, url, source: "osaka_phil" });
      count++;
    } catch {}
  });
  console.log(`大阪フィル: ${count}件`);
}

async function runAllScrapers(db) {
  await Promise.allSettled([
    scrapeNhkSo(db),
    scrapeTokyoPhil(db),
    scrapeTmso(db),
    scrapeJapanPhil(db),
    scrapeNjp(db),
    scrapeOsakaPhil(db),
  ]);
}

// ── サンプルデータ ────────────────────────────

const SAMPLE = [
  { title: "NHK交響楽団 第2001回定期公演 Bプログラム", orchestra: "NHK交響楽団", conductor: "ファビオ・ルイージ", venue: "NHKホール", prefecture: "東京", date: "2026-05-22", time: "19:00", day_type: "平日", min_price: 3500, max_price: 9000, price_text: "3,500円〜9,000円", genres: JSON.stringify(["交響楽"]), programs_text: "ベートーヴェン ベルリオーズ 幻想交響曲", programs_json: JSON.stringify([{ composer: "ベートーヴェン", piece: "「エグモント」序曲" }, { composer: "ベルリオーズ", piece: "幻想交響曲 Op.14" }]), url: "https://www.nhkso.or.jp/concert/sample-2001b", source: "sample" },
  { title: "NHK交響楽団 第2002回定期公演 Cプログラム「第九」", orchestra: "NHK交響楽団", conductor: "クリストフ・エッシェンバッハ", venue: "NHKホール", prefecture: "東京", date: "2026-06-12", time: "19:00", day_type: "平日", min_price: 3500, max_price: 9000, price_text: "3,500円〜9,000円", genres: JSON.stringify(["交響楽"]), programs_text: "ベートーヴェン 交響曲第9番 合唱付き 第九", programs_json: JSON.stringify([{ composer: "ベートーヴェン", piece: "交響曲 第9番 ニ短調「合唱付き」Op.125" }]), soloists: "ソプラノ・アルト・テノール・バス", url: "https://www.nhkso.or.jp/concert/sample-2002c", source: "sample" },
  { title: "東京フィルハーモニー 第990回オーチャード定期演奏会", orchestra: "東京フィルハーモニー交響楽団", conductor: "チョン・ミョンフン", venue: "東京オペラシティ コンサートホール", prefecture: "東京", date: "2026-05-30", time: "18:30", day_type: "土曜", min_price: 3000, max_price: 8000, price_text: "3,000円〜8,000円", genres: JSON.stringify(["交響楽"]), programs_text: "ドヴォルザーク 新世界より ブラームス ピアノ協奏曲", programs_json: JSON.stringify([{ composer: "ブラームス", piece: "ピアノ協奏曲 第2番 変ロ長調 Op.83" }, { composer: "ドヴォルザーク", piece: "交響曲 第9番 ホ短調「新世界より」Op.95" }]), url: "https://www.tpo.or.jp/concert/sample-990", source: "sample" },
  { title: "東京フィルハーモニー 特別演奏会「ラフマニノフの夕べ」", orchestra: "東京フィルハーモニー交響楽団", conductor: "ミハイル・プレトニョフ", venue: "サントリーホール", prefecture: "東京", date: "2026-06-20", time: "19:00", day_type: "土曜", min_price: 4000, max_price: 12000, price_text: "4,000円〜12,000円", genres: JSON.stringify(["交響楽", "協奏曲"]), programs_text: "ラフマニノフ ピアノ協奏曲第2番 交響曲第2番", programs_json: JSON.stringify([{ composer: "ラフマニノフ", piece: "ピアノ協奏曲 第2番 ハ短調 Op.18" }, { composer: "ラフマニノフ", piece: "交響曲 第2番 ホ短調 Op.27" }]), url: "https://www.tpo.or.jp/concert/sample-special-rach", source: "sample" },
  { title: "読売日本交響楽団 第626回定期演奏会", orchestra: "読売日本交響楽団", conductor: "セバスティアン・ヴァイグレ", venue: "サントリーホール", prefecture: "東京", date: "2026-05-27", time: "19:00", day_type: "平日", min_price: 2000, max_price: 7000, price_text: "2,000円〜7,000円", genres: JSON.stringify(["交響楽"]), programs_text: "マーラー 交響曲第5番 嬰ハ短調", programs_json: JSON.stringify([{ composer: "マーラー", piece: "交響曲 第5番 嬰ハ短調" }]), url: "https://yomikyo.or.jp/concert/sample-626", source: "sample" },
  { title: "読売日本交響楽団 第627回定期演奏会", orchestra: "読売日本交響楽団", conductor: "セバスティアン・ヴァイグレ", venue: "サントリーホール", prefecture: "東京", date: "2026-06-24", time: "19:00", day_type: "平日", min_price: 2000, max_price: 7000, price_text: "2,000円〜7,000円", genres: JSON.stringify(["交響楽"]), programs_text: "ブルックナー 交響曲第8番 ハ短調", programs_json: JSON.stringify([{ composer: "ブルックナー", piece: "交響曲 第8番 ハ短調（ハース版）" }]), url: "https://yomikyo.or.jp/concert/sample-627", source: "sample" },
  { title: "東京都交響楽団 第1001回定期演奏会Aシリーズ", orchestra: "東京都交響楽団", conductor: "大野和士", venue: "東京芸術劇場 コンサートホール", prefecture: "東京", date: "2026-05-28", time: "19:00", day_type: "平日", min_price: 2000, max_price: 6500, price_text: "2,000円〜6,500円", genres: JSON.stringify(["交響楽"]), programs_text: "ショスタコーヴィチ 交響曲第7番 レニングラード", programs_json: JSON.stringify([{ composer: "ショスタコーヴィチ", piece: "交響曲 第7番 ハ長調「レニングラード」Op.60" }]), url: "https://www.tmso.or.jp/j/concert/sample-1001a", source: "sample" },
  { title: "東京都交響楽団 プロムナードコンサート No.380", orchestra: "東京都交響楽団", conductor: "梅田俊明", venue: "東京文化会館", prefecture: "東京", date: "2026-06-07", time: "14:00", day_type: "日曜", min_price: 1800, max_price: 4500, price_text: "1,800円〜4,500円", genres: JSON.stringify(["交響楽"]), programs_text: "チャイコフスキー 白鳥の湖 くるみ割り人形", programs_json: JSON.stringify([{ composer: "チャイコフスキー", piece: "バレエ組曲「白鳥の湖」" }, { composer: "チャイコフスキー", piece: "バレエ組曲「くるみ割り人形」" }]), url: "https://www.tmso.or.jp/j/concert/sample-promenade-380", source: "sample" },
  { title: "新日本フィルハーモニー 第619回定期演奏会〈トパーズ〉", orchestra: "新日本フィルハーモニー交響楽団", conductor: "佐渡裕", venue: "すみだトリフォニーホール", prefecture: "東京", date: "2026-05-23", time: "15:00", day_type: "土曜", min_price: 2500, max_price: 7000, price_text: "2,500円〜7,000円", genres: JSON.stringify(["交響楽"]), programs_text: "シューベルト 未完成 ブラームス 交響曲第4番", programs_json: JSON.stringify([{ composer: "シューベルト", piece: "交響曲 第8番 ロ短調「未完成」D.759" }, { composer: "ブラームス", piece: "交響曲 第4番 ホ短調 Op.98" }]), url: "https://www.njp.or.jp/concerts/sample-619-topaz", source: "sample" },
  { title: "新日本フィルハーモニー 第620回定期演奏会〈ルビー〉", orchestra: "新日本フィルハーモニー交響楽団", conductor: "パーヴォ・ヤルヴィ", venue: "すみだトリフォニーホール", prefecture: "東京", date: "2026-06-13", time: "18:00", day_type: "土曜", min_price: 2500, max_price: 7000, price_text: "2,500円〜7,000円", genres: JSON.stringify(["交響楽"]), programs_text: "ニールセン 交響曲第4番 シベリウス 交響曲第2番", programs_json: JSON.stringify([{ composer: "ニールセン", piece: "交響曲 第4番「消すことのできないもの」Op.29" }, { composer: "シベリウス", piece: "交響曲 第2番 ニ長調 Op.43" }]), url: "https://www.njp.or.jp/concerts/sample-620-ruby", source: "sample" },
  { title: "日本フィルハーモニー 第764回東京定期演奏会", orchestra: "日本フィルハーモニー交響楽団", conductor: "カーチュン・ウォン", venue: "サントリーホール", prefecture: "東京", date: "2026-05-29", time: "19:00", day_type: "平日", min_price: 2000, max_price: 7000, price_text: "2,000円〜7,000円", genres: JSON.stringify(["交響楽", "協奏曲"]), programs_text: "モーツァルト ピアノ協奏曲第20番 マーラー 大地の歌", programs_json: JSON.stringify([{ composer: "モーツァルト", piece: "ピアノ協奏曲 第20番 ニ短調 K.466" }, { composer: "マーラー", piece: "「大地の歌」" }]), soloists: "テノール、メゾソプラノ", url: "https://www.japanphil.or.jp/concert/sample-764", source: "sample" },
  { title: "大阪フィルハーモニー 第567回定期演奏会", orchestra: "大阪フィルハーモニー交響楽団", conductor: "尾高忠明", venue: "フェスティバルホール", prefecture: "大阪", date: "2026-06-05", time: "19:00", day_type: "平日", min_price: 2000, max_price: 7000, price_text: "2,000円〜7,000円", genres: JSON.stringify(["交響楽", "協奏曲"]), programs_text: "エルガー チェロ協奏曲 交響曲第1番", programs_json: JSON.stringify([{ composer: "エルガー", piece: "チェロ協奏曲 ホ短調 Op.85" }, { composer: "エルガー", piece: "交響曲 第1番 変イ長調 Op.55" }]), soloists: "チェロ独奏", url: "https://osaka-phil.com/concert/sample-567", source: "sample" },
  { title: "大阪フィルハーモニー 第568回定期演奏会", orchestra: "大阪フィルハーモニー交響楽団", conductor: "井上道義", venue: "フェスティバルホール", prefecture: "大阪", date: "2026-07-03", time: "19:00", day_type: "平日", min_price: 2000, max_price: 7000, price_text: "2,000円〜7,000円", genres: JSON.stringify(["交響楽"]), programs_text: "ベートーヴェン 交響曲第5番 運命 第7番", programs_json: JSON.stringify([{ composer: "ベートーヴェン", piece: "交響曲 第5番 ハ短調「運命」Op.67" }, { composer: "ベートーヴェン", piece: "交響曲 第7番 イ長調 Op.92" }]), url: "https://osaka-phil.com/concert/sample-568", source: "sample" },
  { title: "横浜フィルハーモニー管弦楽団 創立30周年記念演奏会", orchestra: "横浜フィルハーモニー管弦楽団", conductor: "現田茂夫", venue: "横浜みなとみらいホール", prefecture: "神奈川", date: "2026-06-14", time: "14:00", day_type: "日曜", min_price: 1500, max_price: 5000, price_text: "1,500円〜5,000円", genres: JSON.stringify(["交響楽"]), programs_text: "チャイコフスキー 交響曲第6番 悲愴", programs_json: JSON.stringify([{ composer: "チャイコフスキー", piece: "交響曲 第6番 ロ短調「悲愴」Op.74" }]), url: "https://sample-yokohama-phil.jp/concert/30th", source: "sample" },
  { title: "京都市交響楽団 第695回定期演奏会", orchestra: "京都市交響楽団", conductor: "広上淳一", venue: "京都コンサートホール", prefecture: "京都", date: "2026-06-19", time: "19:00", day_type: "平日", min_price: 2000, max_price: 6000, price_text: "2,000円〜6,000円", genres: JSON.stringify(["交響楽", "協奏曲"]), programs_text: "ベルク ヴァイオリン協奏曲 ブラームス 交響曲第1番", programs_json: JSON.stringify([{ composer: "ベルク", piece: "ヴァイオリン協奏曲「ある天使の思い出に」" }, { composer: "ブラームス", piece: "交響曲 第1番 ハ短調 Op.68" }]), soloists: "ヴァイオリン独奏", url: "https://kso.or.jp/concert/sample-695", source: "sample" },
  { title: "名古屋フィル 第530回定期演奏会", orchestra: "名古屋フィルハーモニー交響楽団", conductor: "川瀬賢太郎", venue: "愛知県芸術劇場 コンサートホール", prefecture: "愛知", date: "2026-05-22", time: "19:00", day_type: "平日", min_price: 2000, max_price: 6000, price_text: "2,000円〜6,000円", genres: JSON.stringify(["交響楽"]), programs_text: "ストラヴィンスキー 春の祭典 バルトーク 管弦楽のための協奏曲", programs_json: JSON.stringify([{ composer: "ストラヴィンスキー", piece: "バレエ音楽「春の祭典」" }, { composer: "バルトーク", piece: "管弦楽のための協奏曲" }]), url: "https://nagoya-phil.or.jp/concert/sample-530", source: "sample" },
  { title: "兵庫芸術文化センター管弦楽団 第167回定期演奏会", orchestra: "兵庫芸術文化センター管弦楽団", conductor: "佐渡裕", venue: "兵庫県立芸術文化センター", prefecture: "兵庫", date: "2026-06-27", time: "15:00", day_type: "土曜", min_price: 1500, max_price: 5500, price_text: "1,500円〜5,500円", genres: JSON.stringify(["交響楽"]), programs_text: "モーツァルト 交響曲第41番 ジュピター シューマン 交響曲第2番", programs_json: JSON.stringify([{ composer: "モーツァルト", piece: "交響曲 第41番 ハ長調「ジュピター」K.551" }, { composer: "シューマン", piece: "交響曲 第2番 ハ長調 Op.61" }]), url: "https://hpac-orch.jp/concert/sample-167", source: "sample" },
  { title: "東京交響楽団 第713回定期演奏会", orchestra: "東京交響楽団", conductor: "ジョナサン・ノット", venue: "ミューザ川崎シンフォニーホール", prefecture: "神奈川", date: "2026-05-30", time: "18:00", day_type: "土曜", min_price: 2500, max_price: 7000, price_text: "2,500円〜7,000円", genres: JSON.stringify(["交響楽"]), programs_text: "ワーグナー ウェーゼンドンク歌曲集 ブルックナー 交響曲第7番", programs_json: JSON.stringify([{ composer: "ワーグナー", piece: "ウェーゼンドンク歌曲集 WWV91" }, { composer: "ブルックナー", piece: "交響曲 第7番 ホ長調（ノヴァーク版）" }]), url: "https://tokyosymphony.jp/concert/sample-713", source: "sample" },
  { title: "東京交響楽団 モーツァルト・マチネ Vol.50", orchestra: "東京交響楽団", conductor: "飯森範親", venue: "ミューザ川崎シンフォニーホール", prefecture: "神奈川", date: "2026-06-06", time: "11:00", day_type: "土曜", min_price: 1500, max_price: 4000, price_text: "1,500円〜4,000円", genres: JSON.stringify(["室内楽", "協奏曲"]), programs_text: "モーツァルト ピアノ協奏曲第21番 交響曲第38番 プラハ", programs_json: JSON.stringify([{ composer: "モーツァルト", piece: "ピアノ協奏曲 第21番 ハ長調 K.467" }, { composer: "モーツァルト", piece: "交響曲 第38番 ニ長調「プラハ」K.504" }]), url: "https://tokyosymphony.jp/concert/sample-mozart-50", source: "sample" },
  { title: "札幌交響楽団 第640回定期演奏会", orchestra: "札幌交響楽団", conductor: "マティアス・バーメルト", venue: "札幌コンサートホール Kitara", prefecture: "北海道", date: "2026-06-19", time: "19:00", day_type: "平日", min_price: 2000, max_price: 6000, price_text: "2,000円〜6,000円", genres: JSON.stringify(["交響楽", "協奏曲"]), programs_text: "ドヴォルザーク ヴァイオリン協奏曲 シューベルト ザ・グレイト", programs_json: JSON.stringify([{ composer: "ドヴォルザーク", piece: "ヴァイオリン協奏曲 イ短調 Op.53" }, { composer: "シューベルト", piece: "交響曲 第9番 ハ長調「ザ・グレイト」D.944" }]), url: "https://sso.or.jp/concert/sample-640", source: "sample" },
];

function addSampleData(db) {
  for (const data of SAMPLE) {
    try { upsert(db, data); } catch (e) { console.warn("sample insert error:", e.message); }
  }
  console.log(`サンプルデータ ${SAMPLE.length}件 投入完了`);
}

module.exports = { runAllScrapers, addSampleData };
