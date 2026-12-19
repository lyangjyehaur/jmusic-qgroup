# 第二批 checkpoint／切換中止／回退進度（2026-12-20）

第二批的 checkpoint、同步 activation 中斷／重試與實際清理副本資料對照已完成；**實際服務交接／回退仍未完成，第二批尚未結案**。第一批本機範圍保持完成，P6 未結案、P7 未開始，`releaseEligible:false`。工具影響按 `both` 評估；本輪只有測試、文件與私人本機驗證，發布範圍 `none`，沒有推送、合入 main 或部署。

checkpoint 實作固定於 `1f1ca209ea2e85f47267d443b41fc78413f62816`。`captureGroupRollbackCheckpoint` 在獨立 IMMEDIATE transaction 讀取最新完整資料與已套用的簽署 ledger，保留完整多群 image，從同一狀態產生原群 native schema 21 image。它不以切換前備份覆蓋現有資料、不啟動服務、不投遞。其他群保留在完整 image，native image 只投影原群業務；其他群的正式 forward recovery 仍待驗證。

獨立核對器逐表比較 DDL、storage classes、精確整數、BLOB、rowid、metadata 與 counter。native `rebuild_schema.version` 與其 INTEGER PRIMARY KEY rowid 同時為 21；`sqlite_sequence` 重建後核對完整名稱及精確 counter，不要求內部 rowid 不變。缺少原群來源、pending／不一致 ledger、巢狀 capture 或核對偏差均不產生合格結果。

checkpoint 的 **10 項單元案例**保持通過（`bounded-stage-j86f0oiy`，高峰新增 16,384 bytes），本轮未重跑。涵蓋新寫入、B 群、六種投遞、凍結 checkpoint、signed erasure／tombstone、BigInt／BLOB／rowid／high-water、篡改拒絕、writer 釋放與 source unchanged。

activation 測試固定於 **`522df3d8f7be28c9d56b370810af85b994b1ae4d`**。新增三個同步 boundary 案例 **3 PASS／0 FAIL**（`bounded-stage-mhp8jq_3`），原有 12 項沒有重跑。各邊界拋錯後，destination、reservation 及暫存 stage 均清除；候選 image 與 authority head 不變，成功重試後逐表核對、兩群資料、簽署刪除及六種投遞狀態保持。小型 blocked fixture 真正撤銷副本 credentials；既有案例的預設 setup 保持。macOS 僅對新 fixture 使用獨立透明壓縮，Linux 不呼叫 ditto；本輪沒有 Linux 執行證據。rebuild noEmit 型別檢查通過，runtime 原碼未改，前輪 runtime noEmit 結果保持。

同一固定來源上的實際清理副本續驗 **3 情境／471 比較／0 偏差**通過（`bounded-stage-1x1qjaa6`）。副本 SHA 為 `d6f5b953961410afa8be26807aafbf66c3dc269121f7b03e9af570a4f95f216b`，擷取於 **2026-12-17 23:33:55–56 Asia/Taipei**，89 帳號、48 活動、254 報名；沿用第一批副本，沒有刷新。SQLite 串流讀入記憶體、編譯模組也不寫磁碟，不建立第二份來源／依賴副本。涵蓋最新原群活動／詞條與 B 群保全、凍結 checkpoint 不覆蓋其後更新且 stale comparison 拒絕，以及原群 profile 簽署刪除／tombstone 與全部投遞狀態。

獨立重算通過全部 471 筆 expected／actual、gzip wire／decoded SHA、來源 pin、兩個 SQLite image 的摘要與完整 **177 張多群＋114 張 native 表（291 張）** typed records；兩個 image integrity／foreign-key checks 通過。scoped-only 簽署意圖留在完整多群 ledger，native 投影保留其資料結果，不偽造舊 native 簽章。這不是固定正式 API／Python bot 的全部操作、media 或 browser 在途驗收，也沒有啟動服務或送出消息。

原失敗保持：較早 runner root 錯誤及 fixture 失敗見 `ox81z8j3`、`bu0ovpv6`、`2km4feu9`、`h30gc3_m`、`w7xwsyxq`。本輪 activation 的 4 MiB runner 在 6,647,808 bytes 中止（`c6y5xc2w`）；按實测改用 8 MiB 後，高峰 6,688,768 bytes 並完整通過。實際副本首輪完成 471 比較且 command exit 0，但 4 MiB runner 高峰 8,470,528 bytes 超限（`rka1q94m`），原整輪仍為 FAIL；按實測預留 10 MiB 的完整重驗及獨立重算高峰 8,474,624 bytes，runner PASS。預檢拒絕不計為已執行案例。

本任務仍遵守 artifacts 3 GiB、全專案 5 GiB、cache 128 MiB 與階段 512 MiB 上限；共用 checker 未實作獨立 artifacts 上限，私人 bounded wrapper 額外核對累積＋本輪新增量。封存已結束的 browser traces 與舊結果，逐 bytes／SHA／metadata 實際獨立還原後才退役展開內容；原成功／失敗、manifest 與引用保持。不可變物件共享只更換實體儲存，所有原路徑與 bytes 保持，可寫 DB／來源沒有 hard link 共用。最新完整容量與端點差額見私人第二批本輪閉合紀錄；其他並行工作有變動，不能將端點差額全歸因本輪清理。先前 protected provenance 更正仍 unresolved，沒有改寫為已恢复。

第二批剩下 **一組實際服務交接／回退**：真程序中斷／SIGKILL 與 Linux filesystem／lock、唯一 sender 的停止交接，固定實際原服務版本（含 Python bot）使用保留新寫入的 native checkpoint，以及其他群 forward recovery。同步拋錯與完整資料投影不能取代這一組。其後仍有全部原群操作、browser／在途授權、bot B01–B15 及最新一致性副本的最終發布驗收。
