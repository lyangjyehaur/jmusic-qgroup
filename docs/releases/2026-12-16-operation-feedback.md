# 操作結果提示修正

發布範圍 `web`（frontend）。原提示把伺服器錯誤、回覆無法讀取、寫入成功後刷新失敗合併成「原操作已保留」。本版顯示伺服器的具體錯誤，成功寫入仍顯示成功；連線或回覆格式錯誤說明原因，並指出該頁的安全重試按鈕。原提交內容、編號、回執、手動重試與跨帳號隔離保持。這次沒有修改造成 HTTP 500／503 的後端例外，不能把提示修正當成這些例外已全部修復。

## 實際發布

前端於 2026-12-16 09:25:32（Asia/Taipei）切換，公開 HTTPS 2026-12-16 09:27:13、完整唯讀核對 2026-12-16 09:26:19 通過。固定來源已先合入並雙推 main，來源檢查通過後由 server4 從乾淨 Git archive 建置。工具來源 `de164f7e892df9c1932ecb89c9a445020d1bf6e3`，沒有重啟 API 或 bot。

| 產物 | 完整來源 commit | manifest SHA256 | 程序 |
| --- | --- | --- | --- |
| frontend | `b1faf9981597ad111550b5247cce55181a44f62e`；API pin `de164f7e892df9c1932ecb89c9a445020d1bf6e3` | `2ff4dca5000cf2abde2b4bde8c9172caecd4e7d05c526a620ad6985cc57e760d` | 靜態包 |
| API | `de164f7e892df9c1932ecb89c9a445020d1bf6e3` | `7906c8672dad45ec84c238050038f6820c901edc019824e836b735d6b2857d05` | PID 1552673（保持） |
| bot | `867e40008afbc4817bcfc62d06fa68cc080d096e` | `59a4c7d99a37f88c2f4c0d58605709042304646534af743912c3e524c30da0c3` | PID 1391792（保持） |

前端 build ID `33e3132e6274b05c2739d58bbe31eb48bdc897cc00f8d8d7d3ff49493e012e4b`，安裝於 `/opt/qgroup-frontend/releases/b1faf9981597ad111550b5247cce55181a44f62e-2ff4dca5000cf2ab`。傳輸 archive SHA256 `a9353fc80d6431748c98e5821ffd9bf96d86e693792e6a2e3f48551f0688bca4`。新版與正在運行 API 的後端輸入指紋相同；schema 21、outbox、共用契約、群資格規則及 bot 入口保持。固定 Node v22.22.3、實際 exe／cwd／current、完整 manifest／bytes、健康與唯一 bot 投遞程序核對通過。

## 驗證與保全

完整 TypeScript、HTTP／browser bindings 檢查、前端建置與 34 項單元測試通過。37 項隔離瀏覽器回歸通過：前台稱呼 11 項、後台 bot 設定 19 項、成分資料 7 項。原中止／失敗輪次保持失敗；詳細證據與限制見[修正說明](../operation-feedback-20261216.md)。

另以 2026-12-16 09:13:26 的最新正式一致性副本驗證實際候選靜態包：87 帳號、44 活動、237 報名。正式憑證及待送工作已清除，外部請求、群通知及背景業務排程停用。正常成功、有效 503 原因、成功寫入但刷新失敗、回覆無法讀取與原編號重試均通過，四次不同修改恰好新增四筆稱呼修改紀錄。實際產物第一輪的四種提示已通過，最後將全站稽核編號誤作單一帳號計數而失敗；按帳號新增紀錄數重驗通過，原失敗結果保持在 `bounded-stage-amb4fyr7/`，成功結果在 `bounded-stage-afblf7m3/`。這是相關操作驗收，不宣稱所有頁面的正式資料全功能驗收，也沒有對正式群發送測試消息。

公開簡繁 shell、前端／API 版本、PWA 與 7 個相關 hash 資源的 bytes／摘要／快取標頭核對通過。私人索引 `artifacts/private/operation-feedback-release-20261216/stage-index.json` 保留固定來源、產物摘要、擷取及原成功／失敗證據引用。建置新增高峰 511,913,984 bytes，cache 高峰 100,470,784 bytes，分別低於 512 MiB 與 128 MiB；成功建置暫存及下載 cache 已退役。完整核對後退役重複 builder／staging 包，保留原 manifest／結果及摘要；正式目前與必要上一版靜態包保持。

## 回退

前一版 frontend `ff43a142578b2f06c46aa47fe2945a2fbf214379`、manifest `155d5c887fff4259be1afa08761245fca8d9f64889325b2c14c5265dd4389084`、API pin `de164f7e892df9c1932ecb89c9a445020d1bf6e3` 保留於 `/opt/qgroup-frontend/releases/ff43a142578b2f06c46aa47fe2945a2fbf214379-155d5c887fff4259`。使用固定工具的 frontend activate 與目前 API SHA 核對後僅切回靜態包；API／bot 與業務資料不動。原 release manifest／activation receipt 保全於 `/opt/qgroup-releases/operation-feedback-b1faf9981597`。
