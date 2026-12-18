// 文字の読み取りの確かめ（public/parse.js）。値はすべて作りもの。 npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import "../public/parse.js";

const P = globalThis.FumiParse;

test("Amazon の書名から文庫名を外す", () => {
  assert.deepEqual(P.splitAmazonTitle("見本の本（上） (見本文庫)"), { title: "見本の本（上）", publisher: "見本文庫" });
  assert.deepEqual(P.splitAmazonTitle("ただの本"), { title: "ただの本", publisher: "" });
});

test("書名で本を探す（空白・かっこの違いは無視、短すぎる部分一致はしない）", () => {
  const books = [{ id: "a", title: "見本の本" }, { id: "b", title: "線" }];
  assert.equal(P.matchBook(books, "見本の 本")?.id, "a");
  assert.equal(P.matchBook(books, "見本の本（上）")?.id, "a");
  assert.equal(P.matchBook(books, "線の話"), null);
});

test("著者名は本棚の書き方に合わせる", () => {
  assert.equal(P.matchAuthor(["村上　春樹"], "村上春樹"), "村上　春樹");
  assert.equal(P.matchAuthor(["村上　春樹"], "著者: 作家 三, 訳者"), "作家 三");
});

test("Kindle の見出しからページ・位置を取る", () => {
  assert.deepEqual(P.kindleMeta("黄色のハイライト | 位置: 1,234", ""), { page: null, loc: "1234" });
  assert.deepEqual(P.kindleMeta("黄色のハイライト | ページ: １５", "300"), { page: 15, loc: "300" });
});

test("重複：同じ文は外す。位置が両方あって違えば別もの", () => {
  const have = [{ text: "同じ文。", loc: "40" }, { text: "手で入れた文", loc: "" }];
  const { fresh, dup } = P.dedupe(have, [
    { text: "同じ 文", loc: "40" },
    { text: "同じ文。", loc: "90" },
    { text: "手で入れた文。", loc: "70" },
    { text: "新しい", loc: "1" },
    { text: "新しい", loc: "1" },
  ]);
  assert.deepEqual(fresh.map((f) => `${f.text}@${f.loc}`), ["同じ文。@90", "新しい@1"]);
  assert.equal(dup, 3);
});

test("ページ・位置の順に並べる", () => {
  const list = [{ page: null, loc: "300" }, { page: 20, loc: "" }, { page: 5, loc: "" }, { page: null, loc: "1200" }, { page: null, loc: "" }];
  assert.deepEqual(list.sort(P.byPlace).map((h) => h.page ?? h.loc), [5, 20, "300", "1200", ""]);
});

test("付箋のページ：行をつなぎ、数字だけの行はページ番号にする", () => {
  const { paragraphs, page } = P.pageFromText("１２３\n　彼は窓を開けた。風が\n入ってきた。\n「ねえ」と言った。");
  assert.equal(page, 123);
  assert.deepEqual(paragraphs, ["　彼は窓を開けた。風が入ってきた。".trim(), "「ねえ」と言った。"]);
});

test("文に分け、選んだ文は続いているものごとにつなぐ（段落をまたいでも）", () => {
  const paragraphs = ["一つ目。二つ目。三つ目。", "四つ目。五つ目。"];
  assert.deepEqual(P.sentences(paragraphs[0]), ["一つ目。", "二つ目。", "三つ目。"]);
  const groups = P.joinSelected(paragraphs, new Set(["0:0", "0:2", "1:0", "1:1"]));
  assert.deepEqual(groups.map((g) => g.text), ["一つ目。", "三つ目。四つ目。五つ目。"]);
});

test("ショートカット用のコードは JavaScript として読める", () => {
  const code = P.kindleShortcutCode("https://app.test/api/kindle-sync", "abc");
  assert.doesNotThrow(() => new Function("completion", code));
  assert.match(code, /"https:\/\/app\.test\/api\/kindle-sync"/);
  assert.match(code, /v:1,token:K/);
});

// ショートカットのコードを、偽の Safari ページ（document・fetch）の中で動かす。completion の呼ばれ方と、ページの下に出た文を返す
function runShortcut({ host = "read.amazon.co.jp", doc, fetchFn, budget }) {
  const code = P.kindleShortcutCode("https://app.test/api/kindle-sync", "abc", budget);
  const box = { style: {}, innerHTML: "", remove() {} };
  const document = { ...doc, createElement: () => box, body: { appendChild() {} }, getElementById: () => ({}) };
  const parser = function () { this.parseFromString = (t) => (typeof t === "string" ? JSON.parse(t) : t); };
  const completed = [];
  return new Promise((resolve) => {
    const fn = new Function("completion", "location", "document", "fetch", "DOMParser", code);
    const t = setInterval(() => { if (/うまくいきませんでした|✓|新しい線はありませんでした|読んでください|開いてから/.test(box.innerHTML) && box.innerHTML.includes("文の蔵を開く")) { clearInterval(t); resolve({ completed, text: box.innerHTML }); } }, 5);
    fn((m) => completed.push(m), { hostname: host, origin: `https://${host}` }, document, fetchFn, parser);
  });
}
const fakeEl = (map) => ({ querySelector: (s) => map[s] || null });
const fakeRow = (text, loc) => fakeEl({ "#highlight": { textContent: text }, "#annotationHighlightHeader": { textContent: `黄色のハイライト | 位置: ${loc}` }, "#kp-annotation-location": { value: loc } });
const page = (rowsList, extra = {}) => ({ querySelectorAll: (s) => (s === ".a-row.a-spacing-base" ? rowsList : extra.books || []), querySelector: (s) => extra[s] || null });

test("ショートカット用のコード：Amazon 以外のページでは案内を、すぐに返す", async () => {
  const r = await runShortcut({ host: "example.test", doc: page([]), fetchFn: async () => ({}) });
  assert.equal(r.completed.length, 1);
  assert.match(r.completed[0], /read\.amazon\.co\.jp\/notebook/);
});

test("ショートカット用のコード：すぐに「始めました」と返し、全部の本を読んで送る（結果はページの下に出す）", async () => {
  const bookEl = (asin, title) => ({ id: asin, querySelector: (s) => (s === "h2" ? { textContent: title } : s === "p" ? { textContent: "作家" } : null) });
  const lib = page([], { books: [bookEl("A1", "本一"), bookEl("A2", "本二")] });
  const pages = { "/notebook": lib, "/notebook?asin=A1&contentLimitState=&": page([fakeRow("一の線", "10")]), "/notebook?asin=A2&contentLimitState=&": page([fakeRow("二の線", "20"), fakeRow("二の線その2", "30")]) };
  const sent = [];
  const fetchFn = async (u, init) => {
    if (init?.method === "POST") { const b = JSON.parse(init.body); sent.push(b); return { ok: true, json: async () => ({ added: b.items.length, dup: 0, pending: [], title: b.book.title, created: b.book.title === "本二" }) }; }
    return { ok: true, text: async () => pages[new URL(u).pathname + new URL(u).search] };
  };
  const r = await runShortcut({ doc: page([]), fetchFn });
  assert.equal(r.completed.length, 1);
  assert.match(r.completed[0], /始めました/);
  assert.deepEqual(sent.map((b) => [b.book.title, b.items.length]), [["本一", 1], ["本二", 2]]);
  assert.match(r.text, /✓ 3件を入れました/);
  assert.match(r.text, /本棚に足しました/);
});

test("ショートカット用のコード：本の一覧が無いときは開いている1冊だけ送る", async () => {
  const sent = [];
  const fetchFn = async (u, init) => {
    if (init?.method === "POST") { sent.push(JSON.parse(init.body)); return { ok: true, json: async () => ({ added: 1, dup: 0, pending: [], title: "見本の本" }) }; }
    return { ok: true, text: async () => page([]) };
  };
  const doc = page([fakeRow("線の文", "9")], { "h3.kp-notebook-metadata": { textContent: "見本の本" } });
  const r = await runShortcut({ doc, fetchFn });
  assert.match(r.text, /開いている1冊に 1件/);
  assert.equal(sent[0].book.title, "見本の本");
  assert.equal(sent[0].items[0].text, "線の文");
});

test("ショートカット用のコード：エラーもページの下に出す", async () => {
  const r = await runShortcut({ doc: page([]), fetchFn: async () => ({ ok: false, status: 403 }) });
  assert.equal(r.completed.length, 1);
  assert.match(r.text, /うまくいきませんでした/);
});

test("Kindle の貼り付け：メモとハイライトのコピーを読む", () => {
  const t = "見本の本\n作家 一\n黄色のハイライト | 位置: 120\n見本の一文です。\nメモ: 大事\n黄色のハイライト | ページ: 15 | 位置: 300\n二つ目の線。";
  const [g] = P.parseKindle(t);
  assert.equal(g.title, "見本の本");
  assert.equal(g.items.length, 2);
  assert.deepEqual([g.items[0].loc, g.items[0].memo, g.items[1].page], ["120", "大事", 15]);
});

test("Kindle の貼り付け：My Clippings.txt は本ごとに分ける", () => {
  const t = "見本の本 (作家 一)\n- ハイライト 位置 40-41 | 追加日\n\n最初の線\n==========\n別の本 (作家 二)\n- ハイライト 位置 5\n\n別の線\n==========";
  const gs = P.parseKindle(t);
  assert.deepEqual(gs.map((g) => g.title), ["見本の本", "別の本"]);
  assert.equal(gs[0].items[0].loc, "40-41");
});

test("ショートカット用のコード：エラーもページの下に出す", async () => {
  const r = await runShortcut({ doc: page([]), fetchFn: async () => ({ ok: false, status: 403 }) });
  assert.equal(r.completed.length, 1);
  assert.match(r.text, /うまくいきませんでした/);
});
