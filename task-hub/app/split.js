  // ================= 🪶 ひとつずつ：重いタスクを小さな一歩に分けて、1つずつ片づける（12/07〜） =================
  // 今日が重いと感じたら、1つ選ぶ → 5〜15分で終わる一歩に分ける（本文のチェックボックス）→ いまの一歩だけを大きく出す。
  // 一歩できたら Notion の本文のチェックを付け、NEXT を次の一歩にする（ME のカードにも次の一歩が出る）。まだ大きければ、その一歩をさらに分ける。
  const ZSTEP_HEAD = "## 🪶 小さな一歩";
  const ZEX = "例）\n候補のページを開く\n2つに印をつける\n妻に1行送る";
  const Z = { id: null, raw: "", steps: [], cur: -1, mode: "run", timer: 0, until: 0, busy: false };
  const zTask = () => known.get(Z.id);
  // 本文からチェックボックスの行を拾う（入れ子もそのまま。置き換えに使うので行は元の文字のまま持つ）
  function zParse(raw) {
    return raw.split("\n").map((line) => { const m = line.match(/^(\s*)[-*] \[( |x|X)\] (.+)$/); return m ? { line, pad: m[1], done: m[2] !== " ", text: m[3].trim() } : null; }).filter(Boolean);
  }
  const zNext = (from = -1) => Z.steps.findIndex((s, i) => i > from && !s.done);
  // 重い順（XL→L→M→S）、遅れ・⭐ を先に
  const Z_WORD = { XL: 0, L: 1, M: 2, S: 3 };
  function zPick() {
    const list = meToday().filter((t) => t.waku !== AI_WAKU).sort((a, b) => (Z_WORD[a.weight] ?? 2) - (Z_WORD[b.weight] ?? 2) || meRank(a, b));
    modal(`<h3 class="mh">🪶 ひとつずつ</h3><div class="zintro">今日がしんどいときは、1つだけ選んで<b>5〜15分で終わる大きさ</b>に分けよう。あとは目の前の一歩だけやればいい。</div>
      <div class="zpick">${list.length ? list.map((t) => `<button type="button" data-zpick="${t.id}"><span class="w w${esc(t.weight || "M")}">${esc(t.weight || "–")}</span><span class="nm">${esc(t.name)}</span><small>${esc(t.next || "")}</small></button>`).join("") : `<div class="empty">今日のタスクはないよ。休もう</div>`}</div>
      <div class="form" style="padding-top:0"><button type="button" class="btn" data-mclose="1">閉じる</button></div>`);
  }
  async function zOpen(id) {
    const t = known.get(id); if (!t) return;
    Object.assign(Z, { id, raw: "", steps: [], cur: -1, mode: "load", busy: false });
    zDraw();
    try { Z.raw = await fetchBody(id); } catch (err) { Z.mode = "err"; Z.err = errText(err); zDraw(); return; }
    Z.steps = zParse(Z.raw); Z.cur = zNext(); Z.mode = Z.steps.length ? (Z.cur < 0 ? "all" : "run") : "split";
    zDraw();
  }
  function zDraw() {
    const t = zTask(); if (!t) return;
    const doneN = Z.steps.filter((s) => s.done).length; const all = Z.steps.length;
    const head = `<div class="zhead"><small>🪶 ひとつずつ</small><b>${esc(t.name)}</b>${all ? `<div class="zbar"><i style="width:${Math.round((doneN / all) * 100)}%"></i></div><small>${doneN} / ${all} 歩</small>` : ""}</div>`;
    let body = "";
    if (Z.mode === "load") body = `<div class="empty">本文を読んでいるよ…</div>`;
    else if (Z.mode === "err") body = `<div class="empty">読めなかった：${esc(Z.err || "")}</div>`;
    else if (Z.mode === "split" || Z.mode === "cut") {
      const cut = Z.mode === "cut" ? Z.steps[Z.cur] : null;
      body = `<div class="zask">${cut ? `「${esc(cut.text)}」を、もっと小さく分けよう` : "まだ分けていないよ。<b>5〜15分で終わる一歩</b>を、1行に1つずつ書こう"}</div>
        <textarea id="zsteps" rows="5" placeholder="${esc(ZEX)}"></textarea>
        <div class="zhint">迷ったら「何を開く？」「だれに何を送る？」「どこを測る？」くらいの大きさ。最初の一歩はうんと小さくていい</div>
        <div class="zacts"><button type="button" class="btn pri" data-zwrite="1">${cut ? "この一歩を分ける" : "分けて始める"}</button>${cut ? `<button type="button" class="btn" data-zback="1">やめる</button>` : `<button type="button" class="btn" data-zai="1">🤖 Museに分けてもらう</button>`}</div>`;
    } else if (Z.mode === "all") {
      body = `<div class="zdone">🎉<b>ぜんぶの一歩ができた！</b><span>このタスクも完了にする？</span></div><div class="zacts"><button type="button" class="btn pri" data-zfin="1">✓ タスクも完了にする</button><button type="button" class="btn" data-zmore="1">一歩を足す</button></div>`;
    } else {
      const s = Z.steps[Z.cur]; const rest = Z.until ? Math.max(0, Math.ceil((Z.until - Date.now()) / 1000)) : 0;
      body = `<div class="znow"><small>いまの一歩</small><b>${esc(s.text)}</b></div>
        <div class="zacts big"><button type="button" class="btn pri" data-zdone="1">✓ できた</button></div>
        <div class="zacts"><button type="button" class="btn" data-zcut="1">まだ大きい → 分ける</button><button type="button" class="btn" data-zskip="1">あとで</button><button type="button" class="btn ztm${rest ? " on" : ""}" data-ztimer="1">${rest ? `⏱ ${Math.floor(rest / 60)}:${String(rest % 60).padStart(2, "0")}` : "⏱ 15分だけ"}</button></div>
        <details class="zall"><summary>ぜんぶの一歩（${all}）</summary>${Z.steps.map((x, i) => `<div class="zrow${x.done ? " done" : ""}${i === Z.cur ? " cur" : ""}">${x.done ? "✓" : i === Z.cur ? "▶" : "・"} ${esc(x.text)}</div>`).join("")}<button type="button" class="btn" data-zmore="1">＋ 一歩を足す</button></details>`;
    }
    modal(`<div class="zsheet">${head}${body}<div class="form" style="padding-top:6px"><button type="button" class="btn" data-zclose="1">今日はここまで</button></div></div>`);
  }
  // Notion の本文を1か所だけ書き換える（見本ではその場で）
  async function zReplace(oldStr, newStr) {
    if (S.mode === "demo") { Z.raw = Z.raw.replace(oldStr, newStr); DEMO_BODIES[Z.id] = Z.raw; return; }
    await call("update", { page_id: Z.id, command: "update_content", content_updates: [{ old_str: oldStr, new_str: newStr }], allow_async: false }, { read: false });
    Z.raw = Z.raw.replace(oldStr, newStr);
  }
  async function zAppend(md) {
    if (S.mode === "demo") { Z.raw += md; DEMO_BODIES[Z.id] = Z.raw; return; }
    await call("update", { page_id: Z.id, command: "insert_content", content: md, allow_async: false }, { read: false });
    Z.raw += md;
  }
  const zSetNext = (txt) => { const t = zTask(); if (t && (t.next || "") !== txt) setProps(t, { NEXT: txt }, "", { undo: false, quiet: true }); };
  async function zRun(fn) { if (Z.busy) return; Z.busy = true; try { await fn(); } catch (err) { toast(`ごめん、書けなかった：${errText(err)}`); } finally { Z.busy = false; } }
  const zLines = () => ($("#zsteps")?.value || "").split("\n").map((s) => s.replace(/^[-*・\s\d.)）]+/, "").trim()).filter(Boolean).slice(0, 12);
  function zWrite() {
    const lines = zLines(); if (!lines.length) { toast("1行に1つずつ、一歩を書いてね"); return; }
    zRun(async () => {
      if (Z.mode === "cut") {
        const s = Z.steps[Z.cur];
        await zReplace(s.line, lines.map((x) => `${s.pad}- [ ] ${x}`).join("\n"));
        toast(`「${short(s.text, 12)}」を${lines.length}つに分けたよ`);
      } else if (Z.steps.length) {
        const last = Z.steps[Z.steps.length - 1];
        await zReplace(last.line, `${last.line}\n${lines.map((x) => `${last.pad}- [ ] ${x}`).join("\n")}`);
        toast(`一歩を${lines.length}つ足したよ`);
      } else {
        await zAppend(`\n\n${ZSTEP_HEAD}\n\n${lines.map((x) => `- [ ] ${x}`).join("\n")}\n`);
        toast(`${lines.length}つの一歩に分けたよ。まずは1つだけ`);
      }
      Z.steps = zParse(Z.raw); Z.cur = zNext(); Z.mode = Z.cur < 0 ? "all" : "run";
      if (Z.cur >= 0) zSetNext(Z.steps[Z.cur].text);
      buzz(); zDraw();
    });
  }
  function zDone() {
    const s = Z.steps[Z.cur]; if (!s) return;
    zRun(async () => {
      await zReplace(s.line, s.line.replace(/\[ \]/, "[x]"));
      Z.steps = zParse(Z.raw); const n = zNext(); Z.cur = n; Z.until = 0;
      if (n < 0) { Z.mode = "all"; zSetNext(""); } else zSetNext(Z.steps[n].text);
      buzz(20); toast(n < 0 ? "ぜんぶできた！すごい" : ["いいね！次の一歩だけ見よう", "1歩前に進んだ", "その調子。次も小さくね"][Z.steps.filter((x) => x.done).length % 3]);
      zDraw();
    });
  }
  function zSkip() { const n = zNext(Z.cur); Z.cur = n >= 0 ? n : zNext(); Z.until = 0; zDraw(); }
  function zTimer() {
    if (Z.until) { Z.until = 0; clearInterval(Z.timer); zDraw(); return; }
    Z.until = Date.now() + 15 * 60e3; clearInterval(Z.timer);
    Z.timer = setInterval(() => {
      if (!document.querySelector(".zsheet")) { clearInterval(Z.timer); Z.until = 0; return; }
      if (Date.now() >= Z.until) { clearInterval(Z.timer); Z.until = 0; buzz(200); toast("15分たったよ。ここで区切ってもいい"); }
      const b = document.querySelector(".ztm"); if (b) { const r = Math.max(0, Math.ceil((Z.until - Date.now()) / 1000)); b.textContent = Z.until ? `⏱ ${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}` : "⏱ 15分だけ"; b.classList.toggle("on", !!Z.until); }
    }, 1000);
    zDraw();
  }
  function zAskMuse() {
    const t = zTask(); if (!t) return;
    zRun(async () => {
      await zAppend(`\n\n## 🤖 Museへの依頼（${md(TODAY())}）\n\n- このタスクを、5〜15分で終わる小さな一歩に分けて「${ZSTEP_HEAD.slice(3)}」の見出しの下にチェックボックスで書き、NEXT に最初の一歩を入れてください。ステータスと実行日は変えないでください\n`);
      await setProps(t, { "AIアクション": "🤖 Museへ" }, "Museに分けてもらうよ。分かれたら、ここでひとつずつ進めよう", { undo: false });
      closeModal();
    });
  }
  function zFinish() { const t = zTask(); clearInterval(Z.timer); Z.until = 0; closeModal(); if (t) { buzz(); move(t, "done"); } }
  // シートの中のボタン
  document.addEventListener("click", (e) => {
    const el = e.target.closest?.("#modal [data-zpick], #modal [data-zwrite], #modal [data-zback], #modal [data-zai], #modal [data-zdone], #modal [data-zcut], #modal [data-zskip], #modal [data-ztimer], #modal [data-zfin], #modal [data-zmore], #modal [data-zclose]"); if (!el) return;
    e.stopPropagation(); const d = el.dataset;
    if (d.zpick) zOpen(d.zpick);
    else if (d.zwrite) zWrite();
    else if (d.zback) { Z.mode = "run"; zDraw(); }
    else if (d.zai) zAskMuse();
    else if (d.zdone) zDone();
    else if (d.zcut) { Z.mode = "cut"; zDraw(); }
    else if (d.zskip) zSkip();
    else if (d.ztimer) zTimer();
    else if (d.zfin) zFinish();
    else if (d.zmore) { Z.mode = "split"; Z.cur = -1; zDraw(); }
    else if (d.zclose) { clearInterval(Z.timer); Z.until = 0; closeModal(); }
  }, true);
