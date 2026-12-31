# 接手 Beta

2026-12-27 本機補齊[我的詞條建立與維護](beta-music-entries-development.md)，範圍 `web`（frontend），未部署。清單內使用 BetaDialog 建立、修改與刪除，保留原 API、建立者鎖定、配額及新舊版共用草稿。返回保留查詢、hash、焦點與位置，未知結果使用原請求重試。36 個瀏覽器案例、8 個導航單元案例及正式資料副本 24 項核對通過；Android QQ 的本輪新互動待實機核對。驗證結果見該實作紀錄的私人索引。

跨分支盤點須包含 `codex/beta-activity-planning-p2a-20261227`，已實作意向調查、候選日期／時段與同連結正式報名，固定提交 `575792a60179aaa3b1bd2f8c0849673c3a68cfef`。該功能尚未整合至本興趣分支，不再列為待實作的時間投票頁；後續沿用其新形式核對整合與發布驗證。

2026-12-27 本機整合預覽，範圍 `web`（frontend）。[活動列表與共用操作規範](beta-design.md)已更新。測試列表時涵蓋 320px 工具列、搜尋快速鍵、移除單一條件以及頭像選單切換舊版。個人中心與列表共用報名分頁查詢，待辦沿用收件匣來源與路徑。從「我的」進入下一場、全部待辦和活動草稿後要能回到原入口。表單與對話框另檢查選擇器、草稿保留、短螢幕以及關閉後焦點。

2026-12-27 本機預覽，範圍 `web`（frontend）。Beta 更新提示改為頁首下方的可收起提示。離線頁保留原頁重試與群組路徑。詳情根據報名狀態及活動時間提供下一步，同行表單保留 `?preset=party&view=roster&mode=signup`，明確區分原活動返回與直接開啟。沿用代報付款、草稿和原請求重試，名冊完整操作維持原入口。驗收時需包含首次報名、本人與同行、活動前／進行中、未配置分房歌單、跨群連結與有草稿時的手動更新。

2026-12-26 已補齊[我的收款碼](beta-payment-codes-development.md)，範圍 `web`（frontend），尚未部署。「我的」及結算原圖可進 Beta 收款碼管理，保留原帳號草稿、圖片轉換、同請求重試與結算版本返回；移除不影響歷史圖片。帳號與 QQ 綁定、找回成分及資料與隱私仍保留舊版入口。

2026-12-26 活動管理、逐人結算與歷史第二輪調整，範圍 `web`（frontend），只更新本機預覽。「更多活動操作」內選「結束活動」後可勾選前往結算，仍分開確認結束與發布。逐人結算先預覽，一次只顯示當前步驟的主按鈕。歷史依台北日期分組，保留原查詢順序與可見範圍。回歸時檢查取消分組、舊版原稿、未知結果重試、返回修改後重新確認、跨日及載入更早記錄。

2026-12-26 活動詳情調整，範圍 `web`（frontend），僅供本機預覽。主列固定為活動、分房、歌單及更多。在更多裡選我的報名（管理者為名冊管理）、費用或歷史。收付款與逐人結算共用費用入口，保留原有網址與收件匣深連結。管理按鈕與成分分開，逐人操作依報名 ID 定位。安排、草稿、請求重試與確認使用既有控制器，不能只靠選單可見性判斷權限。

2026-12-26 已完成本機[歷史刷新與前端版本核對修正](beta-readiness-fix-development.md)，範圍 `web`（frontend），尚未部署。活動狀態保存後立即更新歷史快取；前端建包以實際 API／bot 各自固定來源核對，保留共用及跨服務依賴檢查。低頻舊版工具的搬遷範圍保持。

2026-12-24 本機補齊[活動狀態管理](beta-activity-lifecycle.md)、[結算與收付款](beta-finance-development.md)、[活動歷史與名冊管理](beta-history-roster-development.md)，接續加入[安排版本與確認](beta-conditions-development.md)，範圍 `web`（frontend），尚未部署。安排確認放在既有名冊工作區，串起活動總覽、本人／同行、待辦及安排通知，保留原請求重試、付款責任及舊版恢復入口。後續優先是結束後結算及其他通知銜接；邀請／認領／協作與時間投票先保留舊版入口，按實際需求評估。

2026-12-25 接續實作[分享與外部活動入口](beta-sharing-development.md)，以及[通知入口](beta-notification-entry-development.md)，範圍 `web`（frontend），尚未部署。Beta 活動／安排分享使用原 canonical 網址、摘要與權限；記住新版的普通活動與已核對 bot 連結可進 Beta，邀請憑證與原操作入口保留。收件匣通知進入對應安排／名冊／結算／帳本，手動回舊版保持目的地。下一項是結束後前往結算的銜接。

**2026-12-23 19:20:35（Asia/Taipei）已部署 Beta 退群過濾與直播**，API／frontend／bot 固定來源 `95354d39b8f267a3152cc2af4e94e4213f198f5e`，main 已同步 git.dan.tw／GitHub。發布範圍 `both`，schema 22；直播使用獨立 schema 2，正式名單從空白啟用、通知關閉，由後台重新維護。分房隱藏已確認退群且未分房者，興趣／同好排除確認退群者；已分房、付款與原有成分查看保持。驗證、備份與回退見[本輪發布紀錄](releases/2026-12-23-beta-access-live.md)；先前證據見[退群標識](releases/2026-12-23-beta-roster-fix.md)與[整版發布](releases/2026-12-23-beta.md)。

活動分房／歌單、直播列表與管理、bot 直播查詢、狀態篩選、興趣與同好、個人稱呼／成分／外觀、收件匣、我的歌單、我的番劇、登入裝置及載入／更新提示已納入正式版。從 [Beta 活動](https://kanban.danndann.cn/beta/activities) 進入，新舊入口並行，共用真實帳號與活動資料。

後續工作從最新 main 建立新 codex 分支；已整合的 `codex/beta-unified-20261222`／`codex/beta-release-20261223` 不再開發，也不整份套回旧草稿。本機 5101 預覽及原資料／修改保持，實際狀態讀私人 preview 記錄；下列 2026-12-20～22「未發布」描述是當時的歷史驗證，本輪正式範圍以上述發布紀錄為準。

**正式站的 Beta 已有活動列表、發起活動、活動詳情與報名；新舊版本並行。** 登入、歡迎、訪問攔截、我發起的、草稿、編輯取消、四項快捷修改、手機焦點、成分彈窗與保存後返回已於 2026-12-20 正式發布，範圍為 `web`（frontend、api），bot 保持。完整來源、驗證與回退見[發布紀錄](releases/2026-12-20-beta-integration.md)及[整合紀錄](beta-integration-development.md)。

既有功能分支已串接至 `codex/beta-integration-20261220`，不再逐個套回舊分支。後續開發從同步後的最新 main 建立新 `codex/*` 分支，先重現指定操作並沿用現有 Beta／Base UI 共用元件，不重設整套視覺。

活動詳情的標題、時間、地點與說明可同頁快捷修改；其他安排沿用完整編輯。本機名冊裡可以管理報名、新增本人／同行與確認安排，有權限的人還能記錄現場出席。其他名冊操作收納更新與適用的舊版入口。成分直接在既有參加者彈窗內閱讀，以對照清單及四段程度區分「我／對方」，不增加完整成分頁。保存成分後返回原活動與參加者彈窗，保留 query、hash、列表來源和關閉焦點。

2026-12-21 本機開發增加活動詳情的「活動／分房／歌單」檢視。分房使用包間設定與可直接換房或多選的人員名單；歌單使用獨立 Beta 歌曲列、單擊切換的會唱程度和想唱、候選投稿及直接編排。保存沿用原控制器。這些尚未正式發布，範圍 `web`（frontend）；佈局、原操作保全、驗證與預覽見[活動分房與歌單](beta-activity-workspace.md)。本機版把編輯及取消收在發起人旁的「更多活動操作」。匯入、編排和設定使用「更多歌單操作」。手機分房使用全螢幕編輯，分開標示現有成員及待核對的舊分配。

| 接手時想知道 | 先看 |
| --- | --- |
| 畫面和動效要做到什麼程度 | [設計規範](beta-design.md) · [表單控件](beta-form-controls.md) |
| 如何跑起來 | [本機啟動](../README.md#本機啟動) · [本機回歸](#本機回歸) |
| 哪一版可以拿來對照 | [2026-12-17 首頁入口與驗收](releases/2026-12-17-beta-entry.md) · [整卡轉場](releases/2026-12-17-beta-cards.md) · [日期與時間](releases/2026-12-17-beta-fields.md) · [導航](releases/2026-12-17-beta-ui.md) · [名冊](releases/2026-12-16-beta-roster.md) |
| 目前正式環境跑什麼 | [服務分布](service-map.md) · [發布紀錄](releases/) |

上述設計基準的前端提交為 `b748704d2ffea4631b2d561a1d15f79f886ba3d3`。可用 `git show b748704d2ffea4631b2d561a1d15f79f886ba3d3:apps/web/src/beta-activities.css` 查當時的樣式。繼續開發時從最新 `main` 建立新分支，保留其後已合入的修正。

## 2026-12-22 整合預覽

本輪在 `codex/beta-unified-20261222` 整合活動、個人與原群直播，並完成收件匣、我的歌單和登入裝置。從 [活動列表](http://localhost:5101/beta/activities) 進入，保留原本 5101 的本機修改。各舊分支只供對照。尚未推送或發布。改動包括 web frontend、API 與可選的 session 欄位，正式相容性先按 `both` 評估。本輪沒有合併直播 bot 或啟動任何投遞者。

後續活動狀態篩選的變更範圍為 `web`（frontend），沿用現有列表 API 的狀態分類與分頁，不改動 bot 或資料庫。範圍下方固定顯示搜尋與 BetaSelect；`q`／`status` 保留在網址及詳情返回歷史。新增回歸入口為 `beta-activity-filters.spec.ts`，同時保留活動、草稿及訪問流程的原案例。此功能只更新本機預覽，尚未正式發布。

同日後續增加報名資格區分，範圍 `web`（frontend、api），名冊契約新增可選 `accessState`。既有正常列與代報同行保持原回應；退群／權限撤銷與資格待確認／監測不可用分開標記。報名、候補順序、名額、分房、付款與 bot 工作均不改寫。原群及顯式群路徑的成分讀取會核對目標資格；原群 QQ 監測不能套用其他群。一般訪客僅看到「參與需確認」，不顯示封鎖原因。興趣與同好的人員資格處理仍待後續指定；分房後續調整見下段。此為本機開發，未推送、合併或正式發布。建置、型別與 64 個 API 案例通過；活動、名冊、分房與歌單共 31 個瀏覽器案例通過，其中新標記案例修正同址導航沿用快取的測試問題後另行重驗。初次型別、測試資料與快取觀察失敗均保留原結果，私人索引為 `beta-roster-access-20261222/review.json`。

分房後續調整只涉及 `web`（frontend）：已退群且未分房的人員從待分配、搜尋與多選候選中排除；報名、既有分房與付款人保持。名冊恢復資格時重新顯示，「更新包間」會同步刷新名冊。興趣與同好頁的資格處理仍待後續指定，詳見[分房與歌單](beta-activity-workspace.md)。

| 入口 | 使用與返回 |
| --- | --- |
| 活動標題旁的直播 | `/beta/live` → 管理員可進 `/beta/admin/live-rooms`。只在原群有監控服務時顯示。返回活動時保留分頁、搜尋及焦點 |
| 頭像 → 我的 | `/beta/me`。活動、已儲存的偏好與工具按使用情境分組。保留未搬遷入口的舊版標記 |
| 我的 → 收件匣 | `/beta/inbox`。「全部」預覽三筆待辦，按事件篩選或「待辦」列出完整結果。通知進 Beta 詳情後返回原來的分頁與項目。處理款項等仍通往已有的原版目的地 |
| 我的 → 我的歌單 | `/beta/me/songs`。個人收藏與活動歌單分開，依搜尋結果每次掛載 40 首。原有新增／編輯／匯入及待確認原稿沿用同一份帳號資料 |
| 我的 → 我的番劇 | `/beta/me/anime`。搜尋、觀看狀態與排序保留在網址；詳情修改後返回原列，分享沿用原請求與原稿 |
| 我的 → 登入裝置 | `/beta/me/devices`。先列目前及其他授權裝置，展開取得限時連結。使用既有授權接受流程與撤銷確認 |

### 本機核對範圍

以 2026-12-21 19:01:51（台北時間）的 5101 清理副本及保留的本機修改檢查活動、直播與管理、我的、收件匣、我的歌單、登入裝置、成分和稱呼。320／390／1440px 共 27 次檢查，管理頁四張封面均載入。檢查期間沒有確認開播的房間，開播情境、裝置授權和斷線重試使用隔離案例。前端建置、64 個單元案例與 58 個 Beta 瀏覽器案例通過。原稱呼、裝置、收件匣與個人歌單的 39 個舊版案例另在本次版面收尾前通過。初次型別錯誤、測試逾時、登入定位與封面併發失敗保留原結果，索引見[服務分布](service-map.md)。此為本機介面驗證，正式切換仍須完成跨服務與原群對照。

### 後續分工與收尾

開始前先對照舊版頁面的真實操作、權限、回復和資料量。個人工具以 [BetaPersonalPage](../apps/web/src/beta-personal-page.tsx) 為基礎，頁首、返回、會員載入與帳號切換由外層處理。沿用舊版業務控制器，將視圖和業務分離。顯式群路徑透過 `./router` 和綁定當頁 viewer 的 HTTP client 取資料，群內返回保留群前綴。個人歌單與裝置仍使用共用帳號 API。直播沒有其他群的別名。

分工時各自負責一個頁面、局部樣式和瀏覽器案例。由整合者統一處理路由、入口、返回白名單及生成檔，檢查 320／390／1440px、明暗、鍵盤焦點、返回後位置和真實長清單。未接入的頁面保留原路徑。音樂、番劇和未來遊戲屬於同級興趣，個人偏好不取代興趣探索。

## 個人入口的本機開發版

2026-12-20 新增頭像選單、「我的」、「我的成分」、「站內稱呼」與「外觀」的本機版本，尚未正式發布。入口與草稿／返回規則見[個人入口開發紀錄](beta-personal-development.md)及[稱呼與外觀](beta-settings-development.md)。新頁使用 `/beta/me`、`/beta/me/music`、`/beta/me/profile` 和 `/beta/me/appearance`；`/beta/interests/music` 已在後續本機版用於音樂探索。尚未搬遷的個人功能明示「舊版」並連接原頁；外觀的主題色、壁紙與資訊密度保留在「更多外觀設定」。

## 五分鐘走一次介面

1. 完成[範例預覽](../README.md#本機啟動)後，從 [5082 首頁](http://127.0.0.1:5082/)點「體驗新版」。先看 390px 下同日多場活動，記住類型、發起人、頭像和人數各自的位置。
2. 在「往期」捲到較下方，打開詳情再返回。檢查整張卡的雙向轉場與返回位置。從網址直接開詳情，再用頁內返回，應留在 Beta。
3. 用本機模擬 QQ 登入，依提示完成成分設定。在可報名的場次測試不填備註直接報名，再新增、修改及清空。展開名冊，開關成分預覽。記錄哪個步驟需要離開活動頁，以及返回時的焦點。
4. 發起活動，手動改時長，再切換類型。選凌晨和次日，核對實際日期。保留本機草稿、離開、再進入。比較原版同欄位的預設、限制與提交結果。

這是合成資料的開發檢查。測試正式資料分布、驗收或展示效果時，另依[專案規則](../AGENTS.md)取得最新清理一致性副本，記錄時間和範圍，在隔離環境操作。正式站的 Beta 會寫入真實資料。

## 路由和返回

[路由表](../apps/web/src/main.tsx)管理可直接開啟的網址。[導航設定](../apps/web/src/beta-navigation.ts)只列已有可用頁面的模組。

| 已上線與本機開發路由 | 行為 |
| --- | --- |
| `/`、`/activities` | 原版預設入口。「體驗新版」進列表，保留原版「發起活動」 |
| `/beta` | 以 replace 轉到 `/beta/activities` |
| `/beta/activities` | 預設近期。`tab=mine` 為已報名，`tab=past` 為往期。`q`／`status` 保存搜尋與狀態，範圍下方固定顯示兩個控件 |
| `/beta/activities/new` | 發起活動。「活動草稿」進 Beta 草稿列表；保存草稿留在 Beta |
| `/beta/activities?tab=hosted` | 我發起的已發布活動，包含往期；`tab=mine` 繼續表示近期已報名 |
| `/beta/activities/drafts` | 已保存與本機草稿入口，原排序、分頁及存取權限 |
| `/beta/activities/drafts/:id/edit` | 共用原稿及安排邏輯，Beta 保存、發布、刪除與回執恢復 |
| `/beta/activities/:id` | 詳情、報名和名冊在同一頁；標題、時間、地點、說明依權限提供同頁快捷修改。`#participants` 定位名冊 |
| `/beta/activities/:id?view=rooms`、`?view=songs` | 本機開發的分房／歌單檢視；保留其他 query，點「活動」回到資訊和報名。瀏覽器逐步返回，頁內「活動列表」直接回原篩選和卡片 |
| `/beta/activities/:id?view=roster`、`?view=history` | 本機名冊管理與活動歷史；`mode=signup` 新增本人／同行，`mode=attendance` 現場出席／補錄。保留逐人定位、原稿與原列表返回 |
| `/beta/activities/:id/share` | 活動／安排摘要與 canonical 分享連結，保留原權限、手動複製及返回來源 |
| `/beta/activities/:id/edit` | 編輯已發布活動的安排；沿用原版本、修改原因、權限與原請求重試 |
| `/beta/login`、`/beta/register` | QQ 登入／綁定及依現有設定開放的名稱註冊。授權與隱私規則沿用原版 |
| `/beta/auth/confirm` | QQ 授權後確認或取消。後端回呼仍用原路徑，由前端銜接 Beta |
| `/beta/welcome` | 共用原版成分引導、找回與草稿。`returnTo` 保留原頁面的 query 和 hash |

「我發起的」、草稿、已發布編輯、登入／歡迎及發起頁的 Beta 草稿銜接均已正式發布。群資格與帳號黑名單保留在被攔截的原網址，以 BetaShell 顯示原因與恢復操作，解除後回到同一網址。帳號黑名單優先於群資格。成分最低要求仍依現有設定生效。

從列表前往詳情或發起頁，傳遞 `state.betaFrom`。當 [BetaBack](../apps/web/src/beta-shell.tsx) 確認來源符合預期，才回上一筆歷史，否則 replace 到活動列表。保留列表的 `location.key`、捲動位置、連結焦點與查詢參數。Beta 登入後的成分引導留在 `/beta/welcome`，找回舊成分暫沿用 `/me/music/recover`，完成後回到 Beta 引導與原目的地。對話框只處理當前選擇，關閉後回到觸發處，不增加一層空頁。

### 本機預覽導航

[BetaShell](../apps/web/src/beta-shell.tsx) 已有桌面和手機導航。`betaNavigation(['activities'])` 只有一個入口，正常情況看不到主導航。當至少兩個主入口可用時才顯示。詳情與發起用 `focusPage` 收起導航。

| 主入口 | 路徑與開放條件 |
| --- | --- |
| 活動 | `/beta/activities`，已開放 |
| 興趣 | 音樂 `/beta/interests/music`、番劇 `/beta/interests/anime`、未來可能加入的遊戲 `/beta/interests/games` **同級**。直接進第一個可用分類，有兩個以上才顯示分類列 |
| 同好 | `/beta/people`，登入並設定成分後查看音樂同好 |
| 我的 | `/beta/me`，可從主導航或頭像選單進入 |

本機已啟用四個主入口。根頁共用桌面頁首與手機底部導航。子頁保留返回按鈕。遊戲尚未啟用。興趣不依賴音樂先上線。新增模組時沿用同一個 `/beta` 命名空間，避免空白佔位頁和多一層入口選單。

## 依問題找程式

| 問題 | 先查這裡 | 保留的行為 |
| --- | --- | --- |
| 卡片、時間軸、狀態或返回 | [Timeline、Card、Badge、Detail](../apps/web/src/beta-activities.tsx) · [樣式](../apps/web/src/beta-activities.css) | 卡片用實際發起人頭像。整卡可點，返回不重播入場 |
| 日期、時段、發起表單 | [BetaComposer](../apps/web/src/beta-composer.tsx) · [排程](../apps/web/src/activity-schedule.ts) | 原版欄位與連動，Beta 控件，分鐘精度和凌晨歸屬 |
| 草稿、離開與發布 | [BetaCreate、Editor](../apps/web/src/activity-drafts.tsx) · [離開確認](../apps/web/src/draft-navigation.tsx) | 捨棄本機草稿不刪伺服器草稿。回應不明時以原請求重試，不重複發布 |
| 編輯與取消 | [快捷修改](../apps/web/src/beta-quick-arrangement.tsx) · [編輯入口](../apps/web/src/beta-edit-activity.tsx) · [詳情管理](../apps/web/src/beta-activity-management.tsx) · [生命週期控制器](../apps/web/src/activity-lifecycle.tsx) | 原安排版本、重新確認及取消的名冊／帳務／通知語意；結果未知時仍可重試原請求 |
| 結束後接續結算 | [接續規則](beta-finish-settlement-development.md) · [結算頁](../apps/web/src/beta-activity-settlement.tsx) | 確認結束後再核對結算權限，保留原請求重試與舊版原稿；到達結算頁才記錄接續完成 |
| 報名、候補、備註、退出 | [BetaRegistration](../apps/web/src/activity-registration.tsx) · [名冊契約](roster-contract.md) | 共用現有權限及提交邏輯，依本人狀態更新。核對原版路徑也能用 |
| 名冊、成分和返回 | [BetaRoster](../apps/web/src/beta-roster.tsx) · [成分權限](music-access-policy.md) | 共同喜好優先，未獲准前不透露連結或私人資料 |
| 分房和歌單 | [工作區說明](beta-activity-workspace.md) · [分房](../apps/web/src/beta-activity-rooms.tsx) · [原歌單控制器](../apps/web/src/activity-playlist.tsx) | 原 API、原稿、版本、權限與未知結果重試；只切換外觀及安排方式 |
| 共用外觀或浮層 | [共用元件索引](beta-design.md#共用元件) · [主題](../apps/web/src/beta-shell.css) | 沿用 Base UI 封裝，包含選單、時間、確認和 toast，樣式限制在 Beta 內 |
| 登入、授權與限制 | [BetaAuth](../apps/web/src/beta-auth.tsx) · [BetaAccess](../apps/web/src/beta-access.tsx) | 原 QQ 回呼、明確確認、隱私同意、未知結果恢復，保留原版入口 |
| 歡迎與成分設定 | [BetaWelcome](../apps/web/src/beta-onboarding.tsx) · [共用控制器](../apps/web/src/onboarding.tsx) | 共用草稿 key、進度、請求編號、找回與資料契約；只切換控件及排列 |

## 本機回歸

在根目錄執行。首次先依 [README](../README.md#本機啟動)備好依賴及測試瀏覽器，關閉手動預覽。若工作區另有磁碟預檢與隔離測試規則，按當地 `AGENTS.md` 透過對應工具執行。

```sh
npm run build:frontend
npm run test:rebuild -- --maxWorkers=1 apps/web/src/beta-navigation.test.ts apps/web/src/beta-datetime.test.ts
npm run test:e2e:rebuild -- apps/web/tests/beta-activities.spec.ts apps/web/tests/beta-roster.spec.ts
```

編輯與取消另核對 `beta-management.spec.ts`、`activity-conditions.spec.ts` 及 `activity-lifecycle.spec.ts`。草稿管理另核對 `beta-drafts.spec.ts`、`activity-drafts.spec.ts`、`activity-publish.spec.ts` 及 `draft-navigation.spec.ts`。需要控制暫存高峰時，每份規格用獨立程序依序執行，保持原案例、斷言及期限。

快捷修改另核對 `beta-quick-edit.spec.ts`：同頁單欄位保存、空說明新增、時間與凌晨、關閉後恢復、隱藏原稿保護、版本衝突、原請求重試、已接受結果的重新讀取、儲存保全及權限變更。

報名焦點另核對 `beta-registration.spec.ts`：等待時轉移焦點、報名及退出的遺失回覆、備註明確拒絕後保留輸入、短視窗的快捷彈窗。`beta-activities.spec.ts` 與 `beta-roster.spec.ts` 保留原流程，另驗證確認、返回、成功及重試的焦點。

[導航](../apps/web/src/beta-navigation.test.ts)與[時間](../apps/web/src/beta-datetime.test.ts)測試覆蓋模組顯隱和日期運算。[活動](../apps/web/tests/beta-activities.spec.ts)與[名冊](../apps/web/tests/beta-roster.spec.ts)測試覆蓋主要操作。變更共用程式時依影響補跑原版、契約與 API 測試。

| 人工核對 | 通過條件 |
| --- | --- |
| 320、390、1440px，淺色及深色 | 長標題、不同發起人、無頭像、滿額和候補皆可辨識，無水平溢出。浮層不被裁切 |
| 滑鼠、鍵盤、觸控 | 人數緊跟在頭像右側，滑過卡片時頭像間距保持固定。Tab 可抵達操作，Escape 可取消未套用選擇，焦點回原處 |
| 正常與減少動態效果 | 同日多張卡依序入場，`.card.moving` 和 `.sheet.info.moving` 雙向銜接。返回第六張卡也保持位置。減少動態效果時仍可順利返回 |
| 失敗與身份切換 | 無權限不洩漏名冊，切帳號不殘留舊資料。弱網下不重複提交、不丟稿，錯誤旁可恢復 |
| 新舊並行 | 首頁入口與切回正常。對照相同活動的時間、名額、費用、報名結果和限制 |

## 發起人管理

使用者已確認以下入口與互動方向。「我發起的」、草稿、已發布活動的編輯和取消均已正式發布；版本與驗證見[發布紀錄](releases/2026-12-20-beta-integration.md)。

| 需求 | 入口與互動 |
| --- | --- |
| 我發起的活動 | 列表新增「我發起的」，以 `tab=hosted` 保留範圍；`tab=mine` 繼續表示已報名 |
| 活動草稿 | 固定入口 `/beta/activities/drafts`，從列表與發起頁抵達；沿用原版草稿與恢復規則 |
| 編輯 | 詳情依既有權限顯示「編輯」，進 `/beta/activities/:id/edit`，共用發起表單與既有安排邏輯 |
| 常用修改 | 標題、時間、地點、說明旁直接開小彈窗；保存、關閉和重新核對都留在詳情，不增加導航層級 |
| 取消 | 在詳情以 BetaDialog 確認，呈現實際影響；沿用名冊、結算、通知及原請求重試，不另做管理儀表板 |

每次按狀態與權限處理一個完整流程，保留原版入口。音樂、番劇與遊戲維持平級，核心仍是簡潔高效的報名工具。

交接時更新本頁的實際路由、驗證範圍和剩餘問題。視覺決策寫入設計規範，發布結果記在[發布紀錄](releases/)。只更新文件時發布範圍為 `none`。

### 可直接交給下一個 Agent

> 請先讀 AGENTS.md、docs/beta-handoff.md、docs/beta-design.md 和 docs/beta-form-controls.md，跑本機預覽並重現這次要改的操作。沿用現有 Beta 活動頁的設計、Base UI 元件與整卡轉場，保留原版業務規則和新舊並行。只處理這次指定的範圍。完成後回報改動、桌機與手機驗證、資料來源、尚未驗證項目和發布範圍。


## 載入骨架與更新提示

後續外觀修正範圍為 `web`（frontend）。`PageLoading` 按 Beta 路徑顯示主題骨架，首次 HTML 也選擇 Beta 版；帳號、群資格與頁面下載保持相同外觀。`BetaShell` 內呈現 PWA 更新／離線提示，不再在頁面外掛舊版 WarningNotice。原更新版本核對、草稿保全、手動啟用、其他分頁與重試協議保持。

實作入口為 `page-loading-content.tsx`、`beta-loading.css`、`initial-shell.ts` 及 `pwa.tsx`。`page-loading.tsx` 保留輕量下載邊界；toast 及帳號 scope 清除監聽保持常駐，離線保存失敗不依賴另一次 bundle 下載。新增 `beta-loading.spec.ts` 與 `pwa.spec.ts` 的 Beta 更新案例，保留舊載入、PWA 及操作提示案例。私人驗證與本機產物索引為主目錄 `artifacts/private/beta-feedback-20261222`；本輪只更新 5101 預覽，沿用原清理副本、查看身份及本機修改。


本輪前端建置、型別及 HTTP 檢查、15 個單元案例和 64 個瀏覽器案例通過。首次骨架 CSS 為 3855 bytes，保留 4000 bytes 的原檢查；首次 CSS gzip 34,800 bytes，保留 35,000 bytes 的原門檻。涵蓋 320／390／768／1440px 的明暗 Beta 載入、12 種舊框架大小／密度、未知保存結果、toast 焦點與帳號隔離、原 PWA 及 Beta 更新／草稿保全。

原固定前端另獨立重現三個過時測試期待：入口確認已先於舊 Layout、分房 contracts 與頁面共用檔名前綴，以及頁面恢復文案已更新。修正測試定位並比較共用框架，保留全部來源／失敗結果；不改動原入口行為或業務輸入。初期建置預算失敗、首次 40 通過／23 失敗及後續 56 通過／8 失敗均保持原結果，最後完整 64 通過另存。


2026-12-22 骨架修正階段的 5101 前端來源為 `d8040c735d7fab769ce4ec73b6ad20d47bdc98b8`。用原 2026-12-21 19:01:51（台北時間）的清理副本與保留身份唯讀核對使用者正在查看的番劇詳情，首次骨架、入口確認與八種尺寸／主題檢查通過；20 張業務表摘要一致。其他預覽保持，未合併、推送或正式部署。

以下為當時的浮動提示紀錄，現行本機樣式見[設計規範](beta-design.md#載入與更新提示)。當時修正的範圍為 `web`（frontend），2026-12-22 當時的 5101 前端來源為 `d92f8937af39fae548fb7218971a6657969b6a93`。更新／離線提示固定在右下角，不占正文高度；手機避開底部導航與保存列，空白區不攔截操作。提示放在 `main` 外，避免頁面轉場改變固定定位。21 個 PWA／操作提示瀏覽器案例通過，更新前後的頁首、正文、標題及頁面高度相同；手動更新、失敗重試及其他分頁草稿保全保持。活動列表使用相同清理副本與身份，模擬離線元件版本訊息僅在隔離瀏覽器生效，320／390／768／1440px 的明暗主題共 8 項核對通過，20 張業務表摘要未變。私人來源、驗證及被取代產物的還原索引位於主目錄 `artifacts/private/beta-floating-update-20261222`。未合併、推送或正式部署。

## 預設入口與活動管理模式

首頁、舊連結與明確切回舊版的選擇，統一由 `preferredUiTarget` 判斷。修改轉址時同步測試主程式尚未下載的首屏。卡片依活動已確認人數預留頭像位置，按名冊位置由後往前挑選，略過已展示的發起人頭像，保留名冊原有排序。

Beta 頭像選單只為群管理員顯示「管理模式」。預設關閉，按分頁、帳號和群保存選擇。普通模式仍可管理自己發起的活動。核對實際發起者用個人活動的 `isOrganizer`，權限欄位 `isOwner` 也可能代表群管理員。此選擇只控制介面，伺服器仍須逐次授權。新增操作要同時檢查活動詳情、直接連結及重新載入，並保留參與者自己的報名和同行操作。

回歸入口包括 `beta-default-entry.spec.ts`、`beta-loading.spec.ts`、`beta-roster.spec.ts` 和 `beta-card-faces.test.ts`。成分彈窗的人員資訊與關閉鍵共用標頭，避免另行絕對定位。
