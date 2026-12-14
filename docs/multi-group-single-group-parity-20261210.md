# 2026-12-10 原群公開讀取與拒絕順序對照

功能評估範圍 `both`，涵蓋 API、共用 HTTP 契約與 bot 依賴的網站入口；本文及服務分布文件範圍 `none`。本輪僅本機修改、隔離驗證及正式唯讀核對，沒有推送、合入 main、正式發布或真 QQ 投遞。候選正式入口的 schema 20 守衛及 `releaseEligible:false` 保持。

## 固定版本與最新副本

2026-12-10 08:22:36（Asia/Taipei）唯讀核對，正式 web API、前端及 bot 仍為 `4563395fff44e62e88a6292f73377dd904b68328`。web／bot 各 8,442 檔 manifest、摘要與 mode、實際程序 exe／cwd、Node v22.22.3 與既有健康紀錄一致；前端 current／version／API pin 一致。本輪沒有另遍驗前端全部靜態檔案，也沒有重新核對其他服務配置。

清理一致性副本擷取時間為 **2026-12-10 08:22:37.459747（Asia/Taipei）**，原記錄 `2026-12-10T00:22:37.459747+00:00`。117 份資料庫、刪除 ledger 與圖片檔案逐項核對 size／SHA256；資料庫摘要為 `f258a3e2655bd281a65103e44b5ee9318d1c83200ed5a06d9a9775aaddb93f47`。副本包含 78 個帳號、36 個活動、190 筆報名、100 份成分、164 個音樂詞條及 110 個番劇詞條。正式登入／授權／PIN／待送工作清除，通知及外部投遞停用。

原版 oracle 使用上述固定正式提交的已核對 archive；主程式 2,267 個 Git blobs 與 265 個建置輸入核對保持。另補建原版圈子與分房 worker，逐項確認 worker 的 workspace 輸入來自固定原版。先前驗證包缺少 worker，使原版圈子讀取回傳 `CIRCLE_FAILED`；這是驗證包缺口，不能推論正式圈子功能失敗。保留早期診斷，最後結果只採補齊 worker 的對照。

變更前候選使用 `c68dc5b215828f2892028e48cecb13b422fa3e44` 的獨立 archive 與演練 app 建置。公開讀取與 query 階段候選為 `403eaffb70fdd83cf0083bca82bfcf434fc1c74d`，含 `2ad9c607d14fb5ae7447e78a954dbeecd8695256` 的行為修正與後續 path 契約綁定。其完整回歸保持固定程式來源；後續在獨立工作樹 `codex/multi-group-parity-denials` 修正拒絕回應，固定 `6d362b56c3b6aeb3f1d9733aaa64dcb8b6bbfac9` 的出席／結算與 `f568db671f40811cd50b3bb615843501d82fedda` 的包間保全。拒絕回應階段的實際副本對照為 `f568db671f40811cd50b3bb615843501d82fedda`；後續以 `b69db77026ec5e409e4a69ed0671e2cf345832c9` 保全參加紀錄識別碼，再以 **`0d567a66608a3dd6d193417651279de2dbfe0ace`** 保全投票 token 與回執。這些修正先在獨立工作樹完成；主工作樹的標準設定驗證另記，不能冒用較早版本的完整回歸。新舊各自使用同一副本的記憶體資料庫、相同初始狀態／輸入／時間／設定；正式副本始終不改寫。主對照候選僅遷移原群，沒有建立其他群。

## 修正與相關檢查

- 群 scoped `/groups/:groupId/music/entries` 恢復原匿名讀取語意；公開目錄恢復原 `creatorName` 顯示投影。明確 `publicMusicCatalog` 政策獨立於活動公開與成分門檻；公開讀取不因過期 cookie 或錯誤帳號 scope 改成拒絕。私人群仍要求有效 scoped membership。
- 公開 catalog context 僅可讀詞條與彙總投影，不授予成分、身份端點或寫入權限。公開目錄 HTTP 不輸出原始作者 ID、QQ 聯絡、留言或性別；所有資料仍以群條件查詢。撤銷公開政策、過期 context 與其他群資料的隔離另以最小案例驗證。
- 活動、本人活動、參加紀錄、歷史、投票列表、匹配、圈子及找搭子等查詢，恢復原 login／account scope／music gate 與錯誤參數的拒絕順序。門檻關閉時的本人身份及必要成分檢查也按原順序執行；token、receipt、mutation 的既有授權處理保留。
- 每條使用 query pre-handler 的路由直接綁定其 path parser，共用 helper 不再讀取未被路由圖審核的 `request.params`。兩個重疊 path 綁定保留資源 ID、原 80／128 字限制及送出前拒絕；沒有新增字元限制。
- HTTP 身份邊界描述逐項核對，更新 18 個變動 source pins、補上兩個 context 來源，同步生成兩份瀏覽器綁定。451 operations／227 browser bindings 通過；`requireAllOperations:true`、`boundaryCoverageComplete:true` 與 `permissionBindingsComplete:false` 保持。

最後相關回歸 **16 檔／163 項通過**：群 API／原列表／錯誤等 6 檔 38 項，HTTP client／瀏覽器綁定等 5 檔 75 項，HTTP 契約／邊界／OpenAPI／path／query 來源等 5 檔 50 項。完整 web／API／bot 本機建置包含重新生成、契約檢查與 TypeScript 檢查，已通過；沒有本輪瀏覽器視覺或完整操作驗收。

中間版的動態錯誤文案、path 路由圖、未同步生成檔及型別拒絕均保留診斷，最後改用原有 literal 錯誤、明確 path 綁定及同步生成檔。新 path 測試曾把 32 字識別誤認為原版應拒絕，已改驗原 128 字上限的超長案例，沒有修改產品接受範圍。

## 出席、結算及包間拒絕回應保全

`6d362b5` 保留原 `ATTENDANCE_PERMISSION`、出席／現場補錄各自提示及 `SETTLEMENT` 結算拒絕。最新副本的活動差異先由 99 降至 33；剩下 33 個都是包間讀取直接呼叫通用 scope helper，仍回傳 `ACTIVITY_PERMISSION`。`f568db6` 將包間讀取綁定結算授權，包間保存及回執恢復共用原 owner 拒絕語意，保留原 `SETTLEMENT` 與「只有發起者或管理員可以分配包間及指定付款人」。沒有改動權限集合、跨群限制、存取驗證或回執重驗。

永久回歸涵蓋原七組管理權限、原 owner／管理員、不同群、活動單獨授權、權限撤銷、出席／現場補錄／結算／包間回執及完整包間 HTTP 回應。最後 **13 檔／133 項通過**，`f568db6` 的 TypeScript 檢查與 API／bot 建置通過。451 operations 的契約檢查仍通過；原審核旗標保持。原版與候選包間讀取／拒絕保存的單元案例使用最小資料；這不等於全部實際資料寫入流程已對照。

獨立工作樹初期共用依賴導致簡繁提示測試失敗；主工作樹相同原檔 5 項通過，獨立套件連結後仍重現。最後以私人 Vitest 設定將 `@qgroup/domain` 的解析固定為本樹來源，原測試檔完全還原、臨時診斷移除，簡繁 5 項及上述 133 項全部通過。沒有修改斷言、測試時限或產品提示規則；正式切換仍需完成實際 runtime 與標準完整回歸。早期失敗及解析診斷保留，不混入成功數。

候選 2,638 個 Git blobs 與乾淨工作樹逐項核對；17 個本機 API／bot 建置檔案封存在私人目錄，附 SHA256／size 與本機 Node 摘要，標記為驗證產物、不是正式原生發布包。這一階段沒有新增瀏覽器完整操作驗收。

## 參加紀錄識別碼與投票延續

`b69db77` 讓固定 `rebuild_v2` 遷移來源群保留原公開會員識別碼，恢復同分排序與既有會員連結；後續新增的群仍使用各自識別碼。識別碼選擇不授予權限，群 SQL、目前資格及私密群限制保持。原 HTTP 排名與每個會員連結的永久對照加入回歸，實際副本的兩個參加紀錄差異消除。

`0d567a6` 使用相同固定來源保留原投票 token、請求簽章、回執時間格式及建立草稿識別碼。原不可判定的回執只以凍結摘要參與 token 投影，不授予採用或重播權限；遷移生成的建立草稿別名不重複計數。原群新操作的回執投影在目前資格、Origin、CSRF、群 scope 與業務權限核對後執行，重送仍重新驗證目前權限；新群保留群 token。原有已提交但未承接的請求恢復仍是發布阻擋。

最後相關回歸 **19 檔／181 項通過**（`ballot-related-v3.log`），涵蓋投票、參加紀錄、群管理、精確活動權限／回執、finance／結算／包間與五份 HTTP 來源／邊界檢查；TypeScript、451 operations、227 browser bindings 及 API／bot 建置均退出 0。獨立工作樹沿用已記錄的私人解析設定；未調整期限、斷言或原始回應。2,639 個 Git blobs 與乾淨來源逐檔核對，17 個本機編譯檔案另附摘要保存在私人目錄，仍不是正式發布包。

同一實際副本、原擷取時間與原有可投票資料，使用本機合成身份進行未提交表單的 HTTP 延續：其他人填答、本人保存、相同 requestId 重送、同秒改答再改回、舊表單衝突拒絕，以及完整回應／回執／原 72 張群表投影共 **95／95 一致**。來源副本不改寫，只有原群，FK 有效，外部 fetch 為 0。`capturedPendingOperation:false`，不是捕捉正式 pending；也不等於完整瀏覽器表單、原未知結果採用或全部寫入已驗收。

## 主工作樹整合驗證

四個獨立修正已保留完整歷史整合至本機功能分支，固定 `a758c3b77a478d37ec9bea08349ab2067b9c0181`；沒有合入 main、推送或部署。相對 `0d567a6` 的 apps／packages／HTTP 審核來源無差異。主工作樹使用原 `vitest.rebuild.config.ts`，**21 檔／205 項通過**，包括原權限組合與簡繁提示；TypeScript 及 API／bot 建置退出 0。2,640 個 Git blobs 與乾淨來源逐檔核對。

主工作樹來源另做原版直接對照（`single-group-read-report-after-v9.json`、`public-read-report-v7.json`、`ballot-write-report-v2.json`）：一般 100／100、活動 1,260／1,260、公開 query 240／240、投票 HTTP／回執／原 72 張表投影 95／95 均一致。仍只有原群、來源副本不改寫、FK 有效、fetch 0；全部原始回應直接比較，沒有正規化。

本機建置目錄有 124 個歷史或無關 mjs 檔案，最初 glob 封存不計為已驗證產物，私人診斷保留。後續依建置器全部入口及實際引用選定 17 個當前檔案，逐項核對 SHA／size，封存於新的私人目錄；來源與完整清單見 `integrated-code-source-checkpoint-v1.json`。仍不是正式發布包。

下一輪完整回歸記錄為 `full-regression-v5.log`，以提交文件後固定的整合來源執行；完整 SHA、啟動時間與來源摘要以私人 run-source 記錄為準。此前的 21 檔驗證、實際副本對照及單檔逾時重驗均不能代替該輪完整結果。

## 原始回應對照

以下是重複觀測數，包含成功與拒絕分支，不是功能數。直接比較 HTTP status／完整 JSON，以及 bot 文本、markdown、按鈕與 URL，沒有正規化錯誤、排序或連結。

| 範圍 | 變更前／最後結果 | 剩餘問題或限制 |
| --- | --- | --- |
| 公開目錄與拒絕順序 | 門檻開／關各 120 個，**240／240 一致** | 8 種本機合成身份／scope 情境；原群實際資料副本，兩份 DB 的讀取前後摘要不變 |
| 活動內容 | 1,260 個：881 → 1,161 → 1,227 → **1,260 一致** | 原版 728 個成功回應全部一致；本輪活動讀取拒絕回應已無差異，全部寫入／瀏覽器操作仍待完整對照 |
| 活動拒絕偏差 | 379 → 99 → 33 → **0** | 原 `ATTENDANCE_PERMISSION` 與結算／包間的 `SETTLEMENT` 及提示均恢復；原始 JSON 不正規化 |
| 一般列表／音樂／番劇等 | 100 個：87 → 96 → 98 → **100 一致**；原版成功 64 個 | 本輪投票 token 與參加紀錄識別碼／排序差異已消除；完整瀏覽器與所有既有草稿延續仍待驗 |
| 登入身份投影 | **4／4 一致** | 合成登入 token；完整 session 的 navigation／admin／musicAccess 契約仍 4 個偏差 |
| 原管理入口 | 15 個：1 一致／14 偏差 | 原業務與維運授權、救援登入及完整管理設定尚未承接；隔離缺配置的 400 不推論為正式行為 |
| 原 API 入口 | 5 個仍偏差 | 原 profile／claim／admin 入口仍缺 scoped compatibility adapter |
| Bot 解析／別名 | **244／244 一致** | 不含外部投遞 |
| Bot 原始回覆 | 1,030 個：86 一致／944 偏差 | 原文本深連結、markdown／按鈕 URL 與排行文字仍須保全 |

圈子原版 worker 補齊後，兩個原成功回應與候選一致。上表變更前／後均使用完整原版 oracle 和同一份最新副本；早期缺 worker 的 503 不混入最後數字。

## 找回、完整回歸與發布阻擋

後續 Bot 修正 `980b8e726881fea632e350962423fd296b274a5a` 已將原群回覆偏差 **944 → 0**，1,030／1,030 原文／Markdown／按鈕／網址直接一致；活動通知 1,120／1,120、完整本機 QQ POST 442／442 亦一致。獨立與主功能工作樹相關回歸、型別與建置通過；主樹標準相關及 HTTP 回歸共 13 檔／123 項。上表 Bot 舊數字保留為修正前觀測，最後來源與限制見[Bot 固定來源驗證](multi-group-bot-parity-20261210.md)。

固定修正前 `ac04245b7e90d272aafc73f6406c35a76f2bc28d` 的完整 v5 最終退出 0：357 檔／5,232 項通過，2,856.43 秒；原期限與斷言保持，後段有低優先級局部檢查重疊。這輪不含最新 Bot 修改，不代替其完整回歸；下述 v4 失敗與獨立重驗仍保留。

在最新副本的實際未關聯成分上，僅於記憶體副本設 synthetic PIN，fake provider 走固定原版的 QQ callback／finish。五個階段包括授權前 pending、已附 OAuth、verified OAuth、token 輪換後 authorized，以及完成但 finish 回應遺失。最後候選 20 個對照中，原 row／expiry／裝置身份 10 個一致；另 10 個仍有原狀態 unavailable、原 requestId 重試 `REQUEST_CONFLICT`、finish／結果恢復 `CLAIM_UNAVAILABLE`。`capturedPendingOperation:false`，不是擷取到的正式未完成授權。

最新 Bot 來源尚未取得完整回歸結果。前三輪退出 130，不計全套成功；期限與斷言未調高或放寬。固定 `403eaff` 的 1 worker 完整回歸已結束（`full-regression-v4.log`），退出 **1**：356 檔中 355 通過、1 失敗；5,208 項中 5,206 通過、2 失敗，耗時 3,196.27 秒。兩個失敗都在 `forward-legacy-reset-generations`，超過原 5 秒時限（5,333ms／34,379ms）。執行期間曾與型別及局部檢查重疊；較長逾時時型別檢查已結束，不能把原因全部歸為並行負載。

全套結束後，在没有其他重負載時，使用相同 `403eaff`、標準設定、原 5 秒期限及全部斷言，單獨重跑整個失敗檔案（`timeout-reproduction-v1.log`）：**1 檔／35 項通過**，退出 0，89.61 秒。兩個原失敗案例均在原期限內完成，第一項為 3,370ms。這是獨立重驗，不能將已失敗的整輪改記成功，也不是 `0d567a6` 的完整回歸。

schema 20 正式 startup guard 與 `releaseEligible:false` 保持。除上述偏差，正式 scoped native／bot runtime、原授權與入口、完整瀏覽器操作、B01–B15、投遞交接／pending／retry／sending／uncertain／sent／simulated／history／pacing、外部服務及升級／回退仍未完成全部證據。任何偏差或未驗證項目都阻擋正式切換。

私人證據在忽略版控的 `artifacts/private/group-single-parity-20261210-v1/`，最新讀取採 `public-read-report-v6.json`、`single-group-read-report-after-v8.json`，投票寫入採 `ballot-write-report-v1.json`，均綁定乾淨 `0d567a6`；來源與建置核對採 `ballot-code-source-checkpoint-v1.json`。`single-group-read-report-before-v2.json` 及各中間版保持，找回報告 `claim-handoff-report-v4.json` 仍是 `403eaff` 的最後觀測。完整回歸失敗及獨立重驗另以 `full-regression-v4-result.json` 記錄；原始比較／差異、來源建置／核對紀錄全部保留。資料、原始差異、媒體及來源副本均保留於私人目錄，不公開提交。
