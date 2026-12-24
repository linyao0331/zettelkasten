// 純邏輯：編號、搜尋、匯出與匯入。不碰畫面，也不碰資料庫。

/* ---------- 編號 ----------
   格式是「主題/位置」，例如 1/2a1。位置由數字和字母交替組成。
   接在 1/1 後面的卡先編 1/2；1/2 已經有卡時，才岔出 1/1a。編好就不再改變。 */

const ID = /^([1-9]\d*)\/([1-9]\d*(?:[a-z]+[1-9]\d*)*[a-z]*)$/;

export function parseId(id) {
  const m = ID.exec(id);
  if (!m) throw new Error(`編號格式不對：${id}`);
  return [m[1], ...m[2].match(/\d+|[a-z]+/g)];
}

const joinId = ([topic, ...rest]) => `${topic}/${rest.join("")}`;
const isNum = (s) => /^\d/.test(s);

function increment(seg) {
  if (isNum(seg)) return String(Number(seg) + 1);
  // a…z、aa、ab…
  const chars = [...seg];
  for (let i = chars.length - 1; i >= 0; i--) {
    if (chars[i] !== "z") {
      chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1);
      return chars.join("");
    }
    chars[i] = "a";
  }
  return "a" + chars.join("");
}

export function nextId(after, has) {
  const segs = parseId(after);
  const next = joinId([...segs.slice(0, -1), increment(segs.at(-1))]);
  if (!has(next)) return next;
  let child = isNum(segs.at(-1)) ? "a" : "1";
  while (has(joinId([...segs, child]))) child = increment(child);
  return joinId([...segs, child]);
}

export function newTopicId(ids) {
  let max = 0;
  for (const id of ids) max = Math.max(max, Number(parseId(id)[0]));
  return `${max + 1}/1`;
}

export function compareIds(a, b) {
  const x = parseId(a), y = parseId(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] === y[i]) continue;
    if (isNum(x[i])) return Number(x[i]) - Number(y[i]);
    return x[i].length - y[i].length || (x[i] < y[i] ? -1 : 1);
  }
  return x.length - y.length;
}

export const depth = (id) => parseId(id).length - 2;

/* ---------- 搜尋 ---------- */

export function matches(query, ...fields) {
  const hay = fields.filter(Boolean).join("\n").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
}

/* ---------- 匯出 ----------
   同一個純文字檔給人看、給 Claude 讀，也用來還原。
   內文每行都以「> 」開頭，所以卡片裡寫什麼都不會和欄位混淆。 */

const MAGIC = "# 卡片盒匯出 v1";
const GUIDE = `這是我個人的卡片盒（Zettelkasten）。以下說明寫給協助我討論的 AI。

請這樣和我討論：
1. 找卡：我說出題目後，先只列出可能有關的卡片編號和原文，包括立場相反的卡。先不要解釋它們的關聯。
2. 我先想：等我說出我看到的關係，再用提問追問我，例如矛盾、差別、缺口。
3. 一起發想：我開口之後，你才提出自己的看法，並標明哪些來自我的卡（附編號），哪些是你的想法。
不要替我寫卡片。沒有相關的卡就直接說沒有，不要編造編號或內容。

怎麼讀：
- 編號只代表位置，不代表分類。「接在」是我寫這張卡時回應的那一張。
- 「連到」後面是我自己寫的理由。
- 索引只是少數入口，不是完整標籤；找卡時請直接看卡片內文。
- 書目筆記是別人說的，卡片是我的想法。`;

const quote = (t) => t.split("\n").map((l) => `> ${l}`).join("\n");
const oneLine = (t) => String(t ?? "").replace(/\s*\n\s*/g, " ").trim();

export function exportText(data, now = new Date()) {
  const out = [MAGIC, `匯出時間：${now.toISOString()}`, "", GUIDE, "", "## 卡片", ""];
  for (const c of [...data.cards].sort((a, b) => compareIds(a.id, b.id))) {
    out.push(`### ${c.id}`);
    if (c.after) out.push(`接在：${c.after}`);
    if (c.sourceId) out.push(`出處：${c.sourceId}`);
    if (c.page) out.push(`頁碼：${oneLine(c.page)}`);
    out.push(`寫於：${c.created}`);
    if (c.updated) out.push(`修改：${c.updated}`);
    for (const l of c.links) out.push(`連到 ${l.to}：${oneLine(l.why)}`);
    out.push(quote(c.text), "");
  }
  out.push("## 索引", "");
  for (const k of data.keywords) out.push(`- ${oneLine(k.word)}：${k.cards.join("、")}`);
  out.push("", "## 書目", "");
  for (const s of data.sources) {
    out.push(`### ${s.id}`, `書名：${oneLine(s.title)}`);
    if (s.author) out.push(`作者：${oneLine(s.author)}`);
    if (s.year) out.push(`年份：${oneLine(s.year)}`);
    out.push(`寫於：${s.created}`);
    for (const n of s.notes) out.push(`筆記：${oneLine(n.page)}`, quote(n.text));
    out.push("");
  }
  out.push("## 收件匣", "");
  for (const i of data.inbox) out.push(`### ${i.id}`, `寫於：${i.created}`, quote(i.text), "");
  return out.join("\n");
}

export function importText(raw) {
  const lines = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  if (lines[0].trim() !== MAGIC) throw new Error("這不是卡片盒匯出的檔案。");
  const data = { cards: [], keywords: [], sources: [], inbox: [] };
  const seen = { 卡片: false, 索引: false, 書目: false, 收件匣: false };
  let section = "", item = null, body = null, prevQuoted = false;

  lines.forEach((line, i) => {
    const bad = (why) => new Error(`第 ${i + 1} 行讀不懂：${why}`);
    if (line.startsWith(">")) {
      if (!item || !body) throw bad("內文不屬於任何項目");
      const text = line.replace(/^> ?/, "");
      body.text = prevQuoted ? `${body.text}\n${text}` : text;
      prevQuoted = true;
      return;
    }
    prevQuoted = false;
    if (line.startsWith("## ")) {
      section = line.slice(3).trim();
      if (!(section in seen)) throw bad(`沒有「${section}」這個段落`);
      seen[section] = true;
      item = body = null;
      return;
    }
    if (!section || !line.trim()) return;
    if (section === "索引") {
      const at = line.lastIndexOf("：");
      if (!line.startsWith("- ") || at < 2) throw bad(line);
      data.keywords.push({ word: line.slice(2, at), cards: line.slice(at + 1).split("、").filter(Boolean) });
      return;
    }
    if (line.startsWith("### ")) {
      const id = line.slice(4).trim();
      if (section === "卡片") {
        parseId(id);
        item = { id, text: "", after: null, sourceId: null, page: "", links: [], created: "", updated: null };
        data.cards.push(item);
      } else if (section === "書目") {
        item = { id, title: "", author: "", year: "", notes: [], created: "" };
        data.sources.push(item);
      } else {
        item = { id, text: "", created: "" };
        data.inbox.push(item);
      }
      body = section === "書目" ? null : item;
      return;
    }
    const at = line.indexOf("：");
    if (!item || at < 0) throw bad(line);
    const key = line.slice(0, at), value = line.slice(at + 1);
    if (key === "寫於") item.created = value;
    else if (section === "卡片" && key.startsWith("連到 ")) item.links.push({ to: key.slice(3), why: value });
    else if (section === "卡片" && key === "接在") item.after = value;
    else if (section === "卡片" && key === "出處") item.sourceId = value;
    else if (section === "卡片" && key === "頁碼") item.page = value;
    else if (section === "卡片" && key === "修改") item.updated = value;
    else if (section === "書目" && key === "書名") item.title = value;
    else if (section === "書目" && key === "作者") item.author = value;
    else if (section === "書目" && key === "年份") item.year = value;
    else if (section === "書目" && key === "筆記") item.notes.push((body = { page: value, text: "" }));
    else throw bad(line);
  });

  // 檔案被截斷或手動改壞時，寧可拒絕，也不要還原出殘缺的卡片盒。
  const missing = Object.keys(seen).filter((k) => !seen[k]);
  if (missing.length) throw new Error(`檔案不完整，缺少：${missing.join("、")}`);
  const unique = (list, what) => {
    const ids = new Set(list);
    if (ids.size !== list.length) throw new Error(`${what}有重複的編號。`);
    return ids;
  };
  const cards = unique(data.cards.map((c) => c.id), "卡片");
  const sources = unique(data.sources.map((s) => s.id), "書目");
  unique(data.inbox.map((s) => s.id), "收件匣");
  unique(data.keywords.map((k) => k.word), "索引");
  const need = (ok, from, to) => { if (!ok) throw new Error(`${from} 指向不存在的 ${to}。`); };
  for (const c of data.cards) {
    if (c.after) need(cards.has(c.after), c.id, c.after);
    if (c.sourceId) need(sources.has(c.sourceId), c.id, c.sourceId);
    for (const l of c.links) need(cards.has(l.to), c.id, l.to);
  }
  for (const k of data.keywords) for (const id of k.cards) need(cards.has(id), `關鍵字「${k.word}」`, id);
  return data;
}
