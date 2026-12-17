# 官方群成員事件觀測

狀態：2026-12-16 01:04:21（Asia/Taipei）最後唯讀核對，正式 web／bot 均為 `867e40008afbc4817bcfc62d06fa68cc080d096e`；原生檔案、完整 manifest、固定 Node、實際 exe／cwd 已核對。多群候選尚未發布，因共用 schema 與群資格語意按 `both` 評估。原成員 lookup 保全與網站群資格限制是不同機制；後者依有效配置逐次核對，不由 roster 推導。

## 配置與資料

在官方 bot 的私人環境設定 `KANBAN_BOT_MEMBER_OBSERVE=1`、`KANBAN_BOT_GROUP`，以及 `KANBAN_BOT_BOUND_QQ_APP_ID`。最後一項必須是已在 QQ bot 管理端綁定的網站 QQ Connect APPID，不能以 UnionID 或另一應用猜測。沒有開啟觀測時，既有 bot 行為不變。

原生發布可用 `native_deploy.py activate --service bot --bot-member-observe --bot-bound-qq-app-id APPID`，仍須提供固定 artifact、manifest 摘要及新的 preservation directory。工具先保留完整原環境，停止 bot 後才加入觀測設定，失敗與回退恢復原 bytes；不提前改正在運行服務的配置檔。沒有這兩個新參數時沿用原單邊發布行為。

server2 的 `qgroup-native@bot.service` 在 `KANBAN_BOT_LOG_DIR/membership-observation/events.sqlite3` 保存獨立資料，目錄 0700、資料庫 0600，使用 WAL／FULL synchronous。事件在 Gateway 業務過濾前提交；來源、序號、連線缺口、接收結果、重複與衝突均可查。這不是網站資料庫遷移，也不建立網站帳號或變更任何放行權限。

保存 `GROUP_MEMBER_ADD`、`GROUP_MEMBER_REMOVE`、`GROUP_JOIN_REQUEST` 及帶跨應用身份的群消息。入退群用 Unix 秒；入群申請用 `apply_at`；群消息用 RFC3339 `timestamp`。只使用明確的 `member_openid`，不將 `author.id`、`user_openid` 當作別名。申請不代表已入群，`auto_approved` 也不直接授權；同時間退出優先，舊消息不覆寫較新的離群狀態。相同事件 ID 的內容衝突保留第一份結果並增加衝突計數。

未註冊者的身份先保存在私人待關聯資料中。唯讀查詢以 `(qq, 已綁定 APPID, union_openid)` 對照網站 QQ OpenID；網站帳號稍後建立時即可查到匹配，不依賴消息重送。這一階段只驗證匹配，還沒有接上網站登入自動放行。原始跨應用 OpenID 僅在私人資料庫中保留，日誌與查詢輸出只提供不可逆群／成員參考、狀態與計數，不保存消息、昵称、驗證答案、token 或 QQ 號碼。

事件資料不自動到期，不隨軟體發布／回退刪除。應使用 SQLite backup 保全活動資料庫，不能分別複製不一致的 DB／WAL；身份資料與備份保持私人權限。關閉／刪除帳號與後續網站資格整合的清除語意仍須另完成，不把此觀測資料庫當作已驗收的資格來源。

## 唯讀驗證

每次啟動只查一次官方 `GET /v2/groups/{group_openid}/bot_state` 和一次 `/members`，共用正在運行 bot 的記憶體 token，不調整群權限或發送群消息。保存角色、HTTP／官方錯誤碼及名單第一頁計數；`11253` 表示接口未開放。兩個接口均可能受白名單限制，查詢失敗不能推論群管理員身份。第一頁不是完整名單，不用它補漏或授予資格。

在有權讀取私人資料的服務帳號下查詢；參數使用該服務的实际绝对路径：

```sh
PYTHONDONTWRITEBYTECODE=1 python3 deploy/inspect_official_group_events.py \
  --database /PRIVATE/BOT_LOG_DIR/membership-observation/events.sqlite3 \
  --site-database /PRIVATE/SITE.sqlite3 --limit 100
```

結果有 `source`、`probes`、`events`、匹配／待關聯／衝突計數與 `next_before`；用 `--before` 分頁，最多 200 筆。此為維運查詢，尚未新增網站後台事件頁；既有統一訪問紀錄仍在原管理界面。

隔離測試涵蓋身份作用域、新人註冊前後、申請與入群區別、退群後註冊、晚到消息、重新入群、重複／衝突、重啟、斷線及保存失敗，並核對原指令／按鈕與 outbox。正式驗收仍須用真實群變動核對收到的事件；程序重啟與缺口始終標示需要對帳，心跳不會自行清除。未完成完整名單或可靠補漏之前，不啟用網站群資格限制。

2026-12-15 原功能實作階段 9 檔／132 項 bot 測試、14 項原生發布測試及完整 TypeScript 檢查通過。使用 20:16:25（Asia/Taipei）擷取、清除憑證與待送工作的最新正式一致性副本，驗證既有 QQ OpenID、待註冊身份、申請不放行、退群及重複消息；原 113 個資料表與 SQLite bytes 不變。前兩次擴大回歸因暫存預算中止，另一次工具匯入因縮排錯誤失敗，原結果與必要暫存／來源保留，後續成功不覆寫原失敗。這些結果不代表官方已實際投遞入退群事件。

多群候選本次指定三檔 36 項、API／設定／ownership／maintenance 五檔 44 項、14 項原生發布保全與兩套 TypeScript 檢查全部通過。原正式 15 項成員案例及原生 opt-in 案例逐 byte 保留，runtime 只新增兩個正式案例；原失敗保持。這些是最小隔離資料與本機 runtime 的驗證，尚未完成最新正式清理副本的全部原群操作、B01–B15、Linux 唯一投遞者交接、在途狀態與含新寫入回退。未推送、合入 main 或部署，`releaseEligible:false`。

原生服務的唯讀查詢須進入 bot 的 mount namespace；直接使用 `/proc/PID/root` 別名會被 SQLite canonicalize，不能替代 namespace。以主機管理者執行：

```sh
nsenter --target "$(systemctl show qgroup-native@bot.service -p MainPID --value)" \
  --mount --setuid 994 --setgid 992 python3 \
  /opt/qgroup-native/tool-releases/394406a9225caffd8de4c74f470b401f3576fa4c/deploy/inspect_official_group_events.py \
  --database /var/lib/qgroup/bot-logs/membership-observation/events.sqlite3 \
  --site-database /var/lib/qgroup/kanban.sqlite3 --limit 100
```

啟動時角色接口確認為普通成員，名單接口回傳 `11253`。正式群消息與網站身份已匹配，真實入退群及完整名單／補漏尚未驗收；不能據此啟用准入。私人初始觀測副本已保全，每日成套備份尚未納入此獨立資料庫。
