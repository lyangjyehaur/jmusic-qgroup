# 原群 runtime 與外部讀取延續

發布範圍 `both`，本輪僅本機修改、提交與隔離驗證；沒有推送、合入 main、部署、正式資料寫入或 QQ 投遞。線上版本仍沿用 2026-12-13 04:27:45.889588（Asia/Taipei）的唯讀核對：web／bot 固定 `4563395fff44e62e88a6292f73377dd904b68328`、schema19。以下本機候選不能當成實際線上版本。

## 群網站組裝及原群名通知

`588b435` 將完整群網站組裝移至正式來源 `apps/api/src/group-application.ts`，testsupport 只保留 re-export；正式 native 啟動入口尚未接入 schema20，不能把組裝存在當成已可發布。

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

正式 API／bot startup 仍拒絕 schema20；原 outbox payload 的安全交接、私訊、pending／retry／不確定投遞、有效在途授權的正式遷移、新舊實際版本組合與含新寫入的切換／回退尚未全部驗證。`fullOriginalAcceptanceComplete:false`、`permissionBindingsComplete:false`、`releaseEligible:false` 保持；任何偏差或未驗證項目仍阻擋正式切換。
