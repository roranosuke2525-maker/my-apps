  // ================= 地図：タスク管理のやり方を見て、直したい所を書く =================
  // 中身は Notion の1ページ（DB_スキル「タスク管理の地図」）。## が章、### 番号 題名｜印 が札、- 項目：中身 が行。直したい所は同じページの最後に足す
  const CHIZU_PAGE = "44462844acbe81018c39e188f8de7a1b";
  const MP = { raw: "", err: "", loading: false, sec: 0, edit: "", notes: store.get("mapnotes") || {} };
  const MAP_KIND = { "💬": ["k-me", "もーみんの考え"], "⚙️": ["k-now", "いま動いている"], "💡": ["k-idea", "Claudeの案"], "❓": ["k-ask", "決めてほしい"], "⚠️": ["k-bad", "困りごと"] };
  const MAP_MARKS = ["OK", "ちがう", "わかりにくい", "もっと詳しく", "いらない"];
  const MAP_DEMO = "## 流れ\n図：思いつく(1-1) > 行き先を決める(1-2) > モカ(1-1)／自分(1-2) > 済み(1-2)\n### 1-1 （例）思いつく｜💬\n- どこで：今どこ\n### 1-2 （例）行き先を決める｜❓\n- いま：{INBOX}件\n- ( ) 自分で\n- ( ) モカが\n## ✍️ 直したいところ\n- [ ] 1-1 思いつく：ちがう";
  const mapWork = () => { const h = jstNow().getUTCHours(); return workday(TODAY()) && h >= 8 && h < 18; };
  function mapParse(raw) {
    raw = raw.replace(/<br\s*\/?>/g, "\n").replace(/\\([{}()_])/g, "$1"); // Notion から読むと改行と { } の書き方が変わる
    const [body, memo = ""] = raw.split(/^## ✍️.*$/m); const secs = []; let sec, card;
    for (const l0 of body.split("\n")) {
      const l = l0.trim(); let m; if (!l) continue;
      if ((m = l.match(/^## (.+)/))) { sec = { name: text(m[1]), fig: "", lead: [], cards: [] }; card = null; secs.push(sec); }
      else if (!sec) continue;
      else if ((m = l.match(/^### (\d+-\d+)\s+(.+?)(?:｜(.+))?$/))) sec.cards.push(card = { no: m[1], name: text(m[2]), kind: MAP_KIND[(m[3] || "").trim()] || ["", ""], rows: [], pick: [] });
      else if (l.startsWith("図：")) sec.fig = l.slice(2);
      else if ((m = l.match(/^- \( \) (.+)/)) && card) card.pick.push(text(m[1]));
      else if (card) { m = l.replace(/^- /, "").match(/^([^：]{1,14})：(.+)$/); card.rows.push(m ? [text(m[1]), m[2]] : ["", l.replace(/^- /, "")]); }
      else sec.lead.push(l);
    }
    const open = {}; for (const m of memo.matchAll(/^\s*- \[ \] (\d+-\d+) (.+)$/gm)) (open[m[1]] ||= []).push(text(m[2]));
    return { secs, open, code: (raw.match(/https:\/\/claude\.ai\/code\/[\w-]+/) || [])[0] || "" };
  }
  const mapNum = (s) => s.replace(/\{(\S+?)\}/g, (_, k) => { const st = ALL_STATUSES.find((x) => x.endsWith(` ${k}`)); return st && st !== ST.ref && st !== ST.done ? S.tasks.filter((t) => t.status === st && !isKid(t)).length : k === "AI済み" ? S.tasks.filter((t) => t.status === ST.ai && t.ai === "🔍✅").length : k === "日付なし" ? S.tasks.filter((t) => t.status === ST.next && !t.date && !isKid(t)).length : "－"; });
  async function loadMap(force) {
    if (MP.loading || (MP.raw && !force)) return; MP.loading = true; MP.err = "";
    try { MP.raw = S.mode === "demo" ? MAP_DEMO : await fetchBody(CHIZU_PAGE); } catch (err) { MP.err = errText(err); }
    MP.loading = false; if (S.tab === "map") render();
  }
  function mapFig(fig) {
    const box = (x) => { const m = x.trim().match(/^(.+?)\((\d+-\d+)\)$/); return m ? `<button type="button" data-mapgo="${m[2]}">${esc(m[1])}</button>` : `<span>${esc(x)}</span>`; };
    return `<div class="mpfig">${fig.split(">").map((s) => `<div>${s.split("／").map(box).join("")}</div>`).join(`<i aria-hidden="true">↓</i>`)}</div>`;
  }
  function mapCard(c, open) {
    const n = MP.notes[c.no]; const sent = open[c.no] || []; const now = mapWork() ? "平日の仕事中" : "それ以外";
    return `<section class="mpcard ${c.kind[0]}" id="mp${c.no}"><h3><small>${c.no}</small>${esc(c.name)}</h3>${c.kind[1] ? `<em>${c.kind[1]}</em>` : ""}
      ${c.rows.length ? `<dl>${c.rows.map(([k, v]) => `<div${k === now ? ` class="on"` : ""}>${k ? `<dt>${esc(k)}</dt>` : ""}<dd>${inline(mapNum(v))}</dd></div>`).join("")}</dl>` : ""}
      ${c.pick.length ? `<div class="mppick">${c.pick.map((p) => `<button type="button" data-mappick="${c.no}|${esc(p)}" aria-pressed="${n?.mark === p}">${esc(p)}</button>`).join("")}</div>` : ""}
      ${sent.map((s) => `<p class="mpsent">送信ずみ：${esc(s)}</p>`).join("")}
      ${MP.edit === c.no ? `<div class="mpedit"><div class="mppick">${MAP_MARKS.map((p) => `<button type="button" data-mappick="${c.no}|${p}" aria-pressed="${n?.mark === p}">${p}</button>`).join("")}</div><textarea id="mptext" data-no="${c.no}" rows="3" placeholder="どう直したい？（一言でOK）" aria-label="${c.no} をどう直したいか">${esc(n?.tx || "")}</textarea><button type="button" class="btn sm" data-mapedit="">とじる</button></div>`
        : `<button type="button" class="qc" data-mapedit="${c.no}">${n ? `✎ ${esc([n.mark, short(n.tx || "", 24)].filter(Boolean).join("・"))}` : "✎ ここを直す"}</button>`}</section>`;
  }
  const mapNotes = () => Object.entries(MP.notes).filter(([, n]) => n.mark || n.tx?.trim());
  function renderMap(view) {
    if (!MP.raw && !MP.err && S.mode !== "loading") loadMap();
    if (!MP.raw) { view.insertAdjacentHTML("beforeend", `<div class="card panel"><div class="empty">${MP.err ? `${esc(MP.err)}<br><button type="button" class="btn" data-mapsend="reload">もう一回</button>` : "読みこみ中…"}</div></div>`); return; }
    const { secs, open, code } = mapParse(MP.raw); const s = secs[MP.sec] || secs[0]; const n = mapNotes().length;
    view.insertAdjacentHTML("beforeend", `<div class="seg">${secs.map((x, i) => `<button type="button" data-mapsec="${i}" aria-pressed="${x === s}">${esc(x.name)}</button>`).join("")}</div>
      <div class="card panel"><div class="scroll mpbox" id="mapbox${MP.sec}">${s.lead.map((l) => `<p>${inline(mapNum(l))}</p>`).join("")}${s.fig ? mapFig(s.fig) : ""}${s.cards.map((c) => mapCard(c, open)).join("")}</div></div>
      <div class="mpbar"><button type="button" class="btn pri" data-mapsend="send"${n ? "" : " disabled"}>修正 ${n}件を送る</button>${code ? `<a class="btn" href="${esc(code)}" target="_blank" rel="noopener">Codeのチャット ›</a>` : ""}</div>`);
  }
  const mapKeep = () => store.set("mapnotes", MP.notes);
  async function mapSend() {
    const list = mapNotes(); if (!list.length) return;
    const cards = mapParse(MP.raw).secs.flatMap((x) => x.cards); const md1 = (x) => String(x || "").replace(/\s+/g, " ").replace(/[<>*_`[\]\\|~]/g, "").trim();
    const lines = list.map(([no, n]) => `- [ ] ${no} ${cards.find((c) => c.no === no)?.name || ""}：${[md1(n.mark), md1(n.tx)].filter(Boolean).join(" ─ ")}`);
    if (S.mode !== "demo") {
      setSync("busy");
      try { await call("update", { page_id: CHIZU_PAGE, command: "insert_content", content: `### ${md(TODAY())} ${jstTime(Date.now())}（${list.length}件）\n${lines.join("\n")}`, position: { type: "end" }, allow_async: false }, { read: false }); setSync("ok"); }
      catch (err) { setSync("err"); toast(`送れなかった：${errText(err)}（書いたものは残ってるよ）`); return; }
    }
    MP.raw += `\n${lines.join("\n")}`; MP.notes = {}; MP.edit = ""; mapKeep(); render();
    try { await navigator.clipboard.writeText("Notionの「タスク管理の地図」の「✍️ 直したいところ」を読んで、未チェックの分を直して"); toast(`${list.length}件を送ったよ。チャットに貼る一言もコピーした`); } catch { toast(`${list.length}件を送ったよ。チャットで「地図の修正を直して」と伝えてね`); }
  }
  document.addEventListener("input", (e) => { if (e.target.id !== "mptext") return; const no = e.target.dataset.no; MP.notes[no] = { ...MP.notes[no], tx: e.target.value }; mapKeep(); const n = mapNotes().length; const b = $('[data-mapsend="send"]'); if (b) { b.disabled = !n; b.textContent = `修正 ${n}件を送る`; } });
  document.addEventListener("click", (e) => {
    if (e.target.closest("#reload")) { MP.raw = ""; if (S.tab === "map") render(); return; }
    const el = e.target.closest("[data-mapsec],[data-mapgo],[data-mapedit],[data-mappick],[data-mapsend]"); if (!el) return; const d = el.dataset;
    if (d.mapsec) { MP.sec = +d.mapsec; MP.edit = ""; render(); }
    else if (d.mapgo) document.getElementById(`mp${d.mapgo}`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    else if (d.mapedit !== undefined) { MP.edit = d.mapedit; render(); $("#mptext")?.focus(); }
    else if (d.mappick) { const [no, p] = d.mappick.split("|"); const n = MP.notes[no] || {}; MP.notes[no] = { ...n, mark: n.mark === p ? "" : p }; mapKeep(); render(); }
    else if (d.mapsend === "send") mapSend(); else { MP.raw = ""; render(); }
  });
