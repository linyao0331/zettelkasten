// 用手機尺寸的瀏覽器走一遍完整流程。node test/e2e.cjs [截圖資料夾]
const { chromium, devices } = require("playwright");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const shots = process.argv[2] ?? fs.mkdtempSync(path.join(os.tmpdir(), "zk-"));
const PORT = 8124, URL_ = `http://localhost:${PORT}/`;

(async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT)], { cwd: path.join(__dirname, ".."), stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ ...devices["Pixel 7"], acceptDownloads: true, locale: "zh-TW" });
    const p = await ctx.newPage();
    p.setDefaultTimeout(5000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const tap = (name, exact = true) => p.getByRole("button", { name, exact }).first().click();
    const shot = (n) => p.screenshot({ path: `${shots}/${n}.png` });
    const card = async (text, after) => {
      await p.click("#write");
      await p.fill("#text", text);
      await tap("下一步：放進盒子");
      if (after === null) await tap("都不是，這是新主題");
      if (after) { await p.locator(".item", { hasText: after }).first().click(); await tap("接在這張後面"); }
    };
    const open = async (hash, title) => { await p.goto(URL_ + hash); await p.getByRole("heading", { level: 1, name: title }).waitFor(); };
    const store = () => tap("放進卡片盒");
    const at = (id) => p.waitForURL((u) => u.hash === `#card/${encodeURIComponent(id)}`);

    await p.goto(URL_);
    await p.evaluate(() => navigator.serviceWorker.ready);
    await shot("1-empty");

    // 之後全程離線
    await ctx.setOffline(true);
    server.kill();
    await p.reload();

    // 收件匣 → 第一張卡
    await p.fill("#idea", "選項少反而輕鬆？");
    await p.reload();
    assert.equal(await p.inputValue("#idea"), "選項少反而輕鬆？");
    await tap("丟進收件匣");
    await p.getByText("1 則待整理").waitFor();
    assert.equal(await p.inputValue("#idea"), "");
    await tap("寫成卡片");
    await p.fill("#text", "人會避開需要做決定的事。");
    await p.reload(); // app 被系統關掉，草稿還在
    assert.equal(await p.inputValue("#text"), "人會避開需要做決定的事。");
    await tap("下一步：放進盒子");
    await store(); await at("1/1");

    await card("選項越多，越容易拖延，因為每個選項都要花力氣比較。", "人會避開"); await store(); await at("1/2");
    await card("拖延有時是在等更多資訊，不全是逃避。", "人會避開"); await store(); await at("1/1a");
    await card("習慣靠環境觸發，而不是靠意志力。把手機放遠一點，就會少滑。", null);
    await tap("連到另一張卡");
    await p.locator(".item", { hasText: "選項越多" }).click();
    await shot("2-link");
    await tap("連到這張");
    await tap("加上連結"); // 沒寫理由，不給過
    assert.match(await p.textContent("#toast"), /理由/);
    await p.fill("#why", "都在減少當下要做的決定。");
    await tap("加上連結");
    await p.fill("#word", "為什麼總是半途而廢");
    await shot("3-store"); // 故意不按「加入索引」，直接存也要收進去
    await store(); await at("2/1");
    await shot("4-card");
    await p.goBack(); // 返回鍵不會回到已存好的草稿
    assert.ok(!(await p.locator("#text").count()) || (await p.inputValue("#text")) === "");

    // 反向連結、刪除保護
    await p.goto(URL_ + "#card/1%2F2");
    await p.getByText("被這些卡連到").waitFor();
    await tap("刪除");
    assert.match(await p.textContent("#toast"), /不能刪/);

    // 太長 → 拆成下一張
    await p.click("#write");
    await p.fill("#text", "很長的想法。".repeat(60));
    await p.locator("#text").evaluate((t) => t.setSelectionRange(60, 60));
    await shot("5-full");
    await tap("把游標後面的字移到下一張");
    assert.equal((await p.inputValue("#text")).length, 60);
    await tap("下一步：放進盒子");
    await tap("都不是，這是新主題");
    await store();
    await p.getByText("接在 3/1 後面").waitFor();
    await tap("放棄這張");
    await p.getByRole("button", { name: "放棄", exact: true }).click();
    await p.waitForURL(/#today$/);

    // 書目
    await open("#sources", "書目");
    await tap("新增一本");
    await p.fill("#title", "卡片盒筆記"); await p.fill("#author", "Ahrens");
    await tap("存起來");
    await p.fill("#page", "12.7"); await p.fill("#snote", "限制選項可以省下做決定的力氣。");
    await tap("記下來");
    await shot("6-source");
    await tap("寫成卡片");
    await p.fill("#text", "筆記工具的選項越少，我越能專心想內容。");
    await tap("下一步：放進盒子");
    await shot("7-place");
    await p.locator(".item", { hasText: "選項越多" }).click(); await tap("接在這張後面");
    await store(); await at("1/3");

    await open("#box", "卡片盒"); await shot("8-box");
    const order = await p.locator(".item b").allTextContents();
    assert.deepEqual(order, ["1/1", "1/1a", "1/2", "1/3", "2/1", "3/1"]);
    await p.fill("#q", "手機"); assert.equal(await p.locator(".item").count(), 1);

    // 時間往回撥：抽舊卡、過期靈感
    await p.evaluate(() => new Promise((ok) => {
      const r = indexedDB.open("zettelkasten");
      r.onsuccess = () => {
        const tx = r.result.transaction(["cards", "inbox"], "readwrite");
        const s = tx.objectStore("cards"), g = s.get("1/1");
        g.onsuccess = () => s.put({ ...g.result, created: new Date(Date.now() - 9 * 864e5).toISOString() });
        tx.objectStore("inbox").put({ id: "old", text: "三天前的念頭", created: new Date(Date.now() - 3 * 864e5).toISOString() });
        tx.oncomplete = ok;
      };
    }));
    await open("#today", "今天"); await p.reload();
    await p.getByText("從盒子裡抽到").waitFor(); await p.getByText("放了 3 天").waitFor();
    await p.screenshot({ path: `${shots}/9-today.png`, fullPage: true });

    // 匯出 → 清空 → 匯入
    await open("#backup", "備份與匯出"); await shot("10-backup");
    const [dl] = await Promise.all([p.waitForEvent("download"), tap("存到手機")]);
    const file = `${shots}/${dl.suggestedFilename()}`; await dl.saveAs(file);
    const dump = () => p.evaluate(() => new Promise((ok) => {
      const r = indexedDB.open("zettelkasten");
      r.onsuccess = async () => {
        const out = {};
        for (const n of ["cards", "inbox", "sources", "keywords"]) out[n] = await new Promise((y) => { const q = r.result.transaction(n).objectStore(n).getAll(); q.onsuccess = () => y(q.result); });
        ok(out);
      };
    }));
    assert.match(dl.suggestedFilename(), /^zettelkasten-.*\.txt$/);
    const before = await dump();
    assert.equal(before.keywords.length, 1);
    await p.emulateMedia({ colorScheme: "dark" });
    await p.goto(URL_ + "#card/2%2F1"); await at("2/1"); await shot("11-dark");
    await p.emulateMedia({ colorScheme: "light" });
    const ctx2 = await browser.newContext({ ...devices["Pixel 7"], locale: "zh-TW" });
    const server2 = spawn("python3", ["-m", "http.server", String(PORT)], { cwd: path.join(__dirname, ".."), stdio: "ignore" });
    await new Promise((r) => setTimeout(r, 800));
    const p2 = await ctx2.newPage();
    await p2.goto(URL_ + "#backup");
    await p2.setInputFiles("#file", file);
    await p2.getByRole("button", { name: "取代並還原" }).click();
    await p2.getByText("還原了 6 張卡").waitFor();
    server2.kill();
    const after = await p2.evaluate(() => new Promise((ok) => {
      const r = indexedDB.open("zettelkasten");
      r.onsuccess = async () => {
        const out = {};
        for (const n of ["cards", "inbox", "sources", "keywords"]) out[n] = await new Promise((y) => { const q = r.result.transaction(n).objectStore(n).getAll(); q.onsuccess = () => y(q.result); });
        ok(out);
      };
    }));
    assert.deepEqual(after, before);
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `版面太寬 ${wide}px`);
    assert.deepEqual(errors, []);
    console.log("全部通過，截圖在", shots);
  } finally { await browser.close(); server.kill(); }
})().catch((e) => { console.error(e); process.exit(1); });
