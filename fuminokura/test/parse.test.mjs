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
