# Yahha UI 元件對應與相容接法

本次範圍：`web`。涵蓋看板、成分站、兩邊管理頁、手冊及政策頁。新增報名者成分的唯讀 API；schema、outbox、bot 入口及既有資料格式保持相容，尚未正式發布。

參照已鎖定的 Yahha UI **v0.2.0** 公開 API、原始碼及設計語言。內容紙面與選中填色保留主題語義；控制項使用可辨識的中性邊界，裝飾分隔線保持較淡。站點 CSS 負責內容排列、密度、響應式及深色語義色，不依賴套件的雜湊類名。

| 畫面元素 | 套件元件 | 使用方式 |
| --- | --- | --- |
| 操作、圖示操作 | Button、IconButton、CloseIcon | 一般 44px；桌面 small 為 36px，手機最小 44×44px；排行榜為真正按鈕 |
| 輸入、備註 | Input / TextField、Textarea | 保留 name、required、disabled、原生表單驗證及 reset |
| 下拉選項 | Select | 看板以 value / onValueChange 控制，options 直接建立選項；尚未遷移區域才保留原生 select 模型 |
| 勾選、持續開關 | Checkbox、Switch | 高級選項、註冊開關使用 Switch；同意事項仍用 Checkbox |
| 互斥資料選擇 | RadioGroup | 投票、性別、管理預覽模式；只有真正資料欄位參與 FormData |
| 模式、排序、熟悉程度、活動篩選 | SegmentedControl | 已選詞條的熟悉程度直接讀寫選取狀態；其餘未遷移區域操作原控制器的模型按鈕 |
| 同頁內容切換 | Tabs | 實際內容放在選中 panel；所有 tab 與 panel 的 ARIA 關聯完整；隱藏 panel 不掛載其他頁面或發出請求；鍵盤操作沿用套件 |
| 詞庫、活動、成分與同好頁面導覽 | 原生連結 | 保留實際網址、查詢條件與返回；目前目的地用 aria-current；支援另開分頁 |
| 高級設定、管理工具、手冊章節 | Accordion、Switch | 看板以 hooks 控制 value 陣列及展開狀態，keepMounted 保留輸入；未遷移區域相容 `.open`、toggle |
| 詳情、報名、分房、結算、帳本、管理確認 | Dialog | 每層只有一個可見標題、關閉操作和捲動區域 |
| 錯誤、警示、只讀提示、草稿狀態 | Alert | 看板由 React 狀態呈現；未遷移區域由控制器更新，避免重複包框 |
| 短暫操作回饋 | Toast | 看板使用 open / title / onClose；成分站暫保留控制器計時 |
| 帳號與群友頭像 | Avatar | 看板直接傳入 src / name；成分站未遷移區域保留 img 模型 |
| 收款碼與消費憑證 | Image | 保留原圖連結、下載、載入錯誤重試 |
| 卡片、房間、投票選項、試算與說明 | Surface paper / note | 內容面使用輕紙邊；說明便箋使用 note |
| 狀態與分類 | Badge | 中性分類、強調狀態使用不同 tone |
| 空白、首次載入 | EmptyState、Spinner | 保留原本空狀態操作，無額外裝飾或行銷文案 |
| 標題、段落、連結、分隔線 | Heading、Text、Link、Divider | 正文行高 1.8、標題 1.45；輔助文字通常 14px |
| 全站主題 | ThemeProvider | pink；成分站深色模式保留 |

## 統一前端的頁面標題（2026-12-04）

以下適用於 `apps/web/src/` 的統一前端，變更範圍為 `web`（`frontend`）。後續章節保留舊版轉接架構的紀錄，不表示仍由它們產生目前的頁面標題。

`page-header.tsx` 是 `PageHeader` 的唯一呈現實作；`kimi-ui.tsx` 只重新匯出，`shared.tsx` 的 `PageIntro` 是相容 wrapper，原有 children 對應 description。共用元件直接使用輕量 `page-context.ts` 和活動操作 context，不為了辨識內嵌或彈窗而載入搜尋、成分門檻或活動工作區。

| slot／情境 | 規則 |
| --- | --- |
| `title` | 頁面名稱；獨立頁為 h1，內嵌設定頁為 h2 |
| `description` | 只放操作限制、狀態或必要指引，接受 ReactNode |
| `back` | 返回連結或現有返回列，完整保留網址、query、hash 與導航阻擋 |
| `actions` | 目前頁面操作；手機移至標題下方，可換行 |
| `meta` | 活動狀態、分類與人數等現有資料，獨立一列 |
| discovery dialog／活動操作 | 標題由外層 Dialog 提供；內文不重複標題，但保留其餘 slot；只有標題時不產生空 header |

`page-header.css` 統一標題排列，尺寸由 `kimi/geometry.css` 提供：頁面 h1 為 28px、768px 以下為 24px；內嵌 h2 為 20px，行高 1.45。一般間距 16px／手機 12px，標題區後距 24px／手機 20px；compact 密度間距 12px、後距 16px。返回操作至少高 44px，手機保留其可見標籤。活動、歌單與投票舊有標題尺寸，以及同好、音樂與資訊頁的重複標題間距覆寫已移除；其餘介面整合仍須分步處理。

## 統一前端的色彩 token（2026-12-04）

第九步將執行中的 app 配色集中於 `apps/web/src/kimi/theme.css`。retained 的 `style.css`、`kimi.css`、`kimi/adapter.css` 只取用 app token；prototype 名稱改由 theme 映射，八組 light／dark 配色保持原值。名稱、用途、值、定義層、相容映射、允許覆寫及使用頁面詳見 [runtime token 清單](design-tokens.md)。

原型稿 fallback 與既有陰影設定保留；第十一步將共用幾何移到 `kimi/geometry.css`，系統強制色彩的焦點色仍使用 `Highlight`。第九步完成 app runtime 配色單一來源；第十六步已接入其餘自有 CSS 的間距、字階、圓角與具名斷點。

## 統一前端的幾何基礎（2026-12-04）

第十一步以 `kimi/geometry.css` 集中 4–32px 的 4px 間距階梯、三組既有 Yahha 控制項／紙面／彈窗曲線、44／36／52px 控制項、既有字階、焦點及命名層級。公開 Yahha 變數包含 portal 均取同一來源；Select 的固定 popup 曲線透過公開轉接類名收斂。頭像、膠囊、圖形、無框內容與手機全螢幕彈窗保留其形狀。

偏好保留原儲存 key，支援 comfortable／default／compact 三種密度，既有舒適預設不變。密度調整列高、內距與 gap，不縮小文字、控制項或焦點。個人設定、歌單、番劇、投票、管理、引導、搜尋與通知接入共同間距／字階；圖形、頭像、膠囊、百分比與動態避讓保留語義幾何。原型層級也改讀 geometry 的原值名稱。

名稱、值、允許覆寫、例外與驗證見 [runtime token 清單](design-tokens.md)。所有自有 width media query 使用建置時展開的具名斷點；未知名稱不會進入發布產物。原型來源與生成產物規則見 [樣式來源](frontend-style-ownership.md)。

## 統一前端的控制項收尾（2026-12-04）

第十步將剩餘 8 處原生控制項接入 `kimi-ui.tsx`：歌單工作區的活動資訊、番劇別名／簡介與兩類曲目資料使用 Disclosure；活動及個人歌單的搜尋結果使用 Button；歌單匯入使用帶有歌名／歌手內容的 Checkbox。

Disclosure 預設收合並保持內容掛載，標題依頁面結構使用 h2／h4／h5。CSS 只使用共用轉接層及套件公開的 `classNames`，標題觸控高度至少 44px、文字至少 14px，焦點框內保留 8px 文字內距。展開時核對 trigger／panel 的 ARIA 關聯，巢狀曲目資料獨立保留展開狀態。Button 保留原點選命令、重複判斷及禁用條件；Checkbox 保留原選取陣列、容量限制、版本核對與草稿重試，不修改後端契約。

目前 `apps/web/src/` 頂層活動 TSX 沒有未經 Field／共用轉接層的原生 input、textarea、select、button、details 或 dialog；稽核排除項沒有增加。這是此範圍的控制項核對，不代表全站幾何、所有裝置或全部歷史介面已完成驗收。驗證與實際資料範圍見[第十步紀錄](frontend-ui-ux-fixes-2026-12-03.md#第十項剩餘原生控制項收尾)。

第十二步的頂欄入口與手機小型操作使用共用 44px 高度。手機帳號入口顯示頭像並保留「帳號選單」可及性名稱，省去觸發器中的箭頭與暱稱，選單內仍顯示帳號名稱。獨立返回、帳號／活動選單、活動詳情側欄連結，以及報名「查看安排」均有自己的命中範圍；成分移除欄同步加寬，與喜歡程度選單不重疊。完整網址、query／hash、原有導覽目的地與操作語意維持原樣。實作範圍與驗證見第十二步紀錄，其餘頁面幾何與斷點接入見第十六步。

## 統一前端的提示語義（2026-12-04）

`notices.tsx` 提供五種提示，`shared.tsx` 重新匯出供既有頁面使用。原本固定 `role="status"` 的 `Notice` 已移除；全站 458 個原使用點依資料狀態與操作限制逐處分類，不在執行時猜測文案。

| 元件 | 用途與播報 |
| --- | --- |
| `InfoNotice` | 持續操作說明；預設不播報，已完成或帳號變更等新結果可明確設定 `announce`，使用 polite status |
| `EmptyNotice` | 沒有資料或篩選結果；無 live region、無載入圖示，保留原操作與原因 |
| `WarningNotice` | 權限限制、資料已更新、未確認操作、公開範圍及不可逆風險；預設不播報，新出現的阻擋可設定 `announce` |
| `ErrorNotice` | 請求、解析、儲存或驗證失敗；文字使用 assertive alert，恢復操作放在 `actions`，不包入 atomic 警報 |
| `LoadingNotice` | 正在讀取、分析或產生內容；使用 polite status 與隱藏於輔助技術的載入圖示，尊重減少動畫偏好 |

靜態說明、空結果與風險不會因共用外觀而自動成為警報。既有草稿恢復、欄位錯誤與短暫操作回饋已有分別正確的 status／alert 語義，保留其操作、儲存與投遞機制。`Failure` 使用共用錯誤提示；「填寫成分」與「重新讀取」保留原網址及 callback，警報只包含錯誤文字。QQ 授權、番劇搜尋及結算版本的混合狀態依分支使用各自元件。

`notices.css` 統一 14px 輔助字階、間距及語義圖示；資訊、警告與錯誤分別使用既有 blue／amber／error token，空結果與載入使用透明底色。accent、密度與浮動提示宿主不覆蓋嚴重程度；讀取圖示不提供可聚焦或重複名稱。頁面載入狀態與骨架的 busy 訊號分開，避免 busy live region 延後播報自己的狀態。這批範圍為 `web`（`frontend`），不變更 API、schema、bot 深連結或外部投遞。

## 沒有硬套的元件

已檢閱其餘公開元件：Form / FormError 是完整的資料綁定及驗證契約，現有控制器已有伺服器驗證、草稿和原生表單模型，因此表單保持原生 form，錯誤用 Alert。Pagination、DropdownMenu、Popover、Tooltip、Skeleton、Progress 只在真的有分頁、選單、補充內容、預先已知骨架或進度時才需要，本次不為了元件覆蓋率新增互動。

表格、清單、日曆格線、氣泡 SVG、分享 canvas、第三方登入標誌，以及具有業務意義的數據排列保留語義結構。Yahha 沒有這些專用元件；它們的操作、文字和外層內容面使用對應的套件元件。

## 看板與管理後台的直接 React 架構

`ui/board/BoardApp.tsx`、`AdminApp.tsx` 各自建立 React root；表單、彈窗、導覽、待辦與提示由 React 狀態控制。`EventForm`、`Roster`、`Management`、`Money`、`Polls`、`Identity`、`BotSettings` 按業務拆分，直接匯入 Yahha 元件，不載入 HTML parser、MutationObserver 或舊畫面控制器。`primitives.tsx` 統一受控欄位、原生驗證、提交鎖與本機草稿。Yahha Select 自行產生的表單 input 屬於元件本身，不是舊 select 轉接模型。

全部 React 原始碼使用 TSX，純邏輯與共用型別使用 `.ts`；`tsconfig.json` 啟用嚴格模式。`types.ts`／`admin-types.ts` 定義 API 回應、輸入與結算快照；`FormController<T>` 約束表單鍵與值，文字欄位與布林控制不可互用，彈窗名稱與參數也會在編譯期檢查。API 回應型別是編譯期契約，不代表已加入執行期結構驗證。`npm run typecheck` 涵蓋轉接層及編譯期反例測試，並作為建置、UI 測試與產物檢查的前置門檻。

保留非畫面服務的 API、儲存與簡繁訊息功能。純規則位於 `domain.ts`、`rules.ts`、`poll-rules.ts`，用測試和原行為比對；`recovery.ts` 將結果不確定的建立操作重新連回原草稿，防止重複建立。結算、款項與報名仍先呼叫原預覽 API，再以原 token 和版本提交；更改輸入會作廢前次預覽。

`deploy/localize_react.mjs` 在建置時只轉換系統文案；保留分類協議值、物件鍵與 `translate="no"` 內容。API 回傳的名稱、備註和自訂模板按原文顯示。

## 報名者成分串接

`MemberMusic.tsx` 由報名者頭像與名稱旁的 Yahha Popover 呈現，顯示領域、歌手／作品、熟悉程度及與觀看者的共同選擇。浮卡錨定點選位置，不增加活動彈窗或瀏覽紀錄；點外部、關閉按鈕或 Esc 即收起，同時只顯示一人的成分。代報尚未認領的朋友顯示未關聯；觀看者須先登入看板並連結成分站。

新增 `GET /api/events/:event/attendees/:person/music`，先檢查活動存取權、報名歸屬與狀態，再依實際 `attendees.user_id` 查詢現行成分帳號關聯。只傳回選擇資訊，不傳 QQ、OpenID、私密備註或性別。音樂服務內部入口須有專用可信 context；一般 `/music/` 代理無法傳入該權限。查詢不建立或晉升帳號關聯、不修改資料。發布範圍為 `web`：新增模組僅由 web GET 路由載入，無 schema、outbox、bot 入口或既有 API 契約變更。

## 成分站與靜態頁的漸進轉接

首批獨立功能位於 `ui/music/SelectionPanel.tsx`：已選領域與細分、分類、熟悉程度、移除、收合、儲存操作及回到頂部。這些畫面直接使用 TSX 與 Yahha 元件，不經 parser、隱藏模型按鈕或 MutationObserver。`ui/music/selection-store.ts` 是唯一的選取資料來源；React 用 `useSyncExternalStore` 訂閱，原控制器亦經相同行動更新資料。API、匹配與路由暫留原控制器，由命令介面呼叫。儲存回應只確認當次提交的 revision，較新的草稿保持未儲存狀態。回到頂部以 viewport 固定定位，依儲存列實際高度避開儲存列與手機導覽。

以下只適用於尚未遷移的成分站、成分管理與靜態頁。`ui/react-view.tsx` 負責 HTML 與動態節點邊界；`ui/patterns.tsx` 集中維護需相容原生 DOM 的元件。只觀察各自模型的狀態，不掃描或重寫整份文件。

- 原生 dialog 保留 ID、表單、showModal / close、cancel、瀏覽紀錄及草稿參照。彈窗內容持續掛載，開啟時放入 Yahha Dialog；疊層只啟用最上層的套件焦點管理，返回時恢復前一層。
- Accordion 收起保留欄位；建置時只改寫 details / summary 的**元素選擇器**，不改寫名稱包含 summary 的 ID、類名或業務資料。
- 尚未遷移區域的 SegmentedControl 可見選項透過獨立 form 歸屬排除於業務 FormData；模型按鈕與原有監聽保留。
- RadioGroup 的原生 input 是真正資料模型；程式批量修改 checked 與 reset 同步至顯示狀態。
- 收款碼／憑證的原生 img.src 重試會同步 Image 的載入與錯誤狀態。

## 排版與驗證

`kimi/theme.css` 提供執行中的共用顏色。`--app-control-line` 用於輸入、下拉、勾選、互斥選項與開關，與紙面分隔用的 `--app-line` 分開；錯誤狀態仍保留錯誤邊界。`--app-muted` 同時核對主內容、紙面與側欄背景，排名及匹配副標不再使用固定淺色。

`--app-font-meta` 為 14px，替換原本 10–11px 的日期、狀態、限制、定義、表頭、保存提示及操作文字。`--app-font-compact` 為 12px，只用於重複身份的頭像字、快捷鍵及元件示範標籤；第十六步將自有字階集中為 token，沿用圖形或既有可選資訊的 12px，不隨密度缩小。

焦點統一使用 `--app-focus-ring`、2px 寬度與 3px 間距。一般控制項顯示外框；捲動導覽、Tabs、下拉選項與折疊標題使用 3px 內框以避免裁切。隱藏 radio 的外觀選項、帶清除操作的搜尋欄及整列活動／投票連結由可見容器呈現單一焦點。強制色彩模式使用系統 `Highlight`。

統一前端共用表單間距為一般 16px／compact 12px，高頻卡片與列內距依 geometry 密度值取用；舊版轉接區域的局部間距另行保留。不全域強制所有 button 同一高度，也不對 Badge、Avatar 套用操作高度。手機的四項熟悉程度選擇維持兩欄；排行榜名稱允許換行；儲存列與底部導覽分開定位。

`npm run test:ui` 包含直接 React 架構與純規則比對、草稿恢復隔離、建置文案轉換、控制器轉換、元件相容契約，以及隔離資料庫的實際瀏覽器流程。涵蓋活動發布、同行、分房、結算、款項、投票、下拉選單、成分修改與儲存、管理編輯、深色模式及窄螢幕。截圖輸出至忽略的 `artifacts/yahha-ui/`；本機預覽只使用測試資料。
