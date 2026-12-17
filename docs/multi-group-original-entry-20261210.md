# 2026-12-10 原入口驗證

## 原草稿寫入、持久建立識別與完整流程

2026-12-11 完成原草稿四種命令及 `POST /api/v2/me/create-intents/view` 的本階段修復與對照。實際 raw 驗證運行來源為 `e1bd3d89af0c934efd28d66e231064e417fd2551`，最終來源 `ca595e551dbf997b1f77528098661d44c876a063` 只修正投票單元測試的完整收據欄位；2695個來源逐檔核對，應用來源不變，兩份完整SHA乾淨archive的17個新建置API／bot產物逐檔相同。前端未重建，這些是本機驗證產物，不是正式發布包。

四種命令共用原registrar，保留原入口、body／path解析、成分門檻、memberWrite、UUID及權限順序、20次限流、未encode的原draft path signature與外層receipt時間。原global `request_results`、group receipt／scope及typed activity operation在同一IMMEDIATE交易保存。重試核對原digest、scope、資料bytes與目前權限；不重新建立活動、不恢復撤銷grant、不要求重新加入群。遷移原有 `legacy_draft` linkage保持不可變，只在原frozen receipt、相同event及原signature可證明時承接。刪除保留pending／sending作廢與其他投遞狀態、payload／claim／retry／simulation bytes；發布保留原草稿及發布兩階段驗證、時計呼叫、owner同意及audit順序。

建立識別沿用原global key與完整input signature，先核對現在的target權限再處理內容改變；新建時保全原收據及群內alias，不能因更换UUID再建。查詢保持memberWrite先於body解析、40次限流、唯讀且沒有額外活動成分門檻；活動與投票的原missing、deleted、權限及結果驗證均保全。有效create UUID重試可找回已刪除活動，durable intent不能重新建立已刪除target，兩者差別保持。原合法帳號可建立自己的原群活動及以resource權限操作，不因此加入群或取得他群權限。

- 固定正式基準仍為 `4563395fff44e62e88a6292f73377dd904b68328`，使用 **2026-12-10 11:37:10.315049（Asia/Taipei）** 擷取的117檔清理一致性副本；本階段未刷新副本。78個實際帳號、33個活動、4個投票與109張原表投影；UUID、tokens與投遞工作是隔離副本中的受控資料，正式有效receipt／待送工作仍為0，不冒稱真待辦交接。
- 草稿首輪 **31,440觀測／260偏差**（31 HTTP、229資料投影），完整失敗原文保留。修復後同批 **31,440／31,440一致**（1356完整HTTP、30084原表投影），180次主要指令成功，涵蓋新寫入、重試、建立識別跨UUID、內容改變、結果GET、8份受控frozen receipts與restart。
- 補充完整流程 **16,707／16,707一致**（793完整HTTP、15914原表投影）：71個有成分資格的實際帳號完成建立、保存、發布、原生命周期移除、移除後UUID重試與intent拒絕重建，另驗證真正新建草稿的刪除及5種受控outbox狀態；286次主要指令成功。新draft remove仍拒絕已發布活動，成功移除走原生命周期入口。
- 原投票建立識別 **1169／1169一致**（624完整HTTP、545原表投影）：4個實際投票、78帳號及restart；312份受控frozen receipts不冒稱正式待找回資料。擁有者、他人、deleted與missing行為及查詢不改寫DB bytes均核對。
- 同一raw來源重驗生命周期38973、post-write331、4個結果GET1788、活動access25789、個人清除53489、管理刪除／RESET23885、其他收據1750、隱私3212、一般讀取／bot回覆／別名2662，全部一致。加上述三批，共 **201,195觀測／0偏差**。全部HTTP headers及原始body bytes比較，不做正規化；外部呼叫0。
- 最終乾淨archive相關 **12檔／246項單輪全通過**。涵蓋四命令、原及群內協議、缺少membership的合法resource操作、撤權／他群selector、global key衝突、原malformed JSON、20／40次限流、各必要INSERT／adoption的ABORT與silent IGNORE完整回滾。兩套型別、451 HTTP／227瀏覽器契約與error compiler通過。早期47／51的四項框架timeout拆成獨立案例；其後投票fixture先用了不存在的欄位、再缺少兩個必要收據欄位，皆保留失敗、修正測試資料後重驗，沒有放寬原產品契約。

metadata仍 **219／245、26缺失、0選項偏差**，退出1。management／consent與registration／preview寫入、3個invitation／claim／delegation preview及23個legacy check／inspect／retry入口、真native checkpoint、快取前端／草稿／真正OAuth、完整B01–B15及投遞者／binding／pending／retry／sending／uncertain／sent／simulated交接、實際版本組合、migration／cutover／rollback含後續寫入、最新完整回歸與最終刷新清理副本仍阻擋無感上線。先前367檔／5373項全套只屬f9949b49，不能冒用為本來源驗收。

私人證據為 `original-activity-draft-writes-fixed-v2-report.json`、`original-activity-draft-flow-fixed-v1-report.json`、`original-activity-poll-intent-fixed-v1-report.json`、`original-activity-draft-runtime-raw-v1-execution.json`、`original-activity-draft-stage-checks-v1.json` 與 `original-activity-draft-independent-verification-v1.json`。v33延續v32全部20765份證據及24份完整來源，再保存本階段3份完整來源；27 archives、所有先前失敗與副本均保留，完成證據的透明壓縮不改bytes／SHA／mode。實作 **both**、本文 **none**；未推送、合入main、部署、正式寫入或真QQ投遞。schema20 startup guard、256 MiB reserve、`permissionBindingsComplete:false`、`releaseEligible:false`、`allActivityWriteDomainsAccepted:false`及active goal保持。

## 原生命周期寫入、重試與收據保全

2026-12-11 固定運行來源 `4f4ad928b190d5aa039a4b8acc277980eed57fd6` 修復原 `POST /api/v2/activities/:id/lifecycle`。共用原registrar，沿用原path／body解析、memberWrite、目前活動授權、UUID、signature／receipt及revision順序；原成分門檻仍先於handler，限流保持每分鐘30次。不可偽造原群binding限定活動、角色、receipt與操作linkage，公開selector及他群admin不授予原群資格。只在真正新業務操作才取得group context，不因有效原收據重試要求重新加入群或補回已撤銷grant。

新操作成對保存原global `request_results`、group receipt與scope，使用原 `activity-lifecycle:` signature、response bytes與legacy stamp。frozen結果核對完整digest、scope、成對資料及目前權限後承接，不重做業務；原deleted remove只讓現任owner權限重試。adoption、typed linkage、業務、audit／notifications及receipt都在同一IMMEDIATE交易內，ABORT與silent IGNORE不得留下部分結果。原移除同時skip pending／sending，保留其他投遞狀態及payload、claim、retry與simulation紀錄；處理只限原群及原活動。此階段只完成生命周期寫入，其他原活動command domain仍未驗收。

- 與固定正式 `4563395fff44e62e88a6292f73377dd904b68328`、同一 **2026-12-10 11:37:10.315049（Asia/Taipei）** 117檔清理一致性副本對照，本階段沒有重新擷取。33個實際活動涵蓋pause、resume、formation、start、finish、cancel、archive、unarchive及remove；268次主要寫入成功，重試、內容衝突、結果GET、restart後結果及原109表投影均核對。另種入33筆相同受控frozen receipts及5種受控outbox狀態，包含原不再mutable時的重試。這些是disposable實際資料clone中的受控狀態，不是正式待恢復收據或待送工作。
- 修復前623c276來源同批 **38,973觀測／337偏差**，含33次HTTP與304次資料投影偏差；global receipt缺失、frozen replay與sending移除差異完整保留。修復後 **38,973／38,973一致、0偏差**，含 **1,586次完整HTTP／37,387次原表投影**，全部headers與原始body bytes比較，不正規化。前次單項新生命周期write／retry／restart的 **331觀測也全數一致**，原2次global receipt偏差已消除。
- 同一4f4ad928新來源重驗4個結果GET **1,788／1,788**、活動access／分享／複製 **25,789／25,789**、個人清除 **53,489／53,489**、管理個別刪除／RESET **23,885／23,885**、其他收據 **1,750／1,750**、隱私 **3,212／3,212**、一般讀取／bot公開回覆／別名 **2,662／2,662**，均0偏差。加生命周期與331項重驗，共 **151,879觀測一致**。metadata仍 **219／245、26缺失、0選項偏差**，退出1；入口盤點不等於完整功能驗收。
- 乾淨archive內相關 **8檔／132項單輪全部通過**，涵蓋撤權、resource delegate無需恢復membership、原admin／他群selector、global跨domain操作編號衝突、malformed結果、31次限流與各必要寫入ABORT／IGNORE完整回滾。兩套型別、451 HTTP／227瀏覽器契約及error compiler通過。完整SHA乾淨archive核對 **2,693 Git blobs／17全新API-Bot dist**及固定Node `v22.22.3`摘要；APFS copy-on-write獨立檔案，非hard link。前端未重建，非正式部署包。

獨立核對10輪script／log／report摘要、各批完整HTTP wire原文、摘要／長度、所有新來源blobs／dist及117檔副本；HEAD保留原entity headers並確認空body，不把其Content-Length當作實際body長度。初輪最小fixture誤刪membership／更新immutable linkage，以及adoption反例誤用已在migration承接的receipt，各自保留失敗後修正fixture；初輪型別及source pin檢查失敗亦保留。raw v1以固定revision7控制舊資料，遇原500後中止；v2保留原500完整跑完，v3使用下一個audit安全revision完成268次成功操作。獨立驗證v1錯用一般回應的長度檢查HEAD，v2按原HEAD語意核對，14份headers／body均與原版一致。沒有修改原始wire、產品權限、timeout或256 MiB磁碟保留門檻。

私人證據為 `original-activity-lifecycle-writes-fixed-v3-report.json`、`original-activity-lifecycle-writes-baseline-v3-report.json`、`original-activity-lifecycle-stage-checks-v1.json`、`original-activity-lifecycle-raw-v1-execution.json` 及 `original-activity-lifecycle-independent-verification-v2.json`。v32延續v31全部20,620筆證據及23份完整來源，再封存此次完整來源；所有先前失敗、資料副本與來源archive均保留。透明壓縮只處理已完成證據，原bytes／SHA／mode不變。

下一階段優先原draft寫入、持久create intent與view，再核對management／consent及registration／preview的原簽章、權限／解析順序、frozen重試與原子回滾。3個invitation／claim／delegation preview及23個legacy check／inspect／retry入口、真checkpoint、最新完整回歸、快取前端／草稿／真正OAuth、完整B01–B15與sender／binding／pending／retry／sending／uncertain／sent／simulated交接、實際版本組合、migration／cutover／rollback含後續寫入及最終刷新最新清理副本仍阻擋無感上線。367檔／5,373項全套仍只屬 `f9949b49b38e766484aa8e832fcd5d7ba9c50c41`。實作 **both**、本文件 **none**；未推送、合入main、部署、正式寫入或真QQ投遞，schema20 startup guard、`permissionBindingsComplete:false`、`releaseEligible:false`及active goal保持。

## 原 bot 管理、提醒狀態與既有管理重驗階段

固定運行候選 `e37df64b71c88c2e9092b459f9e0f2ad9ec21d16`，承接 `16b17018506afedbe6a71d9c6a1db5ad83272576` 的原 bot 管理實作。實作按 `both` 評估，本文範圍 `none`。只有本機提交、隔離驗證及固定來源建置；未推送、合入 main、部署、正式寫入或 QQ 投遞。schema 20 正式 startup guard、`permissionBindingsComplete:false` 與 `releaseEligible:false` 保持。

三個原入口 `GET /admin/bot`、`POST /admin/bot` 與 `POST /admin/bot/preview` 共用原 registrar，由不可變原群／精確 DB／request binding 選定 policy、history、runtime、實際 QQ 觀測及 ignore 紀錄。保留原帳號／救援授權、驗證順序、設定／回執版本、模板、原網址、限流與 HEAD 選項。遷移複製原 runtime／觀測資料，不自動授予 QQ binding；其他群 active 或 disabled binding 已擁有的目的群都不能被原設定覆寫。

沿用 **2026-12-10 11:37:10.315049（Asia/Taipei）** 清理一致性副本，117 份 DB／ledger／媒體摘要前後核對，正式基準仍為 `4563395fff44e62e88a6292f73377dd904b68328`。候選只有原群。所有新 raw 對照直接載入乾淨 archive，開始及結束核對 2,667 份來源；完整回應 bytes、全部 headers、相同輸入／時間／來源地址及原表投影均比較，沒有正規化、補群標頭或外部呼叫。

- Bot 管理 **78 帳號、139 情境、17,646 個觀測全部一致**。涵蓋 17 種預覽、20 組設定修改、save／revert／no-op、重試／衝突／較新版本後重試、查回、帳號／訪客／新舊救援 cookie、錯誤輸入與拒絕。成功分支明確核對 119 次預覽、140 次設定寫入、140 次重試、7 次 revert、7 次 no-op 及 32 次提醒設定修改均為 200。
- 本副本原 `bot_runtime` 為空，原管理 GET 回傳 400；候選曾因空 runtime 解參照回傳 500，已修正為保留原空目標 fallback 與同樣的 400，不建立假 runtime 或修補副本。194 次 GET 拒絕明確保全；合法設定輸入以隔離原 DB inspection 取得，不把 inspection 算成成功 GET。具有 runtime 的成功 GET 另由成對最小資料測試核對。
- 原副本 bot-enabled 且 scheduled／ongoing 活動為 0。提醒驗證只在隔離副本啟用 **4 個實際未來公開活動**，另放入 **224 個受控 pending／sending／sent／simulated／unknown／private 待辦**，不是正式待送資料。目標／種類／schedule／pacing 修改的 outbox 投影、名冊、模板、URL、按鈕、dedupe 與時間一致。已送出／模擬／不確定狀態保持；原版特定 schedule 變更會作廢 pending 私訊提醒，**20 次原作廢結果**亦精確保全。
- 25 次本機原 API 設定建立歷史，1 個有效切換前 acknowledgement 及舊救援 cookie 在本機副本產生後遷移，重試不重新排程；不能冒稱正式憑證或實際待辦交接。已關閉帳號的提醒另有成對邊界測試：原 tombstone 與歷史報名名稱不同時保留 tombstone，fallback 只限原群名冊與實際 privacy request，不讀取其他活動帳號的全域暱稱。本副本沒有已關閉帳號，該案例為最小隔離資料。
- 相同 `e37df64`／同一 archive 重驗原管理登入與設定 **123 情境／14,459 觀測**及原名冊／角色／備註 **276 情境／35,171 觀測**，全部一致，成功 status、原 body／headers／cookie／回執與 109 張原表投影保持。
- 最終相關回歸 **11 檔／135 項**、rebuild／runtime 型別、**451 個 HTTP 操作、227 個瀏覽器綁定檔案**通過。乾淨完整 SHA archive **2,667 Git blobs／17 個全新 API-Bot dist**及固定 Node `v22.22.3`／exe 摘要核對。前端來源未變、未重建；這是本機來源檢查點，不是正式發布包，最新候選完整回歸未完成。
- 原網址完整 HTTP v9 **2,659／2,662 一致，剩餘 3 偏差**：member／visitor 的 `/admin/backups` 2 筆與 `/me/profile` 1 筆。Bot 管理的 3 筆 raw 偏差已消除，其他一般讀取、活動、session、公開 bot／別名保持一致；讀取不改寫兩份 DB。options v10 **196／245 一致、49 缺失、既有選項偏差 0**；只新增一個先前缺失的 metadata operation，其餘 bot operation 先前已存在，不能把三個行為修正當成三個缺失入口消除。兩個盤點仍退出 1。

全部失敗保留：初次 paired 測試漏 reminder roster、兩個 binding fixture 漏 provider、nullable-message 型別失敗；缺少 runtime 的 raw v1 中止 **3,174 觀測／1 偏差**，固定 archive probe 也重現，workspace alias 假說已排除；v2 中止 **9,518 觀測／0 偏差**，驗證器錯把訪客原 401 預期為 403；關閉帳號提醒 paired 測試 **12／13 通過、1 偏差**，修正 tombstone fallback 後通過；完整 raw v3 **17,594／17,614 一致、20 個 private-frozen 斷言失敗**，原 HTTP／outbox 投影其實相同，原作廢語意由 v4 全套重驗；總盤點首個 runner 的相對 native preload 不能解析，未開始對照，改用絕對路徑重驗。原始紀錄未覆寫，不改記成功。

新建原通知仍保留原 pending intent bytes，**尚無 verified group delivery contract**；目前 verified sender 不會領取。真正 sender／binding adoption、舊 pending／retry／sending／uncertain／sent／simulated 交接、全部 B01–B15／回呼與版本組合仍阻擋切換。備份救援／schema 19 與 legacy 歷史／匯出、profile／appearance／privacy、49 個缺失原操作、其餘寫入／舊 API／瀏覽器與快取草稿，以及最新完整回歸／升級回退也須逐項完成。

實作評估範圍 `both`，本文範圍 `none`。本輪只有本機分支修改、隔離驗證與唯讀來源核對；沒有推送、合入 main、部署、正式寫入或 QQ 投遞。原群全部操作一致仍未達成，schema 20 正式 startup guard 與 `releaseEligible:false` 保持。

## 已整合版本的完整回歸

完整 v7 於 **2026-12-10 13:23:24（Asia/Taipei）** 結束，固定主樹 `72d08cf2700edb42410592dd79ba0884e8f59290`，運行來源 `bcbba2798850a71b489bb4d02072b37b8d935400`；兩者僅有文件差異。原 `vitest.rebuild.config.ts`、單 worker、原 timeout／斷言，**357 檔、5,247 項全部通過**，3,020.26 秒，退出碼 0。來源與乾淨狀態前後一致。

這輪包含已整合的 Bot、finance、claim 與原認領設定 proof 修正，尚不包含下面的新原入口修改。先前 v6 的兩項失敗保留。完整 v7 期間只有輕量 Git／來源盤點與原 HTTP options metadata 擷取／核對，沒有並行重型檢查；下一輪依賴副本與測試在 v7 結束後才啟動。

## 原入口修改與固定來源

新分支 `codex/multi-group-original-entry` 從最新 `origin/main` 建立，再整合已驗證的本機功能提交。第一版入口候選固定為 `4762fd03981f4cf8999b0229e87eab8dd52a9deb`，本頁後續登入階段候選固定為 `dd3319670a750dfc20a5de8be272a97fefc7ba2f`；尚未整合回主樹。

- 由不可變 `rebuild_v2` 遷移來源選定原群，不猜群數、群名、QQ 或任意會員群。相同輸入／回應宣告的原 V2 入口沿用 scoped handler，每次保留帳號、origin、CSRF、目前群資格及資源權限核對。
- 原入口的內部 binding 不能由公開標頭偽造。綁定錯群或資料庫時不回退使用 caller scope；明確群網址仍要求原群範圍標頭。
- 原路由在限流 plugin 掛勾前註冊，沿用固定正式版本的 body limit、rate limit 與 HEAD 選項；沒有 inject proxy、重新導向或重複業務處理。
- 路徑稽核只接受保留原參數後注入固定原群 ID 的 binding；篡改來源、資料庫、binder、資源 ID、原參數或增加 query／path 使用均有拒絕測試。權限契約仍標記 `permissionBindingsComplete:false`。

**16 檔／197 項相關回歸、runtime／rebuild 型別檢查、451 個 HTTP 與 227 個瀏覽器契約檢查、全新 API／bot 建置全部通過。** 固定 Node `v22.22.3`，核對 2,652 個 Git blobs 與完整 17 個 dist 檔；這是本機來源檢查點，不是正式發布包。新原入口來源的完整回歸尚未執行。

初次入口測試 5／6 通過：測試錯把被限流拒絕的第 31 次請求掛勾排除。修正後逐次要求掛勾只執行一次，業務 handler 仍精確 30 次；原失敗保留。初次型別檢查的遺漏匯入、契約 source graph／source pin 失敗亦保留。相關回歸 v2 為 157／158 通過，舊測試要求原網址 404，與原操作保全要求衝突；改為核對原網址只返回固定原群內容，錯群寫入與其他拒絕斷言保留，v2 不改記成功。

## 實際副本的原網址對照

基準為唯讀核對的正式 `4563395fff44e62e88a6292f73377dd904b68328`。沿用 **2026-12-10 11:37:10.315049（Asia/Taipei）** 最新清理一致性副本，DB SHA256 `a2a8027206afab625bd6f509f8727585fefc296eef571f5cfc0dd77ea84d1abf`；117 份 DB／ledger／媒體已核對。正式憑證與待送工作清除，通知及外部投遞停用。

候選僅遷移原群、沒有新增其他群。四種本機測試身份使用相同初始狀態、時間、原 URL／headers 及成對來源地址；不正規化回應、不補群標頭。72 張原表投影核對，所有讀取不改寫兩份資料庫，外部呼叫 0。

| 觀測 | 一致 | 偏差 |
| --- | ---: | ---: |
| 原 session 身份欄位 | 4／4 | 0 |
| 原完整 session | 0／4 | 4 |
| 一般讀取 | 88／100 | 12 |
| 活動讀取 | 1,260／1,260 | 0 |
| 管理入口 | 1／15 | 14 |
| 其他原 API 入口 | 1／5 | 4 |
| Bot 公開回覆 | 1,030／1,030 | 0 |
| Bot 別名 | 244／244 | 0 |
| 合計 | 2,628／2,662 | 34 |

245 個原 V2 operation 的 runtime options 對照：**178 個一致、67 個缺失，已存在者的選項偏差 0**。這是限額、body limit、HEAD 與存在性盤點，不能替代操作、寫入或瀏覽器驗收。34 個讀取偏差與 67 個缺失入口全部保留，對照程序退出碼為 1。

## 原 session／登入承接階段

固定候選 `dd3319670a750dfc20a5de8be272a97fefc7ba2f` 恢復原 session 的管理角色、原群暱稱、成分 epoch、門檻狀態及歷史版本。原 session 保留正式版本的欄位集合；不新增 `navigationMode`。新前端接受原 session 省略此欄位，仍保留明確多群模式的入口與群頁綁定。

原名稱註冊與 QQ 登入使用不可變 `rebuild_v2` 來源，只建立原群資格，保留原標頭、回程及 cookie 輪替。明確群登入與帶群提示的成分找回維持自己的加入流程；不由返回網址推定其他群資格。群設定修改只同步原群的實際名稱／門檻切換與既有版本紀錄，不讓不相關 policy revision 取代原設定版本。

遷移對仍有效且綁定原瀏覽器的 pending／verified QQ 授權保存不可變 attempt 身份摘要與原來源。callback／finish 核對該證據，取消、過期、錯瀏覽器、身份篡改及原群資格拒絕仍生效。這批授權在正式資料副本上由本機流程產生，**不是擷取正式 pending 授權或完成正式 OAuth 投遞交接驗收**；exchanging 狀態及切換中的外部工作仍待驗證。

- 原登入、找回与前端入口回歸 **5 檔／71 項**；HTTP host／回應保全 **2 檔／15 項**通過。另有原群／導覽 **5 檔／31 項**、資料庫／Bot／名稱設定 **4 檔／34 項**通過，包含重複檔案，不相加成獨立測試數。
- rebuild 型別檢查、451 個 HTTP 與 227 個瀏覽器契約檢查通過。原 timeout、限流與權限拒絕保持；舊群資格轉換斷言改為核對原 QQ 登入即取得原群資格、目前 scope 可重試、先前 visitor scope 仍拒絕。
- 同一份 11:37:10 清理副本、同一時間與输入，在固定正式 oracle 與候選兩邊使用相同本機 entropy。**117 個情境、9,927 個原回應／cookie／資料投影全部一致**；涵蓋全數 78 個原帳號的 session、匿名 session、名稱設定／拒絕、QQ 新帳號／綁定／既有帳號／衝突、pending／verified 承接、取消／過期／provider 拒絕／設定切換、帳號切換。沒有補群標頭、刪除回應欄位來比對或正規化，外部呼叫 0。
- 新原網址讀取 v3 **2,632／2,662 一致、30 個偏差**，完整 session **4／4 一致**。其餘活動／Bot／別名觀測仍一致，兩份 DB 的讀取前後內容不變。
- 新 runtime options v4 仍為 **178／245 一致、67 個入口缺失、既有選項偏差 0**；metadata 與讀取程序仍因未解項目退出 1。
- 從完整 SHA 封存到乾淨私人目錄建置，前後核對 **2,657 個 Git blobs、17 個完整 API／Bot 產物、814 個前端產物**及固定 Node `v22.22.3`。這是本機固定來源檢查點，不是正式發布包；新候選完整回歸仍未執行。

保留所有失敗：初次登入回歸的測試資料欄位錯誤與原／明確找回資格時點問題、第一輪 source pin drift、原回應 v1 **9,792／9,927 一致、135 個偏差**。135 個偏差全是候選多回傳 `navigationMode`，已由新固定來源與 v2 重驗消除；v1 不改記成功。原網址讀取 v1／v2 的 34 個偏差亦保留。初次乾淨封存工具因本機 Python 介面不相容未成功解包，後續在全新目錄核對來源並建置；失敗紀錄未覆寫。

## 原動漫讀取與查詢參數階段

固定候選 `06e0d4392f2538b3dfdc9ddf98799efd92344097`，只恢復原動漫目錄、作品詳情、本人紀錄與配對四個 GET 入口。原網址保留未讀取的查詢參數、原 HEAD／body／限流選項及回應宣告；明確群網址仍驗證 strict EmptyHttpQuery。例外只屬於不可變來源綁定的精確 DB／群，公開標頭不能取得例外，錯 DB／群直接拒絕，不改寫或丟棄 query。

原動漫目錄／詳情的 cookie 與 scope 驗證順序也已保全：有效會員 cookie 缺少或帶錯 scope 仍拒絕；無效／不存在／訪客 cookie 保留公開 metadata 讀取。明確群網址維持自己的 scope 行為及目前會員／公開政策限制。

- 同一份 **11:37:10.315049** 清理副本，前後核對 117 份來源。全數 **110 個作品、78 個原帳號**，本人分享／觀看／歌曲熟悉紀錄、配對／名稱／profile 連結、目錄計數／排序、全部作品詳情、110 個建立者的編輯 capability、GET／HEAD、重複及無關 query、缺失／非法 ID、會員缺 scope、失效 cookie、匿名及偽造群提示，**2,746 個觀測全部一致**。
- 比較完整回應 bytes 及所有 headers；兩邊在載入程式前固定實際 Date，不正規化回應、不補正常請求的群標頭。兩份 DB 讀取前後不變，外部呼叫 0；另有 8 個明確群 strict query 拒絕核對及原群／其他群隔離測試。
- 相關回歸 **4 檔／59 項**通過，包含原 path 注入的 11 個篡改拒絕案例。rebuild 型別檢查、**451 個 HTTP、227 個瀏覽器契約**通過；`permissionBindingsComplete:false` 保持。
- 原網址讀取 v4 **2,644／2,662 一致，18 偏差**；一般讀取 **100／100**、活動 **1,260／1,260**、完整 session **4／4**、Bot 公開回覆 **1,030／1,030**及別名 **244／244**保持一致。剩餘管理 **14**及其他原入口 **4**個偏差，程序仍退出 1。
- 原 V2 options v5 **182／245 一致、63 缺失、選項偏差 0**，仍只是 metadata 盤點，程序退出 1。
- 從完整候選 SHA 在新私人目錄封存、建置，全數 **2,658 個 Git blobs**前後一致、**17 個全新 API／Bot dist**及固定 Node `v22.22.3`核對。前端來源與先前登入候選相同，本階段沒有重建前端；這是本機來源檢查點，不是正式發布包。

第一輪動漫 raw 對照 **2,546／2,558 一致、12 偏差**，全部是 cookie／scope 邊界；由新固定來源重驗消除，原失敗與私人原文保留。初次單元測試錯把原 HEAD 預期為 404，改為精確對照原 handler 的 status／body／content-type；原運行選項未改。初次 archive 檢查漏計 apps 下三個 workspace package 而在建置前中止；在新目錄加入完整 7 個本地 workspace symlink 後建置通過，失敗目錄／紀錄保留。

## 原動漫寫入、有效回執與完整 HTTP 對照階段

固定候選 `281c5ffc40f56605bf5207857c3ea089bf603128` 保全原 create／edit／personal 的簽章、衝突 code／文案、稀疏 receipt JSON 與實際 `created_at`，重試先讀回執再檢查較新 revision。原 receipt 與群 receipt、scope 及不可變動漫結果 proof 在同一交易儲存；舊有效 receipt 僅按精確原輸入、原群來源摘要與目前權限承接，篡改、無證據或跨群借用仍拒絕。provider 搜尋、匯入、歌曲、來源及主題流程保留原驗證顺序、權限重驗與失敗回應；明確群流程保持自己的協議。

- 同一份 **11:37:10.315049** 清理副本，全數 **78 帳號、110 作品、226 歌曲**，**411 情境／33,497 觀測全部一致**。包括分享／觀看／歌曲熟悉、metadata、全部寫入指令、重試／內容衝突／較新修改後重試、provider 成功／失敗／恢復及延遲時 session／角色／metadata／注入時鐘變化、scope／CSRF／origin／revision／來源／選取等拒絕。比較完整 bytes、所有 headers、provider 次數及 72 張原表投影與 `request_results`；没有新群、補群標頭或外部呼叫。
- **179 個切換前回執**在實際副本上由本機原版流程產生再遷移，沒有擷取正式有效待辦；不能冒稱完成正式 pending 交接。三張 receipt／proof 表寫入失敗的交易 rollback、無證據／篡改／跨群及路徑注入拒絕另有相關回歸 **6 檔／78 項**通過。型別、**451 個 HTTP、227 個瀏覽器契約**通過，`permissionBindingsComplete:false` 保持。
- 首輪 411 情境因測試欄位錯誤中止，360 情境／29,514 觀測中曾記錄 1 偏差，但原文未保存，不能追溯判定原因。修正欄位後的 10 情境窄診斷通過，不當作全套。第三輪完整 **33,494／33,497 一致，3 偏差**，streaming 私人原文證明全為 Node 自動 HTTP `Date` 相差一秒；原失敗均保留。
- Node `internal/http` 使用 primordial `Date`，固定全域 `Date` 不會控制自動 HTTP 時鐘。以固定 Node 的原生來源及真實 loopback HTTP／inject 驗證後，第四輪只在私人驗證程序、HTTP 載入前控制自動日期時鐘，兩邊取得相同時間；不改應用、不刪標頭、不改寫回應。明確 `Date`、`sendDate:false`、status／body／其他 headers 保持，時鐘跨秒及前進／後退均驗證。第四輪 411 情境／33,497 觀測通過，不把前三輪改記成功。
- 同一固定候選重驗動漫四個 GET，**2,746／2,746 個完整 bytes／全部 headers／投影觀測一致**，明確群 strict query 與 cookie／scope 邊界保持。全新乾淨 archive **2,660 個 Git blobs**與 **17 個 API／Bot dist**核對，固定 Node `v22.22.3`；前端來源未變，未重建。仍是本機來源檢查點，不是正式發布包。

原網址一般盤點 v1–v4 比較的是解析後 JSON／status，沒有完整 bytes／全部 headers 的驗收證據；先前私人狀態中的 `headersUnchanged:true` 不能作此證明，原檔保留並在新索引註明。新 v5 升級為完整 bytes／全部 headers，在上述固定候選 **2,642／2,662 一致、20 偏差**：活動 1,260、session 4、Bot 1,030及別名 244 仍全部一致；一般讀取 **98／100**，新發現原 `/me/music` 的 2 筆頂層 JSON 欄位順序偏差，內容解析後相同亦不豁免。其餘仍是管理 14、其他原入口 4。runtime options v6 保持 **182／245 一致、63 缺失、選項偏差 0**，兩個盤點仍退出 1。

## 原成分讀取欄位順序階段

固定候選 `e039bab98f98d29a838b867bbf9cee2fdffb2eb5` 在原 `/api/v2/me/music` 完成目前群／帳號核對及值驗證後，保留固定原版的頂層順序 `id`、`revision`、`updatedAt`、`selections`。明確群入口保持原 scoped 格式，未修改資料庫、寫入／回執、query、HTTP 標頭或權限；原空成分仍返回 `null`。

- 同一份 **11:37:10.315049** 清理副本、**78 個原帳號**，GET／HEAD、重複無關 query、缺失／錯誤 scope、偽造群提示、訪客／匿名及 72 張原表投影，**548 個完整 bytes／全部 headers／資料觀測全部一致**。兩份 DB 讀取前後不變，沒有新群或外部呼叫；本機新群隔離與明確群 serialization 另有回歸。
- 原網址完整 HTTP 對照 v6 **2,644／2,662 一致，18 偏差**，一般讀取 **100／100**；原 `/me/music` 的 2 筆 bytes 偏差由新固定候選消除，v5 原始失敗保留。活動 1,260、session 4、Bot 1,030及別名 244 仍全部一致，管理 14與其他入口 4仍阻擋。options v7 保持 **182／245 一致、63 缺失、選項偏差 0**，兩個盤點仍退出 1。
- 最終相關 **3 檔／43 項**、型別、451 個 HTTP 與 227 個瀏覽器契約通過；11 個原路徑注入篡改拒絕保持，`permissionBindingsComplete:false` 未放寬。初次新增測試借用已綁原群的詞條 ID，遭不可變 ownership 拒絕，42／43通過；改用新群獨立詞條後通過。初次 cleanup 回傳 DB 的型別錯誤亦保留並修正。
- 固定提交的新乾淨 archive **2,660 blobs／17 個 API-Bot dist**核對，前端來源未變、未重建。10 個動漫／原入口／群安全相關來源前後完全相同；先前 411 情境／33,497 及 2,746 個動漫觀測仍指向 `281c5ff`，不冒用為新候選完整回歸或全部功能驗收。

## 原管理登入、救援 cookie 與設定階段

固定候選 `0a8a513f2eca22ba1bc69d6a3b87be392eaa6c5c` 恢復原管理 session、登入／登出、註冊設定及成分門檻共七個操作。共用原 registrars，維持單一 HTTP operation 宣告；schema 20 只注入凍結的私有 binding，重新核對精確 DB、不可變原來源及 active 原群。另一群管理員與原救援憑證不能取得明確群／平台權限。帳號管理權取自目前原群 active admin membership，原角色版本仍用於原 scope／CSRF；原 cookie、一小時期限、帳號優先與登出清理保留。

原設定沿用 `site_settings`／`admin_audit` 的版本，不以群 policy revision 代替。實際修改在同一 immediate 交易保存原群設定、audit 與 policy／history；不變設定不增加 policy revision。驗證順序、原備份失敗回應、每請求一次備份及 schema 19 行為保留。本階段未恢復原使用者名冊、角色／metadata 寫入、操作結果查回與其他管理操作，不能由這七個操作推定完整管理功能已保全；名冊及回執的後續驗證記於下節。

- 同一份 **11:37:10.315049** 清理一致性副本，117 份來源核對，全數 **78 帳號、123 情境、14,459 個觀測全部一致**。比較完整 status、bytes、所有 headers、109 張原表（含 72 張群所屬表）及 policy 投影。涵蓋原管理讀取／拒絕、帳號與訪客／會員救援、有效舊 cookie、設定修改／不變／stale retry／切回、登入驗證與第七次限流、到期邊界／憑證輪替、帳號／救援登出及原 receipt 清理。
- **16 個有效切換前 cookie**在實際副本上由本機原版登入產生再遷移，不是擷取正式有效憑證或驗收正式 pending 工作交接。沒有新群、補群標頭、正規化回應或外部呼叫；正式 startup guard 保持。
- 最終相關 **7 檔／94 項**通過，包括舊版管理／成分門檻、原 HTTP、私有 binding 偽造／錯 DB／未綁請求、不可變來源保護、原群停用／角色撤銷、備份失敗及四張設定／audit／policy／history 表的交易回滾。rebuild／runtime 型別、**451 個唯一 HTTP 操作、227 個瀏覽器綁定檔案**通過；原 path 篡改拒絕及 `permissionBindingsComplete:false` 保持。
- 原網址完整 HTTP v7 **2,652／2,662 一致，剩餘 10 偏差**：管理 8、其他入口 2。一般讀取 100、活動 1,260、session 4、Bot 公開回覆 1,030與別名 244保持全部一致；兩份 DB 讀取前後不變。options v8 **189／245 一致、56 缺失、既有選項偏差 0**，兩個盤點程序仍退出 1。
- 完整固定 SHA 的乾淨 archive **2,663 Git blobs／17 個全新 API-Bot dist**前後核對，固定 Node `v22.22.3`及 exe 摘要。前端來源未變、未重建；這是本機來源檢查點，不是正式發布包。先前動漫／成分專項結果仍指向各自固定來源，最新候選完整回歸尚未執行。

失敗原文均保留：第一版重複宣告七個路由，被 scanner 以 duplicate operation 拒絕，改共用原 registrars 後通過；型別失敗及錯誤 tsconfig 路徑紀錄保留。新增兩個測試直接修改不可變來源、停用群未增加 revision，被資料庫保護拒絕；修正測試後通過，沒有放寬保護。原管理 raw v1 **14,387／14,459 一致、72 偏差**，完整原文逐筆證明只有 `x-ratelimit-remaining`：驗證器單邊建立切換前 cookie／讀取權限影響同一地址的計數。v2 把 fixture／inspection 請求與正式配對地址分開，每對請求地址相同、七次猜測仍共用一個地址，保留原限流並比較全部原始標頭後通過；v1 不改記成功。

## 下一階段與發布阻擋

最新完整 HTTP 盤點剩餘 **10 個原網址偏差**：管理入口／拒絕結果 8、其他原 API 2。原 session／名稱註冊／QQ admission 與上述動漫讀寫、成分讀取的本機副本對照已完成所列範圍；正式 OAuth 切換交接、其他原設定操作與完整瀏覽器驗收尚未完成。

56 個缺失入口還包括原管理名冊／角色／metadata、外觀、刪除、個人資料、token preview、分享／複製來源、原結果查回及 legacy-request inspect／retry。原 bot 設定與備份拒絕／救援授權也仍有偏差。不同輸入／回應宣告需個別承接，不直接 cast 成群格式。其他 null／Empty query 配對沒有一併放行，仍須先保全原操作與結果。

上述動漫寫入與本機產生的有效舊回執已完成所列 411 情境對照；原結果查回、快取前端／草稿、正式未知工作與外部交接仍須另行驗證，不能由局部流程通過推定全部動漫操作或全部原群功能已完成。

後續須繼續驗證原簽章與回執、未知結果、全部寫入、舊 `/api`／`/music/api`、快取前端與草稿、B01–B15／回呼／完整投遞交接，以及實際版本組合與升級／回退。任何偏差或未驗證項目仍阻擋正式切換；本輪完整單元測試與局部一致觀測不替代[原群全部操作驗收](multi-group-single-group-parity.md)。私人原始資料與證據留在忽略版控目錄。


## 原管理名冊、角色、備註與操作查回階段

固定運行候選 `4e32745cc46c98237d4477c010daf8ff5adb2460` 恢復原名冊、使用者詳情、角色歷史、角色寫入、備註／人工 QQ 寫入及操作查回共六個操作。沿用共用原 registrars，schema 20 的私有 binding 只選不可變 `rebuild_v2` 原群；名冊、搜尋、人工 QQ 唯一性及管理歷史限於原群 active 會員。帳號身份標記仍是原全域身份事實，其他群的備註與新群專屬會員不可由原入口查到或修改。

原角色寫入在同一 immediate 交易更新 membership／history、原角色 revision／history 及原 acknowledgement；原群的明確角色／停用／恢復操作亦同步原管理資格版本，避免撤銷後再授予時舊 scope／CSRF 被重用。資格未變不增加原角色版本，其他群不修改相容投影。救援會員可依原流程授予自己原群管理權，之後沿用帳號優先；帳號自己撤權的原拒絕保留。操作查回只返回目前權限 namespace 的 commitment，原 `{"ok":true}` acknowledgement 不包含私人備註。

- 同一份 **2026-12-10 11:37:10.315049（Asia/Taipei）** 清理一致性副本、117 份來源，全數 **78 帳號、276 情境、35,171 個觀測全部一致**。比较完整 status、原 bytes、全部 headers、109 張原表及原管理角色 membership 投影；沒有新增群、補群標頭、正規化或外部呼叫。
- 成功分支有明確原版 status 斷言：**85 次初次備註寫入、85 次不變寫入、85 次較新備註寫入**均為 200；角色初次／不變／較新成功分別 **84／84／82** 次，另明確核對 3 次原帳號自撤權拒絕。名冊含全部實際 nickname／identity／備註搜尋、filter、分頁、全數詳情與歷史；52 次本機原 API 角色修改建立歷史分頁。重試、同 key 不同內容、較新寫入後重試、錯誤 body／scope／origin／CSRF／UUID／confirm／revision、人工 QQ 衝突、非管理者及最小回執查回亦比較。
- **2 個有效切換前 acknowledgement、6 個有效舊救援 cookie**由本機原版在實際副本產生後遷移；不是擷取正式有效憑證或完成正式 OAuth／待辦交接。另在同一 `4e32745` 重驗上一階段七個管理登入／設定入口，**123 情境／14,459 觀測全部一致**。
- 最終相關 **10 檔／132 項**、rebuild／runtime 型別、**451 個唯一 HTTP 操作、227 個瀏覽器綁定檔案**通過。原 timeout、限流、權限／路徑篡改拒絕及 `permissionBindingsComplete:false` 保持。交易 rollback 覆蓋角色的 5 張表與備註的 2 張表，其他群隔離另有最小資料回歸；不將最小資料測試替代本副本 raw 對照。
- 乾淨完整 SHA archive 已核對 **2,665 Git blobs／17 個全新 API-Bot dist**及固定 Node `v22.22.3`／exe 摘要。前端來源未變、未重建；這是本機來源檢查點，不是正式發布包。先前動漫與成分專項仍指向各自固定來源，最新候選完整回歸尚未執行。
- 原網址完整 HTTP v8 **2,656／2,662 一致，剩餘 6 偏差**：admin／member／visitor 的 `/admin/bot` 共 3、member／visitor 的 `/admin/backups` 共 2及 `/me/profile` 共 1。一般讀取 100、活動 1,260、完整 session 4、Bot 公開回覆 1,030及別名 244保持全部一致；兩份 DB 讀取前後不變。options v9 **195／245 一致、50 缺失、既有選項偏差 0**，只是 metadata 盤點，兩個程序仍退出 1。

保留所有失敗：相關 v3 **131／132 通過、1 個原 5 秒期限 timeout**；該輪與型別檢查並行，不能直接認定因果。在沒有其他重型檢查的 v4 原期限 **132／132 通過**，不把 v3 改記成功。初次型別 `cookie` 可能為 undefined 已修正，原失敗保留。名冊 raw v1 在完成 236 情境／29,805 觀測、未發現偏差後中止：驗證器產生 17 位人工 QQ，違反原契約 5–12 位限制，本機原版正確返回 400；先前備註配對也可能同時拒絕，不能當作成功寫入驗收。v2 改用合法 QQ、保留碰撞檢查並明確斷言成功分支，重跑全部 276 情境通過，未修改運行程式或放寬原契約。私人失敗原文／streaming 記錄及診斷保留。

本階段尚未推送、合入 main、部署、正式寫入或 QQ 投遞。bot 管理、備份救援／匯出與歷史承接、profile／appearance／privacy、其餘原寫入／舊 API、快取前端／草稿、完整 B01–B15／投遞交接及最新候選完整回歸／運行組合／升級回退仍阻擋正式切換；實作按 `both` 評估，文件 `none`，schema 20 startup guard 與 `releaseEligible:false` 保持。

## 原備份匯出、歷史承接與較晚群刪除驗證

2026-12-11 延續驗證，固定正式來源仍為 `4563395fff44e62e88a6292f73377dd904b68328`，沿用 **2026-12-10 11:37:10.315049（Asia/Taipei）** 清理副本，117 份來源逐一核對，沒有重新擷取正式資料。測試停用通知與外部投遞，私人 DB、媒體、原文與封存來源留在忽略版控目錄。

運行候選 `4b89f75da129f60e93b2ae8f2f9d762dfe18b7c5` 恢復原管理／仍有效救援授權的備份列表、目前匯出與歷史下載，保留驗證順序、HEAD、12 次／分鐘限流及原 native13–19 ID／metadata。manifest、assets、captured ledger 與最新刪除紀錄先驗證，清理僅作用於 disposable 歷史副本；native19 使用原 codec DTO 後離線遷移，目前 ownership／PIN／明確空 contact 優先於歷史身份。legacy 授權限定切換前不可變 import 證明，日後全域 import 不授權原歷史。

- 相關 **13 檔／190 項**、兩套型別、**451 HTTP／227 瀏覽器契約**通過；Vitest 的 17 suites 包含 nested suites，不能記成 17 檔。完整 serial 回歸固定於乾淨 `4b89` archive，最終結果記於下段；較早主樹 v7 不屬此候選。
- 固定 SHA archive 核對 **2,669 Git blobs／17 個全新 API-Bot dist**，固定 Node `v22.22.3` 與 exe 摘要；前端未改、未重建，這是本機驗證來源。
- 實際副本 **7 情境／87 個完整 bytes、全部 headers 與資料觀測，86 一致、1 偏差**。原 native19 checkpoint 由本機固定原版產生。目前／舊匯出、最新身份／PIN／contact、刪除／RESET／account／both 歷史清理一致；候選刪除狀態由 scoped harness 建立，不能宣稱缺失的原 privacy 寫入 URL 已验收。實際 retained legacy captures 尚未驗收。
- 唯一備份偏差為新 checkpoint metadata：原 **schema19／10,804,304 bytes**，候選 **schema20／12,860,496 bytes**，status200 與完整 headers 一致。不能假報 schema19、正規化大小或隱藏新備份；此項仍阻擋無感切換。
- 一般原網址 **2,661／2,662 一致**，剩原 `/me/profile`200／候選404。options **196／245、49 缺失、既有選項偏差0**只是 metadata。原管理登入／設定、名冊／角色及 Bot 管理 **14,459＋35,171＋17,646＝67,276 觀測全部一致**。

較晚群控制情境發現真功能問題：只含原群的 native20 checkpoint，之後新增第二群，同一帳號在兩群有成分；實際 account/privacy HTTP 接受 `target:both` 後，目前匯出200，但原舊下載由200變503 `BACKUP_UNAVAILABLE`。目前狀態 verifier 要求較晚群的 authority／marker 也存在於更早 image。

運行修復 `5175236aecff53d5cd9f81ed630aafdd0a0b82f7` 將歷史 replay 限定為完整驗證後、由私有 WeakSet 證明的 in-memory archive。完整 signed account intent、每個 child signature／lineage 與 parent authority 保留；不存在於 image 的群只免除歷史 data／marker expectations，不造群、child authority 或收據。存在的群仍清理、global account closure 仍執行；live verifier 的嚴格檢查與順序保持，任意 memory clone 或 live DB 不可使用歷史 replay。

- 最終相關 **4 檔／72 項**、型別與 451／227 契約通過，乾淨 archive 另核對 **2,669 blobs／17 全新 dist**。此來源的完整回歸尚未執行，不能冒用正在跑的 `4b89` 全套。
- 較晚群實際副本重驗：account deletion200、原歷史200、指定原群歷史200、目前匯出200。刪除資料未恢復、replay 冪等、不造較晚群或 child authority；history verifier 接受，normal strict verifier 仍拒絕缺少較晚群證據的 image。source fixture、source archive、目前 DB 與備份檔案不變，外部呼叫0。
- 同一 `5175236` 重驗備份 **86／87**、一般 **2,661／2,662**、options **196／245／49 缺失**，偏差保持，未正規化；管理三範圍 **67,276 觀測全部一致**。
- 保留首次 probe 失敗：私人工具使用 native HTTP preload 卻漏設共同時鐘，preload 正確拒絕，這輪没有驗收結論。新 v2 在請求前設置受控時間後完整重驗，產品未因此修改。

本階段未推送、合入 main、部署、正式寫入或 QQ 投遞。實作 **both**，本紀錄 **none**；schema20 startup guard、`permissionBindingsComplete:false`、`releaseEligible:false` 保持。新 metadata、原 profile／nickname／privacy／appearance／其餘寫入、實際 legacy captures、瀏覽器／草稿／真正 OAuth、原 sender／binding／pending 交接、完整 B01–B15 與版本組合／升級回退仍阻擋切換。

`4b89` 完整回歸最終為 **366 檔：355 通過／11 失敗，5,348 項通過／11 項失敗／0 pending**，保留失敗結果。9 個 Python 對照在執行業務比較前，由 Git 的非空 cwd prefix 導致 `git archive <固定原 SHA> qgroup_core` 找不到來源；同命令在倉庫根目錄成功，另以獨立 Git metadata 將 `8159c62` 封存根設為 prefix 空字串，未修改原始碼，相關 **9 檔／244 項**通過。此重驗不是 `4b89` 全套成功。其餘2項為實際來源缺口：Docker COPY／allowlist 遺漏 `http-original-path-injection.ts`，以及 `group-original-backups.ts` 的動態錯誤 message 不符合固定 literal 編譯規則，尚待修復；完整原群驗收與發布保持阻擋。

## 原個人資料讀取階段

固定運行來源 `8159c62edb34f4fd24456f2a3321c2d518c60079` 共用原 GET registrar，私有 binding 核對同一 DB、不可變原 namespace、已綁定 request 與目前原群 membership。原 `/me/profile` 返回原群 nickname 及原 `nickname_changed` audit 最大 ID；不以群 profile revision 取代，不由 caller query／group headers 選群。原 ignored query、HEAD、cookie／scope 與拒絕順序保留，其他群專屬會員不能經此入口讀取其他群 profile。

- 同一清理副本全部 **78 帳號／783 個完整 bytes 與全部 headers 觀測全部一致**，78個初次成功200，其中6個有實際 retained audit revision；含 HEAD、忽略 query／group selector、缺少／錯誤 scope、切換 cookie、其他 origin、失效 cookie 與訪客。沒有新增群、資料正規化、額外群標頭或外部呼叫，两份 DB 前後不變。
- 一般原網址 **2,662／2,662 全部一致**，消除最後 profile200／404差異。options **197／245、48 缺失、既有選項偏差0**，仍只是 metadata，不能推定其餘寫入／舊 API已完成。備份重驗 **86／87**，真 schema／大小偏差仍阻擋。
- 最終相關 **2檔／19項**、兩套型別、451 HTTP／227瀏覽器契約通過。初次4項測試有1個原5秒timeout，失敗保留；將獨立 query／拒絕情境分開後在相同期限驗證，不提高 timeout。跨群 nickname 與不正確原會員資格另有最小隔離回歸。
- 乾淨 SHA archive 核對 **2,671 blobs／17 全新 API-Bot dist**及固定Node，前端未重建。此來源完整回歸尚未執行；原稱呼 PUT、no-op／receipt／unknown-result、歷史與 bot 語意尚未驗收，GET通過不代表寫入完成。

私人證據中一次 verifier 版本重用影響 v18 的索引路徑：已恢復先前封存檔的逐 byte 版本，將 v18 對應的更新版本另外保存；v18不能作為目前路徑不變的有效 seal。原副本、原始碼、HTTP原文與測試結果未改，保留更正紀錄並以後續新索引重新核對，不刪除或修改舊索引。

發布範圍實作 **both**、文件 **none**；未推送、合入main或部署。原metadata、48個入口、其餘原操作、實際歷史、瀏覽器／草稿、完整Bot／交接與升級回退仍阻擋，`releaseEligible:false` 保持。

## 固定來源建置修復與完整回歸重驗

2026-12-11 運行來源 `f9949b49b38e766484aa8e832fcd5d7ba9c50c41` 修復前述兩個真來源缺口：Docker COPY 與 allowlist 納入原 path injection 工具；備份錯誤改用三個固定 literal constructor。原 error code、message、503 狀態與生成 error-display pairs bytes 保持，不放寬編譯規則。

- 相關 **5 檔／54 項**通過，涵蓋映像來源、錯誤編譯、原與明確群備份及 profile。兩套型別、error-display compiler、**451 HTTP／227 瀏覽器契約**通過。
- 乾淨固定 SHA archive 重新核對 **2,671 Git blobs／17 個全新 API-Bot dist**與固定 Node `v22.22.3`／exe 摘要。前端未重建，未建立或發布正式 Docker image。
- 沿用 **2026-12-10 11:37:10.315049（Asia/Taipei）** 清理副本，沒有重新擷取。固定來源 raw 重驗個人資料 **783／783**、一般原網址 **2,662／2,662**完整 bytes／全部 headers 一致；備份仍 **86／87**，新 checkpoint 真實 schema／大小偏差保持。options **197／245、48 缺失、既有選項偏差0**只是 metadata；四個程序 source 前後核對，外部呼叫0。options 與備份程序仍退出1，不改記成功。
- 新 archive 使用獨立 Git metadata，根目錄 prefix 為空，HEAD／index 乾淨；兩個固定 Python baseline 的真 tar／tree SHA 已核對，不借移動中分支或設定全域 GIT_DIR。準備以標準設定、單 worker、原 timeout 執行此來源的完整回歸；最終結果另記，不能借用 `4b89` 或 `8159c62` 的測試結果。

發布範圍實作 **both**、此紀錄 **none**。未推送、合入 main、部署、正式寫入或 QQ 投遞；`permissionBindingsComplete:false`、schema20 startup guard、`releaseEligible:false` 保持。原 metadata、48 個缺失入口、其餘原操作、實際歷史、瀏覽器／草稿、完整 Bot／投遞交接與升級回退仍阻擋切換。

完整重驗 v1 在測試開始前中止：驗證器誤把紀錄中的根 tree SHA 與 `qgroup_core` 子樹 SHA 比較，原 runner 保留，新 v2 核對根 tree 與 core tar bytes 後啟動。v2 執行 **232.05 秒、退出1、未產生最終 Vitest JSON**，不能宣稱完整回歸通過或提供完整測試總數。觀測到本機磁碟曾只剩約109 MiB，但沒有足夠原文證明唯一原因；原輸出與資源觀測保留。沒有放寬原測試、timeout 或來源規則。

為保全證據並取得本機空間，136個已封存私人備份證據檔使用 APFS 透明檔案壓縮，釋放 **458,981,376 bytes**；inode／壓縮旗標會改變，但路徑、可讀 bytes、摘要、權限與 ownership 核對保持。原 snapshot 與 source archive 排除，此後全數 **19,336 個已封存檔案／13份來源**再次核對一致；未刪除原證據。中止前的 PAX 案例與首個共用 fixture 分支在相同固定來源、原期限窄重驗 **2項通過／122項由filter跳過**，不是2檔全套通過，亦不改記v2成功。接續完整v3結果另記。

完整 v3 已於 **2026-12-11 02:02:13.547359（Asia/Taipei）** 結束，固定運行來源仍為 `f9949b49b38e766484aa8e832fcd5d7ba9c50c41`，驗證時文件 HEAD 為 `030844e36c689693b643c1a977a3a8b6f0f2fbdc`。最終 Vitest JSON 與 runner 為 **367檔／5,373項全部通過，0失敗／0 pending，退出0**，耗時 **3,097.81秒**。標準設定、單worker、原timeout與斷言保持；2,671來源blobs、17產物及固定Node在執行後核對不變。每10秒的資源紀錄最低可用空間為 **981,573,632 bytes**；不把此觀測當成v2中止原因的證明。私人結果為 `original-build-full-v3-result.json`，完整JSON、stdout、stderr及資源紀錄保留，前兩輪失敗不改記成功。

本次完整通過只屬於上述固定來源。新原群稱呼寫入草稿及其餘缺失操作尚未因此驗收，原備份metadata與所有切換阻擋仍保持；未推送、合入main或部署，發布範圍實作 **both**、文件 **none**，`releaseEligible:false`。

## 原稱呼寫入缺口與草稿準備

2026-12-11 以同一 **2026-12-10 11:37:10.315049（Asia/Taipei）** 清理副本，固定正式 `4563395fff44e62e88a6292f73377dd904b68328` 對照候選 `f9949b49b38e766484aa8e832fcd5d7ba9c50c41`。78帳號中73有成分、6保留稱呼audit，21個成分名稱與帳號稱呼不同；副本以唯讀方式核對，沒有重新擷取或改寫來源。

- 78次原稱呼保存與78次同key重試，原版全數200、候選全數404，**312完整HTTP觀測中156一致／156偏差**；一致部分為session與profile讀取。完整bytes／全部headers比較、固定HTTP共同時鐘、配對相同remote address，沒有補群標頭／新群／正規化，外部呼叫0。
- 78個原receipt與重試結果在 disposable 本機原版DB核對；不是擷取正式憑證／pending工作。即使保存帳號原稱呼，21個名稱不一致的成分仍會引發21筆稱呼audit與21筆成分history，不能將此類操作當作無寫入。候選DB沒有被缺失PUT修改，來源／副本摘要保持。
- 原稱呼頁的未知結果由原PUT與保留UUID安全重試；固定前端來源保留原讀寫URI與draft key，另有明確群分支。這只是原始碼核對，不能當作瀏覽器、快取前端或草稿切換驗收。

隔離 `codex/multi-group-original-nickname` 工作樹已準備未提交草稿：共用原registrar，原群私有binding／目前會員、原簽章／audit revision、原query與20次／分鐘限流；原群名冊、成分、bot與原／群receipt在同一immediate交易處理。舊receipt核對不可變來源digest與原簽章後承接；新receipt保留原global key並成對存入原群。名冊只選原user_id參與的活動，保留原pending／sending處理及可選bot hook失敗语意。草稿尚未完成型別、相關測試、固定SHA建置與raw驗收，**不算已修復或已驗收**；6檔僅語法解析通過，source pins已檢視且`permissionBindingsComplete:false`保持。避免與固定f994完整v3並行重型測試，結果將分別記錄。

本階段驗證文件範圍 **none**，草稿運行修改按 **both**。48缺失入口、新checkpoint metadata與其餘原操作／實際歷史／瀏覽器／完整Bot／交接／運行組合／升級回退仍阻擋；未推送、合入main、部署或正式寫入，`releaseEligible:false`。

## 原稱呼修復測試與固定來源準備

2026-12-11 草稿v5相關 **5檔／71項全部通過，0失敗／0 pending**，原設定、timeout及斷言保持。包括原profile讀取／稱呼保存、成分與帳號名稱不同時的真audit／history、同key與較新名稱後的舊receipt重試、可選bot hook與pending／sending、六個必要表失敗回滾、跨群selector與身份拒絕。另驗證成對receipt的bytes／時間／scope損壞、舊frozen時間／scope損壞、登入身份切換與原會員停用均不重做寫入；舊receipt承接的必要scope UPDATE被ABORT或静默IGNORE時，成對結果與scope整次回滾。

兩套型別、固定error-display compiler、**451 HTTP／227瀏覽器契約**通過，來源pins與7份來源快照在執行後核對不變，`permissionBindingsComplete:false`保持。接續只封存通過上述檢查的乾淨提交並建置；固定來源與實際副本的完整bytes／全部headers／109張原表投影／新舊receipt對照尚待完成。前段 **367檔／5,373項**全套屬於 `f9949b4`，不能當作此稱呼修復的完整回歸。發布範圍實作 **both**、文件 **none**，未推送、合入main或部署，`releaseEligible:false`。

## 原稱呼保存與舊回執完整對照

2026-12-11 固定稱呼修復來源 `418c4757cc418756dcdb9b334e835f2ad36b3642`，乾淨提交archive核對 **2,673 Git blobs／17全新API-Bot dist**與固定Node `v22.22.3`／exe摘要，前端未重建，非正式部署包。來源只包含7份已驗證程式／測試／source-pins與兩份階段文件，不從未提交工作目錄建置。

沿用 **2026-12-10 11:37:10.315049（Asia/Taipei）** 同一清理副本，沒有重新擷取。與固定正式 `4563395fff44e62e88a6292f73377dd904b68328` 成對比較，全部78帳號的切換後新操作與切換前已成功本機回執承接共 **47,388觀測全部一致，0偏差**：**1,940個完整HTTP回應**、**42,946個109張原表的原列投影**、**1,872個receipt比對**及群nickname／完整性等狀態。原bytes與全部headers比較，所有HTTP原文留在私人證據；表與回執逐項另存摘要。原query／URI／global UUID／簽章／audit最大ID／20次限流、錯誤、同key重試及較新名稱後舊結果返回保持；沒有新群、群標頭替代、正規化或外部呼叫。

- **390次成功保存**及**78個舊回執承接**核對。舊結果保留bytes、時間、簽章與原scope來源，不覆寫較新名稱；本機由原版產生的回執與sessions不是正式pending憑證或真待送交接。
- 即使保存未改動的帳號稱呼，副本21個成分名稱不一致的情境仍有**21筆account audit／21筆music history**，與原版及其ID、內容和狀態一致，不能改成no-op。
- 原版兩次還原既有稱呼因`MUSIC_NAME_IN_USE`回409；候選同樣409，全部回應一致、兩邊DB均不變，不把拒絕當作成功寫入。Unicode24字、非法輸入／權限及第21次429另有完整HTTP核對。
- 第一輪raw在第8個帳號原還原409時，因verifier錯誤預期200中止；**2,840個完成觀測／0偏差、無最終報告**保留，不能當整輪通過。新v2明確核對原409理由與拒絕後無receipt／DB不變，再完整重跑；產品、原限流與原輸入規則未因此修改。
- 同一固定來源一般讀取／活動／管理入口／bot回覆及別名 **2,662／2,662觀測一致**。options **198／245、47缺失、既有選項偏差0**；原PUT metadata一致，但options程序仍退出1，只屬metadata盤點，不代表其餘操作完成。

私人結果為`original-nickname-parity-report-v2.json`、`original-nickname-general-read-report-v1.json`、`original-nickname-http-options-v1.json`與`original-nickname-raw-v2-execution.json`。來源／副本前後摘要保持、外部呼叫0、全部DB寫入只在本機記憶體副本。原sender／binding、真pending／retry／sending／uncertain／sent／simulated交接、cached UI／草稿／真正OAuth、其餘47缺失入口、原checkpoint真metadata、完整B01–B15、此新來源完整回歸及運行組合／升級切換／回退仍未驗收。發布範圍實作 **both**、文件 **none**；未推送、合入main、部署、正式寫入或QQ投遞，schema20 startup guard、`permissionBindingsComplete:false`、`releaseEligible:false`保持。

## 原外觀、桌布與切換前回執對照

2026-12-11 固定原外觀修復來源 `700cce8f0c8f12cc8c18369c7ee10e5ca4705098`，對照正式來源 `4563395fff44e62e88a6292f73377dd904b68328`。此前固定 `418c475` 的缺口對照為 **172 次完整 HTTP／3 一致／169 偏差**：四個原外觀 GET 未註冊，既有 POST 自動轉到明確群 handler，原 hash、網址、管理權限與圖片行為不一致。該失敗及私人原文保留。

修復共用原 appearance registrar，以私有 binding 核對同一 DB、不可變原 namespace 與已綁定 request；原 revision 只序列化原 wallpaper 欄位，不包含新 group_id。保全原管理者與救援憑證、global auth receipt／簽章、重試先於圖片解碼、解碼後重新檢查權限／修訂、備份與 immediate audit／receipt 交易順序。原公開 manifest 過濾停用圖片，原圖片與 `/walls/`、`/music/walls/` 既有連結仍可讀取停用的原群 reference；目前 digest／bytes、HEAD、cache 與錯誤保持，caller selector 無法讀寫他群。明確群入口仍使用自身 scope／權限。

- 最終相關 **5 檔／70 項全部通過，0 失敗／0 pending**，含最小隔離的他群圖片、必要 audit／receipt 失敗完整回滾、救援 cookie 旋轉／到期、切換前 receipt 不重新解碼、3 種解碼中背景變更與限流。第一輪 **36／37** 中測試誤預期過期 revision 為 400，實際原版／候選均 409；失敗保留後修正預期與原錯誤碼斷言。含測試型別檢查第一輪的未使用參數／UUID 型別問題亦保留，修正後兩套型別、固定 error-display compiler、**451 HTTP／227 瀏覽器契約**通過，不提高 timeout 或放寬權限。
- 乾淨完整 SHA archive 核對 **2,675 Git blobs／17 全新 API-Bot dist**及固定 Node `v22.22.3`／exe 摘要。前端未重建，非正式部署包，已執行來源／產物／副本前後摘要不變。
- 沿用 **2026-12-10 11:37:10.315049（Asia/Taipei）** 清理副本，未重新擷取。真副本有 **78 帳號／2 管理者／0 桌布 reference／0 桌布 asset／4 外觀 audit**；先驗原空資料與所有身份，再使用副本內核對過的兩張 PNG／JPEG 作合法上傳輸入。另在 disposable DB 增加缺圖 reference 作邊界，不冒稱正式桌布。
- 完整 raw v3 為 **13,340／13,340 觀測一致，0 偏差**：**566 次完整 HTTP、12,644 次 109 張原表投影、4 次 receipt 比較**及完整性／authority／回滾觀測。全部 headers／原 bytes 比較，不正規化；六種外觀命令、no-op move、同內容 asset、停用與缺圖／壞圖、legacy URL、HEAD／ETag、輸入／權限錯誤、required rollback、第 21 次 429 均核對。
- **66 次成功回應（包含冪等重試）**，本機原版切換前產生的 **2 個帳號／救援回執**切換後原文與資料保持；不是正式 pending receipt。兩種來源狀態各驗證設定更新、管理 revision 改變、撤權，共 **6 次**原版與候選解碼後拒絕一致。
- raw v1 與 v2 各完成 **3,884 觀測／4 偏差、無最終 JSON**後中止。v1 只攔截原版 Sharp；v2 經 createRequire 誤選候選 CommonJS entry，API 實際使用獨立 ESM entry。兩輪均未建立相同背景輸入，原文與中止紀錄保留，不當作成功或刪去偏差。新 v3 同時攔截兩邊實際 ESM 實作、每情境明確斷言 2 次呼叫後重新完整驗證；產品來源未因此修改。
- 同一 `700cce8` 重新驗證原稱呼 **47,388／47,388**（含 78 舊回執、原 2 次 `MUSIC_NAME_IN_USE` 409 與拒絕後 DB 不变）、一般原讀取／bot 回覆與別名 **2,662／2,662**，均 0 偏差。options **202／245、43 缺失、既有選項偏差 0**，程序仍退出 1，只屬 metadata，不能推定其餘操作或完整 bot／瀏覽器已完成。

私人結果為 `original-appearance-parity-report-v3.json`、`original-appearance-nickname-parity-report-v1.json`、`original-appearance-general-read-report-v1.json`、`original-appearance-http-options-v1.json`及 `original-appearance-raw-v3-execution.json`。所有寫入僅在隔離本機記憶體副本，外部呼叫 0；未推送、合入 main、部署、正式寫入或 QQ 投遞。發布範圍實作 **both**、文件 **none**，`permissionBindingsComplete:false`、正式 schema20 startup guard、`releaseEligible:false`保持。

仍阻擋：43 個缺失入口與其餘原操作；真原生 checkpoint schema19／大小與保留規則（最後固定 `f9949b4` 為 86／87，未將其冒用為新來源結果）；cached UI／草稿／真正 OAuth、sender／binding、pending／retry／sending／uncertain／sent／simulated、B01–B15 交接、實際運行版本組合、升級切換／後續寫入回退及最終最新清理副本。**367 檔／5,373 項全套只驗證 `f9949b4`，`700cce8` 完整回歸尚未執行**；原群全部操作一致仍為正式切換硬性條件。


## 原隱私讀取、審核與成分清除預覽

2026-12-11，最終運行來源 `ad5c247e8ce5a7cdb4214ba70097f8dd8198d9da` 恢復原 `/me/privacy`、管理申請列表／詳情／審核及成分明細，並保全原刪除／重置預覽。原群由不可變來源與私有 binding 決定，忽略或拒絕 query、HEAD、管理／救援權限、receipt replay、revision 與原 13 張成分表的 hash 順序保持。隱私來源證明包含切換前已閉帳而無 membership 的原申請；新閉帳只有原群 membership 才能取得此證明。他群專屬申請、成分及審核資料不由原入口讀出，保留他群共享資料時不能假報完成。

- 固定正式來源 `4563395fff44e62e88a6292f73377dd904b68328` 與 **2026-12-10 11:37:10.315049（Asia/Taipei）** 清理副本，117 份來源保持，沒有重新擷取。全 78 帳號、2 管理員、救援身份與 97 份未刪除成分的 **3,212／3,212 觀測一致**：1,141 完整 HTTP bytes／全部 headers，2,071 次 109 張原表投影比較。真副本原申請為 0；在本機原版先成功產生 2 次帳號關閉與 2 個帳號／救援審核回執，再 clone／migrate。驗證含空資料、已閉帳、12 次審核成功／重送、2 個切換前回執、分頁／HEAD／拒絕、required receipt rollback 及原 GET 180 次限流，不是正式憑證／待送交接。
- 額外最低隔離案例發現中間來源 `7a3110dc598a1d979c026191ba33d24ab25c0c2d` 的新 v5 閉帳審核返回500，明確原因為 `Account erasure request is immutable`。最終來源將原審核 metadata 保存到獨立 append-only history；原閉帳 tombstone、收據與完整簽署 ledger 不修改。新審核／原 revision／重送讀回、history／receipt 失敗回滾、直接篡改拒絕及完整 ledger verifier 通過。另以無新增群的最小隔離資料驗證恢復共享歷史後審核200、原不可變完成收據／tombstone保持、共享審核投影正確及 ledger verifier 通過；此項不冒稱實際副本 checkpoint／回退驗收。
- 最終相關 **7 檔／106 項**與邊界 **6 檔／82 項**、兩套型別、error compiler、**451 HTTP／227 瀏覽器綁定檔案**通過。完整 commit 的乾淨 archive核對 **2,678 Git blobs／17 個全新 API-Bot dist**、固定 Node `v22.22.3`與 exe 摘要；前端來源未變、未建置，封存來源不是正式發布包。
- 同一最終来源重新對照外觀 **13,340／13,340**、稱呼 **47,388／47,388**及一般讀取／bot公開回覆／別名 **2,662／2,662**全部一致。options為 **207／245、38 缺失、0 選項偏差**，仍只是 metadata 盤點、退出1。

原缺口对照 **556 HTTP／556 偏差**、3 次初始測試的15／4／1個失敗及其來源保留：退休 marker須符合真 manifest／digest與合法ID，摘要欄位順序偏差已修復，測試非法ID／缺欄位已改正，未放寬保護。第一輪完整 raw 在 **2,952 觀測／0已觀測偏差**後中止：驗證器誤把隱私 GET 的原180次限流預期設30；修正腳本後 v2及最終v3完整通過，原限流與中止原文不變。第一次HTTP生成CLI缺必要旗標的錯誤也保留。中間來源与最終來源的兩套 archive／測試／raw均各自固定，不相互冒用。

**原實際 music／account／both erase、管理 delete／reset及 receipt五個入口尚未驗收。** 原V1/V2與新群ledger的合法簽章、待刪除／恢復語意不能由預覽或新v5單元案例替代。另有活動token／分享／copy-source／查回及legacy inspect／retry共38個缺失入口；原checkpoint真schema／大小／保留規則、快取前端／草稿／OAuth、完整B01–B15及投遞交接、最新來源全套、實際版本組合、migration／cutover／rollback及最終最新副本仍阻擋切換。完整367檔／5,373項仍僅屬 `f9949b49b38e766484aa8e832fcd5d7ba9c50c41`。未推送、合入main、部署、正式寫入或真QQ投遞；實作 `both`、文件 `none`，`releaseEligible:false`與正式startup guard保持。


## 原刪除收據的切換承接

2026-12-11 固定來源 `1eca41b96391f0308b49a3e3eb3b0b4f7bcf6f34` 補齊 `POST /api/v2/privacy/receipt` 與 `POST /api/v2/admin/music-erasure/receipt`。離線遷移固定原收據與來源摘要，證據只能新增、不能替換或刪改；原入口透過私有原群 binding 核對 UUID、簽章、secret、結果原文與 applied marker。個人收據保持只有 body secret 的權限，登入撤銷後仍可查詢；管理收據保持原帳號管理員／救援權限、CSRF 與拒絕順序。後來新增的群或收據不能藉公開群 header 或 UUID 被原入口採用。原 V1/V2 未經離線 reconciliation 禁止重播的 guard 及群刪除 journal 未修改。

對照固定正式 `4563395fff44e62e88a6292f73377dd904b68328`，沿用 **2026-12-10 11:37:10.315049（Asia/Taipei）** 的117檔清理副本。原副本收據0；先在隔離的原版副本成功執行 music／account／both、管理 delete_profile／reset_music，建立5份原收據，再複製並遷移。沒有新增群、正式寫入或外部投遞，不把本機產生的收據記成正式待辦。修復前1750觀測中1205個HTTP全部偏差；固定新來源 **1750／1750一致、0偏差**，含1205完整HTTP與545次原109表投影、457次成功查詢、個人20次與管理全域180次限流、錯誤secret、格式拒絕、目標分離與journal不可用時503。全部headers與原始body bytes逐項比較，未正規化。

相關 **9檔／152項**與遷移／備份／HTTP邊界 **6檔／88項**、兩套型別／451 HTTP／227瀏覽器契約／錯誤編譯通過；乾淨Git archive核對 **2681 blobs／17個新API-Bot dist**，不是正式發布包，未建置前端。同一來源重驗原隱私讀取／審核／預覽 **3212／3212**、一般讀取／bot公開回覆／別名 **2662／2662** 一致。metadata options **209／245、36缺失、選項偏差0**仍退出1，不冒稱功能驗收。

第一輪測試將fixture的target誤送入嚴格ErasureProof，原版與候選都拒絕；修正測試資料，沒有放寬契約。擴大測試v1的152項中140通過、12因本機ENOSPC失敗；型別fixture與來源pin檢查失敗也保留。空間恢復後在相同原期限依序重跑v2，152與88項全數通過。raw baseline v1未產生報告的中止保留，v2完成。透明壓縮91份既有證據釋出208490496 bytes，19846份既有證據及17份來源封存摘要全數重核對一致，副本／來源封存未修改；暫時移出已提交舊privacy工作樹騰出壓縮空間後，已恢復相同分支、完整HEAD與7個workspace package binding。

仍未實作／驗收原 `POST /api/v2/me/privacy/erase`、`POST /api/v2/admin/music/:id/erase`、`POST /api/v2/admin/music-reset` 的切換後寫入。原V1/V2全域UUID與結果、選擇／所有權失效、帳號清理、durable append／rollback／恢復不能直接改接V4/V5。其餘活動與legacy入口、真checkpoint schema／大小／保留規則、最新全套、真瀏覽器／草稿／OAuth／B01–B15與投遞交接／版本組合／升級回退及最終最新副本仍阻擋。完整367檔／5373項只屬 `f9949b49b38e766484aa8e832fcd5d7ba9c50c41`，不是本來源全套。實作 `both`、文件 `none`；未推送、合入main、部署或真QQ投遞，`releaseEligible:false`。

## 原管理成分刪除與全群重置

2026-12-11，固定運行來源 `a627351657c65a6847cea846d7cba79ad58e7cf9` 恢復原 `POST /api/v2/admin/music/:id/erase` 與 `POST /api/v2/admin/music-reset`。共用同一 privacy service 與 ledger，使用獨立簽署 V6 `original_admin_music` intent 固定原群來源、lineage 與資源範圍；原 V2 signature、UUID、result bytes 保留。管理／救援權限、CSRF、confirm、receipt-before-stale、preserve、durable append、IMMEDIATE apply／commit 與每路由每分鐘6次限制保持。只清除有來源證明的原群資料，保全他群成分、草稿、身份與歷史；單份刪除保持原 selection lock 順序，不補作原版沒有的全群清理。

- 對照固定正式 `4563395fff44e62e88a6292f73377dd904b68328`，沿用 **2026-12-10 11:37:10.315049（Asia/Taipei）** 的117檔清理一致性副本，未重新擷取。97份未刪除成分全部逐筆刪除，兩位原管理員與救援身份分別RESET，共100次成功指令；完整 **23,885／23,885觀測一致、0偏差**，含995次HTTP及22,890次109張原表投影。全部headers及原始body bytes逐項比較，未正規化、未新增群、外部呼叫0。驗證包含重送、conflict、secret錯誤、target分離、6次限流、交易回滾、重啟恢復及append失敗後阻擋。
- 最終raw v2對78個帳號使用合法confirm與過期revision，確實經過原權限檢查；v1以錯誤confirm提前400的fixture不作逐帳號權限驗收。兩輪結果各自保留。修復前固定来源對照1,297觀測／292偏差亦保留，不改記成功。
- 同一運行來源重新驗證切換前個人／管理收據 **1,750／1,750**、隱私讀取／審核／預覽 **3,212／3,212**、一般讀取／bot公開回覆／別名 **2,662／2,662**全部一致。收據副本原本0，5份收據由隔離的原版副本產生。收據／隱私驗證器沿用的「全部原erase入口已接受」旗標仍為false，因個人erase尚未實作；不能將這些讀取結果當作個人清除驗收。
- 相關9檔／157項與擴大11檔／173項，共 **20檔／330項有通過結果**；兩套型別、451 HTTP、227瀏覽器契約及error compiler通過。擴大測試原172／173結果中一個備份測試因原256 MiB磁碟保留門檻失敗；原檔13項在來源不變、依序執行下全部重驗通過，其他10檔維持原通過結果。沒有調低門檻，也不是最新來源全套回歸。
- 完整SHA的乾淨archive核對 **2,684 Git blobs／17個全新API-Bot dist**及固定Node `v22.22.3`摘要；來源與產物摘要保持。前端未重建，這是本機來源檢查點，並非正式發布包。V6 retained／paired journal與已驗證離線schema19投影保留原V2 UUID，沒有解除原offline reconciliation或正式schema20啟動保護，沒有冒稱真checkpoint／回退驗收。

初次draft的23項失敗、fixture欄位／型別修正、boundary 89／90及expanded 172／173磁碟失敗、receipt raw v1完成比較後因已退役checkout路徑而未產生報告的中止均保留。receipt v2修正驗證器路徑後完整完成。透明壓縮65份既有證據釋出73,711,616 bytes，19,964份v25證據及18份來源archive重新核對，bytes／摘要不變；只退役兩個已核對乾淨、完整Git來源與archive保留的舊階段checkout，沒有刪除副本或證據。

metadata options **211／245、34缺失、既有選項偏差0**仍退出1，只是入口盤點。原 `POST /api/v2/me/privacy/erase` 的music／account／both尚未實作；活動token／share／copy-source／invitation／claim／delegation／result recovery及legacy inspect／retry等仍缺。真checkpoint schema／大小／保留規則、最新全套、快取前端與草稿／真OAuth／B01–B15與投遞交接、實際版本組合、migration／cutover／rollback含後續寫入，以及最終刷新最新副本仍阻擋無感切換。完整367檔／5,373項只屬 `f9949b49b38e766484aa8e832fcd5d7ba9c50c41`。實作 `both`、本紀錄 `none`；未推送、合入main、部署、正式寫入或真QQ投遞，`releaseEligible:false`。

## 原個人清除提交缺口重驗

同日繼續驗證，運行來源保持 `a627351657c65a6847cea846d7cba79ad58e7cf9`，本階段沒有實作個人清除。固定正式 `4563395fff44e62e88a6292f73377dd904b68328` 與相同12/10 11:37清理副本對照，原 `POST /api/v2/me/privacy/erase` 的music／account／both各成功提交一次，共3次；這只是修復前對照，不是候選功能通過。

78帳號與訪客的三種target均使用合法confirm、過期profile revision，原版返回234次409與3次401，確認經過身份／權限／revision檢查而不寫入。另在每種target各自的相同初始副本驗證正確提交、109張原表投影、body-only receipt、重送、secret錯誤、session與重啟後收據，以及嚴格body／CSRF／origin／scope拒絕。完整 **1,248觀測中877一致、371偏差**：267次HTTP中261偏差，981次109張原表投影中110偏差。全部headers與原始bytes保留、不正規化、外部呼叫0、未新增群；原版三次成功不能當作候選已支援。

raw v1在1,137觀測／369偏差後中止，原因是驗證器錯把帳號scope變更預期為403；固定原版實際是 `ACCOUNT_CHANGED` 409。v2修正這項預期、保留原行為與全部中止證據後完整完成，退出1是實際缺口的預期結果。後續須保全原V1 UUID／signature／result與closeAccount清理順序，不能直接alias新V5或沿用只處理管理成分的V6；global帳號關閉、原群成分清除、不可變來源收據與離線恢復須分別證明，再擴大到所有實際帳號。

管理刪除階段v26已獨立重核對 **20,095份證據／19份來源archive**全一致。封存初次磁碟不足的退出120與壓縮v5 ENOSPC失敗保留；核對完整Git blobs後另外退役本任務4個乾淨舊階段checkout，10,688 blobs與分支／archive保留，原entry共用依賴不動。壓縮v6處理2,640份既有證據、釋出33,304,576 bytes，全部19,964份v25證據與18份舊archive再核對，檔案bytes／摘要與資料副本不變。沒有降低256 MiB保留門檻。

所有先前發布阻擋保持。這一階段只有本機驗證與文件，發布範圍 `none`；候選實作仍按 `both`評估，未推送、合入main或部署，`releaseEligible:false`、goal保持active。


## 原個人清除提交與固定來源完整對照

2026-12-11 固定運行來源 `48ffe91f40b986274d9f01b1292cde72c3cec6b4` 補齊原 `POST /api/v2/me/privacy/erase` 的 music／account／both。共用原 submission registrar，保留原 parse、memberWrite、signature、receipt-before-stale、profile revision、active work、durable append、IMMEDIATE commit、恢復與 receipt 順序，以及每分鐘6次限制。獨立簽署 V7 `original_personal` intent 固定原群、來源、lineage、帳號與目標；原 V1 UUID／signature／result 保持，不將個人清除改接 V5 全群成分清除或 V6 管理命令。

個人 music 僅清除原群本人當前成分，保留原鎖定／所有權失效／legacy 清理順序且不增加管理 catalog action。account 保留成分、全域關閉帳號；both 先刪除原群成分再關閉帳號。原 role revision／account_closure history、投票票數修訂、session／QQ／claim／private receipt／動畫與曲庫清理、token rotation、legacy detach、共享資料與 shared_review 結果逐項保全，privacy request 與收據使用原 UUID。新群 membership／platform role／onboarding 私有資料一併退役；完成後只核對 immutable authority／來源／結果，不重做 token rotation。

- 與固定正式 `4563395fff44e62e88a6292f73377dd904b68328` 對照，沿用 **2026-12-10 11:37:10.315049（Asia/Taipei）** 的117檔清理一致性副本，沒有重新擷取。78帳號的三種目標各自從同一初始副本執行，完整 **53,489／53,489觀測一致，0偏差**：**1,714次完整HTTP與51,775次原109表投影**。198次主提交成功，music 73／account 65／both 60；拒絕分別5／13／18次，與原版同樣拒絕。另核對78帳號與訪客的合法confirm＋stale revision，共234次409／3次401。
- 原 bytes／全部 headers 比較，不正規化；每次配對在產生資料前重設相同受控 crypto randomBytes，保留完整 token／hash 欄位。成功後 body-only receipt、secret錯誤、重送、session撤銷、109表 after／restart 與 journal proof 均核對。另驗證receipt-before-stale／conflict、第7次429、durable append後DB失敗整次回滾／重啟恢復、append失敗阻擋，以及格式／scope／CSRF／origin拒絕。外部呼叫0，沒有新增群或真QQ投遞。
- 跨群边界使用最小隔離反例另驗證，不冒稱與不同初始狀態的原版比較。全域帳號關閉必須檢查所有群本人 active event／poll，撤銷會員或停用群不能隱藏仍由本人管理的工作；拒絕前沒有 journal 或DB變更。其他群QQ已由他人持有時，只清除關閉帳號的舊 prelink／target intent，保全現任profile、links／override、session、草稿、native payload與migration map，重啟後仍保持。原群的legacy detach語意維持原版。
- 最終 **21檔／371項全部通過，0失敗／0 pending**，含原管理、隱私、V4/V5/V6/V7 erasure、retained四個 publication 中斷點、paired backup與已驗證schema19歷史投影保留原V1 UUID／archive bytes。兩套型別、451 HTTP／227瀏覽器契約與error compiler通過，16份reviewed source摘要在前後保持。乾淨完整SHA archive核對 **2,687 Git blobs／17全新API-Bot dist**及固定Node `v22.22.3`摘要；前端未重建，非正式部署包。
- 同一固定來源重驗管理個別刪除／RESET **23,885／23,885**、收據 **1,750／1,750**、隱私 **3,212／3,212**、一般讀取／bot公開回覆及別名 **2,662／2,662**，均0偏差。metadata options **212／245、33缺失、選項偏差0**仍退出1；原個人提交metadata一致不代表其餘33個入口已驗收。

私人結果為 `original-personal-erasure-fixed-v1-report.json`、`original-personal-erasure-stage-checks-v2.json`、`original-personal-erasure-raw-v1-execution.json` 及 `original-personal-erasure-independent-verification-v2.json`。獨立核對全部個人wire原文、摘要／長度、78帳號三target與109表比較數、六輪script／log／report摘要，以及各重驗結果；來源／產物／副本摘要保持。

初版draft因account_closure history缺少group_id而出現3項失敗，修正後重驗全數通過。stage v1的HTTP／browser檢查因retained來源pin過期失敗；檢視並更新來源pin後重新生成，stage v2全數通過。建置器v1誤將既有checkout路徑一起改名、未建立archive；v2使用既有固定checkout完成乾淨建置。獨立驗證器v1誤讀收據／隱私report的欄位名稱；v2按原report schema重新完整核對。這些失敗／中止與修復前1,248觀測／371偏差全部保留，沒有放寬產品契約、限流、timeout或256 MiB磁碟保留門檻。

剩餘活動token／share／copy-source／invitation／claim／delegation／results與legacy inspect／retry、原checkpoint真schema／大小／保留規則、快取前端／草稿／真正OAuth、完整B01–B15與sender／binding／pending／retry／sending／uncertain／sent／simulated交接、最新來源全套、實際版本組合、migration／cutover／rollback含後續寫入，以及最終刷新最新清理副本仍阻擋無感上線。既有367檔／5,373項全套仍只屬 `f9949b49b38e766484aa8e832fcd5d7ba9c50c41`。實作 **both**、本紀錄 **none**；未推送、合入main、部署或正式寫入，schema20正式startup guard、`permissionBindingsComplete:false`、`releaseEligible:false`保持。

## 原活動 access、分享與複製的完整對照

2026-12-11 固定運行來源 `1450999b2d94b1f4c1289b2c834cd016ef2dbc83` 補齊原 `GET /api/v2/activities/:id/access/:token`、`POST /api/v2/activities/:id/access/:token/accept`、`GET /api/v2/activities/:id/share` 與 `GET /api/v2/activities/:id/copy-source`。共用原 registrar，以不可偽造的原群binding限定活動、角色、成分、token與結果；公開header／query不能改選群。他群管理者或已保存成分不授予原群資格。保留原分享 `/activities/...` URL與10個複製欄位，不附加新群scope或改變原忽略query行為。

原成分門檻開啟時，在handler解析path／body前先驗證scoped member與原群已保存成分，token preview也保持這個原順序；關閉時才保持不讀身份的preview。接受保留原parse／memberWrite／byToken／UUID／signature／舊receipt／目前access／revision／grant／receipt順序。新結果成對寫入原global receipt、group receipt及scope，全部同一IMMEDIATE交易；舊結果核對frozen digest與scope後承接，不重做grant或補回已撤銷資格。原owner撤銷event_access後仍可重放，普通取得授權者撤銷後404；token輪替、draft與deleted先於receipt拒絕。原每分鐘30次限流保持，必要寫入ABORT或silent IGNORE均完整回滾。

- 與固定正式 `4563395fff44e62e88a6292f73377dd904b68328`、相同 **2026-12-10 11:37:10.315049（Asia/Taipei）** 117檔清理一致性副本對照，完整 **25,789／25,789觀測一致，0偏差**，含 **6,605次完整HTTP與19,184次原109表投影**。36個實際活動、78帳號與訪客的分享／複製及bad token逐項核對，所有headers與原始body bytes保留，不正規化；沒有新增群，外部呼叫0。
- 清理副本的實際有效活動token為0。另在兩邊相同的disposable實際資料clone種入相同token／可見性／revision，明確標示為受控輸入，不能當作真pending token驗收。全部78帳號接受結果為 **71次200／7次原成分門檻403**；成功後stale重放、signature conflict、錯token、撤銷與重啟後重放一致。另核對切換前owner／一般取得授權者、有／無grant的frozen receipts、輪替／draft／deleted、原必要寫入失敗、GET／POST各31次限流，以及8個candidate ABORT／IGNORE反例的完整DB bytes不變。
- 同一固定來源重新驗證個人清除 **53,489／53,489**、管理個別刪除／RESET **23,885／23,885**、收據 **1,750／1,750**、隱私 **3,212／3,212**、一般讀取／bot公開回覆／別名 **2,662／2,662**，均0偏差；六批合計 **110,787觀測一致**。七輪script／log／report摘要核對，metadata options為 **215／245、30缺失、既有選項偏差0**，退出1仍是未完成盤點，不能當作所有入口通過。
- 相關 **26檔／450項有分輪通過證據**，非單輪完整回歸。門檻修正後v3整輪是449／450通過；新反例fixture用了跨群重複ID，觸發既有immutable ownership保護。修正本機fixture後原群活動檔20項全部通過，與來源未變的其餘25檔／430項合併逐項核對；沒有將整輪退出1改記成功。兩套型別、451 HTTP／227瀏覽器契約與error compiler通過。完整SHA乾淨archive核對 **2,689 Git blobs／17全新API-Bot dist**與固定Node `v22.22.3`摘要；獨立APFS copy-on-write檔案保留全部Git bytes，非hard link，前端未重建，非正式發布包。

修復前48ffe91的baseline為 **6,087觀測／5,760偏差**，5,760次HTTP全部不一致；首個286687e候選raw在 **8,978觀測／716偏差**後中止，原成分门檻403被候選放行，是實際功能偏差。驗證器也錯把所有帳號預期為200。補回原門檻並保留原拒絕結果後，以新固定來源完整重驗通過，沒有停用門檻或刪除偏差證據。初次型別錯誤、HTTP CLI參數錯誤、449項擴大回歸的原生恢復5秒timeout、fixture欄位與immutable ownership錯誤亦各自保留；降低並行數重驗，原期限與斷言不變。

私人結果為 `original-activity-access-fixed-v2-report.json`、`original-activity-access-stage-checks-v2.json`、`original-activity-access-raw-v2-execution.json` 及 `original-activity-access-independent-verification-v1.json`。獨立核對全部活動25,789項與個人53,489項比較摘要、6,605／1,714份HTTP wire原文、摘要及長度、七轮結果、來源／dist與117檔副本。透明壓縮既有已完成證據保留原bytes／SHA／mode，256 MiB保留門檻不變；副本與全部來源archive保留。

仍缺4個活動結果查回入口、3個邀請／claim／delegation preview及23個legacy check／inspect／retry入口。原checkpoint真schema／大小／保留規則、最新完整回歸、快取前端／草稿／真正OAuth、完整B01–B15與投遞交接、實際版本組合、migration／cutover／rollback含後續寫入，以及最終刷新最新清理副本均仍阻擋無感切換。既有367檔／5,373項全套只屬 `f9949b49b38e766484aa8e832fcd5d7ba9c50c41`。實作 **both**、本紀錄 **none**；未推送、合入main、部署、正式寫入或真QQ投遞，schema20 startup guard、`permissionBindingsComplete:false`、`releaseEligible:false`與active goal保持。

## 原活動結果恢復與新操作收據差異

2026-12-11 固定運行來源 `623c276c4a6b85d194298f1e7a6d20f95f708379` 補回原 `GET /api/v2/activities/draft-results/:requestId`、`management-results`、`lifecycle-results`、`registration-results`。共用原registrar，以不可偽造原群binding、frozen收據digest及原群resource/person限定原網址；不採用公開群selector、他群admin或他群成分。保留scoped member先於UUID解析、原成分門檻先於handler、忽略query、原strict result與各domain拒絕順序。

草稿結果只檢查活動存在與仍有原角色，已發布或deleted不額外拒絕；生命周期deleted的remove結果只讓現任owner權限恢復；management arrangement／consent保留原schedule／有效person manager限制；registration保留原人員manager或roster、approve／reject需roster的限制。GET只讀，沒有adopt、grant、receipt改寫或業務重放。新group receipt依原群、本人及typed operation linkage定位，保留儲存的signature與response原文；這只保全原結果URL的讀取，不證明新寫入已保留原global receipt契約。

- 與固定正式 `4563395fff44e62e88a6292f73377dd904b68328` 及同一 **2026-12-10 11:37:10.315049（Asia/Taipei）** 117檔清理一致性副本完整對照。修復前來源1450999的baseline是 **1,788觀測／1,352偏差**，1,352次HTTP全部因入口缺失不一致；436張表投影一致。修復後 **1,788／1,788一致，0偏差**，全部HTTP body bytes／headers及原109表投影保留，不正規化。
- 副本實際 `request_results` 收據為0。另在兩邊相同disposable實際資料clone按36個原活動建立 **144筆受控frozen收據**，驗證原owner讀取、跨domain not_found、忽略query與restart後恢復。這些不是正式待恢復操作；真pending承接仍需另外驗收。最小隔離反例另涵蓋撤權、任意剩餘draft角色、deleted／published、malformed signature／JSON／result、consent有效人員、withdrawn報名、原admin及他群admin拒絕、frozen bytes／scope損壞、成分門檻、查詢前後全部DB bytes不變。
- 新生命周期操作另在相同實際資料clone設定相同受控schedule，核對write、retry、結果GET及restart GET。**331觀測／329一致／2偏差**；4次HTTP全部一致，327次表核對中2次 `request_results` 不一致：原版新操作保存global receipt，候選只有group receipt，after-new-write及after-retry-restart都缺原紀錄。這是未修復的原操作資料／恢復契約差異，退出1完整保留；不能把GET讀得回或HTTP一致當成全流程驗收。下一階段優先補原活動write的signature、global操作編號衝突、frozen重試承接、權限順序與原子回滾，不能只填一列或變更驗證投影。
- 同一623c276來源重驗活動access／分享／複製 **25,789／25,789**、個人清除 **53,489／53,489**、管理個別刪除／RESET **23,885／23,885**、收據 **1,750／1,750**、隱私 **3,212／3,212**、一般讀取／bot公開回覆／別名 **2,662／2,662**，均0偏差。加結果讀取共 **112,575觀測一致**；另331項新寫入結果仍失敗，不合併改記成功。九輪script／log／report摘要與完整wire摘要／長度獨立核對。metadata **219／245、26缺失、0選項偏差**仍退出1，純入口盤點不等於功能驗收。
- 相關 **10檔／120項單輪全部通過**、兩套型別、451 HTTP／227瀏覽器契約及error compiler通過。完整SHA乾淨archive核對 **2,691 Git blobs／17全新API-Bot dist**及固定Node `v22.22.3`摘要；APFS copy-on-write獨立檔案，非hard link。前端未重建，非正式發布包。初輪結果registrar抽取缺少原management helper、fixture欄位／原confirm與測試假設錯誤、型別unused參數、HTTP helper path validation失敗均保留；按原契約及audited local route graph修正後重驗，未放寬權限、斷言、timeout或256 MiB reserve。

私人證據為 `original-activity-results-fixed-v1-report.json`、`original-activity-results-post-write-v1-report.json`、`original-activity-results-stage-checks-v1.json`、`original-activity-results-raw-v1-execution.json` 與 `original-activity-results-independent-verification-v1.json`。封存延續v30全部20,489筆證據、22完整來源及所有失敗，新增固定来源完整archive；透明壓縮只作用已完成證據，原bytes／SHA／mode不變，沒有刪除副本或歷史來源。

仍缺3個invitation／claim／delegation preview及23個legacy check／inspect／retry入口；新原活動write／frozen replay／global key契約未完成。真checkpoint、最新完整回歸、快取前端／草稿／真正OAuth、完整B01–B15與sender／binding／pending／retry／sending／uncertain／sent／simulated交接、實際版本組合、migration／cutover／rollback含後續寫入與最終刷新最新清理副本仍阻擋無感上線。367檔／5,373項全套仍只屬 `f9949b49b38e766484aa8e832fcd5d7ba9c50c41`。實作 **both**、本文件 **none**；未推送、合入main、部署、正式寫入或真QQ投遞，schema20 startup guard、`permissionBindingsComplete:false`、`releaseEligible:false`與active goal保持。
