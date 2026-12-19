# 第二批 checkpoint／切換中止／回退進度（2026-12-20）

第二批已開始，尚未結案。第一批本機範圍保持完成；本輪新增多群 rollback checkpoint 的實作與 10 個單元案例，沒有重跑第一批矩陣。工具影響按 `both` 評估，本輪本機驗證／文件為 `none`；未推送、合入 main 或部署，`releaseEligible:false`。

`captureGroupRollbackCheckpoint` 在獨立 IMMEDIATE transaction 中讀取最新資料與已完整套用的簽署 ledger，保留完整多群 image，另從同一狀態產生原群的 native schema 21 image。它不將切換前資料庫覆蓋到現有資料、不啟動服務、不投遞消息。其他群保留在完整 image 中，原群 native image 不包含其他群的業務資料；其他群的正式 forward recovery 仍須驗證。

獨立核對器逐表比較原資料與完整 image 的 DDL、storage classes、精確整數、BLOB、rowid、metadata 與 counter，並直接以原群 SQL 投影對照 native 全表。native 的 `rebuild_schema.version` 及其 INTEGER PRIMARY KEY rowid 為 21；native `sqlite_sequence` 重建後只要求完整名稱與精確 counter，不冒稱其內部 rowid 保持。完整多群 image 保留原 rowid。缺少原群來源、pending／不一致的 ledger、巢狀 capture 或核對偏差均不產生合格結果。

新增 `group-rollback-checkpoint.test.ts` 的 **10 項全部通過**，私人 runner 為 `bounded-stage-j86f0oiy`，高峰新增 16,384 bytes。涵蓋切換後活動／詞條、B 群資料、6 種投遞狀態、凍結 checkpoint 與後續寫入、signed erasure／tombstone、精確大整數／BLOB／rowid／high-water、完整與 native image 及 ledger 篡改拒絕、失敗釋放 writer 且來源不變。這是最小隔離案例，尚不能當作最新正式副本或正式服務版本組合的驗收。

三個同步 activation boundary 的中斷／清理／重試案例與 12 月 17 日清理副本的全表續驗已準備，**尚未通過**。新增 boundary fixture 與儲存驗證 adapter 均只供本機案例；原有 activation 案例的預設 setup 保持。實際程序被 SIGKILL、正式 Linux filesystem／lock／唯一 sender，以及正式 Python bot 組合不在已完成範圍。

第一輪 runner 未指定工作樹 root，載入主目錄舊測試設定，在 13,459,456 bytes 超出 8 MiB 而中止（`bounded-stage-ox81z8j3`）；目標已改成明確 root 與 config。新 fixture 的欄位錯誤與核對器的 schema INTEGER PRIMARY KEY rowid 預期錯誤已修正，原失敗 `bu0ovpv6`、`2km4feu9`、`h30gc3_m` 保持。boundary 初輪在 6,688,768 bytes 超過 6 MiB 中止（`bounded-stage-w7xwsyxq`），不記為通過。後續預檢被本任務的 artifacts 3 GiB 累積上限阻擋，未開始者不算執行失敗或功能通過。

主工作目錄目前共用的容量政策未包含 artifacts 固定上限；本任務的私人 bounded wrapper 明確補上 3 GiB 及新增量預留，不覆寫其他任務的維護修改。2026-12-20 02:33 左右的清理後取樣為 artifacts 3,228,594,176 bytes，超過本任務 3 GiB 上限 7,368,704 bytes；這是歷史取樣，最新取樣見私人第二批容量紀錄。自動清理當時移除 0 bytes，不能將共用 checker 的 PASS 當成本任務 artifacts 通過；數字包含其他並行工作。原失敗與必要保全資料保持。

下一步先取得符合累積預算的工作空間，再完成三個 boundary 案例與實際副本的完整核對；之後驗證正式切換中止與保留新寫入的服務回退。P6／P7 的正式門檻維持。
