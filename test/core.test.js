import test from "node:test";
import assert from "node:assert/strict";
import { nextId, newTopicId, compareIds, depth, exportText, importText, matches } from "../core.js";

const has = (...ids) => (id) => ids.includes(id);

test("接在後面：下一號空著就用下一號，否則岔出分支", () => {
  assert.equal(nextId("1/1", has("1/1")), "1/2");
  assert.equal(nextId("1/1", has("1/1", "1/2")), "1/1a");
  assert.equal(nextId("1/1", has("1/1", "1/2", "1/1a")), "1/1b");
  assert.equal(nextId("1/1a", has("1/1a", "1/1b")), "1/1a1");
  assert.equal(nextId("1/1z", has("1/1z")), "1/1aa");
  assert.equal(nextId("1/9", has("1/9")), "1/10");
});

test("新主題", () => {
  assert.equal(newTopicId([]), "1/1");
  assert.equal(newTopicId(["2/1", "10/3a"]), "11/1");
});

test("排序和實體卡片盒一樣", () => {
  const want = ["1/1", "1/1a", "1/1a1", "1/1a2", "1/1b", "1/1z", "1/1aa", "1/2", "1/10", "2/1", "10/1"];
  assert.deepEqual([...want].reverse().sort(compareIds), want);
  assert.equal(depth("1/2"), 0);
  assert.equal(depth("1/1a1"), 2);
});

test("搜尋要符合每個詞", () => {
  assert.ok(matches("習慣 環境", "環境會觸發習慣"));
  assert.ok(!matches("習慣 金錢", "環境會觸發習慣"));
});

const sample = {
  cards: [
    { id: "1/1", text: "第一行\n\n## 看起來像標題\n> 引言\n寫於：騙人的", after: null, sourceId: "s1", page: "12–13", links: [{ to: "2/1", why: "反例：兩者矛盾" }], created: "2026-01-01T00:00:00.000Z", updated: "2026-01-02T00:00:00.000Z" },
    { id: "1/2", text: "接續 ", after: "1/1", sourceId: null, page: "", links: [], created: "2026-01-01T01:00:00.000Z", updated: null },
    { id: "2/1", text: "另一題", after: null, sourceId: null, page: "", links: [], created: "2026-01-01T02:00:00.000Z", updated: null },
  ],
  keywords: [{ word: "為什麼：半途而廢", cards: ["1/1", "2/1"] }],
  sources: [{ id: "s1", title: "卡片盒筆記", author: "Ahrens", year: "2022", notes: [{ page: "12.7", text: "限制\n選項" }, { page: "", text: "沒有頁碼" }], created: "2026-01-01T00:00:00.000Z" }],
  inbox: [{ id: "i1", text: "### 靈感\n", created: "2026-01-03T00:00:00.000Z" }],
};

test("匯出再匯入，一字不差", () => {
  const text = exportText(sample);
  assert.deepEqual(importText(text), sample);
  assert.deepEqual(importText("\uFEFF" + text.replace(/\n/g, "\r\n")), sample);
  const empty = { cards: [], keywords: [], sources: [], inbox: [] };
  assert.deepEqual(importText(exportText(empty)), empty);
});

test("拒絕別的檔案、截斷的檔案和斷掉的連結", () => {
  const text = exportText(sample);
  assert.throws(() => importText("hello"), /不是卡片盒/);
  assert.throws(() => importText(text.slice(0, text.indexOf("## 書目"))), /不完整/);
  assert.throws(() => importText(text.replace("連到 2/1", "連到 9/9")), /不存在/);
});
