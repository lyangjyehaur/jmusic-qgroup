# Beta 收款碼管理

發布範圍：`web`（frontend）。新增 `/beta/me/payment-codes`，尚未部署。API、bot、schema、設定與原有網址保持相容。

「我的」與 Beta 結算原圖的保存入口進入新頁面。從結算帶入時保留活動、版本、收款方式及原頁的 query／hash；可返回同一份結算原圖。未登入時保留完整 Beta 登入目的地。原 `/me/payment-codes` 及通知、外部入口繼續可用。

新舊頁面共用 `payment-code-library.ts`，沿用帳號原稿、操作編號、圖片轉換、保存與移除請求、未知結果重試及損壞原稿保全。圖片在瀏覽器轉為 PNG；不同帳號的原稿與圖片保持隔離。移除使用 Beta 確認彈窗，取消與 Escape 回到原按鈕；已發布帳單及歷史圖片保持。

已通過完整前端建置（包含 TypeScript、HTTP 契約與 browser HTTP 綁定）、8 個導航案例及 24 個新舊收款碼／Beta 結算瀏覽器案例。驗證涵蓋三種收款方式、下載、草稿跨版本接續、保存／移除的同請求重試、權限、儲存失敗、帳號切換與登出。

2026-12-26 18:38:59（Asia/Taipei）擷取的正式唯讀清理副本另核對兩張既有圖片，在 320／390／1440px 與明暗模式下解碼及顯示，收款碼、結算歷史與名冊保持；正式寫入與外部投遞均為零。使用檔案資料庫及按摘要核對的原圖片，原清理副本保持不變。

第一次瀏覽器失敗及原截圖保留。第一次實際副本結果只證明版面與資料保全，其舊擷取工具未帶入圖片、驗證使用記憶體資料庫，不能作為圖片顯示驗收；相鄰更正紀錄與後續完整圖片核對分開保存。私人索引位於主工作目錄 `artifacts/private/beta-payment-codes-20261226/`。

實作入口：`beta-payment-codes.tsx`、`beta-payment-codes.css`、`payment-code-library.ts`。回歸入口：`beta-payment-codes.spec.ts`、原 `payment-codes.spec.ts`、`beta-finance.spec.ts` 與 `beta-navigation.test.ts`。固定測試建置及資料副本按私人還原引用保全，驗證結束退役展開副本。
