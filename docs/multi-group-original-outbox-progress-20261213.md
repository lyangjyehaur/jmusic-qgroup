# 原群 outbox 與空輪詢對照

實作範圍 `both`，文件範圍 `none`。最新固定對照的本機應用／驗證器來源為 `9abc1ac03f65dbee299e2b1ef73abdbe46f7d150`；以下另保留早期 `8edb8545ccdea55697743f63bf30409f2b72dac7` 的原失敗，沒有推送、合入 main、部署、正式寫入或 QQ 投遞。固定原版為正式原生包所保留的 `4563395fff44e62e88a6292f73377dd904b68328`；本輪沒有重新核對正式主機，不能把本機提交當成線上版本。

## 最新固定對照：29 場景／69 步無偏差

`1d321809515021e0c03ea6add9538aa5ec9f4fad` 保全原 `pending`／逾期 `sending` 的領取與恢復語意；只適用於不可變原群來源、完整原 intent、明確交接及目前有效的同 app／QQ binding。一般群、未採用工作、foreign app、改綁及停用的防護保持，直接領取原 sending 必須具備原 timeout。啟動仍拒絕未交接的不確定 sending，沒有讓兩個實際投遞者同時工作。

固定候選 `9abc1ac03f65dbee299e2b1ef73abdbe46f7d150` 先保持原 21 場景／47 步重驗，再擴充為 **29 場景／69 步、7,521 原表對／28,581 scalar 比較、0 差異**。包括原未確認回應、sending timeout 邊界、uncertain pending、future due／retry、sent／simulated 不重播、錯誤／重試、private channel 及原空輪詢。使用下面保留的固定正式 bot 原生包及完整編譯模組；沒有更換原 oracle 或正規化結果。

最終留存重驗在 `bounded-stage-h9jge0tj`，完整觀測 SHA 為 `193f81eb847943d3e5d3966b143271af525ce82a7a27ebd82c1b03fe1abb75fe`。60 份完整證據檔實際獨立還原核對後退役，原成功／失敗及來源索引保留；`outbox-evidence-v1.packed.json` 的 SHA 為 `bcec3cebae50e01f5be8c474d1b01924a75c0d826db6410f1f5a26d3fb2bfed0`。私人入口是 `original-outbox-current-retained-20261213-v1/verify-fixed-retained-v1.py`；使用前按相鄰引用還原，用後立即退役，沒有重複保存完整原生包。

這仍是 Darwin arm64／受控 synthetic intents 的固定編譯模組對照，**不是 Linux 正式 native 交接、真 QQ 投遞或全部 B01–B15 驗收**。原 34 與 14 差異結果保留為歷史失敗，不改記成新的通過。

## 早期修正及原失敗

固定正式 bot 每次 `pollOnce` 都先記錄部署群並更新 `bot_runtime.applied_revision`／`checked_at`，包括沒有待送工作的輪詢。候選群 worker 先前只在領取原工作後更新，因此空輪詢與重啟後的管理狀態不同。

`recordOriginalBotPoll` 現在先核對不可變原群來源、明確交接的 app、目前有效 QQ 綁定／revision 及群狀態，再取得 sealed bot context，在同一 writer transaction 套用原設定與原秒級時間格式。沒有工作也會更新；設定在輪詢間改變時讀取原群目前設定。未確認交接、foreign app、停用／改綁均不改原 runtime；worker 的任意部署 fallback 不提供群權威。新增交易失敗測試確認部署及套用狀態一起回滾。

原 payload、target、dedupe、原 rowid 與所有既有投遞欄位仍留在原 outbox。新增來源／交接／adoption 表為 append-only 的輔助證明，後續原格式入列在同一交易取得來源。已確認的 known pending 工作可以沿原政策、排序及時間條件領取；這不是全部 sending／unknown 狀態的交接完成證明。

## 固定正式執行碼的直接對照

`verify-original-outbox.ts` 從保留的完整 bot 原生包讀取固定編譯模組，直接執行原版 worker 與 `loadBotConfig`。沒有把目前 unscoped library 當成正式 oracle，沒有刪除不合的欄位或正規化 response。

- 原 bot 包完整 SHA：`87185f239cb6e538fd4de6046cc18c4d7e7b38781847f72b6c345a2a4bf259a8`。
- 原 outbox 編譯模組 SHA：`7c734495ab5d7e503980bf481ceee5eb1f6c788acae288d45a34d8ab56e5e51f`。
- 原 transport 編譯模組 SHA：`0d0b2b7493f123f5982624bacf0b44a5f3cb1c03643105b4f7f36941a0f5c8a9`。

兩邊使用相同獨立初始資料庫、輸入、設定、時間與 UUID；逐次對照完整結果、全部 API 呼叫與原 109 張表的全部欄位、rowid、排序。schema19→20 另明確核對，不把其他原內容排除。HTTP transport 禁止，API 僅記錄本機呼叫。

| 對照 | 場景／步驟 | 結果 |
| --- | --- | --- |
| 修正前固定正式對照 | 20／42 | 34 項差異，原失敗保留 |
| 相同原 20 場景重驗 | 20／42 | 14 項差異，空輪詢偏差消除，仍失敗 |
| 加入毫秒時鐘及空輪詢間設定變更 | 21／47 | 5,123 原表對、19,393 scalar 比較；19 場景完整一致，14 項差異，仍失敗 |

驗證器來源另固定為 `4206bcd358cf0aaa03ef505fbe366d805a6e7153`；從自己的來源目錄記錄 `candidateCommit`，在開始／結束檢查 HEAD 及應用／驗證器檔案乾淨。最後 `bounded-stage-hj9c7yin` 仍為上表 21／47 與 14 差異；完整觀測 SHA 為 `8536bab8bfe06822abd6a173d3f6c361417236f28749cd9c0d26c63f5d45b90b`，其壓縮物件及解壓觀測均獨立核對。`bounded-stage-2lr5by0i` 的型別檢查通過。應用来源 `8edb8545ccdea55697743f63bf30409f2b72dac7` 與驗證器來源分別記錄，不把文件提交當作新應用驗收。

該早期版本剩餘兩個場景是 `expired-sending` 與 `uncertain-pending`。固定原版會領取並發送，候選仍保留；差異涉及完整 API 呼叫、outbox 狀態、結果與送出 pacing runtime。不能把它們跳過、改成新的單元測試通過或以安全重構豁免。原 unconfirmed 回應與 sent／simulated 不重播等其他受控場景本輪一致，但不能據此宣稱全部不確定投遞已驗收。

相關 6 個檔案 54 項單元測試及 `tsconfig.rebuild.json` 型別檢查通過。第一輪有一個新停用綁定 fixture 直接修改 status、違反既有 authority revision guard；原失敗保留，後續改用實際 `configureGroupBotBinding` 流程建立停用狀態，沒有放寬 guard 或斷言。library regression 的舊分支仍是目前 unscoped 程式，只屬回歸證據；正式比較依上述獨立 verifier。

私人結果在 `original-outbox-preflight-20261213-v1/` 與原有 `original-outbox-fixed-20261213-v1/`，引用全部成功／失敗 bounded stages、原觀測與資料庫壓縮 manifest，沒有再完整複製來源、依賴或原生包。兩個固定模組每次使用後即退役，按原包與 SHA 按需還原。原成功／失敗、原 34 差異與後續 14 差異均保持。

## 未完成的發布門檻

本輪是受控 synthetic intents，沒有新擷取的正式資料副本、真 QQ 投遞、Linux 原生 exe／正式主機或新舊實際服務組合驗收。本機 Node 為 v22.22.3／Darwin arm64；原包的 Linux x64 Node 不等於本機執行碼。不能把直接執行固定編譯模組冒稱整個正式 native 包已驗證。

直接模組對照已保全上述受控原 claim timeout、sending／unknown 及領取／重試語意；正式切換仍必須核對前一投遞者已停止、實际交接與原恢復操作，不能直接移除一般群的未知投遞防護來取得通過。原設定、計時器、token 等待、pacing、通知產生者、B01–B15 與全部混合版本仍須覆蓋。

`tools/migration/migrate-groups.ts` 目前只接受 sanitized source，明確拒絕 active auth 及 pending／sending／failed 工作，不能當作保全真在途登入／PIN／QQ 授權和待送工作的正式切換工具，也不能直接拿掉其原安全檢查。完整切換與含新寫入的回退、原 browser／PWA storage、最後最新一致性副本及完整回歸仍待驗證；較早 6,448 項完整回歸的 8 個失敗不改記通過。

`fullOriginalAcceptanceComplete:false`、`releaseEligible:false`，無感上線目標保持 active。任何原群操作差異或未驗證項目仍阻擋正式切換。
