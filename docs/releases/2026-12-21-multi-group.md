# 多群支援正式切換（2026-12-21）

發布範圍 `both`（web API／frontend／官方 bot），發布識別 `multi-group-20261221-053753`。2026-12-21 **13:38:17（Asia/Taipei）** 完成正式切換；**13:41:38** 再次唯讀核對，`releaseEligible:true`。目前只有原群，原使用者不須重新選群、加入或登入。

## 實際版本

| 項目 | 切換前 | 切換後 |
| --- | --- | --- |
| web API | `e81da5c9845dc4dc88f65ce2136f5606df91125b` | `c87c3a2d164aa858cb8cdbc994d5ac643186851d` |
| 官方 bot | `867e40008afbc4817bcfc62d06fa68cc080d096e` | `c87c3a2d164aa858cb8cdbc994d5ac643186851d` |
| frontend／API pin | `e81da5c9845dc4dc88f65ce2136f5606df91125b` | `c87c3a2d164aa858cb8cdbc994d5ac643186851d` |
| SQLite schema | 21 | 22 |

web 原生 manifest 為 `7a3d690038c012ae58760b2d62499ea91a002e10e11e96204eaa71534ec7256c`，bot 為 `a45292e05cd87ff80986e47bfa1894a28dc5e87848849329f36359a7df5c5505`。兩者固定 Node **22.22.3**，實際 exe SHA 為 `e6ec2c188d83d813f81f2de8aea084d74dce603ac1abedd0a30ad941b10087b2`。安裝於 `/opt/qgroup-native/releases/<service>-<完整SHA>-<manifest前16碼>`。

frontend manifest 為 `e1b01e7730172c5ac448a4149b5fdfaa7450b91e3be15aeb5c754ec386aedae2`，build ID 為 `7e0bddc68bdecdd50ff90e4203f8e25d230223eb0cb8483f423eb01ae2cf2728`；API pin 同上述完整應用 SHA。新、舊不可變 assets 均經公開 HTTPS 核對，舊分頁資源保持。

應用／遷移工具固定來源為 `c87c3a2d164aa858cb8cdbc994d5ac643186851d`。新增備份工具及本次操作工具來源另固定為 `c1d7edf6485c5fd67dc25936e7c7855b2e5327c4`，先合入 main、雙邊推送及來源檢查通過，再從乾淨 Git archive 建置／擷取。備份工具 manifest 為 `ef655ebfc2f6deb53a534bb24dcafaf3c8fd8e0b1ad73726041434a6c5a5ca0a`；185 個編譯原碼輸入及 lockfile 指定的 OpenCC 依賴核對，OpenCC 封入工具。systemd 程序管理／健康 supervisor 保持原核准工具來源 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`，不冒用成應用版本。

## 驗收與交接

承接 P6 的 424 檔／6,823 項完整回歸及 P7 四個固定包／Linux staging。最新一致性清理副本另通過原群業務 599 次 HTTP／67,200 次原表比較、47 組重播與重啟，投遞 11 情境／6,893 次比較，以及 bot 業務 4,434 次比較，零指定偏差；隔離過程零外部投遞。

本輪備份相關 3 檔／46 項與 TypeScript 檢查通過。最新清理副本的實際 Python 備份及 121 個媒體檔逐 byte 核對通過；server2 另外以真正正式 SQLite、權威與固定 checkpoint 完成 schema 21 qualification，不以隔離空權威代替正式驗證。

成套演練先停唯一 bot，再停 web，核對程序／開啟檔與 owner lock 全部釋放。最後正式切換重新取得最新 fence；113 個原表的 typed 值、rowid、順序、自增序列及全部外部媒體保持。13 個真實授權／回執表與原 outbox 再逐項核對。使用者明確指定的既有帳號取得 `group_operations`；身份與授權引用只存私人證據，原管理者沒有自動升權。

只在核對過的候選建立原群 bot 綁定、交接證明及 6 筆原待送的輔助 delivery contract；原 payload、status、due、錯誤與回執保持。沒有把 sending 改成 pending 取得通過。先在僅本機可見的 web 入口啟動、核對新版 bot 及成套備份，再恢復公開入口；原環境、QQ app／目的群與政策保持。

13:41:38 的實際 web PID 為 **88682**、bot PID **88359**，兩者 active/running、NRestarts 0、exe／cwd／manifest 正確，共用同一正式資料庫 inode；只有該 bot 持有 owner lock。schema 22、1 群、integrity ok／FK 0；89 帳號、50 活動、278 筆報名、212 個 browser sessions／accounts、431 筆 outbox（pending 6／sent 395／skipped 30）。這些是該次取樣，後續正常業務仍會新增資料。

公開 HTTPS 的 health、API 版本、frontend 版本／pin、活動 shell 及新舊 assets 通過。bot 健康與實際 ACK 保持；沒有發送臆造的真實 QQ 測試消息。原有 bot 功能的對照與版本組合依前述隔離驗收，不把所有指令都冒稱在真群逐一重播。

13:51:10 再次唯讀核對通過，版本／PID／重啟計數、schema、群數、角色、原待送、唯一 sender 及備份保持。

## 備份與回退

每日 timer 保持，`qgroup-backup.service` 改用固定的 `backup_unified.py`／編譯 verifier、Node 與私人 0600 配置 `/etc/qgroup-native/backup.json`。工具在 `/opt/qgroup-native/backup-tools/<工具SHA>-<manifest前16碼>`，依賴固定已核對的 web 包；原 256 MiB／0 swap／50% CPU／32 tasks／120 秒限制保持。

新的 schema 22 正式成套備份已完成，marker SHA 為 `f168d6fd2b0082a31c237cef76b918bafd2ba45270d4cfc387411baab56b4a91`。SQLite、媒體、獨立權威、原 checkpoint、完整簽章及已應用 markers 均核對；`.complete.json` 最後發布，失敗 stage 保留。維持 14 份／14 天保留策略，退役前核對配套內容並留下私人刪除紀錄。

演練已核對最新完整多群 checkpoint 與原群 native 投影，原固定 web／bot／frontend 包保留。回退先停 bot、再停 web，從最新已提交狀態擷取完整 group image 及原群投影，保留新寫入；禁止直接覆蓋成切換前舊資料庫，禁止回退刪除權威。

若切換後權威已有 scoped v4–v7，舊 schema 21 runtime 不接受該權威，須保留最新完整多群資料及固定新版包進行 forward recovery；不能改寫 ledger 或強行啟動舊 sender。原群 native 投影不是全部群資料的替代品。

本輪首次授權腳本用了單群開啟入口，演練攔截並恢復原服務；首次正式切換另被舊操作工具缺少函式攔截，使用最新投影完成回退，沒有用舊資料庫覆蓋。修正腳本入口、固定新版操作工具並核對介面後完成本次切換。原失敗、回退及成功結果分別保留，不將失敗改記為通過。

私人增量證據入口為 `artifacts/private/current-original-third-batch-20261220-v1/p8-*`；正式原件、授權引用、部署配置及最後 fence 留在 server2 私人保全。必要回退版本保持，完成的本機／遠端驗證副本按完整摘要與 metadata 核對後退役。此文件同步範圍 `none`，不再次重啟服務。
