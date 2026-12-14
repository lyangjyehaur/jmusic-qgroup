# 面板帳號拉黑

發布範圍 `both`（web API＋frontend、bot 公開成分排行）。2026-12-14 已正式發布；目前 web API／前端為 `f88bd09f7cb2c5af45a55f287e91380816a6ac7d`、bot 保持 `276a29cc34b1c3621c55b67d34385ea1d46e1e15`，最後唯讀核對 2026-12-14 18:54:00（Asia/Taipei）；來源均已同步私人 Git 與 GitHub main。文件後續提交不冒用成應用版本。

管理員在「使用者管理 → 帳號管理 → 面板存取」拉黑或解除。已拉黑帳號 QQ 登入後仍保留受限 session，所有面板 API（含成分、舊入口、管理入口與帶瀏覽器登入的合作方 API）返回 `403 ACCOUNT_BLOCKED`；只保留 session 狀態與明確登出。前端卸載功能頁、導覽及私人查詢快取，提供重新確認與登出。既有裝置、重新授權及切換帳號均檢查站內帳號 ID；管理員不能拉黑目前操作的帳號。匿名訪客仍依原有規則。詳細契約見[面板拉黑](../panel-blacklist.md)。

統一查詢已於 18:53 以 `web` 範圍發布，入口為「管理後台 → 拉黑訪問紀錄」，見[本次紀錄](2026-12-14-unified-blocked-visits.md)。下方為先前成套發布歷史。

## 訪問紀錄與永久保留（16:27 發布）

發布範圍 `both`，包含 web API／frontend 與 bot 的 schema 21 相容性。使用者管理的「帳號管理 → 訪問紀錄」可按帳號、日期、類型查詢已辨識拉黑帳號的頁面、session 重查、被拒絕 API／舊入口及重新 QQ 登入。相同帳號、分鐘、類型、方法、入口與來源 IP 合併計數；永久保留，不按期限或筆數自動淘汰。解除後保留歷史，帳號關閉依既有規則刪除其紀錄。沒有補記啟用前或無法識別的匿名訪問；Cookie、查詢字串、OAuth code／state、請求 body 與秘密路徑參數不落盤。詳見[訪問紀錄](../blocked-account-visits.md)。

| 服務 | 發布前 | 發布後／manifest SHA256 |
| --- | --- | --- |
| web API | `658f448db47a5e22fcca4b48e16dda5d754e37b2` | `276a29cc34b1c3621c55b67d34385ea1d46e1e15`；`235dc5aacb07822fbda560db0ead731d533f3a862d28cf98a6de515493fa45f2` |
| 官方 bot | `658f448db47a5e22fcca4b48e16dda5d754e37b2` | `276a29cc34b1c3621c55b67d34385ea1d46e1e15`；`75a04ed9905675bd0087399fd2c132ad9e8b43a3dd89da27cd3127f00379e6c0` |
| frontend | source／API pin `658f448db47a5e22fcca4b48e16dda5d754e37b2` | source／API pin `276a29cc34b1c3621c55b67d34385ea1d46e1e15`；`030891ec65338835f86685aebf6cefa3e1d37f650258ebf1f4a310714b4de5a4` |

原生包為 `/opt/qgroup-native/releases/web-276a29cc34b1c3621c55b67d34385ea1d46e1e15-235dc5aacb07822f` 與 `/opt/qgroup-native/releases/bot-276a29cc34b1c3621c55b67d34385ea1d46e1e15-75a04ed9905675bd`；前端 release `276a29cc34b1c3621c55b67d34385ea1d46e1e15-030891ec65338835`，PWA build ID `c145360276c84d336e00a1ae7a98f35247c2295ac3ea1c3147e8b7e3a0630b4d`。固定 Node 22.22.3／SHA256 `e6ec2c188d83d813f81f2de8aea084d74dce603ac1abedd0a30ad941b10087b2`，應用來源與工具來源分別記錄，部署工具仍為 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`。乾淨 main 固定 archive 在 server4 以 1536 MiB／0 swap／1 CPU／128 tasks／600 秒限制建置一次；實測新增高峰 491,061,248 bytes，小於 512 MiB。web／bot 相同不可變執行內容逐檔核對後共用 inode，來源、可寫資料庫及設定不共用。

schema 20 → 21 只新增訪問表、索引及帳號關閉 trigger。先停 bot、再停 web，由 qgroupsvc 使用正式私有 BindPaths 離線遷移；核對全部 111 個原表內容、設定摘要與終態 outbox 不變，再啟動 web、最後 bot。沒有替換資料庫、改寫正式身份／黑名單作驗收、覆蓋刪除權威，或第二個投遞者並行。除兩個受管理版本欄位外，憑證與設定 bytes 保持。

發布前成套備份 `/var/backups/qgroup-unified/kanban-20261214-082612-109253.complete.json`，marker SHA256 `886fc1de1a32dd1bb638de090740f18dbc3328d5c1e7047321de765d3896db9c`；發布後 `/var/backups/qgroup-unified/kanban-20261214-082705-584915.complete.json`，marker SHA256 `b173ce5c445daa9d5992a64f676a403e2570ab01f09db3b36fbbc44e54c81508`。兩份核對 database／images／checkpoint／authority；發布後備份 metadata 為實際新 web／bot 版本。私人 preservation `/opt/qgroup-releases/blocked-visits-276a29cc34b1/preservation` 保留原 manifest／環境、遷移、逐表摘要及恢復資訊。

最新正式一致性副本擷取於 2026-12-14 15:56:39（Asia/Taipei），含 41 活動、220 名冊、86 帳號；124 個檔案 bytes／SHA、清除憑證／待送工作與停用外部投遞均核對。真正 Linux 原生包演練訪問查詢、權限、秘密遮蔽、2010 年紀錄可讀、解除後歷史保留、6 個受限入口、原 8 個業務表及 20 條 bot 排行；fresh poll／ACK、獨占 ownership、正常停止、compiled bot smoke 均通過。模擬平台 posts 0，正式測試寫入與真實 QQ 測試消息 0。

隔離回退使用當時實際正式 `658f448db47a5e22fcca4b48e16dda5d754e37b2` 的固定原生執行內容與匹配前端，保留訪問表及全部紀錄，離線回復 marker 20 後成功啟動舊 web／bot；再升級 21 仍保留所有紀錄。舊版不記錄或查詢新訪問，回退須承認這個限制；不得刪表、刪紀錄或覆蓋資料庫。必要上一套回退組合為 `658f448db47a5e22fcca4b48e16dda5d754e37b2`；既有黑名單強制執行與公開可見性仍保留。

2026-12-14 16:28:38 正式唯讀核對 web PID 692168、bot PID 692359，active／healthy、NRestarts 0、UID 994、實際 exe／cwd 與完整 manifests／檔案摘要。公開 HTTPS 與本機 API／frontend 版本及 build ID 一致；schema 21、訪問表／關閉 trigger、永久保留程式、查詢要求登入及前端查詢入口均核對。公開成分 102 人、4 份拉黑成分排除、167 個詞條人數與同一唯讀 DB 快照一致；20 次匿名名單與 8 次匿名直連／比較皆返回原有 401。登入後查詢及拉黑行為由隔離正式副本與原生演練證明，正式核對不使用登入憑證。

首次演練腳本誤將 HTML 當 JSON；第二次因固定回退包尚未傳完停止；第三次的舊版啟動缺少匹配前端。原失敗與各次 QA 完整保留，修正隔離環境後完成回退與 smoke，不改記首次演練全綠。先前核心／遷移／瀏覽器、型別與生成檔結果見[功能紀錄](../blocked-account-visits.md)；本輪沒有重跑整個專案回歸，不宣稱歷史失敗已全部消失。

私人證據在本機 `artifacts/private/blocked-visits-release-20261214`。最新副本依 `bounded-stage-o0gk0syp/snapshot.packed.json` 還原，已實際獨立還原並核對全部 bytes／metadata 後再退役。前端僅保留 `bounded-stage-lxfi7mt6/frontend.tar.gz` 一份已獨立還原核對的原壓縮包；QA 各次 bytes／metadata、原成功／失敗及還原引用保留。建置機新／舊不可變包與前端、資料副本及編譯快取已退役，payload 可從 server2 固定目前／必要前一版重建，原傳輸 gzip 外包裝不宣稱可還原。三份 QA tar／gzip 已逐 byte 獨立還原、核對原摘要與權限後共享內容物件，保留原 metadata 與各次失敗結果；建置機整個 builder 由 2,177,298,432 降至 1,372,643,328 bytes，計入新物件、manifest 與稽核後實際回收 804,655,104 bytes。本機所有工作樹合计 2.84 GiB、artifacts 2.38 GiB、快取 0.02 GiB，容量檢查通過。

## 公開可見性與受限畫面修正（01:42 歷史紀錄）

原拉黑功能已於 00:52 完成發布，但公開成分名單與「我的同好」仍讀取被拉黑帳號的成分。後續修正讓選取者、同好、比較／QQ 查詢、分享推薦、圈子、自由分房、搜尋、找搭子及成分統計／bot 排行一致排除已拉黑擁有者；原始資料及後台核對保留，解除後恢复顯示。圈子與分房分析重新核對來源，避免返回拉黑前的舊結果。受限畫面調整窄版居中布局、簡短提示、重新確認與登出各自的等待狀態及重查錯誤。

| 服務 | 該次發布前 | 該次發布後／manifest SHA256 |
| --- | --- | --- |
| web API | `c46ffac16c0c7596a20eefd07bf2fa2fdef53f57` | `658f448db47a5e22fcca4b48e16dda5d754e37b2`；`768429c0516083bd3593cc52a9272395376c55df91a0d98180b9b295adfb0a1b` |
| 官方 bot | `c46ffac16c0c7596a20eefd07bf2fa2fdef53f57` | `658f448db47a5e22fcca4b48e16dda5d754e37b2`；`4192fd5e6331be189e8bb5df3d4b776cd1482320336d306039c1b91e14e1b5ea` |
| frontend | source／API pin `c46ffac16c0c7596a20eefd07bf2fa2fdef53f57` | source／API pin `658f448db47a5e22fcca4b48e16dda5d754e37b2`；`251354855e02029eb925fec89541fec3d24f362214bb22bd46cbaa11ad73e6b7` |

該次 web／bot 版本包分別為 `/opt/qgroup-native/releases/web-658f448db47a5e22fcca4b48e16dda5d754e37b2-768429c0516083bd`、`/opt/qgroup-native/releases/bot-658f448db47a5e22fcca4b48e16dda5d754e37b2-4192fd5e6331be18`。前端 release 為 `658f448db47a5e22fcca4b48e16dda5d754e37b2-251354855e02029e`，PWA build ID `828453f6463f0939564283cb13fb033efcceb11d106ca9c8bc6136a65a5d2bc0`。部署結果於 01:42:59 核對，07:02:19 再核對 web PID `369607`、bot PID `369922`，active／healthy、NRestarts 0、UID 994、實際 exe／cwd 及全部原生 manifest／檔案摘要；固定 Node 與部署工具來源沿用下文。公開 HTTPS 與本機 API／前端版本一致；其他主機的常駐服務未發布。

schema 20、outbox 格式及設定語意維持。逐服務切換沒有第二個 bot 投遞者；正式資料庫未替換、設定摘要及原終態 outbox 保留。最終成套備份 `/var/backups/qgroup-unified/kanban-20261213-174258-335031.complete.json`，marker SHA256 `b87112f405bd073b1c678a0817d12ce001d1b024a30bdddae5818406d246df41`，已核對備份內兩個服務來源皆為目前版本。私人 preservation 在 `/opt/qgroup-releases/blacklist-visibility-658f448db47a/preservation-web` 與 `preservation-bot`。必要上一套回退組合為支援 schema 20 與拉黑限制的 `c46ffac16c0c7596a20eefd07bf2fa2fdef53f57`；回退會撤回本輪公開可見性修正，須明確接受此限制，不能宣稱回退後仍符合本輪要求。

01:16:36 的最新正式一致性副本有 41 活動、217 名冊、85 帳號；118 個檔案的 bytes／SHA 核對，已清除憑證與待送工作、停用外部投遞。當時 5 份已拉黑成分從公開結果排除，20 個詞條逐項核對選取者，直連隱藏、後台保留與解除恢復均通過。Chrome 核對 1280／390 寬度與明暗主題；新增 API／來源變更測試 13 項、瀏覽器 5 項、型別／生成檔及前端載入預算通過，原搜尋管理員權限的 2 項失敗仍與固定 main 相同。

真正 Linux 原生包隔離演練核對 111 個表的副本、8 個既有資料表內容不變、6 個受限 HTTP 入口、解除恢復、直連／後台可見性及 20 條 bot 排行與網站人數一致；bot fresh poll／ACK、獨占 ownership、compiled smoke、正常停止均通過。模擬平台 posts 0、正式寫入及真實 QQ 消息 0。首次建置因容量盤點與 npm prune 競態中止，原失敗及 manifest 保留，重建後的實測新增高峰 489,218,048 bytes，小於 512 MiB；沒有把首次中止記成通過。

07:02:19 正式唯讀核對時，公開成分有 101 人、4 份已拉黑成分排除，165 個詞條的人數與同一唯讀資料庫快照一致。20 次匿名選取者請求與 8 次匿名成分直連／比較請求皆按既有規則返回 401；登入後的名單與直連行為以上述隔離正式副本及原生演練證明，本次不使用正式登入憑證。先前收尾腳本的 `Path` 名稱錯誤及本次誤將匿名受保護入口視作公開入口的驗證失敗另保留，不改記成通過；修正驗證範圍後完成本次核對。原完整回歸限制仍見下文。

本機私人證據為 `artifacts/private/blacklist-music-visibility-20261214`、副本引用 `bounded-stage-ugu0g_0_/snapshot.packed.json`、前端 `bounded-stage-7v9bfo4f/frontend.packed.json` 與 QA `bounded-stage-28suaq0d/qa-v1.evidence.tar.gz.packed.json`。副本與 QA 已實際獨立還原核對後退役，保留原成功／失敗結果；前端保留一份 2.73 MiB 的逐 byte 原壓縮包供還原，無常駐展開副本。建置機本次退役已安裝且完整 manifest 相同的 web／bot 重複副本與不再使用的 Node 編譯快取，包含新保留 manifest／稽核紀錄後實際回收 318,201,856 bytes；payload 可從 server2 固定版本包串流重建，原傳輸 gzip 外包裝已退役，不冒稱仍可逐 byte 還原。目前正式包、必要上一版、原建置與演練成功／失敗結果保留。

## 首次拉黑發布版本（00:52 歷史紀錄）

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
