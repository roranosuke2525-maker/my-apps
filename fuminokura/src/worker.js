// 文の蔵：画面の配信と Notion API の中継（Cloudflare Worker）
// Notion のトークンはこの Worker の secret にだけ置き、ブラウザには渡さない。
// 書き換えるのは 読書メモ_DB（本）と DB_読書ハイライト の行だけ。

import "../public/parse.js"; // 書名の照合・重複の判定（画面と同じ関数を使う）
const P = globalThis.FumiParse;

const NOTION_BASE = "https://api.notion.com/v1";
const NOTION_VERSION = "2025-09-03";
const BOOK_STATUSES = ["未読", "読中", "読了"];
const SOURCES = ["📱 Kindle", "📷 付箋写真", "✍️ 手入力"];
const TITLE_MAX = 200;
const QUOTE_MAX = 1900; // Notion のタイトルは 2000 文字まで
const MEMO_MAX = 1000;
const CONTEXT_MAX = 6000;
const SAVE_MAX = 30; // 1回で足す線の数（無料プランの Worker は1回の通信が50件まで。照合の読み取りと合わせて収める）
const RICH_MAX = 2000;
const MAX_QUERY_PAGES = 5;
const COUNT_PAGES = 10; // ハイライトの数を数えるときに1冊で読む回数（1回100件）
const COUNT_BUDGET = 30; // 本棚を開くときに数え直しに使う通信の数（全体）
const LIST_SIZE = 50;
const RECENT_MAX = 100;
const SYNC_ITEMS_MAX = 3000;
const SYNC_BODY_MAX = 4 * 1024 * 1024;
const SYNC_ORIGIN = /^https:\/\/read\.amazon\.[a-z.]+$/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    // ショートカット「Kindleを取り込む」が Amazon のページから直接送る。合言葉の代わりに取り込み専用の鍵で確かめる
    if (url.pathname === "/api/kindle-sync") return kindleSyncRoute(request, env);

    try {
      checkConfig(env);
      if (!authorized(request, env)) return json({ error: "合言葉が違います" }, 401);
      const notion = notionClient(env);
      const p = url.pathname;
      const m = request.method;
      const bookHl = p.match(/^\/api\/books\/([0-9a-f-]{32,36})\/highlights$/i);
      const hl = p.match(/^\/api\/highlights\/([0-9a-f-]{32,36})$/i);

      if (p === "/api/books" && m === "GET") return json(await getBooks(notion, env));
      if (p === "/api/books" && m === "POST") return json(await addBook(notion, env, await readJson(request)));
      if (bookHl && m === "GET") return json(await getBookHighlights(notion, env, bookHl[1]));
      if (p === "/api/highlights" && m === "GET") return json(await listHighlights(notion, env, url.searchParams));
      if (p === "/api/highlights" && m === "POST") return json(await addHighlights(notion, env, await readJson(request)));
      if (p === "/api/highlights/recent" && m === "GET") return json(await recentHighlights(notion, env));
      if (hl && m === "PATCH") return json(await updateHighlight(notion, env, hl[1], await readJson(request)));
      if (p === "/api/sync-token" && m === "GET") return json({ token: await syncToken(env) });
      return json({ error: "not found" }, 404);
    } catch (err) {
      return json({ error: err.publicMessage || "サーバーでエラーが起きました" }, err.status || 500);
    }
  },
};

function checkConfig(env) {
  if (!env.NOTION_TOKEN || !env.APP_KEY || env.APP_KEY.length < 16 || !env.BOOK_DS_ID || !env.HIGHLIGHT_DS_ID) {
    throw httpError(500, "Worker の設定（NOTION_TOKEN / APP_KEY / BOOK_DS_ID / HIGHLIGHT_DS_ID）が足りません");
  }
}

function authorized(request, env) {
  const header = request.headers.get("Authorization") || "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  return constantTimeEqual(given, env.APP_KEY);
}

// 合言葉の照合は一定時間で比べる
function constantTimeEqual(a, b) {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < y.length; i++) diff |= (x[i] ?? 0) ^ y[i];
  return diff === 0;
}

function notionClient(env) {
  const base = env.NOTION_API_BASE || NOTION_BASE;
  return async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        Authorization: `Bearer ${env.NOTION_TOKEN}`,
        "Notion-Version": NOTION_VERSION,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const hint =
        data.code === "object_not_found"
          ? "Notion で 読書メモ_DB か DB_読書ハイライト にインテグレーションが接続されていません（README のセットアップ1）"
          : data.code === "unauthorized"
            ? "Notion のトークンが正しくありません"
            : data.code === "rate_limited"
              ? "Notion が混み合っています。少し待ってください"
              : `Notion エラー（${data.code || res.status}）`;
      throw httpError(res.status === 429 ? 429 : 502, hint);
    }
    return data;
  };
}

// ---------- Notion のページを読む ----------
const plain = (rich) => (rich || []).map((t) => t.plain_text ?? t.text?.content ?? "").join("");

function propText(prop) {
  if (!prop) return "";
  switch (prop.type) {
    case "title": return plain(prop.title);
    case "rich_text": return plain(prop.rich_text);
    case "select": return prop.select?.name || "";
    case "status": return prop.status?.name || "";
    default: return "";
  }
}
const propDate = (prop) => (prop?.date?.start ? prop.date.start.slice(0, 10) : null);
const propNum = (prop) => (typeof prop?.number === "number" ? prop.number : null);
const relIds = (prop) => (prop?.relation || []).map((r) => normalizeId(r.id));

function coverOf(prop) {
  for (const f of prop?.files || []) {
    const src = f.type === "external" ? f.external?.url : f.file?.url;
    if (/^https:\/\//.test(src || "")) return src;
  }
  return "";
}

function bookOf(page) {
  const p = page.properties || {};
  return {
    id: normalizeId(page.id),
    url: page.url,
    title: propText(p["書籍名"]) || "（無題）",
    author: propText(p["著者名"]),
    status: propText(p["ステータス"]) || "未読",
    cover: coverOf(p["ファイル&メディア"]),
    count: relIds(p["ハイライト"]).length,
  };
}

function highlightOf(page) {
  const p = page.properties || {};
  return {
    id: normalizeId(page.id),
    url: page.url,
    text: propText(p["引用"]),
    bookId: relIds(p["本"])[0] || "",
    page: propNum(p["ページ"]),
    loc: propText(p["位置"]),
    chapter: propText(p["章"]),
    source: propText(p["出どころ"]),
    memo: propText(p["メモ"]),
    date: propDate(p["記録日"]) || (page.created_time ? jstDate(page.created_time) : null),
    created: page.created_time || "",
  };
}

// 書き換える前に、そのページが決まった DB の行か確かめる（ほかのページには触らない）
async function rowOf(notion, id, dsId, label) {
  const page = await notion("GET", `/pages/${normalizeId(id)}`);
  if (normalizeId(page.parent?.data_source_id) !== normalizeId(dsId) || page.in_trash || page.archived) throw httpError(403, `${label}の行ではありません`);
  return page;
}

// ---------- 本（読書メモ_DB） ----------
async function getBooks(notion, env) {
  const [ds, rows] = await Promise.all([notion("GET", `/data_sources/${env.BOOK_DS_ID}`), queryAll(notion, env.BOOK_DS_ID, {})]);
  // ページの中の関連は 25 件までしか来ないので、それより多い本だけ数え直す（1回の通信の数に上限があるので COUNT_BUDGET 回まで）
  const budget = { left: COUNT_BUDGET };
  const books = await Promise.all(rows.map(async (r) => {
    const b = bookOf(r);
    const rel = r.properties?.["ハイライト"];
    if (rel?.has_more) {
      b.more = true;
      if (rel.id) Object.assign(b, await countRelation(notion, r.id, rel.id, b.count, budget));
    }
    return b;
  }));
  const authors = (ds.properties?.["著者名"]?.select?.options || []).map((o) => o.name);
  return { books, authors };
}

async function countRelation(notion, pageId, propId, fallback, budget) {
  try {
    let n = 0;
    let cursor;
    for (let i = 0; i < COUNT_PAGES; i++) {
      if (budget.left-- <= 0) return { count: Math.max(n, fallback), more: true };
      const res = await notion("GET", `/pages/${normalizeId(pageId)}/properties/${/^[\w%.-]+$/.test(propId) ? propId : encodeURIComponent(propId)}?page_size=100${cursor ? `&start_cursor=${encodeURIComponent(cursor)}` : ""}`);
      n += (res.results || []).length;
      if (!res.has_more) return { count: n, more: false };
      cursor = res.next_cursor;
    }
    return { count: n, more: true };
  } catch {
    return { count: fallback, more: true };
  }
}

function clean(v, max, label) {
  const t = String(v ?? "").replace(/\r\n?/g, "\n").trim();
  if (t.length > max) throw httpError(400, `${label}は${max}文字までです`);
  return t;
}

const rich = (s) => (s ? chunks(s).map((c) => ({ type: "text", text: { content: c } })) : []);
function chunks(s, n = RICH_MAX) {
  const out = [];
  for (let i = 0; i < s.length; i += n) out.push(s.slice(i, i + n));
  return out;
}

async function addBook(notion, env, body) {
  const ds = await notion("GET", `/data_sources/${env.BOOK_DS_ID}`);
  const authors = (ds.properties?.["著者名"]?.select?.options || []).map((o) => o.name);
  const page = await createBook(notion, env, { ...body, author: P.matchAuthor(authors, body?.author) });
  return { book: bookOf(page) };
}

async function createBook(notion, env, body) {
  const title = clean(body?.title, TITLE_MAX, "書籍名").replace(/\s+/g, " ");
  if (!title) throw httpError(400, "書籍名を入れてください");
  // 全角の空白（「村上　春樹」）は選択肢の書き方なので残し、半角の空白だけ1つにする
  const author = clean(body?.author, 60, "著者名").replace(/[ \t]+/g, " ").replace(/,/g, "，");
  const status = BOOK_STATUSES.includes(body?.status) ? body.status : "読中";
  // 著者名は選択肢。新しい名前は Notion が選択肢に足す
  const properties = { 書籍名: { title: rich(title) }, ステータス: { status: { name: status } } };
  if (author) properties["著者名"] = { select: { name: author } };
  const cover = clean(body?.cover, 500, "表紙のURL");
  if (/^https:\/\/[^\s"<>]+$/.test(cover)) properties["ファイル&メディア"] = { files: [{ type: "external", name: "cover.jpg", external: { url: cover } }] };
  return notion("POST", "/pages", { parent: { type: "data_source_id", data_source_id: env.BOOK_DS_ID }, properties });
}

// 読み始めた本は「読中」にする
async function markReading(notion, book) {
  const s = propText(book.properties?.["ステータス"]);
  if (s && s !== "未読") return book;
  return notion("PATCH", `/pages/${normalizeId(book.id)}`, { properties: { ステータス: { status: { name: "読中" } } } });
}

// ---------- ハイライト（DB_読書ハイライト） ----------
const ofBook = (bookId) => ({ filter: { property: "本", relation: { contains: normalizeId(bookId) } } });

async function getBookHighlights(notion, env, bookId) {
  await rowOf(notion, bookId, env.BOOK_DS_ID, "読書メモ_DB ");
  const highlights = (await queryAll(notion, env.HIGHLIGHT_DS_ID, ofBook(bookId))).map(highlightOf);
  highlights.sort(P.byPlace);
  return { highlights };
}

// 全部の本の線を新しい順に。q があれば引用とメモから探す
async function listHighlights(notion, env, params) {
  const q = String(params.get("q") || "").trim().slice(0, 100);
  const cursor = String(params.get("cursor") || "");
  const body = {
    sorts: [{ timestamp: "created_time", direction: "descending" }],
    page_size: LIST_SIZE,
    ...(cursor ? { start_cursor: cursor } : {}),
  };
  if (q) body.filter = { or: [{ property: "引用", title: { contains: q } }, { property: "メモ", rich_text: { contains: q } }] };
  const res = await notion("POST", `/data_sources/${env.HIGHLIGHT_DS_ID}/query`, body);
  return { highlights: (res.results || []).map(highlightOf), next: res.has_more ? res.next_cursor : null };
}

// 最近の取り込み（追加の画面で、いつ・どの本に・どこから何件入ったかを出す）
async function recentHighlights(notion, env) {
  const res = await notion("POST", `/data_sources/${env.HIGHLIGHT_DS_ID}/query`, {
    sorts: [{ timestamp: "created_time", direction: "descending" }],
    page_size: RECENT_MAX,
  });
  return { highlights: (res.results || []).map(highlightOf) };
}

// 写真から読んだときは、ページの文のなかでこの線の所に色を付けて本文に残す
function contextBlocks(context, quote) {
  const paras = context.split(/\n+/).map((p) => p.trim()).filter(Boolean).slice(0, 90);
  const para = (segments) => ({ object: "block", type: "paragraph", paragraph: { rich_text: segments } });
  const seg = (s, mark) => chunks(s).map((c) => ({ type: "text", text: { content: c }, ...(mark ? { annotations: { color: "yellow_background" } } : {}) }));
  return [
    { object: "block", type: "heading_2", heading_2: { rich_text: rich("ページの文") } },
    ...paras.map((p) => {
      const at = p.indexOf(quote);
      if (at < 0) return para(seg(p));
      return para([...seg(p.slice(0, at)), ...seg(quote, true), ...seg(p.slice(at + quote.length))]);
    }),
  ];
}

// 1件の線を確かめて整える（まだ送らない）
function cleanItem(it) {
  const text = clean(it?.text, QUOTE_MAX, "引用").replace(/\s*\n\s*/g, " ");
  if (!text) throw httpError(400, "空の引用があります");
  const source = SOURCES.includes(it?.source) ? it.source : "✍️ 手入力";
  const page = it?.page === "" || it?.page == null ? null : Number(P.toHalf(it.page));
  if (page != null && (!Number.isInteger(page) || page < 0 || page > 99999)) throw httpError(400, "ページは数字で入れてください");
  return {
    text,
    source,
    page,
    loc: clean(it?.loc, 40, "位置"),
    chapter: clean(it?.chapter, 200, "章"),
    memo: clean(it?.memo, MEMO_MAX, "メモ"),
    context: clean(it?.context, CONTEXT_MAX, "ページの文"),
  };
}

function highlightPage(it, bookId, today) {
  const properties = {
    引用: { title: rich(it.text) },
    本: { relation: [{ id: bookId }] },
    出どころ: { select: { name: it.source } },
    記録日: { date: { start: today } },
  };
  if (it.page != null) properties["ページ"] = { number: it.page };
  if (it.loc) properties["位置"] = { rich_text: rich(it.loc) };
  if (it.chapter) properties["章"] = { rich_text: rich(it.chapter) };
  if (it.memo) properties["メモ"] = { rich_text: rich(it.memo) };
  return { properties, ...(it.context ? { children: contextBlocks(it.context, it.text) } : {}) };
}

async function existingOf(notion, env, bookId) {
  return (await queryAll(notion, env.HIGHLIGHT_DS_ID, ofBook(bookId))).map((r) => ({ text: propText(r.properties?.["引用"]), loc: propText(r.properties?.["位置"]) }));
}

async function createPages(notion, env, bookId, items) {
  const today = jstDate(new Date().toISOString());
  let added = 0;
  for (const it of items) {
    await notion("POST", "/pages", { parent: { type: "data_source_id", data_source_id: env.HIGHLIGHT_DS_ID }, ...highlightPage(it, bookId, today) });
    added++;
  }
  return added;
}

// 手入力・付箋のページから足す。同じ本に同じ文があれば入れない
async function addHighlights(notion, env, body) {
  const bookId = normalizeId(String(body?.bookId || ""));
  if (!/^[0-9a-f]{32}$/.test(bookId)) throw httpError(400, "本を選んでください");
  const raw = Array.isArray(body?.items) ? body.items : [];
  if (!raw.length) throw httpError(400, "足す線がありません");
  if (raw.length > SAVE_MAX) throw httpError(400, `一度に足せるのは${SAVE_MAX}件までです`);
  // 先に全部を確かめてから書く（途中で止まって半端に残らないように）
  const items = raw.map(cleanItem);
  const book = await rowOf(notion, bookId, env.BOOK_DS_ID, "読書メモ_DB ");
  const { fresh, dup } = P.dedupe(await existingOf(notion, env, bookId), items);
  const added = await createPages(notion, env, bookId, fresh);
  if (added) await markReading(notion, book);
  return { added, dup };
}

async function updateHighlight(notion, env, id, body) {
  await rowOf(notion, id, env.HIGHLIGHT_DS_ID, "DB_読書ハイライト ");
  const memo = clean(body?.memo, MEMO_MAX, "メモ");
  await notion("PATCH", `/pages/${normalizeId(id)}`, { properties: { メモ: { rich_text: rich(memo) } } });
  return { id: normalizeId(id), memo };
}

// ---------- Kindle の取り込み（ショートカットから直接受け取る） ----------
// ショートカットは合言葉を持たない。代わりに、合言葉から作った取り込み専用の鍵（この入口でしか使えない）を持つ。合言葉を変えると鍵も変わる
async function syncToken(env) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`fuminokura-kindle-sync:${env.APP_KEY}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

// Amazon のページ（read.amazon.co.jp など）からの通信だけに CORS を許す
function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  if (!SYNC_ORIGIN.test(origin)) return {};
  return { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400", Vary: "Origin" };
}

async function kindleSyncRoute(request, env) {
  const cors = corsHeaders(request);
  const reply = (data, status = 200) => { const r = json(data, status); for (const [k, v] of Object.entries(cors)) r.headers.set(k, v); return r; };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return reply({ error: "POST で送ってください" }, 405);
  try {
    checkConfig(env);
    if (Number(request.headers.get("Content-Length") || 0) > SYNC_BODY_MAX) throw httpError(413, "一度に送れる量を超えました（4MB）");
    const raw = await request.text();
    if (raw.length > SYNC_BODY_MAX) throw httpError(413, "一度に送れる量を超えました（4MB）");
    let body;
    try { body = JSON.parse(raw); } catch { throw httpError(400, "データの形が読めません"); }
    if (!body || body.v !== 1) throw httpError(400, "ショートカットが古い形です。文の蔵の「追加」でコードをコピーし直してください");
    if (!constantTimeEqual(String(body.token || ""), await syncToken(env))) throw httpError(401, "取り込みの鍵が合いません。文の蔵の「追加」でコードをコピーし直してください");
    return reply(await kindleSync(notionClient(env), env, body));
  } catch (err) {
    return reply({ error: err.publicMessage || "サーバーでエラーが起きました" }, err.status || 500);
  }
}

// 1冊ぶんを受け取り、本棚の本に合わせ（無ければ「読中」で足し）、登録済みの線を外して入れる。
// 1回で入れるのは SAVE_MAX 件まで。残りは pending（受け取った items の番号）で返し、ショートカットが bookId 付きで送り直す
async function kindleSync(notion, env, body) {
  const b = body.book || {};
  const { title } = P.splitAmazonTitle(b.title);
  if (!title) throw httpError(400, "書名がありません");
  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length > SYNC_ITEMS_MAX) throw httpError(400, `1冊で送れるのは${SYNC_ITEMS_MAX}件までです`);

  // 本：bookId があればその本、無ければ書名で本棚から探す
  let book = null;
  let created = false;
  const givenId = normalizeId(String(body.bookId || ""));
  if (/^[0-9a-f]{32}$/.test(givenId)) {
    book = await rowOf(notion, givenId, env.BOOK_DS_ID, "読書メモ_DB ");
  } else {
    const rows = await queryAll(notion, env.BOOK_DS_ID, {});
    const books = rows.map(bookOf);
    const hit = P.matchBook(books, title) || P.matchBook(books, String(b.title || ""));
    if (hit) book = rows.find((r) => normalizeId(r.id) === hit.id);
  }

  // 受け取った線を整える（i は受け取った順の番号。送り直しに使う）
  const received = [];
  items.forEach((it, i) => {
    const text = String(it?.text || "").replace(/\s+/g, " ").trim().slice(0, QUOTE_MAX);
    if (!text) return;
    const meta = P.kindleMeta(it?.header, it?.loc);
    received.push({ i, text, page: meta.page, loc: meta.loc.slice(0, 40), chapter: "", memo: String(it?.note || "").replace(/\s+/g, " ").trim().slice(0, MEMO_MAX), context: "", source: "📱 Kindle" });
  });

  const have = book ? await existingOf(notion, env, book.id) : [];
  const { fresh, dup } = P.dedupe(have, received);
  if (!fresh.length) {
    return { bookId: book ? normalizeId(book.id) : "", title: book ? propText(book.properties?.["書籍名"]) : title, created: false, added: 0, dup, pending: [] };
  }

  // 本棚に無い本は「読中」で足す（著者名は本棚にある書き方に合わせる）
  if (!book) {
    const ds = await notion("GET", `/data_sources/${env.BOOK_DS_ID}`);
    const authors = (ds.properties?.["著者名"]?.select?.options || []).map((o) => o.name);
    book = await createBook(notion, env, { title, author: P.matchAuthor(authors, b.author), cover: String(b.cover || ""), status: "読中" });
    created = true;
  }
  const bookId = normalizeId(book.id);
  const added = await createPages(notion, env, bookId, fresh.slice(0, SAVE_MAX));
  if (!created) await markReading(notion, book);
  return { bookId, title: propText(book.properties?.["書籍名"]) || title, created, added, dup, pending: fresh.slice(SAVE_MAX).map((f) => f.i) };
}

// ---------- 共通 ----------
async function queryAll(notion, dataSourceId, body) {
  const out = [];
  let cursor;
  for (let i = 0; i < MAX_QUERY_PAGES; i++) {
    const res = await notion("POST", `/data_sources/${dataSourceId}/query`, {
      ...body,
      page_size: 100,
      ...(cursor ? { start_cursor: cursor } : {}),
    });
    out.push(...(res.results || []));
    if (!res.has_more) break;
    cursor = res.next_cursor;
  }
  return out;
}

function jstDate(iso) {
  return new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10);
}

function normalizeId(id) {
  return (id || "").replace(/-/g, "").toLowerCase();
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    throw httpError(400, "リクエストの形式が正しくありません");
  }
}

function httpError(status, publicMessage) {
  return Object.assign(new Error(publicMessage), { status, publicMessage });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
