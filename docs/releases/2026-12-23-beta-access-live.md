# Beta 退群過濾與直播發布

發布範圍 **both（API／frontend／bot）**。於 **2026-12-23 19:20:35（Asia/Taipei）**完成切換，**2026-12-23 19:21:27**完成公開 HTTPS、實際程序與直播資料唯讀核對。應用固定來源 `95354d39b8f267a3152cc2af4e94e4213f198f5e` 已先整合並同步 git.dan.tw／GitHub main，通過 `deploy/check_release_source.py`；本文及服務文件同步範圍 `none`，不重新部署。

Beta 分房從待分配、搜尋及多選候選中隱藏已確認退群且未分房者；已分房資料、原報名順序與付款責任保留。Beta 興趣／同好排除確認退群者及其統計貢獻，原群既有成分查看與權限保持。直播列表 `/beta/live`、管理 `/beta/admin/live-rooms` 和 bot `/直播`／`/live` 一起啟用。

依使用者指定，**正式直播監控名單從空白開始（0 間），由正式後台重新維護；開播通知初始關閉**。沒有匯入本機四個直播間，也沒有清除其他業務資料。API 持有唯一 Bilibili 監控租約，bot 使用同一獨立直播庫，不新增常駐服務或端口。原群有效成員和原群管理員授權沿用；其他群不提供直播入口。

| 服務 | 完整來源 | Manifest SHA256 | 實際狀態 |
| --- | --- | --- | --- |
| API | `95354d39b8f267a3152cc2af4e94e4213f198f5e` | `afdd3b620ed79ea05fa1a716ed6733794363e772dc46d7aeca813591839b60fb` | PID 1257450，active/running，NRestarts 0 |
| frontend | `95354d39b8f267a3152cc2af4e94e4213f198f5e` | `d14af4fe7aa3491d2f998d21a412a45ce74f72f1e505fd462770e99f52cf5290` | API pin 同 SHA；PWA build ID `872e6cab94bfc990030371f0923abe02cd63c5a207d1b171ed305429602882a3` |
| bot | `95354d39b8f267a3152cc2af4e94e4213f198f5e` | `d4ed06e2be44f536ff8a6cb8dd1c00ee1c718964d52b5b2e8990ec0da9b0c356` | PID 1257786，active/running，NRestarts 0 |

發布前 API／frontend 為 `e26ba8f0460ea09556e7e0a484829ae7017d4fc9`，bot 為 `c87c3a2d164aa858cb8cdbc994d5ac643186851d`。共用 schema 保持 22，沒有業務遷移或原有 outbox 格式修改；設定摘要、原已送／跳過終態投遞及 managed 版本欄位以外的環境／憑證保持。固定 Node 22.22.3／npm 10.9.8；API／bot 由 server4、frontend 由 server5 的乾淨固定 Git archive 建置。部署工具來源仍為 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`，不冒用成應用版本。

直播資料在 `/var/lib/qgroup-unified/data/live-monitor.sqlite3`，獨立 schema 2、0600、由 qgroupsvc 所有。每日成套備份工具切換至 `/opt/qgroup-native/backup-tools/95354d39b8f267a3152cc2af4e94e4213f198f5e-daa45cae8a24a47a/backup_unified.py`；沿用原 verifier、固定 Node、配置、timer、資源限制及保留策略，新增一致的 `.live.sqlite3` 與 `.complete.json` 的 `liveMonitoring` 摘要／計數。發布前後完整備份與直播 payload 通過；同一正式備份兩次獨立離線還原，完整性及相同摘要通過，通知關閉、未啟用、展開副本退役。

459 項 bot／相關 API 與 72 項 Beta 瀏覽器案例通過，型別及 HTTP 契約檢查通過。以 **2026-12-23 17:48:30（Asia/Taipei）**正式資料清理一致性副本（51 活動、286 報名、92 帳號）對照固定 E26：4,743 次預設名冊、12,932 次成分及 368 次 discovery 比較；2,598 份補充資格列表保持原欄位，真實分房隱藏 3 名已退群未分房者，排除 119 個退群匹配結果及 3,752 個人次詞條計數。既有分房、付款責任及業務表保持；兩版只有一致的原有拒絕存取稽核寫入。

直播驗證涵蓋 WAL 一致備份、兩次還原、未確認通知不自動重送、換群與原群共用限流。正式主機的 Bilibili snapshot／WSS 唯讀探測通過；正式名單現在為空，沒有宣稱完成真實 QQ 投遞或長期監控驗收。公開與本機 health／版本、54 份 Beta JS／CSS、新舊 shell、原匿名存取限制、實際 exe／cwd／current／Node 摘要與唯一正式 bot 程序通過。

首輪 API 建置因 npm ECONNRESET 失敗，重試成功；frontend 在 server4 的 2 GiB heap 不足，移至 server5 以 6 GiB heap／7 GiB memory、0 swap 建置成功。server5 首次因私人 setup umask 阻擋 SDK 父目錄進入而失敗，修正 root 所有及建置群組可進入權限後重建。原失敗 log／result 保留，不改記成功。三個成功建置的實測磁碟高峰分別為 API 395,087,872、bot 476,246,016、frontend 517,287,936 bytes，均在每階段 512 MiB 預算內。

正式切換前置檢查先遇新工具目錄 0700、主機資料父目錄私人存取和控制程序暫存唯讀三個問題。前兩項以 root 所有 0755 工具目錄、已核對相同 inode 的既有服務掛載環境處理；空直播庫只建立一次，後續重試以唯讀完整性、schema、空名單、關閉通知及空工作核對後沿用。控制程序使用 8 MiB 私有 tmpfs，原正式服務／備份期限與限制保持。這些前置失敗時網站及 bot 都維持 E26／C87，未變更業務資料。

第一次 generated failure JSON 在共用失敗路徑被下一次重試覆寫；原 activation log 和 seed stderr 全部 bytes 保留，沒有宣稱該 JSON 可精確還原。第二次 JSON 已按原摘要保全並更正歸屬，第三次和後續使用不同失敗路徑；更正紀錄位於首次保全目錄的 `failure-retention-correction.json`，不將原失敗改記成功。

回退使用上述發布前已驗證的 E26 API／frontend＋C87 bot 組合，保全目錄 `/opt/qgroup-releases/beta-access-live-20261223-retry3-95354d39b8f2`；不要覆蓋發布後業務庫、待送工作或最新刪除權威。舊程式不使用直播庫，軟體回退保留該庫且通知關閉。直播恢復先按[原生維護流程](../native-runtime.md#直播備份與離線恢復)生成離線副本，人工核對備份後投遞結果後再安排，不能把已送／未確認工作恢復成待送。

固定發布 archive、manifest、原成功／失敗及來源索引保持。每個成功 builder 展開包已逐 byte／mode 兩輪實際還原核對後退役；安裝後的 server2 重複 frontend stage、server5 臨時 SDK／checkout 和未使用下載快取已核對並退役，不移除正式目前／必要回退包。

私人索引：`artifacts/private/beta-access-live-20261223/` 的 `source-approval.json`、`checks-index.json`、`browser-index.json`、`actual-index.json`、`validation-summary.json`、`build-results.json`，以及 `deploy/staging.json`、`activation.json`、`live-verification.json`。原實測與測試 stage 依相鄰 `.packed.json` 還原；資料、身份、憑證與原失敗內容不公開。
