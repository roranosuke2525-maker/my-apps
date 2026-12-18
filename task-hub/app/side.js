  // ================= サイドバー：Notion の ME の左の列と同じ（12/18〜） =================
  // 上にすぐ押すボタン、まん中に 🧭 ナビ（ME の見方12個・並び順）、下にほかの画面と Notion のページ。
  // 広い画面（1000px〜）はいつも左に出しておく。スマホは左上の ☰ で引き出す（外を押すか選ぶと閉じる）
  const SIDE_TABS = [["save", "🪙", "節約"], ["triage", "🗂", "仕分け"], ["ai", "🤖", "AI"], ["read", "📖", "読む"], ["shop", "🛒", "買う"], ["news", "📰", "ニュース"], ["log", "🩺", "診断"], ["db", "🗄", "DB"]];
  const SIDE_LINKS = [["https://www.notion.so/21162844acbe807ab4d9c9faa50d3f1b", "🏠", "ME（Notion のページ）"], ["https://www.notion.so/3f662844acbe8183834dfcb4cff0883f", "🗺", "Notion運用マップ"]];
  const sideWide = () => matchMedia("(min-width: 1000px)").matches;
  function renderSide() {
    const el = $("#side"); if (!el) return;
    const cnt = navCounts(); const loading = S.mode === "loading" && !S.tasks.length;
    const here = (k) => S.tab === "today" && S.mev === k;
    el.innerHTML = `<div class="sdhead"><b>ME</b><small>今どこ</small><button type="button" class="iconbtn sdclose" data-sideclose="1" aria-label="サイドバーを閉じる">×</button></div>
      <div class="sdquick"><button type="button" data-sideadd="1"><i>＋</i>入れる</button><button type="button" data-search="1"><i>🔍</i>探す</button><button type="button" data-split=""><i>🪶</i>ひとつずつ</button></div>
      <div class="sdlab">🧭 ナビ</div>
      <div class="sdnav">${NAV.map(([k, ic, n]) => `<button type="button" data-mev="${k}" aria-current="${here(k) ? "page" : "false"}"><i>${ic}</i><span>${esc(n)}</span><small>${loading ? "" : cnt[k] ?? ""}</small></button>`).join("")}</div>
      <div class="sdlab">ほかの画面</div>
      <div class="sdnav">${SIDE_TABS.map(([k, ic, n]) => `<button type="button" data-tab="${k}" aria-current="${S.tab === k ? "page" : "false"}"><i>${ic}</i><span>${n}</span>${k === "ai" && myTurn().length ? `<small class="hot">${myTurn().length}</small>` : ""}</button>`).join("")}</div>
      <div class="sdlab">Notion</div>
      <div class="sdnav">${SIDE_LINKS.map(([u, ic, n]) => `<button type="button" data-sidelink="${u}"><i>${ic}</i><span>${n}</span></button>`).join("")}</div>`;
  }
  function openSide() { if (sideWide()) return; const el = $("#side"); el.classList.add("open"); $("#sideback").hidden = false; $("#sideopen")?.setAttribute("aria-expanded", "true"); }
  function closeSide() { const el = $("#side"); if (!el?.classList.contains("open")) return; el.classList.remove("open"); $("#sideback").hidden = true; $("#sideopen")?.setAttribute("aria-expanded", "false"); }
  // サイドバーだけの操作（ほかのボタンはいつもの処理に任せる）。選んだら閉じる
  document.addEventListener("click", (e) => {
    if (e.target.id === "sideback") { closeSide(); return; }
    if (e.target.closest("#sideopen")) { openSide(); return; }
    const b = e.target.closest("#side button"); if (!b) return;
    const d = b.dataset;
    if (d.sideclose) { closeSide(); return; }
    if (d.sideadd) { closeSide(); openCapture(); return; }
    if (d.sidelink) { closeSide(); openLink(d.sidelink); return; }
    if (d.mev) { S.tab = "today"; S.dbOpen = null; }
    setTimeout(closeSide, 0);
  }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("#side")?.classList.contains("open")) closeSide(); });
