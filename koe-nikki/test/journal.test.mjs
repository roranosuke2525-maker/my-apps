// 会話の記録と音声の道具の確認。 npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import "../public/journal.js";

const J = globalThis.KoeJournal;

test("文字起こしの切れはしは、同じ人なら前につなぐ", () => {
  const t = [];
  J.addChunk(t, "ai", "こんばんは。");
  J.addChunk(t, "me", "今日は");
  J.addChunk(t, "me", "つかれた");
  J.addChunk(t, "ai", "おつかれさま");
  J.addChunk(t, "x", "無視");
  assert.deepEqual(t, [
    { who: "ai", text: "こんばんは。" },
    { who: "me", text: "今日はつかれた" },
    { who: "ai", text: "おつかれさま" },
  ]);
});

test("保存の前に、空の発言を落として整える", () => {
  const t = J.cleanTurns([{ who: "me", text: "  あ  " }, { who: "ai", text: " " }, { who: "me", text: "い" }, null, { who: "ai", text: "う" }]);
  assert.deepEqual(t, [{ who: "me", text: "あ い" }, { who: "ai", text: "う" }]);
  assert.equal(J.cleanTurns("x").length, 0);
  assert.equal(J.cleanTurns([{ who: "me", text: "あいうえお" }], 10, 3)[0].text, "あいう");
});

test("会話を文章にする", () => {
  assert.equal(J.turnsToText([{ who: "ai", text: "どう？" }, { who: "me", text: "よかった" }]), "Gemini：どう？\nわたし：よかった");
});

test("48kHz → 16kHz に落とす", () => {
  const out = J.downsample(new Float32Array(480).fill(0.5), 48000, 16000);
  assert.equal(out.length, 160);
  assert.ok(Math.abs(out[0] - 0.5) < 1e-6);
});

test("PCM16 と base64 の行き来で音が戻る", () => {
  const src = Float32Array.from([0, 0.5, -0.5, 1, -1]);
  const back = J.pcm16ToFloat(J.base64ToBytes(J.bytesToBase64(J.floatToPcm16(src))));
  assert.equal(back.length, 5);
  for (let i = 0; i < 5; i++) assert.ok(Math.abs(back[i] - src[i]) < 1e-3);
});
