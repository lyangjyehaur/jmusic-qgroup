# 原群 runtime 與外部讀取延續

發布範圍 `both`，本輪僅本機修改、提交與隔離驗證；沒有推送、合入 main、部署、正式資料寫入或 QQ 投遞。線上版本仍沿用 2026-12-13 04:27:45.889588（Asia/Taipei）的唯讀核對：web／bot 固定 `4563395fff44e62e88a6292f73377dd904b68328`、schema19。以下本機候選不能當成實際線上版本。

## 最新回歸及受控原群對照

固定 `9abc1ac03f65dbee299e2b1ef73abdbe46f7d150` 的完整回歸已收齊：**399 檔／6,483 項，6,476 pass／7 fail／0 pending**。`bounded-stage-tody4o2u` 保留完整 JSON／log、開始與結束的全部 2,786 tracked blobs／mode 核對，以及 520 檔失敗 temp 的實際還原引用。7 個失敗是 4 個 HTTP source-pin drift、2 個原 5 秒 timeout、1 個前階段 schema20 正常接線完成後仍期待拒絕的過期測試；這輪保持失敗，不能被指定重驗改記為通過。

逐項複核 delivery contract、offline migration、group schema 與 database exports 的來源變化後更新 4 份審核摘要，並將 2 份新增 original-outbox helper 納入實際依賴引用。身份模式、必要 headers、CSRF／group scope 及 `domainAuthorizationComplete:false` 均保持。schema20 啟動案例改驗證目前 app 的有效群政策、原待送 rows／設定完全不变、外部發送 0 次；unsupported schema、sending／recovery 拒絕仍保留。

修改後 10 檔 **151 項全部通過**，包含原 2 個 timeout 案例，未提高原期限。新案例首次將初始 revision 誤寫為 1，其 150 pass／1 fail 保留；改為原 fixture 的 revision 0 後通過。第一個私人 wrapper 選到不存在的測試檔也保持失敗，沒有記成應用測試失敗。指定重驗以全部 tracked 內容／mode 的固定摘要及開始／結束核對保全，不能取代新的完整回歸。失敗保全改動後再重驗 3 檔／22 項通過；兩套 TypeScript 型別、451 HTTP 與 227 browser 契約檢查通過。完整 full JSON／log 另以相鄰 `.packed.json` 保留全部原 bytes／SHA 與 metadata；旧讀取入口先按 `restoreCommand` 還原，用後 `retire`，原 full failure 不變。group-dispatch 測試資料另移至有界 stage，失敗保留原 fixture／bundle，成功才清除；較早 startup assertion 失敗的 afterEach 曾清除 synthetic DB，其原 payload 本機已不可還原，原 report／log 與限制保持。

沿用 2026-12-13 04:23:30.177439（Asia/Taipei）的同一 118 檔清理副本：帳號／QQ 授權 15 項、26,275 比較／0 偏差；嚴格 PIN／QQ 在途 21 項、15,929 比較／0 偏差。涵蓋全部合格帳號的 session、pending／verified QQ、新／既有帳號、binding、取消、expiry、另一瀏覽器、provider refusal、CSRF／origin，以及 visitor／member／existing-account actor 的 pending→attached→verified→authorized→completed、revision 改變與晚到回應。使用完整 HTTP 與原 109 表欄位／rowid／exact integer／排序，沒有正式 credentials 或真待處理 token。PIN v1 的 21 項原測試全通過，但 wrapper 比較 keyword 錯誤而 exit1；原失敗保持，v2 修正後的 stage 為 `bounded-stage-p8qzry80`。

同副本的固定原版 bot 對照 `bounded-stage-8xmu3bzb`：1,105 回覆／244 aliases、1,216 通知／494 enqueues、481 delivery results／481 完整模擬 QQ POST bodies、1 個投票 announcement／4 個 welcome outputs，全部 0 差異。相關 snapshot 使用前實際還原、核對全部 118 檔後立即退役。這不是完整 B01–B15、真 QQ 發送或正式 native 切換；outbox 29 場景／69 步的固定模組結果見[專項紀錄](multi-group-original-outbox-progress-20261213.md)。

`releaseEligible:false`、`fullOriginalAcceptanceComplete:false` 保持。最新完整回歸、全部原群操作、browser／PWA／草稿、真在途狀態切換保全、Linux native ownership／版本組合及含新寫入回退仍阻擋正式發布。

## 群網站組裝及原群名通知

`588b435` 將完整群網站組裝移至正式來源 `apps/api/src/group-application.ts`，testsupport 只保留 re-export；當時正式 native 啟動入口尚未接入 schema20。下面另記錄本輪補上的啟動接線，組裝及啟動測試不等於可發布。

`2194c106cef2165b29aacba04b8afab7e38baca6` 接回原群名 webhook。以不可變 original migration source 固定原群，保留既有設定、v1 state、fingerprint、完整簽名 body／headers、ACK、pending、retry 及 restart；群停用、來源變動或 recovery 阻擋投遞而保留 pending。相關 18 項單元測試及 runtime 型別檢查通過。

沿用 2026-12-13 04:23:30.177439（Asia/Taipei）的最新清理一致性副本，直接從固定正式提交取出原 webhook 來源，以同初態、時間、輸入及設定對照候選，3 項／2,220 次比較／0 偏差。包含 20 次 raw state bytes、20 次完整簽名請求及 2,180 次原業務表 columns／rowid／順序比較；全部外部投遞停用。原兩輪 guard／timeout 失敗保留，成功的新私人 verifier 使用串流壓縮觀測；來源及 snapshot 展開核對後退役，沒有改寫原失敗。私人 `original-name-latest-20261213-v1/independent-evidence-check-v1.json` 已獨立核對。

## 原公開 API

候選 `d7e873ade3990566d51cac7b2438ddb5ad7e4acf` 保留原 `/api/public/v1` 入口與原金鑰。金鑰只授權不可變原群；list、summary、participants、room plans／settlements 查詢均限原群，完整 response、排序、計算及 readonly transaction 保持。原入口位於與舊 app 相同的 root 註冊層，保留 OPTIONS、認證、method、recovery 的先後及全部 headers；其他群不能由舊金鑰或 group hint 擴權。28 項相關單元測試及最新 runtime 型別檢查通過。

同一最新副本對照固定正式 API oracle，驗證全部 39 個實際活動的 detail／participants／rooms，以及 list、sorting、counts、filters、pagination、query errors、HEAD／POST／OPTIONS、原 key rotation、backend authorization 與 recovery 順序。全部原業務表 109 張的全部 columns、rowid、排序逐次比較，HTTP status、原 body 字串及所有 headers 直接比對；沒有忽略 Date 或正規化 response。

第一輪 117 個 HTTP／12,862 個表投影沒有偏差，但單一新私人案例超時，原結果保持失敗；其 finalization 因同時進行的無關維護修改觸發全 checkout guard，另保留具體補充紀錄。第二輪以更小案例批次維持原期限與所有檢查，原群單群情境 5 個案例通過；第二群案例因私人 verifier 漏匯入 `groupOwnedTables`，把第二群新增的 bot settings 也當原群比較，整輪仍保持失敗。

補上正式的分類來源後只獨立重驗該第二群案例：1 pass、5 pending，沒有冒稱整套再次通過。第二輪原群單群 5 個案例採全部原資料表投影，不會漏掉當時沒有第二群的任何 rows；其原成功觀測與修正後的外群隔離案例合計 6 個選定案例、17,154 次比較（150 次完整 HTTP／17,004 次原表投影）、0 偏差。獨立逐筆核對摘要、gzip 觀測、report 與原 failure，詳見私人 `original-public-latest-20261213-v1/independent-evidence-check-v1.json`。snapshot 118 檔 bytes／metadata 核對後立即退役，沒有新來源或依賴副本。

## 完整回歸及發布門檻

較早固定候選 `949943b24a2a30003db5b79e67ace8003d9a7420` 的完整回歸終態為 392 個測試檔、6,448 項：6,440 pass、8 fail、0 pending。原 8 個 failure 及保全限制保持：capture rollback 3、capture snapshot 4、rooms 1。137 項指定重驗在新的短 temp／worker-only native HTTP clock 條件下通過，沒有改原 assertions／timeouts，也不能把原 full regression 改記通過。最新 `d7e873a` 尚未完成完整回歸。第一個 capture 子程序曾被中止，原 fixture 未先完整保全而由 afterEach 清除，其原 payload 本機已不可逐 byte 還原；保全的編譯快取不能冒充原 capture fixture。這項限制及原失敗保持。

原登入／PIN／裝置／草稿既有 124 項／120,986 次指定對照保留，詳見[授權進度](multi-group-original-authorization-progress-20261213.md)；本輪新增公開 API 與 webhook 成果不取代 browser／PWA storage、全部原管理者維運及 bot B01–B15 驗收。

## 正常入口的群資料庫接線

本輪 `openRuntimeStorage` 從實際資料庫選擇 single／group 組裝。服務預設只開啟已存在且版本、baseline、lineage 及 recovery 狀態合格的資料庫；不在啟動時遷移 schema20。開發入口保留原 schema19 的初始化／升級行為。原 `openServiceDatabase` 及 `createApp` 的 unscoped 拒絕條件保持，不能用它們直接操作群資料庫。

網站正常 `start.ts` 接入群組裝及已存在的 `createGroupRetainedErasureJournal`，沿用原環境設定、來源 metadata、前端及 provider 設定，沒有新增要求原使用者選群的開關。Production 仍要求固定來源、前端與 imgproxy 設定、保留的刪除權威及 checkpoint；Linux flock 的正式排他控制保持。本機 macOS 沒有冒充完成 Linux production 成套啟動。

bot 的正常 maintenance worker 也接入相同資料庫選擇；只按目前 app 的有效綁定記錄群的 deployment／observations，不以單一部署群設定創建綁定，不更新其他 app 的群 runtime，也不領取或重播未知 sending 工作。仍缺少 binding／契約的原 pending 工作保持原樣，這是尚未完成的交接缺口，不能把 worker 能啟動當作 bot 全部功能已保全。

正常網站 bundle 與實際 bot worker／loopback 平台的 2 檔 14 項測試通過，涵蓋 schema19／20 的原 cookie、原網站入口、公開 API、schema20 的通知與命令回覆、正常停止，以及不確定投遞在任何平台請求前拒絕。網站 runtime bundle 的 metafile 已檢查沒有 testsupport／test 來源。這些是最小隔離資料的啟動測試，不取代最新實際副本的逐項全功能对照；不是正式 QQ 投遞或完整發布包驗證。

首次啟動相關 4 檔 22 項驗證有 4 項新 fixture 違反 outbox 必須指定 event／poll 的既有約束；只修正測試資料，沒有放寬資料庫約束。下一輪 6 檔 36 項仍為 33 pass／3 fail：4 個 startup／storage／maintenance 檔共 22 項通過，兩項新網站測試因 bundle 位於外部 temp 而找不到依賴，另一項 bot 測試在平台收件後過早檢查本機 sent。修正 bundle 所在位置與精確終態等待後，只重驗這 2 檔，14 項全通過。所有原輪次仍保持失敗，不拼成單次完整回歸通過。

第一個 bot 測試的既有 afterEach 曾刪除失敗的 synthetic DB，原 payload 本機已不可逐 byte 還原；結果及診斷仍保留，不宣稱全部失敗輸入已保全。現已讓該 lifecycle suite 的 workspace 輸出進入有界 stage，失敗時保留整個資料／bundle 樹，成功整輪才清除。其他新失敗 temp 由 runner 保留逐檔可還原引用，沒有刪除原 failure 以取得通過。

runtime 型別檢查通過；完整 rebuild 型別檢查首次指出先前 public API 測試的 headers 陣列型別問題，加上明確的 `Record<string,string>[]` 後通過，同一測試檔 4 項也再次通過。沒有改測試值、斷言或原回應。HTTP 契約檢查首次拒絕較早 webhook／public 修改及本輪共用核心的 5 個來源摘要漂移；逐項 review 後更新這些 pins，另納入正式群組裝、原服務 sealed sources 及 startup／storage 來源。451 HTTP operations／227 browser bindings 通過；identity modes、必要 headers、`requireAllOperations`、`permissionBindingsComplete:false` 及全部未完成門檻保持。

固定應用提交 `e95e793b80f082a52f42dc8558f8f0ba88fad260` 的完整 API／bot 建置通過，共 17 個執行檔與 chunks，原 runtime test-only／dispatch eager-source 檢查保持。從乾淨實際 checkout 建置，只把 `.rebuild-dist` 輸出導向有界 stage，沒有來源或依賴副本；核對逐檔 bytes／SHA／mode 後立即退役可重建輸出，保留完整 manifest。這是本機建置，不是正式發布包或 Linux production 成套啟動證明。

第一輪使用來源 symlink 的私人建置因 esbuild metafile 入口路徑不同而被原 dispatch 檢查拒絕；其原 failure、command log、來源提交及完整輸出 manifest 保持。已確認這批半成品沒有實際執行、業務輸入、正式或回退用途，核對所有 bytes／SHA／mode 與無 open files 後退役 payload，另保留明確紀錄。本機沒有該原 payload 或可還原壓縮包；固定 Git 來源可重新建置，但未證明新建置逐 byte 等於原失敗輸出，不能冒稱壓縮保全。

另直接核對固定正式 `4563395fff44e62e88a6292f73377dd904b68328` 的 `bot-delivery-rules.ts`：原版本也會跳過尚未啟用的 private 通知，錯誤文字相同。這不能被誤列成必須新增真正私訊投遞的功能缺失；原 private 入列、顯示與 retry／skip 語意仍須逐項對照。

原 outbox payload 的安全交接、pending／retry／不確定投遞、有效在途授權的正式遷移、新舊實際版本組合與含新寫入的切換／回退尚未全部驗證。`fullOriginalAcceptanceComplete:false`、`permissionBindingsComplete:false`、`releaseEligible:false` 保持；任何偏差或未驗證項目仍阻擋正式切換。
