# QQ 群成員被動觀測

發布範圍 `bot`：server5 新增只觀測的服務，沿用普通 QQ 帳號 runtime；網站、官方 bot、schema、outbox 與群名提醒程式不變。這是入退群資格功能的證據收集階段，尚未實作綁定或存取資格，不把事件觀測當成白名單已生效。

`deploy/qq_group_membership_observer.py` 接收 OneBot HTTP 上報，只接受私人配置中指定 QQ 帳號、群及來源地址，使用獨立 Bearer token。綁定 Docker bridge 地址而非公網；不得直接照抄配置範例的地址。需在現有 QQ runtime 的 `accounts[].onebot11.httpPostUrls` 加入接收地址、獨立 token 與 `enabled=true`；現有 HTTP 查詢接口、QQ 登入資料及映像保留。更改 runtime 配置可能需要短暫重連，先保全原配置並驗證群名提醒恢復，不重啟官方 bot。

`qgroup-group-membership-observer-access.service` 在 1Panel 防火牆之前放行一條精確規則：指定 Docker bridge 介面、runtime 來源 IPv4、接收 IPv4 及 TCP 3003，使用專用 comment；不開放公網地址或其他來源。`access.env` root 0600 保存這四項配置，與 Bearer token 分開。停止時只移除相同專用規則，不改其他服務的防火牆。Docker 重建改變 bridge／來源地址或 1Panel 重載規則後，核對並重新套用 access 服務。

服務記錄自然發生的 `group_increase`／`group_decrease`，包含上報子類型、平台時間及以私人 HMAC salt 產生的群／成員／操作者參考。群消息只計數及記錄接收時間，不保存正文、暱稱、圖片、QQ 原值或授權 token。SQLite 成員事件在成功 ACK 前提交，重複上報不新增事件；服務不回覆 QQ、不改名、不踢人、不寫網站或 outbox。人工製造真人入退群不是啟動條件，正式群自然事件可逐項補齊驗收。

每五分鐘只呼叫本機 `get_login_info`、`get_status`、`get_group_member_list`。普通名單保存 HMAC 參考與變化，強制刷新另存結果；空名單、錯誤、缺失觀測帳號或重複成員列不刪除上一份名單，名單差異標記 `authoritative=false`，不作權限依據。現有 runtime 強制刷新返回異常空名單的問題尚未修正，不能把長期快取或單一事件當成可靠資格同步。

配置 `/etc/qgroup-group-membership-observer/config.json` root 0600，經 systemd `LoadCredential` 交給 DynamicUser；狀態在 `/var/lib/qgroup-group-membership-observer`，0700／0600。`status.json` 顯示運行、上報／心跳／群消息／成員事件時間、計數及名單查詢狀態；`observations.sqlite3` 保存成員事件與名單差異，salt 保留在同一私人目錄。資料不提交、不公開，複製證據時維持私人權限。

```sh
systemctl status qgroup-group-membership-observer.service
python3 /opt/qgroup-group-membership-observer/current/deploy/qq_group_membership_observer.py --state-directory /var/lib/qgroup-group-membership-observer --status
```

在 server5 以 root 唯讀查詢最近的成員事件；沒有結果表示尚未收到入退群通知，不能以群消息計數代替：

```sh
PYTHONDONTWRITEBYTECODE=1 python3 - <<'PY'
import json, sqlite3
db = sqlite3.connect('file:/var/lib/qgroup-group-membership-observer/observations.sqlite3?mode=ro', uri=True)
db.row_factory = sqlite3.Row
rows = db.execute("SELECT received_at, platform_time, kind, subtype, user_ref, operator_ref FROM events WHERE kind IN ('group_increase', 'group_decrease') ORDER BY id DESC LIMIT 100")
print(json.dumps([dict(row) for row in rows], ensure_ascii=False, indent=2))
PY
```

成員事件沒有按天自動清除，SQLite 與 salt 一同保留；目前查詢入口是私人伺服器，尚未加入網站管理後台。

上報連通、自然入群、主動退群、被踢、重新入群及中斷補償分別記錄；未發生的項目保留待驗證，不能因 heartbeat 或一般消息已收到而記成退群驗收成功。完整資格功能還需要可靠身份綁定、最新完整名單、撤銷及網站入口保護。

停用先恢復保全的 QQ runtime 配置並重新連線，確認既有 HTTP 查詢與群名提醒恢復，再停止觀測服務；保留 SQLite、salt、原成功／失敗結果及版本 manifest。原 QQ 登入資料與網站資料不回退、不覆蓋。

2026-12-14 的實際版本、連通結果與未完成項目見[正式群觀測發布紀錄](releases/2026-12-14-group-membership-observation.md)。
