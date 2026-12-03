# 歌單解析故障排查

適用於個人及活動歌單。穩定性改版已於 2026-12-03 按 `web`（server5 parser、server2 api／frontend）正式發布，見[發布紀錄](releases/2026-12-03-playlist-resilience.md)。故障不保存歌曲，保留輸入並提供「重新解析」。管理者依排查碼關聯 server2 與 server5 日誌，不需要使用者提供登入憑證。

## 先判斷故障位置

| 網站錯誤碼 | 使用者處理 | 管理者檢查 |
| --- | --- | --- |
| `PLAYLIST_PARSE_LINK` | 核對支援平台的 HTTPS 公開歌單網址，短連結可改完整網址 | 連結格式／重新導向規則 |
| `PLAYLIST_PARSE_NOT_FOUND` | 用未登入瀏覽器核對公開分享及網址地區 | 平台的 `playlist_not_found`；不要要求使用者交出 cookie |
| `PLAYLIST_PARSE_BUSY` | 等待後重試，避免連續提交 | server2 同時最多 3 個請求；server5 `active`／`waiting`；`queue_full`／`queue_timeout`／`relay_busy` |
| `PLAYLIST_PARSE_CONNECTION` | 稍後重試，或搜尋／自訂歌曲 | `serviceCode` 空白：server2→server5 私人網路／監聽；`upstream_connection`：server5→音樂平台 DNS／TLS／出網 |
| `PLAYLIST_PARSE_CONFIGURATION` | 聯絡管理者 | server5 401／403：server2 與 server5 服務授權；`relay_auth`：server5→server4 轉送授權。只在私人環境核對，別把金鑰貼入日誌或工單 |
| `PLAYLIST_PARSE_LIMITED` | 等待後重試 | `upstream_rate_limited`；避免密集探測／重啟／增加重試造成限流加重 |
| `PLAYLIST_PARSE_BLOCKED` | 核對公開分享與地區，改用其他平台或手動輸入 | `upstream_blocked`；平台要求登入或限制匿名讀取，不繞過登入限制 |
| `PLAYLIST_PARSE_CHANGED` | 提供排查碼，暫用搜尋／自訂 | `upstream_changed`：adapter 格式；`relay_protocol`：轉送回應協議。用公開歌單隔離重現後修正、測試、發布 |
| `PLAYLIST_PARSE_RELAY` | 稍後重試；其他平台可繼續使用 | server5→server4：`relay_unavailable`／`relay_timeout`；server4→Spotify：`relay_upstream`。分別檢查私人網路、access unit、轉送健康及出網 |
| `PLAYLIST_PARSE_TIMEOUT` | 稍後重試，或較小歌單 | `upstream_timeout`／`parse_timeout`／server2 110 秒期限；檢查排隊與平台耗時 |
| `PLAYLIST_PARSE_TOO_LARGE` | 改較小公開歌單 | 上游回應大小限制，不直接放寬記憶體限制 |
| `PLAYLIST_PARSE_FAILED` | 稍後重試；持續失敗提供排查碼 | `worker_error`／`upstream_error`／未知回應：核對來源版本、parser 結構與程序狀態 |
| `PLAYLIST_PARSER_UNAVAILABLE` | 搜尋／自訂歌曲 | server2 尚未設定解析來源與服務金鑰 |

HTTP 502 本身不能判斷故障是哪一跳；先看 `serviceCode`／`outcome`。API 使用固定文案與允許的機器碼，不向瀏覽器傳遞上游 body、例外文字、網址或憑證。

## 安全取得證據

server2 網站日誌記錄 `event=playlist_client`，server5 記錄 `event=playlist_parse`；兩者使用相同 UUIDv4 `requestId`。只記平台、結果碼、耗時、快取／備援狀態，沒有歌單網址、歌曲、本站身份或金鑰。以下命令在對應主機執行，將範例 UUID 換成畫面排查碼：

server2 在送出前就拒絕併發過量或連線未到 server5 時，只有網站端紀錄；入口本身的身份、CSRF 或每分鐘限流拒絕沿用既有提示，不會產生解析排查碼。

```sh
# server2
docker logs --since 30m qgroup-unified-web-1 2>&1 | rg -F '11111111-1111-4111-8111-111111111111'
# server5
docker logs --since 30m qgroup-playlist-parser-parser-1 2>&1 | rg -F '11111111-1111-4111-8111-111111111111'
docker exec qgroup-playlist-parser-parser-1 python -m playlist_parser.diagnose
```

若主機沒有 `rg`，可用 `grep -F`。診斷命令從容器環境讀取金鑰，只輸出 `/v1/diagnostics` 結果；不要使用完整 `docker inspect`、`printenv` 或 `cat parser.env` 當作對外證據。查 `docker inspect --format '{{.State.Health.Status}}' <容器名>` 與 `{{.RestartCount}}` 即可檢查健康／重啟；版本以 `/health`、網站 `/api/v2/version` 及 release manifest 核對。

server5 診斷包含各平台请求、成功、不完整、失敗、快取命中、備援次数、非快取平均／最大耗時、最後失敗及最近 20 次失敗。`sinceRestart=true` 表示僅從本次程序啟動累計；重啟會清除計數及快取，不能據此推算長期成功率。`successes` 包含部分結果；`partial` 是其中不完整的數量。耗時包含排隊及失敗，`fallbacks` 包含快取返回的備援結果。

`GET /health` 只表示本機 API 可用，不代表四個音樂平台可讀。有疑問時低頻測試一份已知公開歌單，核對 `cached=false`、`complete`、數量及各平台結果；快取命中不能證明當下出網正常。server4 的 `/health` 同樣不保證 Spotify 上游可用，應結合 `relay_upstream` 及 `journalctl -u qgroup-spotify-relay.service --since '-30 min'` 判斷。未新增定時外部探測、自動告警或通知服務。

## 恢復與限制

一般 metadata HTTP 只對暫時網路／5xx 失敗重試一次，最多兩次嘗試、間隔 0.4 秒；401／403／404／429 及其他 4xx 不重試。Spotify 原有轉送重試另受 worker 75 秒硬期限限制；server2 不自動重播解析或保存操作。

Apple Music 以曲目 API 為主，連線／格式／封鎖失敗時嘗試公開網頁備援；找不到歌單、限流、資料過大不切備援。網頁必須符合歌單 ID、國家與曲目區段，不採用推薦歌曲；頁面只有部分曲目、總數未知、缺漏／不可用項目都標示不完整。網站顯示備援與數量核對提示。完整一般結果快取 15 分鐘；部分或備援結果只快取 60 秒。

Apple 若將網址重新導到其他地區或首頁，網頁備援仍會失敗並保留主要 API 的錯誤分類；不會把另一地區的曲目冒充原歌單。備援提高可用性，但不保證所有地區與平台限制下都能解析。

若只有單一平台失敗，先定位平台與出口；若全部失敗，先查 server2→server5 和 parser 健康。重啟不是修復平台格式、登入要求或限流的方法。程式問題以核准 main SHA 建置發布；回退只恢復已保存且相容的 parser／web／frontend 產物，保留金鑰及正式資料庫，遵循[發布政策](deployment-policy.md)與[服務分布](service-map.md)。
