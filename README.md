# 卡片盒

個人用的 Zettelkasten 筆記 app，給 Android 手機離線使用。沒有外部服務、沒有建置步驟，也沒有伺服器：卡片只存在手機瀏覽器的 IndexedDB。

- `core.js` 編號、搜尋、匯出與匯入
- `db.js` 儲存
- `app.js`、`style.css` 畫面
- `fonts/` 霞鶩文楷 TC（SIL OFL 1.1，授權見資料夾內）
- `sw.js` 離線。**改了任何檔案都要把裡面的版本號加一**，手機才會更新

## 編號
`主題/位置`。接在 1/1 後面的卡是 1/2；1/2 已經有卡時岔出 1/1a，再來是 1/1b。編好就不再改變。

## 測試
```bash
npm test
```
```bash
node test/e2e.cjs
```
第二個需要 Playwright。
