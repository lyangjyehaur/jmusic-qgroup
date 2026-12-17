# 2026-12-10 原成分認領延續

功能評估範圍 `both`，本文範圍 `none`。只有本機功能分支修改與隔離驗證，沒有推送、合入 main、部署、正式資料寫入或 QQ 投遞。原群全部操作一致的門檻、schema 20 正式 startup guard 與 `releaseEligible:false` 保持。

## 固定來源

基準為 2026-12-10 11:35:11.756870（Asia/Taipei）唯讀核對的正式 `4563395fff44e62e88a6292f73377dd904b68328`，web／bot／frontend 來源均相同。兩個原生服務各核對完整 8,442 檔 manifest、固定 Node 與程序 exe／cwd。

使用 **2026-12-10 11:37:10.315049（Asia/Taipei）** 清理一致性副本，117 份 DB／ledger／媒體核對；DB SHA256 為 `a2a8027206afab625bd6f509f8727585fefc296eef571f5cfc0dd77ea84d1abf`。副本含 78 個使用者、36 個活動、190 個參與者、100 個成分、164 個音樂條目與 110 個動畫條目。正式憑證、PIN 與待送工作清除，通知與外部投遞停用。

本階段修正固定為 `bcbba2798850a71b489bb4d02072b37b8d935400`，開發於獨立 `codex/multi-group-claim-parity` 分支。已整合的 Bot、finance 分支沒有繼續開發。

## 修正與保全

- schema 19 → 20 遷移只承接精確原群來源、目前有效裝置／帳號／訪客、未過期 PIN／成分 revision／epoch 的 pending authority，以及有精確 legacy_claim audit 的 completed ownership。原 intent 欄位不改寫；runtime 不自動重建遺失憑證。
- 原認領 URL 重用原 HTTP validation、account scope 與 CSRF 協定，全部資料操作仍經 scoped service。目前群資格、裝置、claim、PIN、revision、epoch、OAuth identity 與最終確認均核對。schema 19 保留原路由註冊，schema 20 rehearsal 才註冊 adapter；正式 startup guard 不變。
- 原群保留 start digest、nickname／失效狀態投影、completed epoch／audit 格式、QQ 限流對照行。新群仍使用群 QQ bucket，IP 濫用限制仍共用。
- 舊 OAuth request 沒有 musicClaimGroupId 時，只允許精確 claim ID、目前 token、target account 與凍結原來源相符的請求，保留 `/me/music/recover`。明確 group hint 保留 scoped 回程，錯群不回退。
- 原「重新開始」只刪除舊 intent／proof，保留已開始的帳號 QQ 登入；晚到的登入不能認領刪除或替換後的 intent，session rotation 仍清除其他認領。新群保留舊 attempt 失效語意。原 intent 已實際取消／替換後可用同 requestId、fresh PIN 重新開始；跨群 root 不移動。
- 原群認領不因不影響認領的姓名註冊、catalog／成分門檻設定版本變動而失效，也不刷新舊 proof。每次仍重驗目前 admission；listed 拒絕、群 revision、membership revision／ABA、actor／role、遺失 proof、PIN／revision／epoch／過期的檢查保留，新群設定 revision 保持嚴格。
- 款項與結算的同 key 不同內容錯誤保持 plain、固定 code 的 DomainError，不添加原版沒有的 display metadata。

## 直接對照

原、新使用相同最新副本、初始狀態、時間、輸入與受控外部回應；候選只有原群。原 URL／headers 直接比對，不正規化回應、token、錯誤、欄位或排序。配對 OAuth 僅固定隔離 entropy，不改寫回應。

| 情境 | 原始觀測 |
| --- | --- |
| 訪客登入新帳號 | v25：1,815／1,815 一致 |
| 既有會員綁定 QQ | v24：1,815／1,815 一致 |
| 訪客登入既有帳號，含缺少 used attempt／subject 不符／identity 移除 | v26：2,079／2,079 一致 |
| 款項／結算舊表單、回執、重送、衝突、結果遺失後恢復 | finance v7：514／514 一致 |

認領合計 **5,709／5,709**。每個情境涵蓋 pending、已附／verified OAuth、token rotation 後 authorized、完成回應遺失、replacement 晚到登入、取消後重用 ID、過期、PIN／成分 revision／epoch／owner 改變，及設定狀態變動後的延續。比對原 72 張群表全部原欄位與順序、12 張帳號表；來源不改寫，FK 有效，fetch 為 0。

設定情境先在隔離副本建立對等原設定狀態，並實際呼叫候選 scoped policy command，再對照認領完整流程；`settingsStateSetupOnly:true`、`settingsHttpParityCovered:false`，不宣稱管理設定入口已保全。

所有 PIN、session、OAuth 與 pending 狀態都由實際副本的 profile／account 在本機受控建立；`capturedPendingOperation:false`。2026-12-10 11:42:50（Asia/Taipei）正式 claim aggregate 唯讀盤點為 schema 19、intent 0、未過期 pending／authorized 0；此盤點不是切換交接驗收，沒有匯出正式 credentials。

## 回歸與失敗保留

最終固定來源、原 `vitest.rebuild.config.ts`、單 worker 的認領／auth／migration／HTTP／權限／erasure／款項／結算相關 **18 檔／232 項全部通過**，81.38 秒。沒有提高 timeout 或放寬斷言。

保留所有實際失敗：早期 raw v7 為 6 個偏差（成員資格變化後 scoped header 過時），v15 為 14 個偏差（replacement 使已開始帳號 OAuth 失效），v19 為 3 個偏差（取消後 requestId 重用），v23 為 10 個偏差（姓名註冊設定 revision 使原 pending／authorized 失效）。初輪 18 檔標準回歸 178／230 通過、52 失敗，主要是 schema 19 重複註冊與錯誤產物核對；設定補驗兩項先確定失敗。finance v5 為 512／514 一致，兩個錯誤回應多了 display metadata。各修正均另有後續固定來源重驗，失敗沒有覆寫為成功。setup／診斷腳本失敗另保留，不計候選業務通過或偏差。

先前 root 完整 v6 已結束：357 檔中 355 通過／2 失敗，5,237 項中 5,235 通過／2 失敗，2,989.03 秒，不含本認領修改。一項是固定 code collector 錯誤，一項是原 5,000ms bot restore test 逾時；期間有短、低優先級 claim 診斷重疊。後者的單項與整檔另在原限制下隔離通過（整檔 46 項、124.44 秒），不把完整 v6 改記通過。整合本修正後仍需另跑完整回歸。

TypeScript rebuild／runtime、451 HTTP operations／227 browser bindings 及全新 API／Bot 建置均通過。乾淨固定提交的 **2644 個 Git blobs**、固定 Node 與 **17 個完整入口／引用檔案**逐項核對，`claim-fixed-source-v2-checkpoint.json` 保存來源與完整建置摘要。這是本機驗證產物，不是正式發布包；HTTP 的 `permissionBindingsComplete:false` 保持。

## 剩餘發布阻擋

上述只證明列出的認領與財務子集。原 session／匿名入口、全部舊 namespace、管理／救援與設定入口、所有原角色／設定變動、cached 舊前端、瀏覽器草稿／未知結果、完整 B01–B15／callbacks／正式 Bot 綁定與設定、pending／retry／sending／uncertain／sent／simulated 交接、實際 scoped runtime／版本組合／升級與回退仍須完成。正式切換仍阻擋，不能宣稱可無感上線。

私人主證據位於 `artifacts/private/group-single-parity-20261210-v1/`：`claim-handoff-report-v24.json` 至 `v26.json`、`finance-forms-report-v7.json`、`claim-standard-v3-result.json`、`full-regression-v6-result.json` 與 `full-v6-timeout-file-isolated-v1-result.json`。所有輸入、原始差異、資料與身份保留在忽略版控目錄，不公開提交。
