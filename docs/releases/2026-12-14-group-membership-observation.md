# 正式 QQ 群成員被動觀測

2026-12-14 20:23:39（Asia/Taipei）完成 server5 觀測服務與私人 access 規則發布，20:24:43 唯讀核對。實際發布範圍 `bot`；本文件同步範圍 `none`。使用既有普通 QQ 帳號 runtime，只監控原正式群，不要求備用帳號、不人工製造入退群、不發送 QQ 消息。網站白名單、身份綁定及退群撤權尚未實作或啟用。

## 來源與版本組合

初版 `3414c770cd50b4e286cbab41aa79b4c4c6374c1a` 與修正版 `8c74d0ee56455807d929bb3dad8fe54e8b21febe` 均先合入 main、推送 git.dan.tw 與 GitHub，核對兩邊 SHA，再通過 `deploy/check_release_source.py --commit <完整 SHA>`。只封存指定提交的六個必要檔案，在新目錄解包；修正版 Python 程式與通過測試的初版逐 byte 相同，只新增精確防火牆 access unit 及服務依賴。

| 服務 | 發布前／後實際來源 | 運行產物 |
| --- | --- | --- |
| server5 群成員觀測／access | 無 → 初版 → `8c74d0ee56455807d929bb3dad8fe54e8b21febe` | `/opt/qgroup-group-membership-observer/releases/<SHA>`，Python 標準庫、systemd unit、逐檔 manifest |
| server5 普通 QQ runtime | Napuketto CLI 0.15.1，`c823c7d8c8190bc9b9361a8f53a302f94bfdb471`，版本保持 | `sha256:3266d0f29e00f069eb1428d2062ebffdd69201d7586c37b564759d519444ffb5` |
| server5 群名提醒 | `9f5981e40e6eedcd99fab03b5405735bf4017478`，保持 | 原固定 Python 版本包；PID 4024456、restart 0 |
| server2 web API／前端 | `f88bd09f7cb2c5af45a55f287e91380816a6ac7d`，保持 | API 原生包後綴 `73d3fdc949706c74`，前端後綴 `a4ded70cdb9955e5`；web PID 746156、restart 0 |
| server2 官方 bot | `276a29cc34b1c3621c55b67d34385ea1d46e1e15`，保持 | 原生包後綴 `75a04ed9905675bd`；PID 692359、restart 0 |

修正封包 SHA-256 為 `c69bcb3f2ca1e54a10c39ab7b771898fe3df8ed66a61c467cfa4eed14ba7c01f`，私人部署 helper SHA-256 為 `479f36bee20fda3c9b633ac28c51310d01a61ecbddbc149b508249f745691a30`。應用來源與 helper 摘要分開記錄。沒有 schema、本站資料庫、outbox、網站入口或現有 bot 指令／模板變更；schema 21 組合保持，觀測資料另存在 server5。

## 實際結果與待驗證項目

- 13 項觀測測試及 27 項既有群名提醒測試通過，涵蓋真實本機 HTTP／程序生命週期、授權與群限制、提交後 ACK、重複事件、隱私、失敗刷新保留名單及唯讀 API；`git diff --check` 通過。正式 Linux 核對 Python 編譯與兩個 systemd unit。
- 初次安裝成功、普通 QQ 回到線上，但事件連通驗證失敗：1Panel 防火牆攔下容器到主機 bridge 的 HTTP 上報，觀察到 6 次 runtime 投遞失敗。原安裝結果與獨立失敗結果均保留，不將安裝成功記成事件驗收通過。修正 helper 第一次因摘要參數多一字元在參數檢查拒絕，尚未變更遠端；保留紀錄後改由實際封包計算摘要重試。
- 初版於 20:03:51 短暫重新連線普通 QQ 以啟用 HTTP 上報；修正只重啟觀測服務，QQ 的映像、StartedAt、配置摘要完全相同。access 僅放行指定 Docker bridge 介面、QQ 容器來源、私人接收地址與 TCP 3003，沒有公網入口；1Panel 重載或 Docker 網路改變後須核對並重新套用。
- 修正版啟動於 20:23:33，20:23:38 收到正式群自然消息。20:24:43 已累計 7 筆群消息 metadata、1 筆心跳；只保存計數與時間，沒有消息正文、暱稱、圖片或原始 QQ 身份。觀測服務 active、PID 3066202、restart 0、約 12 MiB；access active (exited)，SQLite integrity_check 為 ok。
- 自然入群、主動退群、被踢、重新入群及中斷補償尚待實際事件；收到一般消息／心跳只證明上報鏈路。固定 runtime 的退群映射與被踢行為仍需自然事件驗證，不能宣稱退群撤權可靠。
- 保留初始 86 人快取基線；後續快取出現 `missing_observer_account`，強制刷新仍為 `unexpected_empty`。異常結果不刪除上一份名單，名單差異標記 `authoritative=false`，不作網站資格依據。
- 唯讀核對 server2 web／官方 bot 的實際 exe、cwd、版本指標與 API 來源保持；群名提醒程序保持。獨立觀測不讀寫本站業務資料、不建立待送工作、不改原群操作。

## 查詢、保全與停用

狀態與查詢入口見[觀測指南](../group-membership-observation.md)。成員事件永久追加於私人 `/var/lib/qgroup-group-membership-observer/observations.sqlite3`，沒有按天自動刪除；自然事件使用 HMAC 參考，重複上報去重。`status.json` 區分上報連通、群消息、心跳、成員事件與名單刷新，沒有管理後台資格查詢頁。

server5 原配置、unit、source drop-in 及原成功／失敗結果保存在 `/var/lib/qgroup-group-membership-observer-deployment/<完整 SHA>`，目前 release manifest 與部署結果在 `/opt/qgroup-group-membership-observer`；私人身份、token、salt 不加入倉庫。本機證據在忽略版控的 `artifacts/private/group-membership-observation-20261214`，引用原始測試結果及兩次發布 manifest，不複製 QQ 登入資料或正式業務 SQLite。

完整停用先還原初版保全的原 QQ TOML，核對原檔摘要、權限與擁有者，僅重新連線普通 QQ；確認既有 OneBot 查詢及群名提醒恢復後停止／停用觀測與 access unit。access 的 ExecStop 只移除自己擁有的精確規則。保留觀測 SQLite、salt、版本 manifest 與原結果，不覆蓋 QQ 登入資料、網站資料或群名持有狀態；初版缺少可用上報通道，不能列為已通過的功能回退組合。
