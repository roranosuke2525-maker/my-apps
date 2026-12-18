// こえ日記：会話の記録と音声の小さな道具（画面と Worker の両方で使う）
(function (root) {
  const WHO = { me: "わたし", ai: "Gemini" };

  // 文字起こしの切れはしを足す。同じ人が続けて話していれば、前の発言につなげる
  function addChunk(turns, who, text) {
    if (!text || (who !== "me" && who !== "ai")) return turns;
    const last = turns[turns.length - 1];
    if (last && last.who === who) last.text += text;
    else turns.push({ who, text });
    return turns;
  }

  // 保存の前に整える：空白を詰め、空の発言を落とし、同じ人の続きをまとめる
  function cleanTurns(turns, maxTurns = 1000, maxChars = 100000) {
    const out = [];
    let total = 0;
    for (const t of Array.isArray(turns) ? turns : []) {
      if (!t || (t.who !== "me" && t.who !== "ai")) continue;
      let text = String(t.text ?? "").replace(/\s+/g, " ").trim();
      if (!text) continue;
      if (total + text.length > maxChars) text = text.slice(0, Math.max(0, maxChars - total));
      if (!text) break;
      total += text.length;
      const last = out[out.length - 1];
      if (last && last.who === t.who) last.text += " " + text;
      else if (out.length < maxTurns) out.push({ who: t.who, text });
      else break;
    }
    return out;
  }

  // まとめを頼むための文章（わたし：〜／Gemini：〜）
  function turnsToText(turns) {
    return turns.map((t) => `${WHO[t.who]}：${t.text}`).join("\n");
  }

  // マイクの音（Float32・端末の周波数）を 16kHz に落とす
  function downsample(input, fromRate, toRate = 16000) {
    if (fromRate === toRate) return Float32Array.from(input);
    const ratio = fromRate / toRate;
    const len = Math.floor(input.length / ratio);
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      for (let j = start; j < end; j++) sum += input[j];
      out[i] = end > start ? sum / (end - start) : input[start] || 0;
    }
    return out;
  }

  // Float32 → 16bit PCM（リトルエンディアン）のバイト列
  function floatToPcm16(samples) {
    const buf = new ArrayBuffer(samples.length * 2);
    const view = new DataView(buf);
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Uint8Array(buf);
  }

  // 16bit PCM のバイト列 → Float32（Gemini の声を鳴らすとき）
  function pcm16ToFloat(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out = new Float32Array(Math.floor(bytes.byteLength / 2));
    for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 0x8000;
    return out;
  }

  function bytesToBase64(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  function base64ToBytes(b64) {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  root.KoeJournal = { WHO, addChunk, cleanTurns, turnsToText, downsample, floatToPcm16, pcm16ToFloat, bytesToBase64, base64ToBytes };
})(globalThis);
