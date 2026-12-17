# 原群單群對照：2026-12-09

本批程式評估範圍 `both`：修正群活動讀取模組及草稿列表；bot 查詢與投遞來源也匯入該活動模組，因此核對下游影響。本文與服務版本紀錄範圍 `none`。本機程式提交 `63f17bab77d8cdd9d6923958fa882a9bc3611342`；沒有推送、整合 main、正式部署或正式資料寫入。結果仍阻擋發布。

## 固定基準與隔離

- 2026-12-09 22:44–22:45（Asia/Taipei）唯讀核對 server2 實際 API、前端及 bot，來源均為 `4563395fff44e62e88a6292f73377dd904b68328`。web／bot 各 8,442 個檔案的 inventory、摘要、mode，以及實際程序 exe／cwd、固定 Node v22.22.3 與既有健康紀錄一致。前端 current、version 與 API pin 一致；本輪未另遍驗獨立前端所有靜態檔摘要。
- 新清理一致性副本擷取於 **2026-12-09 22:45:13 Asia/Taipei**（`2026-12-09T14:45:13.033067+00:00`）。77 users、36 events、190 attendees、99 music profiles、164 music entries、110 anime entries；117 個受摘要核對的資料／刪除紀錄／圖片檔案。
- 清理資料庫 SHA256：`b2c53976cb4768054c5d1fa12eae42cbbd2d4dcb1e5685e308c95d37a9c9fb45`。刪除紀錄與資料庫 marker 一致；正式登入／授權、PIN 與全部 outbox 已清除，通知及外部投遞停用。這份副本不能驗證正式待送或仍有效的正式憑證。
- 原版 oracle 核對固定提交的 2,267 個 Git blobs，265 個程式輸入均來自該來源；依賴 lock 相同，30 個已安裝依賴版本逐項相符。沒有以功能分支的原版函式冒充正式基準。
- 新舊流程各使用同一份資料的獨立 memory database、相同時間／輸入／設定，以及只作用於副本的測試登入。候選只遷移原群，群數始終為 1，沒有建立 B／C。遷移後 72 張原群表的原欄位、順序與內容完全一致；所有 HTTP 讀取後兩份副本摘要不變，外鍵有效，來源檔未改，外部請求為 0。

## 已修正並重驗

1. 群活動列表與個人活動列表原本只回傳 `myRegistration`，漏掉正式版已有的 `myWaitingPosition`、`myConfirmationState`。現在依原版選取本人的有效報名，使用本群 party／attendee queue 順序計算候補位置，保留待確認狀態與沒有報名時的明確 null。正式副本的 upcoming／history／個人列表重驗一致；副本目前沒有 waiting，候補排序另以最小隔離案例驗證，不能冒稱正式 waiting 資料驗收。
2. 群 `me/activity-drafts` 列表原本多加成分門檻，導致正式副本中未填成分的會員由原版 200 變成 403。現在依原版規則讀取本人／被授權的草稿列表；活動內容的既有門檻、會員與跨群授權仍須通過。副本重驗由 403 恢復 200 且內容與原版一致。

永久回歸涵蓋完整新舊活動列表、隊列按 party 順序而非 attendee 插入順序、confirmed／pending／無本人狀態、同帳號其他群隊列，以及未填成分讀草稿、匿名／非會員拒絕和其他群草稿隔離。

最後相關回歸 **11 檔／74 項通過**：活動及草稿等 6 檔 39 項、application／列表設計／瀏覽器 cache 3 檔 21 項、群 bot 回覆與 dispatch 2 檔 14 項。TypeScript rebuild 檢查與 API／bot 建置通過。沒有重跑本提交的完整 5,201 項回歸，也沒有新增頁面／瀏覽器視覺驗收。前輪 fixture 缺 description 的失敗及 oracle 建置診斷均保留；沒有放寬產品斷言。

## 實際對照結果與剩餘偏差

下表數字是重複回應／輸入的觀測數，包含成功與拒絕分支，不是功能數。HTTP 與 bot 原始內容直接比較，沒有把文字、錯誤、排序或網址改寫後再算通過。

| 範圍 | 結果 | 限制或實際差異 |
| --- | --- | --- |
| 測試登入延續 | 通過：4 種角色的身份投影一致 | 原 token 的 authenticated／nickname／scope／CSRF／QQ／同意狀態一致；是隔離合成登入，並非正式憑證擷取 |
| Session 整體契約 | 偏差：4／4 | navigation mode、成分設定／狀態與原 admin 標記不同；前端是否完整承接原操作仍未驗證 |
| 活動內容讀取 | 728 個原版成功回應完全一致 | 全部觀測 1,260 個，仍有 379 個拒絕回應的狀態／code／提示不同；拒絕差異亦阻擋一致性驗收 |
| 列表、成分、番劇等讀取 | 100 個觀測：85 相同、15 不同 | 原版 62 個成功回應。修正兩項後仍有訪客詞條由 200 變 401、公開 creatorName 不同、參加紀錄識別及排序／name 欄位不同等 |
| 原管理與原 API 入口 | 偏差 | 原 `/api/v2/admin/session`、`admin/users`、`admin/registration`、`me/profile`、`music/claim` 在演練 app 缺少對應舊入口，原成功回應變成 404；不能算原管理操作已承接 |
| Bot 別名／解析 | 通過：244／244 | 不含外部投遞驗收 |
| Bot 原始回覆 | 1,030 個觀測：86 相同、944 不同 | 文本中的深連結、markdown／按鈕 URL 與排行文字有變更；舊連結原目標、模板及回呼仍未完成完整一致性驗證。先前把網址與「全站／本群」文字正規化的比較不能代替此結果 |
| 原投票 token／參加紀錄 ID | 未驗證原操作延續 | 群作用域的 opaque token／ID 已改變；須另證明舊連結與未提交表單仍可繼續，不能僅憑值不同判斷全部業務結果 |
| Bot 管理／維運設定 | 未驗證 | 隔離原版 bot 管理讀取尚有 400，缺少完整 runtime 設定驗收；不能推論正式管理頁同樣失敗。救援憑證、維運與 service grant 承接仍待補 |

## 原找回授權的五個切換階段

使用上述最新副本的一筆實際未關聯成分，只在獨立副本設 synthetic PIN，原版 API 使用記憶體 fake QQ provider 完成原 callback／finish 邏輯。沒有連 QQ 或使用正式憑證；`capturedPendingOperation:false`。每個切換階段另建立獨立的原版與單群候選，不修改擷取來源。

已逐項比較：授權前 pending、已附 OAuth 的 pending、OAuth verified 尚未確認、輪換 token 後 authorized、完成關聯但 finish 回應遺失。20 個對照中，裝置身份與原 claim 欄位／expiry 共 10 個一致；另 10 個是明確偏差：

- 五個原 pending／authorized／completed 狀態在候選均變 unavailable；原內容保存不能替代授權承接。
- 三個 pending 階段重試同一原 requestId／輸入，原版 200，候選因 input signature 不同回傳 409 `REQUEST_CONFLICT`。只補群 authority row 仍不足以修復原重試協議。
- authorized 完成與 completed 原結果查回／finish 重試，原版 200，候選 409 `CLAIM_UNAVAILABLE`。

原 claim authority、原輸入簽章、token／OAuth lineage 與 expiry 必須整體承接。清理候選工具拒絕 active credentials／claims 的防護保持；本次沒有藉放寬該防護來製造可發布候選。

## 證據與發布狀態

私人證據位於忽略版控的 `artifacts/private/group-single-parity-20261209-v1/`，目錄 0700／檔案 0600。最後固定程式提交的 `single-group-read-report-v5.json`、`claim-handoff-report-v2.json`、原始差異、來源驗證、測試與建置紀錄分開保存；早期無效 period／不足身份投影及其他診斷輪次不採為最後驗收證據。

`schema 20` 正式 startup guard、`releaseEligible:false` 保持。正式 scoped runtime、原授權／入口／設定、完整瀏覽器步驟、bot B01–B15／投遞交接／待送／重試／不確定結果／歷史／限流、外部服務及升級／回退等仍未完成。任何偏差或未驗證項目都阻擋正式切換；本輪沒有宣稱全部原操作一致。
