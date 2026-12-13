# 面板帳號拉黑

發布範圍 `both`（web API＋frontend、bot 共用 schema 支援）。2026-12-14 已正式發布，最後唯讀核對時間為 2026-12-14 00:52:17（Asia/Taipei）。應用取自已合入並同步推送私人 Git 與 GitHub 的 main 提交 `c46ffac16c0c7596a20eefd07bf2fa2fdef53f57`；文件後續提交不冒用成應用版本。

管理員在「使用者管理 → 帳號管理 → 面板存取」拉黑或解除。已拉黑帳號 QQ 登入後仍保留受限 session，所有面板 API（含成分、舊入口、管理入口與帶瀏覽器登入的合作方 API）返回 `403 ACCOUNT_BLOCKED`；只保留 session 狀態與明確登出。前端卸載功能頁、導覽及私人查詢快取，提供重新確認與登出。既有裝置、重新授權及切換帳號均檢查站內帳號 ID；管理員不能拉黑目前操作的帳號。匿名訪客仍依原有規則。詳細契約見[面板拉黑](../panel-blacklist.md)。

## 實際版本

| 服務 | 發布前 | 發布後／manifest SHA256 |
| --- | --- | --- |
| web API | `4563395fff44e62e88a6292f73377dd904b68328` | `c46ffac16c0c7596a20eefd07bf2fa2fdef53f57`；`253e701e5ca2679c592f8934bef0278fc32e1a01a5d9acd0280eb610f6565636` |
| 官方 bot | `4563395fff44e62e88a6292f73377dd904b68328` | `c46ffac16c0c7596a20eefd07bf2fa2fdef53f57`；`c1e7e6288f9062a092cf8f0a04ba31619a6375a3f87c2310ae635b112611015e` |
| frontend | source／API pin `4563395fff44e62e88a6292f73377dd904b68328` | source／API pin `c46ffac16c0c7596a20eefd07bf2fa2fdef53f57`；`186fddbb249c96f316d70829fb57417326bd579ee2d0489f1d304161b21d2788` |

web 版本包 `/opt/qgroup-native/releases/web-c46ffac16c0c7596a20eefd07bf2fa2fdef53f57-253e701e5ca2679c`；bot 版本包 `/opt/qgroup-native/releases/bot-c46ffac16c0c7596a20eefd07bf2fa2fdef53f57-c1e7e6288f9062a0`。前端 release `c46ffac16c0c7596a20eefd07bf2fa2fdef53f57-186fddbb249c96f3`，PWA build ID `b180e1f89ae12b471f3529ee6e0f620ac1065c5a1135b8dedea7568b76d1c3f8`。實際 web PID `349519`、bot PID `349712`，兩者 active／healthy、NRestarts 0；核對實際 exe／cwd、服務 UID 994、版本 API 及私人健康紀錄。Node 固定 22.22.3，SHA256 `e6ec2c188d83d813f81f2de8aea084d74dce603ac1abedd0a30ad941b10087b2`。其他主機服務未發布。

部署工具來源仍為 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`；本次成套協調腳本與原生建置策略另有私人完整摘要，見正式 release manifest／preservation。沒有更新或冒用應用包內的來源資訊，也沒有在 server2 安裝 npm／建置程式。

## 資料與切換

schema 19 → 20，只新增 `panel_blacklist` 與 `panel_blacklist_history`。原 schema 19 runtime 拒絕 schema 20，因此成套停止 bot、再停 web，使用正式服務相同的私有 BindPaths 由 qgroupsvc 離線遷移，啟動新版 web 後再啟動 bot；沒有第二個實際投遞者並行。

第一輪在遷移前因 root 0700 的正式資料父目錄無法由服務帳號直接穿越而停止，已恢復原版本、schema 19 及兩個健康服務；沒有替換資料庫。修正為正式服務的 `/var/lib/qgroup` 私有掛載入口後，先在隔離正式副本核對 109 個既有表與 schema 20，再完成第二輪發布。原失敗、備份與恢復紀錄保留，沒有改記成通過。

發布前備份 `/var/backups/qgroup-unified/kanban-20261213-164827-121287.complete.json`，marker SHA256 `7872229e8c066ef51b9e1a9b86614440cfd7897f200be6d97419975ffb83d052`；發布後備份 `/var/backups/qgroup-unified/kanban-20261213-165035-582514.complete.json`，marker SHA256 `13122f1a53c92a3c0e6f6d453e3d2a7ea1d9de773280f1e53c2f23f31d330955`。兩份均核對 database／images／checkpoint／authority 摘要；最終發布後備份另外核對 services 來源為 c46ffac、資料庫 schema 20。服務啟動後、runtime manifest 更新前的中間備份保留為 `afterServiceStartBeforeRuntimeManifest`，不把其中舊服務 metadata 當成最終版本組合。preservation `/opt/qgroup-releases/panel-blacklist-c46ffac/preservation-v2` 保存原 manifest／環境、資料狀態、遷移與結果；憑證及設定的原始 bytes（除兩個受管理版本欄位）保持一致，設定摘要與終態 outbox 保全，未覆蓋業務資料或刪除權威。

## 驗證與限制

最新正式副本擷取於 2026-12-14 00:16:51（Asia/Taipei），41 活動、217 名冊、85 帳號；來源 API 為固定正式 `4563395fff44e62e88a6292f73377dd904b68328`。核對 118 個檔案 bytes／SHA，清除登入／授權憑證與待送工作並停用投遞。隔離遷移保留 109 個既有表內容；六個 API 入口拉黑拒絕、解除恢復；Chrome 的成分入口只顯示受限畫面，解除後恢復面板。29 組 bot 指令簡繁對照及成分排行與網站一致。

真正 Linux 原生包核對固定 Node／manifest／逐檔內容與兩個 runtime 執行來源；production HTTP 確認拉黑／解除、前端 pin、配對備份及 schema 20。受控 loopback QQ 平台核對 fresh poll／ACK、獨占 bot ownership、SIGTERM 正常停止、設定與 outbox 保持；compiled bot smoke 使用實際候選 bundles 通過。模擬平台 posts 0，不把它記成真實 QQ 消息驗收。空黑名單狀態的 schema marker 回復及重新升級也已演練。

核心／遷移／歷史相容 48 項、修正後選中重驗 86 項、四項瀏覽器、前端 build、runtime／rebuild 型別、246 個 HTTP 契約與 106 個瀏覽器綁定核對通過。原完整回歸為 4463 通過、70 失敗、1 未驗證；50 個新增失敗修正並重驗通過，20 個權限失敗在固定 main 獨立重現，保留原權限行為。mode-000 匯入案例仍被磁碟盤點中止，未記成通過。原報告及所有失敗結果保留，沒有宣稱完整回歸全綠。

## 恢復與容量

必要上一套固定原生組合仍為 `4563395fff44e62e88a6292f73377dd904b68328`。schema 20 的已寫入黑名單必須由支援拉黑的 runtime 強制執行；不能直接回退到舊 runtime。只有在維護失敗且黑名單／歷史都沒有寫入時，才允許保留加法表、回復 schema marker 19 並啟動已驗證舊組合；已寫入時須維護阻擋並向前修復。任何恢復都不替換資料庫、待送工作或最新刪除權威。

私人證據在本機 `artifacts/private/qq-panel-blacklist-release-20261214`、bounded stages `bounded-stage-c87r41m8`／`bounded-stage-nf0r4lbw` 及兩台主機的私人發布目錄。最新副本按 `bounded-stage-1h2s3cg2/snapshot.packed.json` 還原；內容、權限及獨立 inode 實際還原核對後已退役展開樹。建置機歷史展開包逐檔獨立還原核對後退役，固定來源／封存與原成功失敗紀錄保留；本輪測試樹亦完整還原後退役。已安裝包的重複傳輸／建置副本不永久常駐，原 gzip 退役記錄明示原外包裝 bytes 不再本機可還原，正式目前及必要前版原生包保留。
