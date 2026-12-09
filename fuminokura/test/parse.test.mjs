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

test("ショートカット用のコード：Amazon 以外のページでは案内を返す", async () => {
  const code = P.kindleShortcutCode("https://app.test/api/kindle-sync", "abc");
  const got = await new Promise((resolve) => {
    const fn = new Function("completion", "location", code);
    fn(resolve, { hostname: "example.test", origin: "https://example.test" });
  });
  assert.match(got, /read\.amazon\.co\.jp\/notebook/);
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

test("ショートカット用のコード：本の一覧が無いときは開いている1冊だけ送る", async () => {
  const code = P.kindleShortcutCode("https://app.test/api/kindle-sync", "abc");
  const el = (map) => ({ querySelector: (s) => map[s] || null });
  const row = el({ "#highlight": { textContent: "線の文" }, "#note": null, "#annotationHighlightHeader": { textContent: "黄色のハイライト | 位置: 9" }, "#kp-annotation-location": { value: "9" } });
  const lib = { querySelectorAll: () => [], querySelector: () => null };
  const sent = [];
  const doc = { ...lib, querySelectorAll: (s) => (s === ".a-row.a-spacing-base" ? [row] : []), querySelector: (s) => (s === "h3.kp-notebook-metadata" ? { textContent: "見本の本" } : null) };
  const got = await new Promise((resolve) => {
    const fn = new Function("completion", "location", "document", "fetch", "DOMParser", code);
    const parser = function () { this.parseFromString = () => lib; };
    const f = async (u, init) => { if (init?.method === "POST") { sent.push(JSON.parse(init.body)); return { ok: true, json: async () => ({ added: 1, dup: 0, pending: [], title: "見本の本" }) }; } return { ok: true, text: async () => "" }; };
    fn(resolve, { hostname: "read.amazon.co.jp", origin: "https://read.amazon.co.jp" }, doc, f, parser);
  });
  assert.match(got, /開いている1冊に 1件/);
  assert.equal(sent[0].book.title, "見本の本");
  assert.equal(sent[0].items[0].text, "線の文");
});
