# 在自己的電腦產生文章短片

若要從手機製作有聲影片，請改看[網站上的雲端製作說明](../README.md#站主從手機製作新旁白)。以下是選用的本機服務。

使用文章編號產生直式 H.264 MP4，解析度 720 × 1280，每秒 24 格。Chromium 繪製動畫，ffmpeg 合成影片。無聲版和分鏡 JSON 不需要金鑰。選用 OpenAI 旁白才會使用付費 API。GitHub Pages 提供靜態網站，HTTP 端點要在自己的電腦啟動。

## 在 Mac 上用 OpenAI 製作有聲影片

1. 第一次使用先完成下方的安裝。用 Finder 開啟專案內的 `video-api/OpenAI-Video.command`，或在專案根目錄執行 `zsh video-api/OpenAI-Video.command`。
2. 在終端機貼上 [OpenAI API 金鑰](https://platform.openai.com/api-keys)，按 Return。輸入不會顯示。若已設定環境變數 `OPENAI_API_KEY` 就不必再輸入。啟動器會嘗試載入最新公開文章快照，失敗時使用本機快照，不覆寫檔案。
3. 保持終端機開啟，複製畫面顯示的「本機配音碼」。在同一台電腦開啟 `http://127.0.0.1:8787/studio#hn-51112857`，把 `#` 後的範例編號換成文章網址 `#reader/` 和 `?` 之間的文章編號。預設為原理教學，改用實戰教學可開啟 `http://127.0.0.1:8787/studio#hn-51112857?mode=practice`。本機頁面只接受配音碼。請勿在網頁輸入 OpenAI 金鑰。
4. 核對講稿，貼上本機配音碼，按「使用 OpenAI 生成有聲 MP4」。完成後試聽、下載。結束時回到終端機按 Control+C。要使用後來新增的文章，請重新啟動。

按下生成才會傳送繁中標題與各段重點給 [OpenAI Realtime](https://developers.openai.com/api/docs/guides/text-to-speech#generate-speech-with-realtime)，使用 `gpt-realtime-2.1-mini` 逐段合成台灣華語旁白。需有模型權限與可用 API 額度，[API 費用與 ChatGPT 訂閱分開](https://developers.openai.com/api/docs/quickstart)。中斷或重試仍可能產生費用。旁白可能讀錯或改詞，分享前請確認專有名詞、數字與原意。成片標明「AI 合成旁白」。

[OpenAI 已停止提供 Sora 影片 API](https://help.openai.com/en/articles/20001152-what-to-know-about-the-sora-discontinuation)。本專案使用自行設計的動畫配上 AI 旁白，依實際語音調整每段字幕和轉場。

## 第一次使用

請安裝 Node.js 22 以上、支援 libx264 的 ffmpeg，以及繁中文字型，例如蘋方或 Noto Sans CJK TC。以下指令都從專案根目錄執行。

```sh
npm --prefix video-api ci
(cd video-api && npx playwright install chromium)
ffmpeg -hide_banner -h encoder=libx264
```

預設讀取專案中的 `data/feed.json`。如果已有蒐集結果，可以直接使用。新下載的專案不含這個檔案，使用 `--refresh` 可在啟動時讀取公開資料，或依下方步驟手動取得本站發布的資料。要更新時也可以重跑這組指令，會取代本機的舊快照。

```sh
mkdir -p data
curl --fail --show-error --location https://raw.githubusercontent.com/Vress0/ai-insight-hub/insight-data/feed.json --output data/feed.json.new &&
  mv data/feed.json.new data/feed.json
```

安裝依賴、下載快照與使用 OpenAI 配音需要網路。渲染時不會連到文章原站，也不會讀取瀏覽器中的收藏、筆記或手動文章。

## 無聲影片 API

```sh
node video-api/server.js
```

在另一個終端機執行下列範例。成功時直接收到 MP4 二進位資料，失敗時 curl 會回傳非零狀態。按 Ctrl+C 可關閉服務。

```sh
curl --fail --show-error http://127.0.0.1:8787/v1/videos \
  --header 'Content-Type: application/json' \
  --data '{"articleId":"hn-51112857","mode":"quick"}' \
  --output insight.mp4
```

快照會定期汰換文章，舊編號可能找不到。用下列指令列出目前有足夠內容的前五篇，再把範例中的編號換成想看的文章。

```sh
node - <<'NODE'
const {lookup} = require('./video-api/server.js');
const feed = require('./data/feed.json');
(async () => {
  let shown = 0;
  for (const source of Object.values(feed.sources)) {
    for (const {id} of source.items) {
      const story = await lookup(id);
      if (!story) continue;
      console.log(id, story.title);
      if (++shown === 5) return;
    }
  }
})();
NODE
```

若要串接自己的程式，可在 Node.js 中處理回應，確認成功後再存檔。以下內容可存成 `export.mjs`，再執行 `node export.mjs hn-51112857`。

```js
import {writeFile} from 'node:fs/promises';

const response = await fetch('http://127.0.0.1:8787/v1/videos', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({articleId: process.argv[2]})
});
if (!response.ok) throw new Error((await response.json()).error);
await writeFile('insight.mp4', new Uint8Array(await response.arrayBuffer()));
```

## 從程式呼叫有聲影片 API

伺服器需設定 `OPENAI_API_KEY`，並使用獨立的 `VIDEO_API_TOKEN` 作為本機配音碼。若不指定配音碼，互動式終端機會顯示隨機產生的配音碼。自訂碼請使用 24 到 256 個英數字、底線或連字號，避免以 `sk-` 開頭，請勿與 OpenAI 金鑰共用。請勿將金鑰寫入公開專案或前端。程式化部署可從密鑰管理工具讀入兩個環境變數，執行 `node video-api/server.js --refresh`。

以下範例會消耗 OpenAI API 額度。在呼叫端只需要本機配音碼。成功時直接回傳內含 AAC 旁白的 MP4。

```sh
curl --fail --show-error http://127.0.0.1:8787/v1/narrated-videos \
  --header "Authorization: Bearer $VIDEO_API_TOKEN" \
  --header 'Content-Type: application/json' \
  --data '{"articleId":"hn-51112857"}' \
  --output insight-voice.mp4
```

## 串接其他影片 API

若已有自己的影片產生服務，將同一個請求送到 `POST /v1/storyboards` 即可取得分鏡。這一步無須執行瀏覽器或 ffmpeg。也可以在閱讀頁的影片工具直接「下載分鏡 JSON」。

```sh
curl --fail --show-error http://127.0.0.1:8787/v1/storyboards \
  --header 'Content-Type: application/json' \
  --data '{"articleId":"hn-51112857"}' \
  --output storyboard.json
```

回傳的 `scenes` 陣列以片頭開始，每段有 `label`、`text`、`start` 和 `end`。起訖和總長 `duration` 以秒計，生成旁白後會依各段音檔長度調整。可在後端將各段文字和長度轉成供應商的請求格式。文章文字屬於外部內容，請當成資料處理。若需要服務金鑰，請只放在後端環境變數。分鏡端點不會向 OpenAI 發送請求。

## 介面與限制

三個 API 端點都只接受 POST，JSON 上限為 256 位元組。必須提供 `articleId`，另可指定下列欄位。

| 欄位 | 用途 |
| --- | --- |
| `mode` | `quick` 快速新知、`principle` 原理教學（預設）或 `practice` 實戰教學。 |
| `lessonRevision` | 教學資料的 40 碼小寫 Git 版本。請從網站的影片設定複製符合該篇文章的指令。未指定時使用內建教學。 |

服務會在本機快照中核對來源和編號。指定教學版本時，會從該版本讀取分鏡，核對文章內容是否相符。若原文或版本已變動，請重新抓取快照並核對講稿。外部網址、任意文字、檔案、指令和其他欄位都不接受。GitHub Actions 會在配音前固定講稿與分鏡，確保影片使用相同版本。

服務只監聽 `127.0.0.1:8787`，檢查 Host 與 Origin，不開放跨來源瀏覽器呼叫。請勿公開轉送連接埠。本機程式可直接要求無聲影片和分鏡，有聲影片需要額外驗證。每次只處理一支影片，含片頭最多 30 段。無聲版片長上限 360 秒，處理時限 12 分鐘。有聲版片長上限 480 秒，處理時限 21 分鐘。這些上限預留了較慢語速與轉場時間。連線中斷或逾時會取消本機渲染並清除暫存檔。

| HTTP 狀態 | 處理方式 |
| --- | --- |
| 400、413、415 | 確認只傳文章編號、內容大小及 JSON 格式。 |
| 401 | 請確認本機配音碼是否仍然有效。 |
| 403、405 | 從本機用 POST 呼叫，確認來源和位址。 |
| 404 | 核對端點路徑和快照是否仍有這篇文章。 |
| 422 | 繁中重點不足，請改選其他文章。 |
| 429 | 等目前的影片完成再送出。 |
| 502 | 請確認 OpenAI API 金鑰、模型權限、用量與網路狀態。 |
| 500、503、504 | 檢查本機快照、Playwright、Chromium 與 ffmpeg，或稍後重試。 |

執行 `npm --prefix video-api test` 可測試 HTTP 介面、音軌排程和 Realtime 事件處理。測試使用模擬回應，不會連線到 OpenAI。
