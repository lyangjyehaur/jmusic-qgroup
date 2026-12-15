# 官方 bot 群成員觀測發布

2026-12-15 20:54:40（Asia/Taipei）切換官方 bot，20:54:59 完成保全與健康核對，最後唯讀核對 2026-12-15 21:04:47。實際發布範圍 `bot`；本次文件同步範圍 `none`。網站 API／前端、schema 21、拉黑與永久統一訪問紀錄保持。群組准入、登入自動放行及退群撤權尚未啟用。

## 固定來源與版本組合

觀測實作 `e6c0d871b6f1b0452112cb7fb25062ce3d797881`，原生建置修正先後合入 main，最後應用／單次發布工具來源 `394406a9225caffd8de4c74f470b401f3576fa4c`。每次核對 git.dan.tw 與 GitHub main SHA，通過 `deploy/check_release_source.py` 後只封存固定提交。全域 `tools` 指標及原健康工具維持，不為文件版號重啟服務。

| 服務 | 發布前 → 後來源 | 發布後 manifest SHA256 |
| --- | --- | --- |
| 官方 bot | `276a29cc34b1c3621c55b67d34385ea1d46e1e15` → `394406a9225caffd8de4c74f470b401f3576fa4c` | `5146371b7ddfe5d6e627cf68dabd22044b3532709edb9f06b1befbc59c02f383` |
| web API（保持） | `f88bd09f7cb2c5af45a55f287e91380816a6ac7d` | `73d3fdc949706c741f4fc9f364269727aa17e1d9911c4c9605c738dfa5545464` |
| frontend／API pin（保持） | `f88bd09f7cb2c5af45a55f287e91380816a6ac7d` | `a4ded70cdb9955e5cea66d15cbee7f1b6a1addb6eb370ef8bd5bd635b306226f` |

固定 Node 22.22.3，執行檔 SHA256 `e6ec2c188d83d813f81f2de8aea084d74dce603ac1abedd0a30ad941b10087b2`；bot 包位於 `/opt/qgroup-native/releases/bot-394406a9225caffd8de4c74f470b401f3576fa4c-5146371b7ddfe5d6`。server4 使用 1536 MiB／0 swap／1 CPU／128 tasks／600 秒限制建置，峰值 470,392,832 bytes，npm 快取峰值 97,746,944 bytes。傳輸封存 SHA256 `55df22401aa544602191fda02d406aad5e1610a8044cdff6c4ee770321a9f3c6`；只串流至 server2，核對 archive、manifest、逐檔內容、版本與 native ABI 後切換。

## 實際行為與驗證

觀測在 Gateway 業務過濾／序號推進前持久化到獨立私人 SQLite，不遷移或寫入網站業務資料，不建立帳號或授予資格。以已綁定網站 APPID 的 QQ OpenID 對照 `union_openid`；只接受明確 `member_openid`，不以 UnionID、暱稱或其他 OpenID 猜測。未註冊身份可先保存，查詢時對照最新網站帳號。申請不等於入群；晚到消息、同時退出、重複與矛盾事件有獨立記錄，重啟／缺口始終要求對帳。

9 檔／132 項 bot 測試、14 項原生發布測試、完整 TypeScript 檢查及 worker relocation 通過；兩次封裝修正另各重跑 14 項原生測試。以 20:16:25 擷取並清除憑證／待送工作的正式一致性副本核對，113 個原表與 SQLite bytes 保持；既有 QQ 身份、新人註冊前後、退群及重複事件均在隔離環境驗證，沒有真實 QQ 測試投遞。

最後正式唯讀核對：bot PID 1320139、web PID 746156，兩者 active、restart 0；實際 exe／cwd／UID／manifest 與 bot 健康通過，web API 來源與健康保持。server5 QQ runtime PID 3602895、觀測 PID 3066202、群名提醒 PID 4024456 及原映像／版本保持。

2026-12-15 21:04:47 已持久化 47 條群消息，11 位身份全部匹配網站帳號，待關聯／衝突／保存失敗均為 0。這只證明正式群消息與身份匹配；當時沒有 `GROUP_MEMBER_ADD`、`GROUP_MEMBER_REMOVE` 或 `GROUP_JOIN_REQUEST`。啟動時 20:54:49 的 `bot_state` 回傳 HTTP 200、`member`；`members` 回傳 HTTP 400／官方碼 `11253`，接口尚未開放。普通成員角色或名單接口失敗均不足以判定入退群事件一定要求管理員。

正式群自然入群、退群、被踢及重新入群仍未驗收；須另核對管理員條件與完整名單／可靠補漏。使用者已確認的前次實際退群未被 server5 普通帳號鏈路捕捉，該鏈路仍屬失敗，不能改記為等待事件或資格依據。網站事件管理頁與自動准入亦未實作，現有統一訪問紀錄界面保持。

## 保全、查詢與回退

原環境 bytes、發布前後 manifest 與成套備份引用保存在 `/opt/qgroup-releases/official-member-observation-20261215-394406a9`；只在 bot 停止後注入觀測及已綁定 APPID，舊包保留。SSH 在切換後中斷，未重複切換；遠端 durable receipt、current 與實際程序獨立證明成功，原傳輸中斷結果保留。

發布前備份 marker `/var/backups/qgroup-unified/kanban-20261215-125438-730504.complete.json`，SHA256 `097d1fd5cdb4905b5eaeb981c5e1a9016ae979c76c1cf3d2d7479f3bc541b690`；發布後 `/var/backups/qgroup-unified/kanban-20261215-125458-758448.complete.json`，SHA256 `c82d407421be83c8774878d359d41f08f212d94d1cd7da7cc44d987f34efc142`。database／images／checkpoint／authority 摘要核對。

觀測原資料在 `/var/lib/qgroup-unified/data/bot-logs/membership-observation/events.sqlite3`，服務內為 `/var/lib/qgroup/bot-logs/membership-observation/events.sqlite3`；目錄 0700、DB 0600，WAL／FULL synchronous，沒有按日到期。已用 SQLite backup 保存私人初始副本與摘要；尚未接入每日成套備份，不能宣稱完整災難恢復已完成。查詢使用固定發布工具並進入正在運行 bot 的 mount namespace，以 uid 994／gid 992 執行，見[觀測指南](../official-membership-observation.md)。不下載或公開原始身份。

必要回退為舊 bot `276a29cc34b1c3621c55b67d34385ea1d46e1e15` 搭配現行 web／frontend `f88bd09f7cb2c5af45a55f287e91380816a6ac7d`，支援 schema 21。使用本次 preservation 的原環境與固定包回退 bot，不覆蓋網站資料庫、訪問歷史、outbox、刪除權威或觀測 SQLite。

本機私人索引在 `artifacts/private/group-membership-access-20261215/official-observation-stage-index.json`。前兩次擴大測試預算中止、初次工具縮排失敗、兩次原生建置超額、工具傳輸 blob 欄位解析失敗及首次 namespace 查詢失敗，均保留原結果與必要來源／日誌；成功不覆寫失敗。建置已改為只安裝 runtime workspaces，移動完成的產物／依賴並先退役來源再封裝。本輪 server2 傳輸 staging 與已停用工具已退役，現在／必要回退包與保全保持；本輪 server4 重複 payload 及下載快取已退役，保留 manifest、原結果、清理紀錄與固定版本重建方法，原 gzip 外包裝不可本機還原。
