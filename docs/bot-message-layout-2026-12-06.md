# Bot 消息排版統一

發布範圍：`both`（web API 通知產生端、TypeScript bot 與保留 Python 共用渲染）；前端不變。本紀錄是本機開發與離線驗證，不是正式發布紀錄。

## 覆蓋範圍

26 個公開指令、17 種群通知與歡迎訊息，共 44 個內容來源。選擇活動、無資料、無法選擇活動及未知指令是共用回覆狀態。完整來源見[統一前盤點](bot-markdown-inventory-2026-12-06.md)。

- 指令卡片統一使用操作名稱作標題，活動名稱與時間分開；地點、截止、人數與階段使用粗體欄名與直接逐行排版，不加無序列表符號。
- 活動、報名、名額與群通知的名冊都使用獨立「報名名單」區塊；保留公開名冊政策、十人顯示界線及長消息退路。
- 活動清單以名稱連結與下一行時間呈現，時間不再縮排或加列表符號，活動之間以單次留白區隔；序號與短碼操作仍可使用。
- 排行以粗體區分領域／細分、人數加粗，兩類仍各顯示前十名；不再使用官方格式清單未列出的三級標題。
- 幫助按常用／更多指令分區；移除裝飾分隔線、歡迎 emoji、重複介紹與通用長頁尾。身分、權限、第三方縮寫查詢、付款核實等具體提示仍保留。
- 選擇失敗也提供 Markdown 回覆和重新查詢指引，不顯示受限活動資訊。
- 入口名稱對應目的，例如「查看安排並報名」「核對新版安排」「查看結算」「查看帳本」，不全部叫「打開活動」。

## 按鈕与格式能力

共用鍵盤每行兩個按鈕，第一個為藍框主操作，其餘為灰框次操作；保留按鈕 ID、URL、回呼資料、公開操作權限及既有 ACK 語意，加入不支援時的文字提示。

TypeScript 指令回覆開始攜帶鍵盤：活動清單最多八個固定活動網址，操作卡提供主要入口與活動詳情，幫助、排行及空資料提供相應網站入口。使用網址中的活動 ID，不把清單序號當成按鈕識別。歡迎與通知也使用同一鍵盤格式。

仍由 `KANBAN_BOT_MARKDOWN`、`KANBAN_BOT_KEYBOARD` 控制；查詢鍵盤只在 Markdown 及鍵盤均啟用時送出。消息內保留可直接使用的連結。保留 Python 使用同一套卡片、通知及歡迎鍵盤；其查詢流程維持既有文字／Markdown 投遞介面。

使用官方已列出的二級標題、粗體、刪除線、有序列表、引用、連結與 `U+200B` 留白。有序列表只用於排行及可按序號選擇的活動；預設欄位、倒數、版次、名冊、待辦、幫助、歡迎連結與逐人應付都直接逐行顯示。安排改期仍用刪除線顯示舊時間、粗體顯示新時間。沒有新增圖片資源或必須另申請的模板。

2026-12-06 重新讀取的官方文件：

- Markdown：`https://bot.q.qq.com/wiki/develop/api-v2/server-inter/message/type/markdown.html`
- 消息按鈕：`https://bot.q.qq.com/wiki/develop/api-v2/server-inter/message/trans/msg-btn.html`

## 一併修正

- 預設安排變更、結算通知從既有 frozen context 的 `version` 顯示版次；沒有帳單版次時不虛構第零版或使用安排版次代替。自訂模板繼續由管理者決定版次位置。
- 摘要截斷若切進網址，以「連結請到活動頁查看」取代破碎的網址片段，維持字符界線；完整未報備網址仍由原域名限制拒絕。來源內容保留在網站。
- 保留 Python 的 `/發起` 帶參數回覆與文字語意一致，不再先把參數當成活動選擇。

## 功能與相容性

既有指令與別名、簡繁識別、身分限制、群政策、自訂 `<kind>@md` 模板、逐人應付顯示政策、收款碼圖片、縮寫查詢及續頁功能均保留。縮寫與收款碼維持各自既有消息類型與投遞流程。

自訂模板原文不改寫；`{details}` 保留逐行內容，不再由系統添加無序列表符號。自訂模板追加的必要逐人應付也採用直接逐行排版，仍僅出現一次。TypeScript 與保留 Python 採用相同規則。

沒有 schema、outbox 狀態、去重鍵、重試／不確定投遞語意、網站入口或權限契約變更。舊 frozen context 已帶有這次渲染需要的資訊。已儲存的非提醒鍵盤不改寫；後續新產生的通知使用統一格式。

測試比較新 TypeScript／保留 Python 的完整回覆、16 種活動通知、自訂模板及鍵盤，另以固定舊 Python 來源核對投票與活動業務記錄。固定來源對照只正規化這次允許改變的展示：列表符號、粗體／欄位分隔、連結文字、重複頁尾、名冊標題、按鈕文案／樣式／分行；仍逐項比較內容、網址、回呼資料、權限、業務資料與待送狀態。正式混合版本與手機 QQ 驗收仍須依發布政策在發布前完成，不以離線預覽代替。

## 實際資料副本與驗證

資料擷取：2026-12-06 18:46:47（Asia/Taipei）。來源 API commit：`ed87af4bc1c243a9ac79960a42f5b5e350155942`。

31 場活動、174 筆報名、74 位使用者；成分排行另外核對 92 份有效資料、164 個詞條。副本已清除授權憑證、待送工作與 bot runtime，停用活動／投票通知。驗證禁止外部投遞，唯讀使用資料庫，核對 manifest 逐檔摘要前後一致。

`tools/rebuild/verify-bot-formatting-preview.ts` 產生 47 個消息範例並檢查長度、域名、版次、按鈕與留白，全部預設消息均無無序列表符號。HTML、JSON、截圖與資料庫僅放在忽略版控的 `artifacts/private/bot-formatting-20261206/snapshot/`。移除符號後重新產生並檢視六個實際消息範例的本機 HTML 排版；這是近似預覽，不是 QQ 客戶端實測。

最終驗證：

- `npm run typecheck:rebuild` 通過。
- `npm run test:rebuild -- apps/bot packages/domain/src/bot-rendering.test.ts packages/domain/src/bot-layout.test.ts packages/domain/src/music-rankings.test.ts apps/api/src/activity-bot.test.ts apps/api/src/admin-bot.test.ts apps/api/src/bot-deliveries.test.ts apps/api/src/time-polls.test.ts apps/api/src/legacy-time-poll.test.ts apps/api/src/legacy-time-poll-create.test.ts --maxWorkers=1` 與必要的失敗檔案重跑：25 個檔案、256 項測試通過。重跑前修正測試內排除排行幫助行的比對輔助，配合移除列表符號後的格式。
- `PYTHONPATH=tests:. python3 -m unittest discover -s tests -p 'test_bot*.py' -q`：317 項通過；`test_time_poll_bot` 另 15 項通過。
- `npm run build:locales` 重新生成簡繁文案目錄；沒有前端生成檔變更，`qgroup_core/locales.json` 同步新文案。11 項 Python 簡繁測試與兩套 JS 文案產物驗證通過。
- `npm run build:runtime`、`npx tsx tools/rebuild/smoke-bot.ts` 通過；編譯 bot 的原生 runtime、worker、連線恢復、ACK、回覆與待送語意均在隔離環境驗證。
- 兩個資料副本驗證工具通過：47 個排版範例，排行與網站排序一致，29 組指令字形及排行參數等價，資料副本未變。

沒有合併 main、推送或正式部署。
