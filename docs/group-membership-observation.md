# QQ 群成員被動觀測

已部署的被動觀測發布範圍 `bot`：server5 新增只觀測的服務，沿用普通 QQ 帳號 runtime；網站、官方 bot、schema、outbox 與群名提醒程式不變。這是入退群資格功能的證據收集階段，不把事件觀測當成白名單已生效。[群資格綁定與 relay](group-access.md) 已在功能分支實作，預計範圍 `both`，尚未部署或啟用正式限制。

`deploy/qq_group_membership_observer.py` 接收 OneBot HTTP 上報，只接受私人配置中指定 QQ 帳號、群及來源地址，使用獨立 Bearer token。綁定 Docker bridge 地址而非公網；不得直接照抄配置範例的地址。需在現有 QQ runtime 的 `accounts[].onebot11.httpPostUrls` 加入接收地址、獨立 token 與 `enabled=true`；現有 HTTP 查詢接口、QQ 登入資料及映像保留。更改 runtime 配置可能需要短暫重連，先保全原配置並驗證群名提醒恢復，不重啟官方 bot。

`qgroup-group-membership-observer-access.service` 在 1Panel 防火牆之前放行一條精確規則：指定 Docker bridge 介面、runtime 來源 IPv4、接收 IPv4 及 TCP 3003，使用專用 comment；不開放公網地址或其他來源。`access.env` root 0600 保存這四項配置，與 Bearer token 分開。停止時只移除相同專用規則，不改其他服務的防火牆。Docker 重建改變 bridge／來源地址或 1Panel 重載規則後，核對並重新套用 access 服務。

服務記錄自然發生的 `group_increase`／`group_decrease`，包含上報子類型、平台時間及以私人 HMAC salt 產生的群／成員／操作者參考。群消息只計數及記錄接收時間，不保存正文、暱稱、圖片、QQ 原值或授權 token。SQLite 成員事件在成功 ACK 前提交，重複上報不新增事件；服務不回覆 QQ、不改名、不踢人、不寫網站或 outbox。人工製造真人入退群不是啟動條件，正式群自然事件可逐項補齊驗收。

每五分鐘只呼叫本機 `get_login_info`、`get_status`、`get_group_member_list`。普通名單保存 HMAC 參考與變化，強制刷新另存結果；空名單、錯誤、缺失觀測帳號或重複成員列不刪除上一份名單，名單差異標記 `authoritative=false`，不作權限依據。現有 runtime 強制刷新返回異常空名單的問題尚未修正，不能把長期快取或單一事件當成可靠資格同步。

2026-12-15 的候選觀測器保留上述被動查詢方式；只有配置 relay 的 `authoritative_roster=true` 時，額外查詢普通／強制 `get_group_info`。兩份有效名單必須相同、包含觀測帳號，群資訊必須對應指定群且兩次人數一致，名單長度須等於該人數，才會 enqueue 權威快照。相同的部分名單、無效人數及群 ID 不符均拒絕；核對結果記入私人 `roster_checks`。此修改尚未部署，不能據此宣稱正式完整名單已可靠。

2026-12-15 08:38（Asia/Taipei）唯讀調查：普通名單只有 20 人且缺少觀測帳號，強制名單為空；普通群資訊／群列表報告 137 人，強制群資訊錯誤。觀測器仍保留 86 人的非權威基線。這些數字不一致，不能推算退群、刪除原名單或用來放行。固定 runtime 來源的普通查詢直接使用非空事件快取，強制查詢只呼叫一次原生名單 API；目前 OneBot 結果不足以確認原生查詢的完成狀態或空名單原因。沒有升級、重啟或修改正式 runtime。

2026-12-15 09:14（Asia/Taipei）只讀比對 Napuketto 固定來源：後續提交 `2e5f537cc0bdd5e22298569b97049de8afd18281` 的 `getGroupMemberList` 已檢查完成標記，透過 `getNextMemberList` 分頁、去重、拒絕未前進的游標，並釋放 scene。GitHub 當時最新發布 `milestone-0.9`（2026-12-13 23:15:47 台北時間）解析至 `132082c0d48997de40ae840a6255ed7ee239dd99`，包含該修正，可作後續固定候選。這只證明來源有改動，沒有驗證目前帳號的原生分頁、完整人數、普通快取或群名提醒相容性；沒有下載映像、升級、重啟或額外登入 QQ。私人調查索引保存 API／固定來源摘要，實機條件仍未通過。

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
