# AI Insight Hub

[探索 AI 新知](https://vress0.github.io/ai-insight-hub/#explore) · [查看或重跑蒐集](https://github.com/Vress0/ai-insight-hub/actions/workflows/collect.yml) · [公開資料](https://github.com/Vress0/ai-insight-hub/blob/insight-data/feed.json)

這是一個以繁中讀者為主的靜態閱讀站。每天台灣時間 **02:17、08:17、14:17、20:17** 由 GitHub Actions 自動蒐集。實際時間可能因排隊延後。

## 閱讀與整理

- [插畫滑讀](https://vress0.github.io/ai-insight-hub/#shorts)沿用探索頁的搜尋與篩選。上下滑動換文章，輕點畫面中間暫停，點左右兩側切換重點。電腦可用方向鍵及空白鍵。點書籤收藏，點「讀全文」查看文章，返回時保留原篇。開啟系統的減少動態效果後，預設暫停。
- 換篇時會停止上一段旁白，接著自動播放新文章的動畫與錄音。首次播放若被瀏覽器擋住，點一下喇叭即可開啟連續旁白。靜音設定會保留。若看到「暫無旁白」，可點喇叭重試或先看字幕。滑讀只播放符合當前講稿的錄音，不會啟用手機內建朗讀、呼叫 OpenAI 或啟動影片匯出。
- 滑讀播到題目時會暫停，也可以直接點「小測驗」。新版三選一情境題分別考關鍵線索、條件改變後的推論和實務判斷。選錯會指出該選項忽略的條件，再說明正解。閱讀頁可展開「看分鏡和練習」作答，答案只留在當前畫面。匯出影片保留題目、選項及解答。
- [繁中講解資料](guides/lessons.json)以編號、原始網址及標題比對文章。首批補齊 81 筆快訊，其中 46 筆為原文導讀、23 筆依公開摘要或作者說明整理、12 筆原文未能核對，改用獨立標示的延伸閱讀，另有 94 筆案例教學。重複分享同網址的 HN 討論仍各有記錄。導讀有查閱來源的連結，短摘錄可展開查看。
- 「今日精選」從最近 24 小時挑出最多 3 篇，優先顯示新版本、公告、近期成長與追蹤中的主題，並兼顧來源多樣性。沒有候選就不顯示。可展開或收合。
- 「追蹤主題」支援主題與自訂關鍵字，例如 Claude、Gemini、Repomix。選擇「我的追蹤」可只看相符項目。搜尋與自訂追蹤詞共用中英同義詞和比對欄位，搜尋結果會標示命中欄位。UI、ML 這類縮寫會按完整單字比對。
- 「近 14 天」及「近 24 小時」依版本發布、新專案建立、推送或文章發布時間篩選。「本批新增」依本站首次收錄時間計算。首次蒐集會把全部項目列為新增。
- 「各來源熱門」分開比較 GitHub 累積星數、HN 票數，公告和論文按時間排列。「近期成長」依同項目近 24 小時觀察到的星數或留言增量分組排序。只列增加的項目，至少要有兩次觀察，實際觀察間隔可能短於 24 小時。從未觀測的差值不會填成零。
- HN 依原文網址合併顯示，相同網址的其他討論串會留在閱讀頁。列表按文章計數，來源狀態和總覽按原始記錄計數。留言屬社群觀點，對只有外部連結的分享，閱讀頁會把外站文章重點與 HN 留言分開，點「查看原文」或「全部對照」可閱讀短摘錄，完整文章請到原始網站查看。
- GitHub 閱讀頁優先顯示繁中 README 重點。點圖示跳到段落，點「查看原文」可讀取當時的摘錄。展開「閱讀完整 README 原文」可核對 GitHub 目前的版本。趨勢圖以實際觀測時間和星數或留言數繪製，點圖表可看逐次數字。系統設定「減少動態效果」會停用動畫。
- 公開文章可複製閱讀網址。返回列表可復原篩選、顯示數量和位置。離開資料範圍後，原始來源可能仍可開啟。手動收錄的文章只供本機閱讀。
- 「我的收藏」可搜尋收藏、只寫過筆記的文章與封存文章。Markdown、TXT 包括所有已儲存的筆記。JSON 完整備份包含收藏、筆記、追蹤偏好、手動文章與有序雙週精選，沿用 v2 格式。匯入前先確認差異，還原會取代本機資料。
- 個人資料存於這個瀏覽器的 localStorage，不會上傳或跨裝置同步。同瀏覽器分頁會同步變更，支援 Web Locks 時會序列化寫入。筆記與雙週精選同時編輯時，遇到版本衝突可先核對再選擇保留的版本。遇到儲存失敗請保留分頁，複製草稿或重試成功後再離開。本機資料無法解析時，可先下載原始檔，再匯入可用的 JSON 備份。清除網站資料或換裝置前請先下載 JSON。
- 雙週精選可從閱讀頁和候選清單加入文章，編排順序及撰寫觀察，產出含來源、主題統計、原文網址及參考譯文的報告，僅供手動下載。

## 三種教學模式

在[滑讀](https://vress0.github.io/ai-insight-hub/#shorts)、文章和影片設定可以切換模式。每次新開網站預設為原理教學。片長會隨中文旁白和內容調整。

| 模式 | 目標片長 | 教學內容 |
| --- | --- | --- |
| 快速新知 | 約 30–45 秒 | 重要發現、案例與判斷方法 |
| 原理教學 | 約 1–2 分鐘 | 拆解運作方式、示範、判讀與適用限制 |
| 實戰教學 | 3–5 分鐘 | 設計對照、操作步驟、檢查、排錯與變化練習 |

### 新文章如何更新

1. [教學排程](https://github.com/Vress0/ai-insight-hub/actions/workflows/lessons.yml)在蒐集成功後及每小時檢查新增或異動的公開文章。GPT-5.4 mini 依公開標題和節錄產出三種模式共用的教材與五組插畫構圖。網站以 Canvas 繪製動畫。私人筆記、手動文章與討論留言不會送入生成流程。
2. [測驗排程](https://github.com/Vress0/ai-insight-hub/actions/workflows/challenges.yml)在教學排程成功後，用公開講稿為每種模式另出一題，並為不同誤判撰寫解說。新題尚未通過檢查時，保留原有練習。排程優先處理新文章，再針對過短、容易看語氣猜答案或選項長度差距過大的題目做一次針對性改寫，沿用同一份預算。
3. [旁白排程](https://github.com/Vress0/ai-insight-hub/actions/workflows/voices.yml)在測驗排程結束後及每六小時檢查一次，補錄缺少旁白的原理教學。GitHub Actions 使用 [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh) 分段合成中文旁白，存入 [insight-voice](https://github.com/Vress0/ai-insight-hub/tree/insight-voice)。講稿或題目改動時會依新內容重新配音。快速新知和實戰教學有現成錄音時也能自動播放。

「OpenAI 分鏡」表示講稿已通過格式與長度檢查。案例、類比和試算可能由模型設計，實測數據請核對原文。分鏡尚未就緒時會先顯示文章重點與站內練習。缺少正文時僅提供來源查證或延伸練習。若預算用完或仍在等新教材，旁白排程會按網站目前可用的原理練習先錄音，完整教學發布後再配新稿。重新整理頁面不會要求重新生成。

### 每月 OpenAI 預算

- 本站依台灣曆月計算，教材、分鏡、情境測驗及站主手動選用的雲端 OpenAI 配音**合計上限 US$20**。Kokoro 預錄、試聽及播放現有錄音不消耗 OpenAI 額度。本機自行呼叫 API、其他專案與稅金另計。
- 付費工作會先在[用量檔](https://github.com/Vress0/ai-insight-hub/blob/insight-lessons/ledger.json)預留最高費用，再按回報用量結算。將 `months` 的當月數字除以 4,000,000 即為含預留的美元金額。工作中斷或用量不明時保留上限。餘額不足時，自動工作順延，手動付費配音會停止送出，仍可選用「中文旁白 · 自然」。
- 費率調整時請核對 [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) 與 [GPT-Realtime-2.1 mini](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini)，同步更新 `scripts/lesson-openai.js` 和 `video-api/realtime-budget.js`。教學排程首次啟用前先用 `pilot` 驗收三篇，再選 `activate` 啟用、`batch` 補齊或 `pause` 暫停教材和出題。

## 用文章製作短片

在手機或電腦開啟[範例文章](https://vress0.github.io/ai-insight-hub/#reader/hn-51112857)，點「生成有聲影片」，也可以在滑讀下方操作。點「影片設定」或滑讀右下角的設定圖示，可試聽、更換聲線和管理 GitHub 授權。已備好聲音的文章能直接試聽、製作及下載。試聽和現成旁白都不另收費。無聲動畫和現成配音使用手機本身的編碼器，匯出時請保持分頁在前景，優先 MP4，其次 WebM。若有重新編輯的重點，舊旁白不會套用到新字幕。

### 站主從手機製作新旁白

1. 使用 OpenAI 之前，請在 [Actions Secrets](https://github.com/Vress0/ai-insight-hub/settings/secrets/actions) 設定 `OPENAI_API_KEY`。網站不接收這把金鑰。「中文旁白 · 自然」使用 Kokoro，無須 OpenAI 金鑰。
2. 在短片工具展開「站主專用」，用站主帳號建立 [GitHub 細部權杖](https://github.com/settings/personal-access-tokens/new?name=AI+Insight+Video&target_name=Vress0&actions=write&expires_in=30)。Repository access 只選這一個專案，Repository permissions 只開 Actions 讀寫，其他保留必要的 Metadata 讀取。請設定短效期。這項權限可操作本專案的其他工作流程，請妥善保管。
3. 用私人手機的常用瀏覽器開啟正式站，勾選「在這台私人裝置上記住授權」，按「連接 GitHub」。權杖只傳給 GitHub。網站透過 Web Crypto 加密，再把密文與不可匯出的金鑰存進瀏覽器的 IndexedDB。相同來源（含 vress0.github.io 下其他專案）的程式仍可能使用授權。只在信任這些網頁及裝置時勾選。共用裝置請取消勾選，僅限本分頁。若瀏覽器禁止儲存，會提示本次無法記住。登出可刪除本機授權，若手機遺失請直接到 GitHub 撤銷權杖。權杖逾期或撤銷、清除網站資料、私密瀏覽結束、更換瀏覽器時需要重新授權。不想在網站授權時，也可直接到 [GitHub Actions](https://github.com/Vress0/ai-insight-hub/actions/workflows/video.yml) 點 Run workflow，選 main、填入文章編號並選擇聲線。
4. 授權後，在文章或滑讀按一次生成鍵即可製作單篇影片。預設使用現成錄音或 Kokoro 中文旁白。選擇付費聲線後，生成鍵會顯示名稱與「付費生成」，想切回免 OpenAI 費用的方式請改選「中文旁白 · 自然」。Marin、Cedar 和 Coral 使用 [OpenAI Realtime](https://developers.openai.com/api/docs/guides/text-to-speech#generate-speech-with-realtime)，會產生 API 費用。腳本依所選教學模式和分鏡版本製作。腳本不包含筆記、手動文章和討論留言。雲端工作建立後可切換分頁，停止等候不會取消工作或撤回費用。請在重送前先查看工作紀錄。
5. GitHub 雲端合成 720 × 1280 的 MP4，一天後會清除工作成品。已記住授權的瀏覽器會保留工作編號，23 小時內重新點選同一篇、同一版講稿與聲線，可優先取回原本的工作。若瀏覽器擋住下載，請用工作紀錄連結登入 GitHub 下載 insight.mp4。這是公開專案，文章編號、聲線、工作紀錄與成品可能被其他有讀取權限的 GitHub 使用者看到。請在分享前核對 AI 旁白和字幕，尤其是數字、專名與縮寫。

「下載分鏡與本機 API」保留選用的[離線製作工具和程式介面](video-api/README.md)。

## 來源與限制

| 類別 | 蒐集方式 |
| --- | --- |
| GitHub | 公開、未封存、至少 5 星且近 14 天推送。查詢 artificial-intelligence 最新更新與新建熱門專案，排程另查 llm、ai-agents 新建熱門專案，各最多 70 筆。每批檢查當批星數前 8 個專案的最新正式版，無版本資料時只標示建立或推送。 |
| Hacker News | 透過 Algolia 依時間搜尋 artificial intelligence、LLM、AI agent，各取最多 70 篇後依內容過濾。 |
| 官方公告 | OpenAI News 與 Google AI 公開 RSS。 |
| 研究論文 | arXiv cs.AI 公開 RSS，含預印本與修訂，未必經過同儕審查。 |
| 台灣新聞 | 科技新報 AI 公開 RSS。 |

各 RSS 每批最多取 25 篇。每類來源合併 ID 後保留最近 14 天最多 1,500 筆，瀏覽器各快取最多 350 筆。涵蓋有限樣本。官方公告和專案描述為發布方陳述，重要主張請核對原文。

主題選單、追蹤和自行收錄使用同一份分類清單，含社會與倫理、資安與隱私、開發實務。標籤依原始標題、簡介及論文連結判斷，少數已查閱的文章依網址標註。證據不足時保留「其他／未分類」。舊快取會套用新的判斷規則，自訂分類保持不變。

手機上可以左右滑動今日精選，或使用下方切換鈕。點「篩選」可選擇來源、主題、排序與事件。今日精選使用對應文章或版本的導讀，沒有版本導讀時會保留原始版本摘要。探索和收藏都可以用繁中重點搜尋。Hacker News、研究論文及官方公告預設顯示繁中標題與重點，原文可逐段展開。雙週精選會帶入文章重點與來源網址。

[繁中導讀](guides/zh-TW.json) 用文章編號、原始標題和網址比對，也可補充專案簡介與相符版本的導讀。HN 只翻譯可取得的貼文內容和至多兩段留言。留言與貼文分開，載入即時討論後，會依留言編號、作者與引文核對。資料不足時會標明原因。排程為新文章挑選至多三段短文，經品質檢查後標示為自動翻譯。

### Hacker News 外部文章

每 6 小時處理新連結。瀏覽器的「即時更新」只會補查 HN 和 GitHub。新分享在下一輪排程處理前會顯示等待狀態。

- [連結讀取](scripts/public_web.py) 僅用 HTTPS 讀取公開頁面，逐次檢查目的地、重新導向與 robots.txt。限制大小、連線時間及各站請求間隔，無須登入、不執行網站程式。
- [科技新報摘錄](scripts/tw_articles.py)在 RSS 只有截斷文字時，嘗試從相同網址的公開報導挑出與標題相關的完整句。每輪最多查 15 筆，每篇保留最多 90 字。若無適合摘錄的段落，則保留原始資料。
- [正文擷取](scripts/article_text.py) 排除導覽、廣告及標示禁止摘錄的內容。支援公開 HTML 與純文字，含 GitHub README 和 arXiv 摘要。登入牆、付費限制、PDF、影片及須執行 JavaScript 才能讀取的頁面可能沒有摘要。
- [選句](scripts/links.py) 依主題、位置與內容挑選候選句。[摘要](scripts/summarize.py) 在 GitHub Actions 執行器上，用 [Qwen3-4B-Instruct-2507 的量化版](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF) 與 [llama.cpp](https://github.com/ggml-org/llama.cpp/releases/tag/b13810) 產生最多兩點繁中摘要。兩者下載後均核對 SHA-256。模型只選原句編號，程式取回原文短摘，並檢查數字及專名。自動摘要仍可能誤解原意。
- 每輪最多處理 110 個不同網址。重複連結在同一批只讀一次。網路錯誤可在下輪再試，來源限制或缺少合適摘錄時至少等一天才重試。成功的摘錄連同譯文保留，原始網址、標題或內文變動後重新判定。對應文章的編校版本以導讀檔中的 `linked` 標記，優先於自動摘要。
- 公開檔僅保存重點、短摘及狀態，完整 HTML 不會寫入資料分支。筆記、收藏及個人資訊不參與排程。

[繁中 README 摘錄](readme/zh-TW.json) 以儲存庫 ID 和名稱配對，每列依序保存小標、繁中譯文及原文。若有額外編寫的專案簡介，閱讀頁會用它取代機翻。開啟第一篇 GitHub 文章才載入。它是編寫時的快照，來源文件日後異動時仍保留與譯文成對的摘錄。每次排程另為沒有編寫譯文的新專案或異動專案檢查最多 125 份 README，從中挑選至多 3 段文字，套用下述模型、繁中轉換和品質檢查，通過才會顯示為自動翻譯。若未取得可用譯文，可展開完整原文，或到 GitHub 查看。

中文導讀可在 [briefs.json](scripts/briefs.json) 依原始網址補充。未編寫導讀的公開英文標題或簡介由排程擷取短段落，在執行器上用 Argos Translate [英中模型 1.9](https://argos-net.com/v1/translate-en_zh-1_9.argosmodel) 翻譯並以 OpenCC 轉為繁體中文。原始 OPUS-MT 模型由 Jörg Tiedemann 與 Santhosh Thottingal 發表，採 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。程式會核對模型雜湊，先保留產品名和技術詞彙，再檢查新舊譯文的數字順序、單位、金額、頻率、百分比與常見誤譯。未通過的譯文不會顯示。機翻可能誤譯技術名詞，閱讀頁保留原文。每批最多翻譯 650 段新增或異動文字，失敗時仍可發布原始資料。手動文章與筆記不會送入排程。

## 發布與復原

GitHub Pages 使用 main 根目錄。[工作流程](.github/workflows/collect.yml) 先跑離線測試，再用 GitHub 內建的 GITHUB_TOKEN 更新 insight-data 分支，無須翻譯金鑰。修改蒐集腳本、資料處理或工作流程時也會觸發。歷史快照可從該分支查閱。

單一來源失敗時保留未過期資料。瀏覽器讀到損壞的單一來源時，仍可顯示其餘資料並優先保留有效的本機快取。全部失敗或舊檔損壞時中止並保留原檔。快照缺少、超過 8 小時或部分查詢失敗時，瀏覽器會嘗試補查 GitHub 和 HN。RSS 僅從蒐集檔讀取。點探索頁更新時間可看來源狀態。一般開站使用 GitHub Raw。「即時更新」或發現檔案比本機上次讀取的版本更舊時，會嘗試向 GitHub Contents API 讀取排程檔。受限時會改讀公開快取並提示，手動補查只更新本機。排程發生問題可在 Actions 選 Collect AI insights → Run workflow → main。

## 本機開發

使用 Node.js 22 以上，不需安裝 npm 套件。蒐集結果寫入被 Git 忽略的 data/feed.json。

```sh
node --test
node scripts/collect.js
node scripts/readmes.js
python3 -m http.server 8000 --bind 127.0.0.1
```

前往 [本機網站](http://127.0.0.1:8000/)。要重現可選的翻譯步驟，另以 Python 3.12 建立虛擬環境。

```sh
python3.12 -m venv /tmp/insight-translate
/tmp/insight-translate/bin/python -m pip install -r scripts/requirements.txt
/tmp/insight-translate/bin/python -B -m unittest discover -s test -p 'test_*.py'
node scripts/passages.js
/tmp/insight-translate/bin/python -B scripts/links.py
# 以下推論工具預設使用 Ubuntu x64，其他平台可用 --binary 指向已安裝的 llama-server
/tmp/insight-translate/bin/python -B scripts/summarize.py --cache /tmp/insight-link-model
/tmp/insight-translate/bin/python scripts/translate.py --readmes data/readmes.json --passages data/passages.json --links data/links.json
```

來源清理、快照及更新邏輯分別在 sources.js、feed.js、updates.js。列表、閱讀、歷史導覽、雙週精選與個人資料由 discovery.js、explore.js、reader.js、navigation.js、report.js、storage.js 和 app.js 協作。index.html 依相依順序啟動程式，下載失敗會自動重試一次，持續失敗則提供重新載入按鈕。
