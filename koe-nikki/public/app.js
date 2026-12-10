// こえ日記：Gemini と声で一日をふり返り、終わったらまとめて Notion（DB_ジャーナル）に1ページ残す。
// /api は Cloudflare Worker（src/worker.js）が答える。開くには合言葉（APP_KEY）が要る。
// Gemini とは、Worker からもらった使い捨ての鍵で、この画面から直接つなぐ（Live API）。
const J = window.KoeJournal;
const LIVE_URL = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";
const SEND_SAMPLES = 1600; // 0.1 秒ごとに送る（16kHz）
const OUT_RATE = 24000; // Gemini の声は 24kHz
const START_HINT = "（ジャーナルを始めます。最初の問いかけをしてください）";

const $ = (s, root = document) => root.querySelector(s);
const store = {
  get(k) { try { return localStorage.getItem(`koe:${k}`) || ""; } catch { return ""; } },
  set(k, v) { try { v ? localStorage.setItem(`koe:${k}`, v) : localStorage.removeItem(`koe:${k}`); } catch { /* 保存できなくても動く */ } },
};
let key = store.get("key");
let listLoaded = false;

// ---------- 共通 ----------
async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    key = "";
    store.set("key", "");
    show("login");
    throw new Error(data.error || "合言葉が違います");
  }
  if (!res.ok) throw new Error(data.error || `通信エラー（${res.status}）`);
  return data;
}

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return e;
}

function setStatus(msg, err = false) {
  const s = $("#status");
  s.textContent = msg || "";
  s.classList.toggle("err", !!err);
}

let toastTimer = 0;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3000);
}

function show(view) {
  for (const v of document.querySelectorAll(".view")) v.hidden = v.id !== `v-${view}`;
  $(".tabs").hidden = view === "login";
  for (const t of document.querySelectorAll(".tab")) {
    if (t.dataset.tab === view) t.setAttribute("aria-current", "page");
    else t.removeAttribute("aria-current");
  }
  if (view === "list" && !listLoaded) loadList();
}

const fmtDate = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}（${"日月火水木金土"[d.getDay()]}）${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

// ---------- 声の会話（Gemini Live API） ----------
class LiveTalk {
  constructor(onChange) {
    this.onChange = onChange;
    this.turns = [];
    this.state = "idle"; // idle → connecting → live → ending
    this.muted = false;
    this.speaking = false;
  }

  async start() {
    this.state = "connecting";
    this.onChange();
    this.startedAt = new Date().toISOString();
    // 音の準備は、タップの中で先にする（iPhone はタップの中でないと音を出せない）
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    await this.ctx.resume();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const code = "class M extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c)this.port.postMessage(c.slice(0));return true}}registerProcessor('koe-mic',M)";
    const url = URL.createObjectURL(new Blob([code], { type: "application/javascript" }));
    await this.ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    this.src = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, "koe-mic");
    const sink = this.ctx.createGain();
    sink.gain.value = 0; // マイクの音は鳴らさない（つないでおかないと動かない端末がある）
    this.src.connect(this.node);
    this.node.connect(sink);
    sink.connect(this.ctx.destination);
    this.buf = [];
    this.bufLen = 0;
    this.node.port.onmessage = (e) => this.onMic(e.data);
    this.playAt = 0;
    this.sources = new Set();
    try { this.wake = await navigator.wakeLock?.request("screen"); } catch { /* 画面が消えないようにできなくても続ける */ }
    await this.connect(null);
  }

  async connect(handle) {
    const { token, setup } = await api("POST", "/api/live-token");
    this.ready = false;
    const ws = new WebSocket(`${LIVE_URL}?access_token=${encodeURIComponent(token)}`);
    this.ws = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ setup: { ...setup, sessionResumption: handle ? { handle } : {} } }));
    };
    ws.onmessage = async (e) => {
      if (ws !== this.ws) return;
      const text = typeof e.data === "string" ? e.data : await e.data.text();
      let msg;
      try { msg = JSON.parse(text); } catch { return; }
      this.onMessage(msg, !handle);
    };
    ws.onclose = (e) => {
      if (ws !== this.ws || this.state !== "live" && this.state !== "connecting") return;
      // 途中で切れたら、続きから一度だけつなぎ直す
      if (this.handle && !this.retried) {
        this.retried = true;
        this.reconnect();
      } else {
        this.fail(`Gemini との接続が切れました${e.reason ? "（" + e.reason.slice(0, 80) + "）" : ""}`);
      }
    };
  }

  async reconnect() {
    try {
      const old = this.ws;
      this.ws = null;
      try { old?.close(); } catch { /* もう閉じている */ }
      await this.connect(this.handle);
    } catch (err) {
      this.fail(err.message);
    }
  }

  onMessage(msg, first) {
    if (msg.setupComplete) {
      this.ready = true;
      this.retried = false;
      this.state = "live";
      if (first) this.ws.send(JSON.stringify({ realtimeInput: { text: START_HINT } }));
      this.onChange();
    }
    const sc = msg.serverContent;
    if (sc) {
      if (sc.interrupted) this.stopPlayback();
      if (sc.inputTranscription?.text) { J.addChunk(this.turns, "me", sc.inputTranscription.text); this.onChange(); }
      if (sc.outputTranscription?.text) { J.addChunk(this.turns, "ai", sc.outputTranscription.text); this.onChange(); }
      for (const part of sc.modelTurn?.parts || []) {
        if (part.inlineData?.data) this.play(part.inlineData.data);
      }
    }
    const upd = msg.sessionResumptionUpdate;
    if (upd?.newHandle && upd.resumable !== false) this.handle = upd.newHandle;
    if (msg.goAway) this.reconnect(); // そろそろ切れる合図：続きから新しくつなぐ
  }

  onMic(frame) {
    if (!this.ready || this.muted || !this.ws || this.ws.readyState !== 1) return;
    const s = J.downsample(frame, this.ctx.sampleRate, 16000);
    this.buf.push(s);
    this.bufLen += s.length;
    if (this.bufLen < SEND_SAMPLES) return;
    const all = new Float32Array(this.bufLen);
    let o = 0;
    for (const b of this.buf) { all.set(b, o); o += b.length; }
    this.buf = [];
    this.bufLen = 0;
    const data = J.bytesToBase64(J.floatToPcm16(all));
    this.ws.send(JSON.stringify({ realtimeInput: { audio: { data, mimeType: "audio/pcm;rate=16000" } } }));
  }

  play(b64) {
    const samples = J.pcm16ToFloat(J.base64ToBytes(b64));
    if (!samples.length) return;
    const buffer = this.ctx.createBuffer(1, samples.length, OUT_RATE);
    buffer.copyToChannel(samples, 0);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.ctx.destination);
    const at = Math.max(this.ctx.currentTime + 0.03, this.playAt);
    src.start(at);
    this.playAt = at + buffer.duration;
    this.sources.add(src);
    this.setSpeaking(true);
    src.onended = () => {
      this.sources.delete(src);
      if (!this.sources.size) this.setSpeaking(false);
    };
  }

  stopPlayback() {
    for (const s of this.sources) { try { s.stop(); } catch { /* もう止まっている */ } }
    this.sources.clear();
    this.playAt = 0;
    this.setSpeaking(false);
  }

  setSpeaking(v) {
    if (this.speaking === v) return;
    this.speaking = v;
    this.onChange();
  }

  setMuted(v) {
    this.muted = v;
    if (v && this.ws?.readyState === 1) this.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
    this.onChange();
  }

  close() {
    this.ready = false;
    const ws = this.ws;
    this.ws = null;
    try { ws?.close(); } catch { /* もう閉じている */ }
    this.stopPlayback();
    try { this.node?.port && (this.node.port.onmessage = null); } catch { /* 無視 */ }
    for (const t of this.stream?.getTracks() || []) t.stop();
    try { this.ctx?.close(); } catch { /* 無視 */ }
    try { this.wake?.release(); } catch { /* 無視 */ }
  }

  stop() {
    this.state = "ending";
    this.endedAt = new Date().toISOString();
    this.close();
    this.onChange();
  }

  fail(message) {
    this.error = message;
    this.stop();
  }
}

// ---------- 話す画面 ----------
let talk = null;
let timer = 0;
let drawQueued = false;

function drawTalk() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => {
    drawQueued = false;
    const s = talk?.state || "idle";
    const mic = $("#mic");
    mic.classList.toggle("live", s === "live");
    mic.classList.toggle("speaking", !!talk?.speaking && s === "live");
    mic.disabled = s === "connecting" || s === "ending";
    mic.setAttribute("aria-label", s === "live" ? "おわって保存" : "Gemini と話しはじめる");
    $("#talk-state").textContent =
      s === "connecting" ? "つないでいます…"
        : s === "live" ? (talk.muted ? "ミュート中" : talk.speaking ? "Gemini が話しています" : "聞いています。ゆっくりどうぞ")
          : s === "ending" ? "まとめて保存しています…"
            : "タップして話しはじめる";
    $("#talk-tools").hidden = s !== "live";
    $("#talk-time").hidden = s === "idle";
    const mute = $("#mute");
    mute.setAttribute("aria-pressed", talk?.muted ? "true" : "false");
    mute.textContent = talk?.muted ? "🎙 ミュートを解く" : "🔇 ミュート";
    const box = $("#transcript");
    box.replaceChildren(...(talk?.turns || []).map((t) => el("div", { class: `bubble ${t.who}` }, el("small", {}, J.WHO[t.who]), t.text)));
    if (s === "live") box.lastElementChild?.scrollIntoView({ block: "nearest" });
  });
}

function tick() {
  if (!talk?.startedAt) return;
  const sec = Math.floor((Date.now() - Date.parse(talk.startedAt)) / 1000);
  $("#talk-time").textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

async function startTalk() {
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
    setStatus("この端末のブラウザではマイクが使えません。下の「貼りつけて保存」を使ってください", true);
    return;
  }
  $("#result").hidden = true;
  setStatus("");
  talk = new LiveTalk(() => {
    drawTalk();
    if (talk?.state === "ending" && !talk.saving) finishTalk();
  });
  clearInterval(timer);
  timer = setInterval(tick, 1000);
  try {
    await talk.start();
  } catch (err) {
    const msg = err.name === "NotAllowedError" ? "マイクの使用を許可してください（設定 → Safari → マイク）" : err.message;
    talk.fail(msg);
  }
}

async function finishTalk() {
  talk.saving = true;
  clearInterval(timer);
  const t = talk;
  const turns = J.cleanTurns(t.turns);
  if (t.error) setStatus(t.error, true);
  if (!turns.some((x) => x.who === "me")) {
    if (!t.error) setStatus("話した言葉がなかったので、保存しませんでした");
    talk = null;
    drawTalk();
    return;
  }
  const pending = { clientId: newId(), turns, startedAt: t.startedAt, endedAt: t.endedAt, source: "live" };
  store.set("pending", JSON.stringify(pending));
  await savePending();
  talk = null;
  drawTalk();
}

// 保存がすむまで、会話は端末に置いておく（電波が切れても消えない）
async function savePending() {
  let pending;
  try { pending = JSON.parse(store.get("pending") || "null"); } catch { pending = null; }
  if (!pending) return showPending();
  setStatus("まとめて Notion に保存しています…");
  try {
    const res = await api("POST", "/api/journals", pending);
    store.set("pending", "");
    setStatus(res.warning ? `保存しました（${res.warning}）` : "");
    showResult(res.journal);
    listLoaded = false;
    toast(res.duplicate ? "もう保存してありました" : "Notion に保存しました");
  } catch (err) {
    setStatus(`保存できませんでした：${err.message}`, true);
  }
  showPending();
}

function showPending() {
  $("#pending").hidden = !store.get("pending") || !!talk;
}

function showResult(j) {
  const box = $("#result");
  box.replaceChildren(
    el("h3", {}, j.title),
    el("p", { class: "note" }, [fmtDate(j.date), j.mood, j.minutes != null ? `${j.minutes}分` : ""].filter(Boolean).join("・")),
    j.summary ? el("p", {}, j.summary) : null,
    j.tags.length ? el("div", { class: "chips" }, j.tags.map((t) => el("span", { class: "chip" }, t))) : null,
    el("p", {}, el("a", { href: j.url, target: "_blank", rel: "noopener" }, "Notion で開く")),
  );
  box.hidden = false;
}

async function savePaste() {
  const text = $("#paste-text").value.trim();
  if (!text) return toast("会話を貼りつけてください");
  const now = new Date().toISOString();
  store.set("pending", JSON.stringify({ clientId: newId(), turns: [{ who: "me", text }], startedAt: now, endedAt: now, source: "paste" }));
  $("#paste-save").disabled = true;
  await savePending();
  $("#paste-save").disabled = false;
  if (!store.get("pending")) $("#paste-text").value = "";
}

// ---------- きろく ----------
async function loadList() {
  const box = $("#list");
  setStatus("読み込んでいます…");
  try {
    const { journals } = await api("GET", "/api/journals");
    listLoaded = true;
    setStatus("");
    box.replaceChildren(
      ...(journals.length
        ? journals.map((j) => el("a", { class: "card entry", href: j.url, target: "_blank", rel: "noopener" },
          el("h3", {}, j.title),
          el("p", { class: "meta" }, [fmtDate(j.date), j.mood, j.minutes != null ? `${j.minutes}分` : ""].filter(Boolean).join("・")),
          j.summary ? el("p", {}, j.summary) : null,
          j.tags.length ? el("div", { class: "chips" }, j.tags.map((t) => el("span", { class: "chip" }, t))) : null))
        : [el("p", { class: "note center" }, "まだ記録がありません。「話す」から始めましょう")]),
    );
  } catch (err) {
    setStatus(err.message, true);
  }
}

// ---------- はじまり ----------
$("#login-form").addEventListener("submit", (e) => {
  e.preventDefault();
  key = $("#key").value.trim();
  store.set("key", key);
  $("#key").value = "";
  show("talk");
  showPending();
});
for (const t of document.querySelectorAll(".tab")) t.addEventListener("click", () => show(t.dataset.tab));
$("#mic").addEventListener("click", () => (talk?.state === "live" ? talk.stop() : talk ? null : startTalk()));
$("#end").addEventListener("click", () => talk?.stop());
$("#mute").addEventListener("click", () => talk?.setMuted(!talk.muted));
$("#pending-save").addEventListener("click", savePending);
$("#pending-drop").addEventListener("click", () => {
  if (!confirm("保存していない会話をすてますか？（もどせません）")) return;
  store.set("pending", "");
  showPending();
});
$("#paste-save").addEventListener("click", savePaste);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
show(key ? "talk" : "login");
showPending();
drawTalk();
