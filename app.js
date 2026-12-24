import { nextId, newTopicId, compareIds, depth, matches, exportText, importText } from "./core.js";
import { loadAll, write } from "./db.js";

const DAY = 864e5, GOAL = 3, STALE_DAYS = 2, BACKUP_DAYS = 7;
const main = document.getElementById("main");
let cards = new Map(), inbox = [], sources = new Map(), keywords = [], meta = {};

/* ---------- 小工具 ---------- */

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  return el;
}
const now = () => new Date().toISOString();
const daysSince = (iso) => Math.floor((Date.now() - new Date(iso)) / DAY);
const localDay = (iso) => new Date(iso).toLocaleDateString("zh-TW");
const cardHref = (id) => `#card/${encodeURIComponent(id)}`;
const go = (hash) => { location.hash === hash ? render() : (location.hash = hash); };
const has = (id) => cards.has(id);
const sorted = () => [...cards.values()].sort((a, b) => compareIds(a.id, b.id));
const btn = (text, onclick, cls, more) => h("button", { type: "button", class: cls, onclick, ...more }, text);

let toastTimer;
function toast(text) {
  const el = document.getElementById("toast");
  el.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.textContent = ""), 3500);
}

// 回傳按下的選項序號；按返回或點「取消」是 -1。
function ask(text, ...options) {
  return new Promise((resolve) => {
    let answer = -1;
    const box = h("dialog", { onclose: () => { box.remove(); resolve(answer); } },
      h("p", {}, text),
      options.map((o, i) => btn(o, () => { answer = i; box.close(); })),
      btn("取消", () => box.close()));
    document.body.append(box);
    box.showModal();
  });
}

async function save(...ops) {
  try {
    await write([...ops, ["meta", "put", { key: "changed", value: now() }]]);
  } catch (err) {
    await reload();
    toast("沒有存成功，請再試一次。");
    throw err;
  }
  await reload();
}

async function reload() {
  const all = await loadAll();
  cards = new Map(all.cards.map((c) => [c.id, c]));
  inbox = all.inbox.sort((a, b) => a.created.localeCompare(b.created));
  sources = new Map(all.sources.map((s) => [s.id, s]));
  keywords = all.keywords.sort((a, b) => a.word.localeCompare(b.word, "zh-Hant"));
  meta = Object.fromEntries(all.meta.map((m) => [m.key, m.value]));
}

/* ---------- 草稿：隨打隨存，app 被系統關掉也不會不見 ---------- */

const emptyDraft = () => ({ text: "", after: null, topic: false, links: [], words: [], sourceId: null, page: "", inboxId: null, ref: "", spill: "" });
let draft = (() => {
  try { return { ...emptyDraft(), ...JSON.parse(localStorage.getItem("zk-draft")) }; } catch { return emptyDraft(); }
})();
function keepDraft() {
  try { localStorage.setItem("zk-draft", JSON.stringify(draft)); } catch { /* 存不了草稿不影響寫卡 */ }
}

// 靈感和讀書筆記打到一半切到別的 app，回來時還在。
const KEPT = ["idea", "page", "snote"];
const keptKey = (id) => `zk-field ${location.hash || "#today"} ${id}`;
main.addEventListener("input", (e) => {
  if (!KEPT.includes(e.target.id)) return;
  try { localStorage.setItem(keptKey(e.target.id), e.target.value); } catch { /* 同上 */ }
});
const forget = (...ids) => { try { ids.forEach((id) => localStorage.removeItem(keptKey(id))); } catch { /* 同上 */ } };
function restoreFields() {
  for (const id of KEPT) {
    const el = document.getElementById(id);
    try { if (el) el.value = localStorage.getItem(keptKey(id)) ?? el.value; } catch { return; }
  }
}

async function startCard(preset) {
  if (draft.text.trim() && preset) {
    const a = await ask("還有一張卡沒寫完。", "繼續寫那一張", "把它放進收件匣，寫新的");
    if (a < 0) return;
    if (a === 1) {
      await save(["inbox", "put", { id: crypto.randomUUID(), text: draft.text, created: now() }]);
      draft = emptyDraft();
    }
  }
  if (!draft.text.trim() && preset) draft = { ...emptyDraft(), ...preset };
  keepDraft();
  go("#write");
}

/* ---------- 共用零件 ---------- */

const row = (c, more = {}) => h("a", { class: `item d${Math.min(depth(c.id), 3)}`, href: cardHref(c.id), ...more },
  h("b", {}, c.id), h("span", {}, c.text));

function sourceLabel(s, page) {
  return [s.author, `《${s.title}》`, s.year, page && `頁碼 ${page}`].filter(Boolean).join("，");
}

const found = (q, c) => matches(q, c.id, c.text, c.sourceId && sources.get(c.sourceId)?.title, ...c.links.map((l) => l.why));

// 翻卡片盒選一張：先點開讀全文，再決定。只提供搜尋和翻閱，刻意不推薦。
function picker(label, onpick, skip = []) {
  const list = h("div", { class: "list" });
  const fill = (q) => {
    const hits = sorted().filter((c) => !skip.includes(c.id) && found(q, c));
    list.replaceChildren(...hits.map((c) => {
      const line = h("button", { type: "button", class: `item d${Math.min(depth(c.id), 3)}`, "aria-expanded": "false" },
        h("b", {}, c.id), h("span", {}, c.text));
      line.addEventListener("click", () => {
        const open = !line.classList.contains("full");
        line.classList.toggle("full", open);
        line.setAttribute("aria-expanded", open);
        if (open) line.after(h("div", { class: "picked" }, btn(label, () => onpick(c.id), "main")));
        else line.nextElementSibling.remove();
      });
      return h("div", {}, line);
    }));
    if (!hits.length) list.append(h("p", { class: "note" }, q ? "沒有符合的卡片。" : "還沒有其他卡片。"));
  };
  fill("");
  return h("div", {}, h("input", { type: "search", placeholder: "搜尋，或往下翻", "aria-label": "搜尋卡片", oninput: (e) => fill(e.target.value), id: "pick" }), h("div", { class: "row" }), list);
}

// 選卡 → 寫理由。沒有理由就不能連。
function linkAdder(skip, onadd) {
  const box = h("div");
  const pick = () => box.replaceChildren(picker("連到這張", reason, skip()));
  const reason = (to) => {
    const why = h("textarea", { id: "why", rows: 2, placeholder: "例如：反例、同一個原理、這裡的前提……" });
    const ok = btn("加上連結", () => {
      if (!why.value.trim()) { why.focus(); return toast("寫一句理由，以後才知道為什麼連。"); }
      onadd({ to, why: why.value.trim().replace(/\s*\n\s*/g, " ") });
    }, "main");
    box.replaceChildren(
      h("div", { class: "box quote" }, h("b", {}, to), h("p", {}, cards.get(to).text)),
      h("label", { for: "why" }, "它們是什麼關係？"),
      h("p", { class: "note" }, "有沒有矛盾？看起來一樣，差別在哪？看起來不同，哪裡相通？"),
      why, h("div", { class: "row" }, ok, btn("換一張", pick, "plain")));
    why.focus();
  };
  pick();
  return box;
}

function wordInput(onadd) {
  const input = h("input", { id: "word", list: "words", placeholder: "例如：為什麼總是半途而廢", autocomplete: "off" });
  const add = () => { const w = input.value.trim(); if (w) onadd(w); };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); add(); } });
  return h("div", {},
    h("label", { for: "word" }, "以後在什麼情況下，我會想再遇到這張卡？"),
    h("div", { class: "row" }, h("div", { class: "grow" }, input), btn("加入索引", add)),
    h("datalist", { id: "words" }, keywords.map((k) => h("option", { value: k.word }))));
}

function wordOps(word, id) {
  const k = keywords.find((x) => x.word === word) ?? { word, cards: [] };
  if (k.cards.includes(id)) return [];
  return [["keywords", "put", { word, cards: [...k.cards, id] }]];
}
// 盧曼每個關鍵字通常只放一兩個入口；這裡最多四個。
const wordFull = (word) => (keywords.find((k) => k.word === word)?.cards.length ?? 0) >= 4;
const fullMsg = "這個關鍵字已經有 4 個入口了。先從索引移除一個，或改用連結接過去。";

/* ---------- 今天 ---------- */

let randomId = null;
function today() {
  const done = [...cards.values()].filter((c) => localDay(c.created) === localDay(now())).length;
  const idea = h("textarea", { id: "idea", rows: 3, placeholder: "想到什麼先丟進來，之後再整理", "aria-label": "靈感" });
  const lastBackup = meta.backup, changed = meta.changed;
  const due = cards.size >= 3 && (!lastBackup ? true : changed > lastBackup && daysSince(lastBackup) >= BACKUP_DAYS);
  const old = [...cards.values()].filter((c) => localDay(c.created) !== localDay(now()));
  const newest = [...cards.values()].sort((a, b) => b.created.localeCompare(a.created))[0];
  if (!old.some((c) => c.id === randomId)) randomId = old.length ? old[Math.floor(Math.random() * old.length)].id : null;
  const another = () => {
    const rest = old.filter((c) => c.id !== randomId);
    if (rest.length) randomId = rest[Math.floor(Math.random() * rest.length)].id;
    render();
  };

  return [
    h("div", { class: "top" }, h("h1", {}, "今天"),
      h("p", { class: "count" }, Array.from({ length: GOAL }, (_, i) => h("i", { class: i < done ? "on" : null })), `今天寫了 ${done} 張`)),
    due && h("p", { class: "alert" }, lastBackup ? `上次備份是 ${daysSince(lastBackup)} 天前。` : "卡片只存在這支手機裡，還沒有備份過。", " ", h("a", { href: "#backup" }, "去備份")),
    h("div", { class: "capture" }, idea, btn("丟進收件匣", async () => {
      if (!idea.value.trim()) return idea.focus();
      await save(["inbox", "put", { id: crypto.randomUUID(), text: idea.value.trim(), created: now() }]);
      forget("idea");
      render();
      toast("收好了。");
    })),
    h("h2", {}, inbox.length ? `收件匣，${inbox.length} 則待整理` : "收件匣是空的"),
    inbox.length > 0 && h("div", { class: "slips" }, inbox.map((i) => {
      const days = daysSince(i.created);
      return h("div", { class: "box" },
        h("div", { class: days >= STALE_DAYS ? "over" : "when" }, days < 1 ? "今天" : days >= STALE_DAYS ? `放了 ${days} 天。還有意思就寫成卡，沒有就丟掉。` : `${days} 天前`),
        h("p", {}, i.text),
        h("div", { class: "row" },
          btn("寫成卡片", () => startCard({ ref: i.text, inboxId: i.id })),
          btn("丟掉", async () => {
            await save(["inbox", "delete", i.id]);
            render();
            toast("丟掉了。");
          }, "plain")));
    })),
    randomId && [
      h("h2", {}, "從盒子裡抽到"),
      cardFace(cards.get(randomId), true),
      newest.id !== randomId && h("p", {}, "它和你最近寫的這張有什麼關係？"),
      newest.id !== randomId && h("div", { class: "list" }, row(newest, { class: "item" })),
      h("div", { class: "row" }, btn("接著它寫一張", () => startCard({ after: randomId }), "main"), old.length > 1 && btn("換一張", another)),
    ],
    !cards.size && h("p", { class: "note" }, "還沒有卡片。按下面的「寫卡」，寫下一個你最近一直在想的念頭，就是第一張。"),
  ];
}

/* ---------- 一張卡 ---------- */

let fresh = null; // 剛放進盒子的卡，落下一次
function cardFace(c, linked) {
  const s = c.sourceId && sources.get(c.sourceId);
  return h("article", { class: c.id === fresh ? "card fresh" : "card" },
    h("header", {}, linked ? h("a", { href: cardHref(c.id), class: "id" }, h("b", {}, c.id)) : h("b", {}, c.id), h("span", {}, localDay(c.created))),
    h("div", { class: "text" }, c.text),
    s && h("footer", {}, h("a", { href: `#source/${s.id}` }, sourceLabel(s, c.page))));
}

let adding = null; // 卡片頁上展開中的「link」或「word」
function cardPage(id) {
  const c = cards.get(id);
  if (!c) return [h("h1", {}, "沒有這張卡"), h("a", { class: "btn", href: "#box" }, "回卡片盒")];
  const all = sorted(), at = all.findIndex((x) => x.id === id);
  const followers = all.filter((x) => x.after === id);
  const back = all.flatMap((x) => x.links.filter((l) => l.to === id).map((l) => ({ from: x, why: l.why })));
  const words = keywords.filter((k) => k.cards.includes(id));
  const linkRow = (other, why, remove) => h("div", {},
    h("a", { class: "item", href: cardHref(other.id) }, h("b", {}, other.id), h("span", {}, other.text), h("small", {}, why)), remove);
  const update = async (patch) => { await save(["cards", "put", { ...c, ...patch }]); adding = null; render(); };
  const turn = (x, text) => x ? h("a", { class: "btn quiet", href: cardHref(x.id) }, text) : btn(text, null, "quiet", { disabled: true });

  return [
    h("div", { class: "turn" }, turn(all[at - 1], "前一張"), turn(all[at + 1], "後一張")),
    cardFace(c),
    h("div", { class: "row" },
      btn("接著寫", () => startCard({ after: id }), "main"),
      btn("加連結", () => { adding = adding === "link" ? null : "link"; render(true); }),
      btn("放進索引", () => { adding = adding === "word" ? null : "word"; render(true); })),
    adding === "link" && linkAdder(() => [id, ...c.links.map((l) => l.to)], (l) => update({ links: [...c.links, l] })),
    adding === "word" && wordInput(async (w) => {
      if (wordFull(w)) return toast(fullMsg);
      const ops = wordOps(w, id);
      if (ops.length) await save(...ops);
      adding = null; render();
    }),
    c.after && [h("h2", {}, "接在這張後面"), h("div", { class: "list" }, row(cards.get(c.after), { class: "item" }))],
    followers.length > 0 && [h("h2", {}, "後面接著"), h("div", { class: "list" }, followers.map((x) => row(x, { class: "item" })))],
    c.links.length > 0 && [h("h2", {}, "連到"), h("div", { class: "list" }, c.links.map((l) => linkRow(cards.get(l.to), l.why,
      btn("移除這個連結", async () => { if (await ask(`移除到 ${l.to} 的連結？`, "移除") === 0) update({ links: c.links.filter((x) => x !== l) }); }, "plain"))))],
    back.length > 0 && [h("h2", {}, "被這些卡連到"), h("div", { class: "list" }, back.map((b) => linkRow(b.from, b.why)))],
    words.length > 0 && [h("h2", {}, "索引入口"), h("div", { class: "chips" }, words.map((k) => h("a", { class: "btn", href: "#index" }, k.word)))],
    h("div", { class: "row" },
      h("a", { class: "btn", href: `#edit/${encodeURIComponent(id)}` }, "修改文字"),
      btn("刪除", async () => {
        if (followers.length || back.length) return toast("有其他卡接著它或連到它，不能刪。可以修改文字，或另寫一張卡反駁它。");
        if (await ask(`刪除 ${id}？刪了就找不回來。`, "刪除") !== 0) return;
        await save(["cards", "delete", id], ...words.map((k) => {
          const rest = k.cards.filter((x) => x !== id);
          return rest.length ? ["keywords", "put", { ...k, cards: rest }] : ["keywords", "delete", k.word];
        }));
        go("#box");
      }, "plain danger")),
  ];
}

function editPage(id) {
  const c = cards.get(id);
  if (!c) return cardPage(id);
  const text = h("textarea", { id: "edit", "aria-label": "卡片內容", value: c.text });
  return [
    h("h1", {}, `修改 ${id}`),
    h("div", { class: "card" }, h("header", {}, h("b", {}, id)), text),
    h("p", { class: "note" }, "想法變了的話，別改掉舊的，接著寫一張新卡會更好。"),
    h("div", { class: "row" },
      btn("存起來", async () => {
        if (!text.value.trim()) return toast("卡片不能是空的。");
        await save(["cards", "put", { ...c, text: text.value.trim(), updated: now() }]);
        go(cardHref(id));
      }, "main"),
      h("a", { class: "btn", href: cardHref(id) }, "不改了")),
  ];
}

/* ---------- 寫卡：寫 → 放 → 連 ---------- */

const steps = (on) => h("ol", { class: "steps" }, ["寫下來", "放進盒子", "連起來"].map((s, i) => h("li", { "aria-current": i === on ? "step" : null }, s)));

function writeText() {
  const over = h("div");
  const text = h("textarea", { id: "text", value: draft.text, "aria-label": "卡片內容", placeholder: "一張卡，一個想法。\n用完整的句子，寫給半年後已經忘記的自己看。" });
  const next = btn("下一步：放進盒子", () => {
    if (!draft.text.trim()) return text.focus();
    go(cards.size ? "#write-place" : "#write-link");
  }, "main");
  const check = () => {
    const full = text.scrollHeight > text.clientHeight + 4;
    if (full === over.hasChildNodes()) return;
    over.replaceChildren(...(full ? [
      h("p", { class: "over" }, "這張卡滿了。裡面是不是有兩個想法？"),
      btn("把游標後面的字移到下一張", () => {
        const cut = text.selectionStart, rest = text.value.slice(cut).trim();
        if (!rest || !text.value.slice(0, cut).trim()) return toast("先把游標點在要分開的地方。");
        draft.spill = [rest, draft.spill].filter(Boolean).join("\n");
        draft.text = text.value = text.value.slice(0, cut).trim();
        keepDraft(); check(); toast("存好這張之後，會接著寫下一張。");
      })] : []));
  };
  text.addEventListener("input", () => { draft.text = text.value; keepDraft(); check(); });
  requestAnimationFrame(check);
  const s = draft.sourceId && sources.get(draft.sourceId);
  return [
    steps(0), h("h1", {}, "寫一張卡"),
    draft.ref && h("div", { class: "box quote" }, h("div", { class: "when" }, s ? sourceLabel(s, draft.page) : "收件匣裡的靈感"), h("p", {}, draft.ref), s && h("div", { class: "when" }, "不要照抄。這對你在想的事有什麼意義？")),
    draft.after && has(draft.after) && h("div", { class: "box quote" }, h("div", { class: "when" }, `接在 ${draft.after} 後面`), h("p", {}, cards.get(draft.after).text)),
    h("div", { class: "card" }, h("header", {}, h("b", {}, "新卡片"), h("span", {}, "一個想法")), text),
    over,
    h("div", { class: "row" }, next, btn("放棄這張", async () => {
      if (draft.text.trim() && await ask("放棄這張卡？寫好的字會消失。", "放棄") !== 0) return;
      draft = emptyDraft(); keepDraft(); go("#today");
    }, "plain")),
  ];
}

const draftId = () => draft.after && has(draft.after) ? nextId(draft.after, has) : newTopicId(cards.keys());

function writePlace() {
  const choose = (after) => { draft.after = after; draft.topic = !after; draft.links = draft.links.filter((l) => l.to !== after); keepDraft(); go("#write-link"); };
  const chosen = draft.after && has(draft.after) && cards.get(draft.after);
  return [
    steps(1), h("h1", {}, "它在回應哪一張卡？"),
    h("div", { class: "box quote" }, h("p", {}, draft.text)),
    chosen && h("div", { class: "row" }, btn(`接在 ${chosen.id} 後面`, () => choose(chosen.id), "main")),
    chosen && h("p", { class: "note" }, "或者改接別張："),
    h("p", { class: "note" }, "接續、補充、反駁、舉例，都算回應。點開一張讀完再決定。"),
    picker("接在這張後面", choose),
    h("div", { class: "row" }, btn("都不是，這是新主題", () => choose(null))),
  ];
}

function writeLink() {
  const id = draftId(), box = h("div");
  const s = draft.sourceId && sources.get(draft.sourceId);
  const again = () => { keepDraft(); render(true); };
  const canLink = [...cards.keys()].some((x) => x !== draft.after && !draft.links.some((l) => l.to === x));
  return [
    steps(2), h("h1", {}, "還能連到哪裡？"),
    cardFace({ id, text: draft.text, created: now(), sourceId: s ? s.id : null, page: draft.page }),
    h("p", { class: "note" }, draft.after ? `接在 ${draft.after} 後面。` : "新主題的第一張。", "連結和索引都可以不加，寧缺勿濫。"),
    draft.links.length > 0 && h("div", { class: "slips" }, draft.links.map((l) => h("div", { class: "box" }, h("b", {}, `連到 ${l.to}`), h("p", {}, l.why), btn("移除", () => { draft.links = draft.links.filter((x) => x !== l); again(); }, "plain")))),
    canLink && h("div", { class: "row" }, btn("連到另一張卡", () => box.replaceChildren(linkAdder(() => [draft.after, ...draft.links.map((l) => l.to)], (l) => { draft.links.push(l); again(); })))),
    box,
    wordInput((w) => {
      if (wordFull(w)) return toast(fullMsg);
      if (!draft.words.includes(w)) draft.words.push(w);
      again();
    }),
    h("div", { class: "chips" }, draft.words.map((w) => btn(`${w} ✕`, () => { draft.words = draft.words.filter((x) => x !== w); again(); }, null, { "aria-label": `移除 ${w}` }))),
    h("div", { class: "row" }, btn("放進卡片盒", async (e) => {
      const typed = document.getElementById("word").value.trim(); // 打了關鍵字但忘了按「加入」
      if (typed && wordFull(typed)) return toast(fullMsg);
      if (typed && !draft.words.includes(typed)) draft.words.push(typed);
      e.target.disabled = true;
      await reload(); // 另一個視窗可能剛存過卡，重新取號
      const card = {
        id: draftId(), text: draft.text.trim(), after: draft.after && has(draft.after) ? draft.after : null,
        sourceId: s ? s.id : null, page: draft.page, links: draft.links.filter((l) => has(l.to)), created: now(), updated: null,
      };
      try {
        await save(["cards", "add", card], ...draft.words.flatMap((w) => wordOps(w, card.id)), ...(draft.inboxId ? [["inbox", "delete", draft.inboxId]] : []));
      } catch { e.target.disabled = false; return; }
      const spill = draft.spill;
      draft = spill ? { ...emptyDraft(), text: spill, after: card.id } : emptyDraft();
      keepDraft();
      if (!spill) fresh = card.id;
      toast(`${card.id} 放進去了。`);
      // 用 replace，按返回鍵才不會回到已經存好的草稿
      location.replace(spill ? "#write" : cardHref(card.id));
    }, "main")),
  ];
}

/* ---------- 卡片盒與索引 ---------- */

const tabs = (on) => h("div", { class: "row tabs" },
  h("a", { class: "btn", href: "#box", "aria-current": on === "box" ? "page" : null }, `卡片 ${cards.size}`),
  h("a", { class: "btn", href: "#index", "aria-current": on === "index" ? "page" : null }, `索引 ${keywords.length}`));

let boxQuery = "";
function boxPage() {
  const list = h("div", { class: "list" });
  const fill = () => {
    let topic = null;
    const hits = sorted().filter((c) => found(boxQuery, c));
    list.replaceChildren(...hits.map((c) => {
      const t = c.id.split("/")[0], first = t !== topic;
      topic = t;
      return row(c, { class: `item d${Math.min(depth(c.id), 3)}${first ? " topic" : ""}` });
    }));
    if (!hits.length) list.append(h("p", { class: "note" }, boxQuery ? "沒有符合的卡片。" : "盒子還是空的。"));
  };
  fill();
  return [h("h1", {}, "卡片盒"), tabs("box"),
    h("input", { type: "search", id: "q", value: boxQuery, placeholder: "搜尋內文、編號、連結理由", "aria-label": "搜尋卡片", oninput: (e) => { boxQuery = e.target.value; fill(); } }), list];
}

function indexPage() {
  return [h("h1", {}, "索引"), tabs("index"),
    h("p", { class: "note" }, "索引只是入口。找到第一張之後，順著卡片走。"),
    keywords.map((k) => [h("h2", {}, k.word), h("div", { class: "list" }, k.cards.map((id) => h("div", {},
      row(cards.get(id), { class: "item" }),
      btn("移出索引", async () => {
        const rest = k.cards.filter((x) => x !== id);
        await save(rest.length ? ["keywords", "put", { ...k, cards: rest }] : ["keywords", "delete", k.word]);
        render(true);
      }, "plain"))))]),
    !keywords.length && h("p", {}, "還沒有關鍵字。寫卡的最後一步可以加。")];
}

/* ---------- 書目 ---------- */

function sourceForm(s, done) {
  const f = (id, label, value, more) => [h("label", { for: id }, label), h("input", { id, value, ...more })];
  const form = h("div", {}, f("title", "書名或篇名", s.title), f("author", "作者", s.author), f("year", "年份", s.year, { inputmode: "numeric" }));
  const get = (id) => form.querySelector(`#${id}`).value.trim();
  form.append(h("div", { class: "row" }, btn("存起來", async () => {
    if (!get("title")) return toast("至少寫下書名。");
    await save(["sources", "put", { ...s, title: get("title"), author: get("author"), year: get("year") }]);
    done();
  }, "main")));
  return form;
}

function sourcesPage() {
  const box = h("div");
  return [h("h1", {}, "書目"),
    h("p", { class: "note" }, "讀書時記在這裡：第幾頁說了什麼。你自己的想法，寫成卡片放進卡片盒。"),
    h("div", { class: "row" }, btn("新增一本", () => {
      const s = { id: `s${Math.max(0, ...[...sources.keys()].map((x) => Number(x.slice(1)) || 0)) + 1}`, title: "", author: "", year: "", notes: [], created: now() };
      box.replaceChildren(sourceForm(s, () => go(`#source/${s.id}`)));
      box.querySelector("input").focus();
    }, "main")), box,
    h("div", { class: "list" }, [...sources.values()].sort((a, b) => b.created.localeCompare(a.created)).map((s) =>
      h("a", { class: "item", href: `#source/${s.id}` }, h("b", {}, s.notes.length), h("span", {}, s.title), s.author && h("small", {}, s.author))))];
}

function sourcePage(id) {
  const s = sources.get(id);
  if (!s) return sourcesPage();
  const page = h("input", { id: "page", inputmode: "numeric", placeholder: "頁碼", "aria-label": "頁碼" });
  const text = h("textarea", { id: "snote", rows: 3, placeholder: "這裡說了什麼？用自己的話，簡短寫", "aria-label": "筆記" });
  const from = sorted().filter((c) => c.sourceId === id), box = h("div");
  const put = async (notes) => { await save(["sources", "put", { ...s, notes }]); render(true); };
  return [h("h1", {}, s.title), h("p", { class: "note" }, [s.author, s.year].filter(Boolean).join("，")),
    page, h("div", { class: "row" }), text,
    h("div", { class: "row" }, btn("記下來", () => {
      if (!text.value.trim()) return text.focus();
      const note = { page: page.value.trim(), text: text.value.trim() };
      save(["sources", "put", { ...s, notes: [...s.notes, note] }]).then(() => { forget("page", "snote"); render(true); });
    }, "main")),
    s.notes.length > 0 && h("div", { class: "slips" }, s.notes.map((n, i) => h("div", { class: "box" }, h("div", { class: "when" }, n.page ? `頁碼 ${n.page}` : "沒有頁碼"), h("p", {}, n.text),
      h("div", { class: "row" }, btn("寫成卡片", () => startCard({ ref: n.text, sourceId: id, page: n.page })),
        btn("刪除", async () => { if (await ask("刪除這則筆記？", "刪除") === 0) put(s.notes.filter((_, j) => j !== i)); }, "plain"))))),
    from.length > 0 && [h("h2", {}, "由它寫成的卡片"), h("div", { class: "list" }, from.map((c) => row(c, { class: "item" })))],
    h("div", { class: "row" }, btn("修改書目資料", () => box.replaceChildren(sourceForm(s, () => render()))),
      btn("刪除這本", async () => {
        if (from.length) return toast("有卡片引用它，不能刪。");
        if (await ask(`刪除《${s.title}》和它的筆記？`, "刪除") !== 0) return;
        await save(["sources", "delete", id]);
        go("#sources");
      }, "plain danger")), box];
}

/* ---------- 備份 ---------- */

function makeFile() {
  const d = new Date(), pad = (n) => String(n).padStart(2, "0");
  // 用英文檔名：中文檔名在部分環境下載後會變成「download」
  const name = `zettelkasten-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.txt`;
  const text = exportText({ cards: [...cards.values()], keywords, sources: [...sources.values()], inbox }, d);
  return new File([text], name, { type: "text/plain" });
}
async function backedUp(message) {
  await write([["meta", "put", { key: "backup", value: now() }]]);
  await reload(); render(); toast(message);
}

function backupPage() {
  const canShare = !!navigator.canShare?.({ files: [new File(["x"], "x.txt", { type: "text/plain" })] });
  return [h("h1", {}, "備份與匯出"),
    h("p", {}, meta.backup ? `上次備份：${new Date(meta.backup).toLocaleString("zh-TW")}` : "還沒有備份過。"),
    h("p", { class: "note" }, "卡片只存在這支手機裡。清除瀏覽器資料、移除 app 或遺失手機，都會失去它們。"),
    h("div", { class: "row" },
      canShare && btn("分享到雲端硬碟…", async () => {
        const file = makeFile();
        try { await navigator.share({ files: [file], title: file.name }); } catch (err) {
          if (err.name !== "AbortError") toast("分享沒有成功，改用「存到手機」。");
          return;
        }
        backedUp("匯出了。請到雲端硬碟確認檔案在那裡。");
      }, "main"),
      btn("存到手機", () => {
        const file = makeFile(), url = URL.createObjectURL(file);
        const a = h("a", { href: url, download: file.name });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        backedUp("存到下載資料夾了。");
      }, canShare ? null : "main")),
    h("h2", {}, "要和 Claude 討論時"),
    h("p", {}, "把同一個檔案交給 Claude，說出你想寫的題目。檔案開頭已經寫好討論方式：先找卡，你先想，再一起發想。"),
    h("h2", {}, "從備份還原"),
    h("p", { class: "note" }, "會用檔案內容取代這支手機上的全部卡片。"),
    h("input", { type: "file", id: "file", accept: ".txt,text/plain", onchange: async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      let data;
      try { data = importText(await file.text()); } catch (err) { e.target.value = ""; return toast(`沒有還原。${err.message}`); }
      const a = await ask(`檔案裡有 ${data.cards.length} 張卡。現在手機上的 ${cards.size} 張會全部被取代。`, "取代並還原");
      e.target.value = "";
      if (a !== 0) return;
      await save(...["cards", "keywords", "sources", "inbox"].flatMap((s) => [[s, "clear"], ...data[s].map((x) => [s, "put", x])]));
      render(); toast(`還原了 ${data.cards.length} 張卡。`);
    } }), h("label", { class: "btn", for: "file" }, "選擇備份檔")];
}

/* ---------- 換頁 ---------- */

const pages = { today, box: boxPage, index: indexPage, sources: sourcesPage, source: sourcePage, backup: backupPage, card: cardPage, edit: editPage, write: writeText, "write-place": writePlace, "write-link": writeLink };
const tabOf = { index: "box", card: "box", edit: "box", source: "sources" };
const scrolls = new Map();
let shown = "";

function render(stay = false) {
  const hash = location.hash || "#today";
  if (shown !== hash) { scrolls.set(shown, scrollY); adding = null; }
  let [name, arg] = hash.slice(1).split("/");
  if (!(name in pages)) name = "today";
  if (name.startsWith("write-") && !draft.text.trim()) return location.replace("#today");
  const y = stay === true || shown === hash ? scrollY : name === "box" ? scrolls.get(hash) ?? 0 : 0;
  main.replaceChildren(...[pages[name](arg && decodeURIComponent(arg))].flat(Infinity).filter(Boolean));
  shown = hash;
  fresh = null;
  restoreFields();
  for (const a of document.querySelectorAll("#nav a")) {
    if (a.hash === `#${tabOf[name] ?? name}`) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  scrollTo(0, y);
}

document.getElementById("write").addEventListener("click", () => startCard());
addEventListener("hashchange", () => render());
document.addEventListener("visibilitychange", () => { if (!document.hidden) reload(); });

await reload();
render();
navigator.storage?.persist?.(); // 請瀏覽器不要為了騰空間而清掉卡片
navigator.serviceWorker?.register("sw.js");
