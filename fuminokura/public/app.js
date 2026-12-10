// 文の蔵：Kindle の線と紙の本の付箋を、本ごとに Notion（読書メモ_DB・DB_読書ハイライト）にためて見返す。
// /api は Cloudflare Worker（src/worker.js）が Notion API で答える。開くには合言葉（APP_KEY）が要る。
const P = window.FumiParse;
const STATUS_ORDER = ["読中", "未読", "読了"];
const SAVE_CHUNK = 30; // Worker が一度に足せる線の数
const PAPER_SHORTCUT = "紙の本を撮る";
const KINDLE_SHORTCUT = "Kindleを取り込む";
const NEW_BOOK = "__new";

const $ = (s, root = document) => root.querySelector(s);
const state = {
  books: [], authors: [], view: "shelf", prevView: "shelf", bookId: "",
  hl: new Map(), lines: { q: "", list: [], next: null, loaded: false }, recent: null,
  scan: null, loaded: false,
};

// ---------- 共通 ----------
const store = {
  get(k) { try { return localStorage.getItem(`fumi:${k}`) || ""; } catch { return ""; } },
  set(k, v) { try { localStorage.setItem(`fumi:${k}`, v); } catch { /* 保存できなくても動く */ } },
};
let key = store.get("key");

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

const bookOf = (id) => state.books.find((b) => b.id === id);
const jstDay = (iso) => (iso ? new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10) : "");
const dayLabel = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString("ja-JP", { month: "numeric", day: "numeric", weekday: "short" }) : "日付なし");
const srcClass = (s) => (/Kindle/.test(s) ? "k" : /付箋/.test(s) ? "p" : "h");
const srcLabel = (s) => (/Kindle/.test(s) ? "Kindle" : /付箋/.test(s) ? "紙の本" : "手入力");

function coverEl(book) {
  if (book?.cover) return el("img", { class: "cover", src: book.cover, alt: "", loading: "lazy", referrerpolicy: "no-referrer" });
  return el("div", { class: "cover", "aria-hidden": "true" }, (book?.title || "本").slice(0, 1));
}

// ---------- 画面の切り替え ----------
const TAB_VIEWS = ["shelf", "lines", "add"];
const TITLES = { login: "文の蔵", shelf: "文の蔵", lines: "ハイライト", add: "追加", book: "", scan: "紙の本の取り込み" };

function show(view) {
  if (view !== state.view && TAB_VIEWS.includes(state.view)) state.prevView = state.view;
  state.view = view;
  for (const v of ["login", "shelf", "book", "lines", "add", "scan"]) $(`#v-${v}`).hidden = v !== view;
  $("#tabs").hidden = view === "login";
  $("#back").hidden = !["book", "scan"].includes(view);
  $("#reload").hidden = view === "login";
  for (const b of document.querySelectorAll("#tabs button")) {
    if (b.dataset.view === view) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  $("#title").textContent = view === "book" ? (bookOf(state.bookId)?.title || "本") : TITLES[view];
  window.scrollTo(0, 0);
  if (view === "shelf") renderShelf();
  if (view === "lines" && !state.lines.loaded) loadLines();
  if (view === "add") { fillBookSelect($("#m-book")); renderRecent(); renderSetup(); }
}

// ---------- 本棚 ----------
async function loadBooks() {
  setStatus("Notion から読み込み中…");
  try {
    const data = await api("GET", "/api/books");
    state.books = data.books;
    state.authors = data.authors || [];
    state.loaded = true;
    setStatus("");
    $("#authors").replaceChildren(...state.authors.map((a) => el("option", { value: a })));
  } catch (e) {
    setStatus(e.message, true);
  }
}

function sortedBooks() {
  return [...state.books].sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || b.count - a.count || a.title.localeCompare(b.title, "ja"));
}

function renderShelf() {
  const box = $("#shelf");
  if (!state.loaded) { box.replaceChildren(); return; }
  const q = P.norm($("#shelf-q").value);
  const list = sortedBooks().filter((b) => !q || P.norm(b.title).includes(q) || P.norm(b.author).includes(q));
  if (!list.length) { box.replaceChildren(el("p", { class: "empty-note" }, q ? "見つかりませんでした" : "本がまだありません。Kindle の取り込みか、追加の画面から足せます")); return; }
  const out = [];
  let group = "";
  for (const b of list) {
    if (b.status !== group) { group = b.status; out.push(el("div", { class: "shelf-group" }, group)); }
    out.push(el("button", { type: "button", class: "book", onclick: () => openBook(b.id) },
      coverEl(b),
      el("div", { class: "book-meta" }, el("div", { class: "book-title" }, b.title), el("div", { class: "book-author" }, b.author || "")),
      el("div", { class: "count" }, `${b.count}${b.more ? "+" : ""}`, el("small", {}, "件"))));
  }
  box.replaceChildren(...out);
}

// ---------- 本の詳細 ----------
async function openBook(id, force = false) {
  state.bookId = id;
  show("book");
  const b = bookOf(id);
  $("#book-head").replaceChildren(coverEl(b), el("div", { class: "book-meta" },
    el("div", { class: "book-title" }, b?.title || ""),
    el("div", { class: "book-author" }, b?.author || ""),
    el("div", { class: "book-author" }, b?.status || "", b?.url ? el("a", { href: b.url, target: "_blank", rel: "noopener", class: "pill" }, "Notion") : null)));
  const list = $("#book-list");
  if (!force && state.hl.has(id)) { renderBookList(); return; }
  list.replaceChildren(el("p", { class: "note" }, "読み込み中…"));
  try {
    const data = await api("GET", `/api/books/${id}/highlights`);
    state.hl.set(id, data.highlights);
    if (b) { b.count = data.highlights.length; b.more = false; }
    if (state.bookId === id) renderBookList();
  } catch (e) {
    list.replaceChildren(el("p", { class: "note" }, e.message));
  }
}

function renderBookList() {
  const items = state.hl.get(state.bookId) || [];
  $("#book-list").replaceChildren(...(items.length
    ? items.map((h) => quoteCard(h, false))
    : [el("p", { class: "empty-note" }, "まだ線がありません。追加の画面から入れられます")]));
}

function quoteCard(h, withBook) {
  const where = [h.page != null ? `p.${h.page}` : "", h.loc ? `位置 ${h.loc}` : "", h.chapter].filter(Boolean).join("・");
  const card = el("article", { class: "quote" },
    withBook ? el("button", { type: "button", class: "quote-book", onclick: () => h.bookId && bookOf(h.bookId) && openBook(h.bookId) }, `『${bookOf(h.bookId)?.title || "本棚に無い本"}』`) : null,
    el("blockquote", {}, h.text),
    el("div", { class: "quote-meta" }, el("span", { class: `src ${srcClass(h.source)}` }, srcLabel(h.source)), where ? el("span", {}, where) : null, h.date ? el("span", {}, h.date) : null));
  card.append(memoEl(h));
  return card;
}

// メモはその場で直せる
function memoEl(h) {
  const view = el("div", { class: `memo${h.memo ? "" : " empty"}`, role: "button", tabindex: "0", "aria-label": "メモを直す" }, h.memo || "＋ メモを書く");
  const edit = () => {
    const ta = el("textarea", { rows: "3", maxlength: "1000", "aria-label": "メモ" });
    ta.value = h.memo || "";
    const box = el("div", { class: "memo-edit" }, ta, el("div", { class: "row" },
      el("button", { type: "button", class: "btn ghost small", onclick: () => box.replaceWith(memoEl(h)) }, "やめる"),
      el("button", { type: "button", class: "btn small", onclick: async (e) => {
        e.target.disabled = true;
        try {
          const res = await api("PATCH", `/api/highlights/${h.id}`, { memo: ta.value });
          h.memo = res.memo;
          for (const list of [...state.hl.values(), state.lines.list]) for (const x of list) if (x.id === h.id) x.memo = res.memo;
          box.replaceWith(memoEl(h));
          toast("メモを保存しました");
        } catch (err) { e.target.disabled = false; toast(err.message); }
      } }, "保存")));
    view.replaceWith(box);
    ta.focus();
  };
  view.addEventListener("click", edit);
  view.addEventListener("keydown", (e) => { if (e.key === "Enter") edit(); });
  return view;
}

// ---------- ハイライト（全部の本） ----------
async function loadLines(more = false) {
  const L = state.lines;
  const box = $("#lines");
  if (!more) { L.list = []; L.next = null; box.replaceChildren(el("p", { class: "note" }, "読み込み中…")); }
  $("#lines-more").hidden = true;
  try {
    const qs = new URLSearchParams();
    if (L.q) qs.set("q", L.q);
    if (more && L.next) qs.set("cursor", L.next);
    const data = await api("GET", `/api/highlights?${qs}`);
    L.list.push(...data.highlights);
    L.next = data.next;
    L.loaded = true;
    renderLines();
  } catch (e) {
    box.replaceChildren(el("p", { class: "note" }, e.message));
  }
}

function renderLines() {
  const L = state.lines;
  $("#lines").replaceChildren(...(L.list.length ? L.list.map((h) => quoteCard(h, true)) : [el("p", { class: "empty-note" }, L.q ? "見つかりませんでした" : "まだ線がありません")]));
  $("#lines-more").hidden = !L.next;
}

// ---------- 追加 ----------
function fillBookSelect(sel) {
  const keep = sel.value || store.get("lastBook");
  const books = sortedBooks();
  sel.replaceChildren(
    el("option", { value: "" }, "本を選ぶ"),
    ...STATUS_ORDER.map((s) => {
      const list = books.filter((b) => b.status === s);
      return list.length ? el("optgroup", { label: s }, list.map((b) => el("option", { value: b.id }, b.title))) : null;
    }).filter(Boolean),
    el("option", { value: NEW_BOOK }, "＋ 新しい本を足す"));
  // 前に使った本、無ければ読中のいちばん上の本を選んでおく
  const pick = (keep && bookOf(keep)) ? keep : books.find((b) => b.status === "読中")?.id;
  if (pick) sel.value = pick;
}

// 本の選択で「新しい本を足す」を選んだら、小さな画面で書名・著者を聞いて読書メモ_DB に足す
function watchBookSelect(sel) {
  sel.addEventListener("change", () => {
    if (sel.value !== NEW_BOOK) { if (sel.value) store.set("lastBook", sel.value); return; }
    sel.value = "";
    const dlg = $("#new-book");
    $("#nb-title").value = "";
    $("#nb-author").value = "";
    dlg.onclose = null;
    dlg.showModal();
    $("#nb-form").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const { book } = await api("POST", "/api/books", { title: $("#nb-title").value, author: $("#nb-author").value });
        state.books.push(book);
        dlg.close();
        for (const s of [$("#m-book"), $("#s-book")]) fillBookSelect(s);
        sel.value = book.id;
        store.set("lastBook", book.id);
        sel.dispatchEvent(new Event("input"));
        toast(`『${book.title}』を本棚に足しました`);
      } catch (err) { toast(err.message); }
    };
  });
}

async function saveItems(bookId, items) {
  let added = 0;
  let dup = 0;
  for (let i = 0; i < items.length; i += SAVE_CHUNK) {
    const res = await api("POST", "/api/highlights", { bookId, items: items.slice(i, i + SAVE_CHUNK) });
    added += res.added;
    dup += res.dup;
  }
  state.hl.delete(bookId);
  state.lines.loaded = false;
  state.recent = null;
  const b = bookOf(bookId);
  if (b) { b.count += added; if (b.status === "未読" && added) b.status = "読中"; }
  store.set("lastBook", bookId);
  return { added, dup };
}

const savedMsg = ({ added, dup }) => (added ? `${added}件を入れました` : "新しい線はありませんでした") + (dup ? `（登録済み ${dup}件は外しました）` : "");

async function saveManual(e) {
  e.preventDefault();
  const bookId = $("#m-book").value;
  if (!bookId || bookId === NEW_BOOK) { toast("本を選んでください"); return; }
  const btn = e.submitter || $("#manual button[type=submit]");
  btn.disabled = true;
  try {
    const res = await saveItems(bookId, [{ text: $("#m-text").value, page: $("#m-page").value, memo: $("#m-memo").value, source: "✍️ 手入力" }]);
    toast(savedMsg(res));
    if (res.added) { $("#m-text").value = ""; $("#m-page").value = ""; $("#m-memo").value = ""; }
    renderRecent();
  } catch (err) { toast(err.message); }
  btn.disabled = false;
}

// 最近の取り込み：日ごと・本と出どころごとの件数
async function renderRecent() {
  const box = $("#recent");
  if (!state.recent) {
    box.replaceChildren(el("p", { class: "note" }, "読み込み中…"));
    try { state.recent = (await api("GET", "/api/highlights/recent")).highlights; } catch (e) { box.replaceChildren(el("p", { class: "note" }, e.message)); return; }
  }
  const days = new Map();
  for (const h of state.recent) {
    const d = jstDay(h.created) || h.date || "";
    if (!days.has(d)) days.set(d, new Map());
    const k = `${h.bookId}|${h.source}`;
    const m = days.get(d);
    if (!m.has(k)) m.set(k, { bookId: h.bookId, source: h.source, n: 0 });
    m.get(k).n += 1;
  }
  if (!days.size) { box.replaceChildren(el("p", { class: "note" }, "まだありません")); return; }
  box.replaceChildren(...[...days].slice(0, 7).map(([d, m]) => el("div", { class: "recent-day" },
    el("div", { class: "recent-date" }, dayLabel(d)),
    [...m.values()].map((r) => el("div", { class: "recent-line" },
      el("button", { type: "button", onclick: () => bookOf(r.bookId) && openBook(r.bookId) }, `『${bookOf(r.bookId)?.title || "本棚に無い本"}』`),
      el("span", {}, el("span", { class: `src ${srcClass(r.source)}` }, srcLabel(r.source)), ` ${r.n}件`))))));
}

// ショートカットの作り方（Kindle 用のコードは、取り込み専用の鍵を入れてここでコピーする）
function renderSetup() {
  const box = $("#setup");
  if (box.childElementCount) return;
  const scanUrl = `${location.origin}/#scan=`;
  const copyKindle = el("button", { type: "button", class: "btn small", onclick: async (e) => {
    e.target.disabled = true;
    try {
      const { token } = await api("GET", "/api/sync-token");
      const code = P.kindleShortcutCode(`${location.origin}/api/kindle-sync`, token);
      await copyText(code, "Kindle 用のコードをコピーしました");
    } catch (err) { toast(err.message); }
    e.target.disabled = false;
  } }, "Kindle 用のコードをコピー");
  const copyUrl = el("button", { type: "button", class: "btn ghost small", onclick: () => copyText(scanUrl, "URL をコピーしました") }, "紙の本用の URL をコピー");
  box.append(
    el("h2", {}, `① ${KINDLE_SHORTCUT}`),
    el("ol", {},
      el("li", {}, "下のボタンでコードをコピーする（合言葉の代わりに、取り込み専用の鍵が入っています）"),
      el("li", {}, "ショートカット App で新規 → アクション「Webページ上でJavaScriptを実行」を足し、中身を全部消してコピーしたコードを貼る"),
      el("li", {}, "その下に「通知を表示」を足し、本文に「JavaScriptの結果」を入れる（押した直後に「取り込みを始めました」と出ます）"),
      el("li", {}, `名前を「${KINDLE_SHORTCUT}」にし、詳細（ⓘ）で「共有シートに表示」をオン（受け取るのは Safari の Web ページ）`),
      el("li", {}, "使うとき：Safari で read.amazon.co.jp/notebook を開き、共有 →「Kindleを取り込む」。進み具合と結果は Safari の画面の下（緑の枠）に出ます。終わるまでこのタブは開いたままにします。登録済みは外れます")),
    copyKindle,
    el("h2", {}, `② ${PAPER_SHORTCUT}`),
    el("ol", {},
      el("li", {}, "「写真を撮る」→「画像からテキストを抽出」→「URLエンコード」の順に足す"),
      el("li", {}, "「テキスト」を足し、下のボタンでコピーした URL を貼って、続けて「URLエンコードされたテキスト」を入れる"),
      el("li", {}, "「URLを開く」を足す（中身は上の「テキスト」）"),
      el("li", {}, `名前を「${PAPER_SHORTCUT}」にする。ホーム画面にも置ける`),
      el("li", {}, "使うとき：付箋のページを撮ると、Safari で文の蔵の取り込み画面が開きます（Safari でも最初の1回だけ合言葉を入れる）")),
    copyUrl,
    el("p", { class: "note" }, "合言葉を変えたら、Kindle 用のコードもコピーし直してください。"));
}

async function copyText(text, msg) {
  try {
    await navigator.clipboard.writeText(text);
    toast(msg);
  } catch {
    const ta = el("textarea", { rows: "4", readonly: true, "aria-label": "コピーする文字" });
    ta.value = text;
    $("#setup").append(ta);
    ta.select();
    toast("自動でコピーできませんでした。出てきた文字を長押しでコピーしてください");
  }
}

// ---------- Kindle：コピーを貼る（予備の入口） ----------
function parseKindlePaste() {
  const groups = P.parseKindle($("#kp-text").value);
  const box = $("#kp-result");
  if (!groups.length) { box.replaceChildren(el("p", { class: "note" }, "ハイライトが見つかりませんでした。見出しの行（○○のハイライト | 位置: …）ごとコピーしてください")); return; }
  state.kp = { groups, group: 0 };
  const m = groups[0].title && P.matchBook(state.books, groups[0].title);
  state.kp.bookId = m?.id || "";
  renderKindlePaste();
}

function renderKindlePaste() {
  const K = state.kp;
  const g = K.groups[K.group];
  const sel = el("select", { "aria-label": "取り込む本" });
  fillBookSelect(sel);
  sel.value = K.bookId || "";
  watchBookSelect(sel);
  sel.addEventListener("change", () => { K.bookId = sel.value && sel.value !== NEW_BOOK ? sel.value : ""; });
  sel.addEventListener("input", () => { K.bookId = sel.value && sel.value !== NEW_BOOK ? sel.value : ""; });
  g.items.forEach((it) => { if (it.on == null) it.on = true; });
  const count = () => g.items.filter((i) => i.on).length;
  const saveBtn = el("button", { type: "button", class: "btn", onclick: async () => {
    if (!K.bookId) { toast("本を選んでください"); return; }
    saveBtn.disabled = true;
    try {
      const items = g.items.filter((i) => i.on).map((i) => ({ text: i.text, page: i.page ?? "", loc: i.loc, memo: i.memo, source: "📱 Kindle" }));
      const res = await saveItems(K.bookId, items);
      toast(savedMsg(res));
      state.kp = null;
      $("#kp-text").value = "";
      $("#kp-result").replaceChildren();
      renderRecent();
    } catch (err) { toast(err.message); saveBtn.disabled = false; }
  } }, `${count()}件を入れる`);
  $("#kp-result").replaceChildren(
    K.groups.length > 1 ? el("label", {}, "どの本か", el("select", { onchange: (e) => { K.group = Number(e.target.value); const m = P.matchBook(state.books, K.groups[K.group].title); K.bookId = m?.id || ""; renderKindlePaste(); } },
      K.groups.map((x, i) => el("option", { value: i, selected: i === K.group }, `${x.title || "（書名なし）"}（${x.items.length}件）`)))) : null,
    el("label", {}, "入れる本", sel),
    el("div", { class: "cards" }, g.items.map((it) => {
      const cb = el("input", { type: "checkbox", checked: it.on, "aria-label": "入れる" });
      cb.addEventListener("change", () => { it.on = cb.checked; saveBtn.textContent = `${count()}件を入れる`; saveBtn.disabled = !count(); });
      return el("label", { class: "quote check" }, cb, el("blockquote", {}, it.text), el("div", { class: "quote-meta" }, it.page != null ? `p.${it.page}` : "", it.loc ? `位置 ${it.loc}` : ""));
    })),
    el("p", { class: "note" }, "登録済みの文は、保存のときに自動で外します。"),
    saveBtn);
}

// ---------- 紙の本の取り込み ----------
function openScan(raw) {
  const { paragraphs, page } = P.pageFromText(raw);
  state.scan = { raw, paragraphs, selected: new Set() };
  $("#scan-raw").value = raw;
  $("#s-page").value = page ?? "";
  fillBookSelect($("#s-book"));
  show("scan");
  renderScan();
}

function renderScan() {
  const S = state.scan;
  $("#scan-text").replaceChildren(...(S.paragraphs.length
    ? S.paragraphs.map((p, pi) => el("p", {}, P.sentences(p).map((s, si) => {
      const k = `${pi}:${si}`;
      return el("span", { class: `sent${S.selected.has(k) ? " on" : ""}`, role: "button", tabindex: "0", "aria-pressed": String(S.selected.has(k)), onclick: () => toggleSentence(k) }, s);
    })))
    : [el("p", { class: "note" }, "文字がありません。「文字を直す」に貼ってください")]));
  const groups = P.joinSelected(S.paragraphs, S.selected);
  S.memos = S.memos || {};
  $("#scan-picked").replaceChildren(...groups.map((g) => {
    const ta = el("textarea", { rows: "2", maxlength: "1000", placeholder: "メモ（なくてよい）", "aria-label": "メモ", oninput: (e) => { S.memos[g.key] = e.target.value; } });
    ta.value = S.memos[g.key] || "";
    return el("div", { class: "quote" }, el("blockquote", {}, g.text), ta);
  }));
  $("#s-save").disabled = !groups.length;
  $("#s-save").textContent = groups.length ? `${groups.length}件を保存` : "保存";
}

function toggleSentence(k) {
  const S = state.scan;
  if (S.selected.has(k)) S.selected.delete(k);
  else S.selected.add(k);
  renderScan();
}

async function saveScan(e) {
  e.preventDefault();
  const S = state.scan;
  const bookId = $("#s-book").value;
  if (!bookId || bookId === NEW_BOOK) { toast("本を選んでください"); return; }
  const groups = P.joinSelected(S.paragraphs, S.selected);
  if (!groups.length) return;
  $("#s-save").disabled = true;
  try {
    const context = S.paragraphs.join("\n");
    const res = await saveItems(bookId, groups.map((g) => ({ text: g.text, page: $("#s-page").value, memo: S.memos?.[g.key] || "", context, source: "📷 付箋写真" })));
    toast(savedMsg(res));
    state.scan = null;
    openBook(bookId, true);
  } catch (err) {
    toast(err.message);
    $("#s-save").disabled = false;
  }
}

// ショートカットが開く URL「/#scan=（文字）」から文字を受け取る。文字は # の後ろなので Worker には送られない
function takeScanFromHash() {
  const m = location.hash.match(/^#scan=([\s\S]*)$/);
  if (!m) return null;
  let raw = "";
  try { raw = decodeURIComponent(m[1].replace(/\+/g, "%20")); } catch { raw = m[1]; }
  history.replaceState(null, "", location.pathname);
  return raw;
}

// ---------- はじめ ----------
async function start() {
  const scanRaw = takeScanFromHash();
  if (!key) { state.pendingScan = scanRaw; show("login"); return; }
  show("shelf");
  if (scanRaw != null) openScan(scanRaw);
  await loadBooks();
  if (state.view === "shelf") renderShelf();
  if (state.view === "scan") fillBookSelect($("#s-book"));
}

function setup() {
  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    key = $("#key").value.trim();
    try {
      await api("GET", "/api/books").then((d) => { state.books = d.books; state.authors = d.authors || []; state.loaded = true; });
      store.set("key", key);
      $("#key").value = "";
      $("#authors").replaceChildren(...state.authors.map((a) => el("option", { value: a })));
      if (state.pendingScan != null) { openScan(state.pendingScan); state.pendingScan = null; } else show("shelf");
    } catch (err) { toast(err.message); }
  });
  for (const b of document.querySelectorAll("#tabs button")) b.addEventListener("click", () => show(b.dataset.view));
  $("#back").addEventListener("click", () => show(state.prevView || "shelf"));
  $("#reload").addEventListener("click", async () => {
    state.hl.clear(); state.lines.loaded = false; state.recent = null;
    await loadBooks();
    if (state.view === "book") openBook(state.bookId, true);
    else show(state.view);
  });
  $("#shelf-q").addEventListener("input", renderShelf);
  $("#lines-form").addEventListener("submit", (e) => { e.preventDefault(); state.lines.q = $("#lines-q").value.trim(); loadLines(); });
  $("#lines-more").addEventListener("click", () => loadLines(true));
  $("#go-paper").href = `shortcuts://run-shortcut?name=${encodeURIComponent(PAPER_SHORTCUT)}`;
  $("#paste-scan").addEventListener("click", async () => {
    let raw = "";
    try { raw = await navigator.clipboard.readText(); } catch { /* 読めなければ空で開いて貼ってもらう */ }
    openScan(raw);
    if (!raw) { $(".fix").open = true; toast("「文字を直す」に貼って、並べ直してください"); }
  });
  $("#kp-parse").addEventListener("click", parseKindlePaste);
  $("#scan-resplit").addEventListener("click", () => { openScan($("#scan-raw").value); });
  $("#manual").addEventListener("submit", saveManual);
  $("#scan-form").addEventListener("submit", saveScan);
  watchBookSelect($("#m-book"));
  watchBookSelect($("#s-book"));
  $("#nb-cancel").addEventListener("click", () => $("#new-book").close());
  // ほかの画面（Safari のショートカット）で入れたものを拾うため、戻ってきたら本棚を読み直す
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && key && state.loaded) { state.recent = null; state.lines.loaded = false; loadBooks().then(() => { if (state.view === "shelf") renderShelf(); }); }
  });
  window.addEventListener("hashchange", () => {
    const raw = takeScanFromHash();
    if (raw == null) return;
    if (key) openScan(raw);
    else state.pendingScan = raw;
  });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}

setup();
start();
