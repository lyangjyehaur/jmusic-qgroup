# 接手 Beta

**目前範圍是活動列表、發起活動、活動詳情與報名。** 這四個流程已經上線，原版並行。先重現使用者提到的操作，再改對應畫面。未確認的新功能留在原版，避免把整個網站一次搬進 Beta。

本輪已確認先開發登入、QQ 授權確認、成分設定及訪問攔截／帳號黑名單提示。這些修改已在 `codex/beta-access-login` 完成開發與本機核對，尚未發布；正式站仍以實際發布紀錄為準。變更範圍是 `web`（`frontend`）。

本輪型別檢查、前端建置、原載入預算、17 個單元案例與分批 91 個瀏覽器案例通過。資料來源、原失敗保全與尚未涵蓋的正式授權／投遞見[開發紀錄](beta-access-development.md)。

接續開發的「我發起的」與草稿在 `codex/beta-hosted-drafts`，仍未整合或發布；新增只讀發起者標記，範圍為 `web`（frontend、api）。完整建置、49 個單元／API 案例及分批 45 個瀏覽器案例通過，已用清理一致性副本核對活動集合與返回操作。路由及相容性見[草稿管理開發紀錄](beta-hosted-drafts-development.md)。

已發布活動的編輯與取消接續在 `codex/beta-edit-cancel`，沿用上述本機版本；範圍為 `web`（frontend），未整合或發布。詳情依現有權限提供「編輯活動」及「取消活動」，共用原版安排與生命週期控制器。驗證及資料範圍見[編輯與取消開發紀錄](beta-edit-cancel-development.md)。

標題、時間、地點與說明另提供詳情旁的快捷修改；只打開當前欄位的 BetaDialog，保存後留在詳情並返回原按鈕焦點。時間沿用原日期、凌晨、時長與期限規則；需要重新確認的變更在彈窗直接填原因。與完整編輯共用原稿及保存控制器，其他欄位有本機修改時先核對完整原稿。仍為上述分支的本機 `web`（frontend）開發，見[快捷修改紀錄](beta-quick-edit-development.md)。

手機體驗收尾在 `codex/beta-mobile-polish`，接續上述未整合版本。這輪只修報名、候補、備註與退出的焦點和結果提示，核對列表、快捷修改及短視窗；未新增名單管理、逐人選單或管理模式。使用者已確認低頻操作先留在原版，Beta 維持找活動、報名、發起及快捷修改的範圍。驗證與整合狀態見[手機收尾紀錄](beta-mobile-polish-development.md)。

使用者已收斂成分閱讀方案：現有名冊彈窗已列出共同喜好與全部其餘音樂成分，移除「查看完整成分」的多餘入口，不新增 `/beta/people/:id` 頁面。關閉後留在原活動並回到原參加者焦點，沿用原權限、載入與重試。方案及本機開發狀態見[成分彈窗收斂](beta-person-profile-plan.md)，本輪範圍 `web`（frontend）；尚未整合、推送或發布。

成分彈窗另區分共同喜好的「我」與「對方」程度，其他喜好標示對方，查看本人時只列自己的程度。原名冊 API 不含自己程度，沿用既有我的成分讀取按詞條 ID 配對；重試留在原彈窗，未新增 API 或路由。接續檢查與私人結果見上述收斂紀錄。

成分閱讀已改為輕量對照清單，移除共同喜好的整片色塊，以區段欄名、對齊的程度和四段強度標記區分雙方。手機窄屏名稱獨佔一行；沿用原 BetaDialog 與深淺色，未增加操作或改變資料行為。本輪仍屬尚未發布的 `web`（frontend）。

沒有自己的成分時，「保存成分」銜接 `/beta/welcome`，保存基礎成分後返回原活動並開啟原參加者的成分。定位使用活動 hash，關閉後清除；保留原查詢參數、列表来源與瀏覽器返回。設定頁沿用原保存、草稿、未知結果與重試；一般引導入口仍保留既有完成頁。範圍 `web`（frontend），未新增 API 或資料契約，私人驗證索引見 `artifacts/private/beta-roster-return-20261220`。

| 接手時想知道 | 先看 |
| --- | --- |
| 畫面和動效要做到什麼程度 | [設計規範](beta-design.md) · [表單控件](beta-form-controls.md) |
| 如何跑起來 | [本機啟動](../README.md#本機啟動) · [本機回歸](#本機回歸) |
| 哪一版可以拿來對照 | [2026-12-17 首頁入口與驗收](releases/2026-12-17-beta-entry.md) · [整卡轉場](releases/2026-12-17-beta-cards.md) · [日期與時間](releases/2026-12-17-beta-fields.md) · [導航](releases/2026-12-17-beta-ui.md) · [名冊](releases/2026-12-16-beta-roster.md) |
| 目前正式環境跑什麼 | [服務分布](service-map.md) · [發布紀錄](releases/) |

上述設計基準的前端提交為 `b748704d2ffea4631b2d561a1d15f79f886ba3d3`。可用 `git show b748704d2ffea4631b2d561a1d15f79f886ba3d3:apps/web/src/beta-activities.css` 查當時的樣式。繼續開發時從最新 `main` 建立新分支，保留其後已合入的修正。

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
| `/beta/activities` | 預設近期。`tab=mine` 為已報名，`tab=past` 為往期。`q` 保存搜尋詞 |
| `/beta/activities/new` | 發起活動。「活動草稿」進 Beta 草稿列表；保存草稿留在 Beta |
| `/beta/activities?tab=hosted` | 我發起的已發布活動，包含往期；`tab=mine` 繼續表示近期已報名 |
| `/beta/activities/drafts` | 已保存與本機草稿入口，原排序、分頁及存取權限 |
| `/beta/activities/drafts/:id/edit` | 共用原稿及安排邏輯，Beta 保存、發布、刪除與回執恢復 |
| `/beta/activities/:id` | 詳情、報名和名冊在同一頁；標題、時間、地點、說明依權限提供同頁快捷修改。`#participants` 定位名冊 |
| `/beta/activities/:id/edit` | 編輯已發布活動的安排；沿用原版本、修改原因、權限與原請求重試 |
| `/beta/login`、`/beta/register` | QQ 登入／綁定及依現有設定開放的名稱註冊。授權與隱私規則沿用原版 |
| `/beta/auth/confirm` | QQ 授權後確認或取消。後端回呼仍用原路徑，由前端銜接 Beta |
| `/beta/welcome` | 共用原版成分引導、找回與草稿。`returnTo` 保留原頁面的 query 和 hash |

「我發起的」、草稿與已發布編輯路由，以及登入／歡迎路由尚未上線；發起頁的 Beta 草稿銜接也只在本機完成。群資格與帳號黑名單保留在被攔截的原網址，以 BetaShell 顯示原因與恢復操作，解除後回到同一網址。帳號黑名單優先於群資格。成分最低要求仍依現有設定生效。

從列表前往詳情或發起頁，傳遞 `state.betaFrom`。當 [BetaBack](../apps/web/src/beta-shell.tsx) 確認來源符合預期，才回上一筆歷史，否則 replace 到活動列表。保留列表的 `location.key`、捲動位置、連結焦點與查詢參數。Beta 登入後的成分引導留在 `/beta/welcome`，找回舊成分暫沿用 `/me/music/recover`，完成後回到 Beta 引導與原目的地。對話框只處理當前選擇，關閉後回到觸發處，不增加一層空頁。

### 預留導航

[BetaShell](../apps/web/src/beta-shell.tsx) 已有桌面和手機導航。`betaNavigation(['activities'])` 只有一個入口，正常情況看不到主導航。當至少兩個主入口可用時才顯示。詳情與發起用 `focusPage` 收起導航。

| 主入口 | 路徑與開放條件 |
| --- | --- |
| 活動 | `/beta/activities`，已開放 |
| 興趣 | 音樂 `/beta/interests/music`、番劇 `/beta/interests/anime`、未來可能加入的遊戲 `/beta/interests/games` **同級**。直接進第一個可用分類，有兩個以上才顯示分類列 |
| 同好 | 預留 `/beta/people` |
| 我的 | 預留 `/beta/me` |

後三項是導航規劃。等對應頁面和返回流程完成後才啟用。興趣不依賴音樂先上線。新增模組時沿用同一個 `/beta` 命名空間，避免空白佔位頁和多一層入口選單。

## 依問題找程式

| 問題 | 先查這裡 | 保留的行為 |
| --- | --- | --- |
| 卡片、時間軸、狀態或返回 | [Timeline、Card、Badge、Detail](../apps/web/src/beta-activities.tsx) · [樣式](../apps/web/src/beta-activities.css) | 卡片用實際發起人頭像。整卡可點，返回不重播入場 |
| 日期、時段、發起表單 | [BetaComposer](../apps/web/src/beta-composer.tsx) · [排程](../apps/web/src/activity-schedule.ts) | 原版欄位與連動，Beta 控件，分鐘精度和凌晨歸屬 |
| 草稿、離開與發布 | [BetaCreate、Editor](../apps/web/src/activity-drafts.tsx) · [離開確認](../apps/web/src/draft-navigation.tsx) | 捨棄本機草稿不刪伺服器草稿。回應不明時以原請求重試，不重複發布 |
| 編輯與取消 | [快捷修改](../apps/web/src/beta-quick-arrangement.tsx) · [編輯入口](../apps/web/src/beta-edit-activity.tsx) · [詳情管理](../apps/web/src/beta-activity-management.tsx) · [生命週期控制器](../apps/web/src/activity-lifecycle.tsx) | 原安排版本、重新確認及取消的名冊／帳務／通知語意；結果未知時仍可重試原請求 |
| 報名、候補、備註、退出 | [BetaRegistration](../apps/web/src/activity-registration.tsx) · [名冊契約](roster-contract.md) | 共用現有權限及提交邏輯，依本人狀態更新。核對原版路徑也能用 |
| 名冊、成分和返回 | [BetaRoster](../apps/web/src/beta-roster.tsx) · [成分權限](music-access-policy.md) | 共同喜好優先，未獲准前不透露連結或私人資料 |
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
| 滑鼠、鍵盤、觸控 | 頭像展開不推動人數。Tab 可抵達操作，Escape 可取消未套用選擇，焦點回原處 |
| 正常與減少動態效果 | 同日多張卡依序入場，`.card.moving` 和 `.sheet.info.moving` 雙向銜接。返回第六張卡也保持位置。減少動態效果時仍可順利返回 |
| 失敗與身份切換 | 無權限不洩漏名冊，切帳號不殘留舊資料。弱網下不重複提交、不丟稿，錯誤旁可恢復 |
| 新舊並行 | 首頁入口與切回正常。對照相同活動的時間、名額、費用、報名結果和限制 |

## 發起人管理

使用者已確認以下入口與互動方向。「我發起的」、草稿、已發布活動的編輯和取消均已在本機開發；正式版以發布紀錄為準。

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
