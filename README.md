# AI Insight Hub

[開啟情報站](https://vress0.github.io/ai-insight-hub/) · [查看蒐集紀錄或手動執行](https://github.com/Vress0/ai-insight-hub/actions/workflows/collect.yml) · [查看公開資料](https://github.com/Vress0/ai-insight-hub/blob/insight-data/feed.json)

每天台灣時間 **08:17** 由 GitHub Actions 蒐集 AI 開源專案與社群討論。關閉網站或電腦後，雲端仍能執行。實際開始時間可能因 GitHub 排隊而延後。

## 閱讀與整理

- 「近 14 天」和「近 24 小時」依 GitHub 最近推送或 Hacker News 發文時間篩選。「本批新增」顯示本次首次出現在保留清單的項目。第一次蒐集會把全部項目列為新增。
- 點選「上次蒐集」可查看各來源狀態與更新時間。按「即時更新」會讀取最新蒐集檔，並向兩個來源補查，只更新本機資料。
- 用關鍵字、主題、來源篩選。「各來源熱門」分開比較 GitHub 累積星數與 Hacker News 票數。閱讀重點源於原文摘錄，請開啟原始來源查證。
- 收藏、筆記、手動收錄和雙週精選保留在瀏覽器的 localStorage。沿用舊版資料鍵與 JSON 備份格式。換裝置前請從「我的收藏」匯出 JSON。

## 蒐集範圍

| 來源 | 每次查詢 |
| --- | --- |
| GitHub | 公開、未封存、至少 5 星、有 `artificial-intelligence` 主題且近 14 天有推送的專案。取最近更新的 70 筆，另取近 14 天新建專案中星數最高的 70 筆。 |
| Hacker News | 透過 Algolia 依時間搜尋 `artificial intelligence`、`LLM`、`AI agent`，每個查詢最多 70 篇，再依關鍵字過濾。 |

這些查詢提供有限樣本。依來源 ID 合併，更新星數、票數及說明，保留首次收錄時間。每個來源最多保留近 14 天的 1,500 筆，瀏覽器另快取各 350 筆。對同一外部網址的不同 HN 討論會各自保留。

## 排程與復原

[工作流程](.github/workflows/collect.yml) 在 `main` 執行。除了每天 UTC 00:17 的排程，也可從 Actions 選 **Collect AI insights → Run workflow → main**，或在更新蒐集程式與工作流程時自動執行。先跑離線測試，再用 GitHub 內建的 `GITHUB_TOKEN` 搜尋與寫入資料分支。無須另設金鑰。

GitHub Pages 沿用 `main` 根目錄。前端直接讀取 `insight-data` 分支的公開 `feed.json`，每次蒐集都會留下 Git 版本紀錄。14 天是目前清單的顯示範圍，歷史提交仍可在該分支查閱。

單一來源查詢失敗時保留尚在時限內的舊資料並標記狀態。全部失敗或舊檔損壞時工作流程會中止，保留原檔。網站如讀不到檔案、資料超過 26 小時或個別來源不完整，會嘗試直接查詢，失敗時仍可顯示快取。可到 Actions 檢查失敗紀錄，或重新啟用停用的排程。[GitHub 排程說明](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

## 本機開發

使用 Node.js 22 以上版本，無須安裝 npm 套件。在專案根目錄執行以下指令。

```sh
node --test
node scripts/collect.js
python3 -m http.server 8000 --bind 127.0.0.1
```

開啟 [本機網站](http://127.0.0.1:8000/)。蒐集程式只會更新已被 Git 忽略的 `data/feed.json`。直接開啟 `index.html` 時，瀏覽器會改用即時查詢。

- `sources.js` 負責搜尋公開來源、清理欄位與主題分類。
- `feed.js` 負責驗證資料、去重與過期處理。
- `scripts/collect.js` 負責跨批次合併與檔案寫入。
- `updates.js` 負責網站的蒐集檔、即時查詢與快取切換。
