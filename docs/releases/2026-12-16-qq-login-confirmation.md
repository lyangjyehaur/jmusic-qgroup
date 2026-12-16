# QQ 登入確認頁准入修正

發布範圍 `web`（api、frontend）。QQ `/auth/qq/callback` 原本正常返回 303，但它跳轉的 `/auth/confirm` 被群組准入攔截成 `GROUP_ACCESS_REQUIRED`／403，導致訪客與未放行帳號無法完成確認。新版只將確切 `/auth/confirm` 加入群准入 bootstrap，保留 OAuth state／工作階段／期限／code 驗證、CSRF、拉黑優先，以及所有面板／成分的資格檢查。其他 `/auth/*` 路徑不因此放行；登入本身不授予群資格。

## 固定版本與發布

2026-12-16 的固定來源 `b9550a0ff83fd41352ee552f7a006126d76fae2b` 已先整合並雙推 main、核對兩個遠端 SHA，來源檢查通過後由 server4 從乾淨 Git archive 建置。API 與相容前端於 2026-12-16 10:38:33（Asia/Taipei）切換，2026-12-16 10:39:33 的 loopback／公開 HTTPS 完整唯讀核對通過。使用既有核准工具 `de164f7e892df9c1932ecb89c9a445020d1bf6e3`，bot PID 保持 1391792。

| 產物 | 完整來源 commit | manifest SHA256 | 實際程序 |
| --- | --- | --- | --- |
| API | `b9550a0ff83fd41352ee552f7a006126d76fae2b` | `9dbd29c268fec0e3e262eefdb1929c1cf49480bdf81d0d7fd193d2ee600a83f8` | PID 1626454 |
| frontend | `b9550a0ff83fd41352ee552f7a006126d76fae2b`；API pin `b9550a0ff83fd41352ee552f7a006126d76fae2b` | `d042cdddaea9bb87f96d1d781b6cb375a8f25721dfd36aa1ce9dd5d51c2be168` | 靜態包 |
| bot | `867e40008afbc4817bcfc62d06fa68cc080d096e` | `59a4c7d99a37f88c2f4c0d58605709042304646534af743912c3e524c30da0c3` | PID 1391792（保持） |

前端 build ID `33e3132e6274b05c2739d58bbe31eb48bdc897cc00f8d8d7d3ff49493e012e4b`，目錄 `/opt/qgroup-frontend/releases/b9550a0ff83fd41352ee552f7a006126d76fae2b-d042cdddaea9bb87`。API archive SHA256 `f980b9880afafcdecf54822a04731040298b9739172341fce3baa725a0058c01`，frontend archive SHA256 `25197e4a07ee534e772e78f8a57b45d434a63dc80cc89adddfa8d668924de301`。固定 Node v22.22.3、實際 exe／cwd／current、完整 manifest／逐檔摘要及健康核對通過。

## 驗證與相容性

相關 69 項回歸、完整 TypeScript 與 HTTP／browser bindings 檢查通過。新增確認頁案例涵蓋訪客、QQ 未綁定、pending、removed、監聽 unavailable，以及首次登入和綁定；確認頁可讀，保護 API 仍拒絕。修正前同一案例重現 403，原失敗結果保留。

另使用 2026-12-16 10:02:47 的正式一致性副本（87 帳號、44 活動、237 報名），清除正式憑證及待送工作、停用背景業務與外部投遞。真實 pending／allowed／blocked 帳號的隔離 QQ 登入與存取檢查通過。瀏覽器第一輪因本機副本未接共用 assets 目錄而未載入登入頁；修正驗證配置後重驗，原失敗結果保留。實際不可變前端包在 390px Chrome 通過從登入、回呼、確認到 pending 提示頁的流程，返回路徑 query／hash 保持，未放行面板未載入。QQ exchange 使用隔離模擬，尚未宣稱使用者真實 QQ 授權已驗證。

新版 API 包的 9 份 bot bundle 與資料庫 bundle，逐 byte 等於切換前 API `de164f7e892df9c1932ecb89c9a445020d1bf6e3` 包；與正在運行 bot 的原版本組合保持。與切換前 API 的 bot／database／domain／runtime／套件與 lockfile 來源無差異。首次直接比對舊 bot 包失敗：它保留加入准入名單查詢之前的 AdminUser／AdminUsers 契約，不能將兩個版本包冒稱相同；原失敗證據保持。此次以已在線上驗證的 API＋bot 組合為基線，沒有新 schema／outbox／共用行為變更，bot 無須重啟。

正式 loopback 與公開 HTTPS 核對 `/auth/qq/callback` 返回 303，`/auth/confirm`（含 invalid 狀態）返回 200 HTML／no-store；匿名活動、成分、舊 API／public API 與其他 auth 路徑仍返回 403。schema 21、准入 enforce、固定資格起點 `2026-12-15T16:01:11.168Z`、既有憑證及 bot 設定保持；發布前後配對備份由原生啟用工具保全，不覆蓋業務資料庫。

## 失敗紀錄、容量與回退

第一輪前端 npm ci 因 ECONNRESET 失敗，原 build.log、result.json 與 npm 診斷紀錄保持；核對無程序使用後只退役可重建下載快取，再從相同固定 SHA 建置成功。成功 API／frontend 建置新增高峰分別 471580672／511459328 bytes，cache 高峰 97746944／100470784 bytes，低於每階段 512 MiB／快取 128 MiB。成功包完整核對後退役 builder／staging 重複 payload，正式目前及必要前一版保持。私人索引 `artifacts/private/qq-callback-admission-20261216/stage-index.json` 引用原成功／失敗、來源、manifest 與擷取證據。

回退使用保全目錄 `/opt/qgroup-releases/qq-callback-b9550a0ff83f` 的固定 API `de164f7e892df9c1932ecb89c9a445020d1bf6e3` 與 frontend `b1faf9981597ad111550b5247cce55181a44f62e` 組合；bot 保持 `867e40008afbc4817bcfc62d06fa68cc080d096e`。以既有 native_deploy rollback 核對 schema、版本包與前端，僅恢復程式／設定／指標，不還原業務資料庫。回退會恢復本次修正前的確認頁攔截問題。
