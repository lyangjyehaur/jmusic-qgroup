# 官方群組准入

初次發布範圍 `both`（API、frontend、bot）；長期放行調整範圍 `web`（API、frontend），沿用現行 bot。本功能沿用 schema 21，不引入多群模型。正式啟用狀態以服務總覽及發布紀錄為準。

`REBUILD_GROUP_ACCESS_MODE` 預設 `off`；`observe` 只回報資格；`enforce` 關閉訪客及未確認群資格帳號的看板、舊 API 與成分入口。QQ 登入／確認／登出、必要隱私操作及健康檢查保留，管理路由須通過現有管理員或救援憑證驗證。拉黑仍優先；服務端在請求開始及成功回應送出前核對資格，前端每 5 秒及收到權限錯誤時更新並移除受保護快取。已送到裝置的資料無法遠端收回。

bot 保存獨立事件及身份，不建立網站帳號。網站以綁定 QQ APPID 下的 OpenID 對照 `union_openid`，不以 QQ 號碼、UnionID 或暱稱猜測。可先入群再首次 QQ 登入；缺少身份的入群事件暫不放行，後續可信群消息取得身份時再核對。申請事件不授權。退群／被踢同以 REMOVE 回收，晚到消息不覆蓋退出；須有更新的 ADD 才視為重新入群。同時退出、身份矛盾或矛盾重複事件拒絕放行。

目前全群名單 API 返回 `11253`，尚無全量補漏能力。放行依據永久保存於觀測 SQLite，以首次啟用准入的固定起點判斷，重啟、斷線、READY 或序號缺口不清除資格。成員無須因重啟重新發消息；收到 REMOVE 才回收群資格。拉黑、帳號關閉及身份衝突仍拒絕。啟用前的歷史消息不放行，事件時間及首次收件時間均須不早於固定起點。bot 離線時暫停受保護功能的資格核對，後台仍顯示可安全讀取的已保存名單；恢復連線後自動沿用資格。離線期間未收到的退出事件無法自動補回，不能保證這些成員已被移除。單人成員的新證據不清除全域 `gap`／`reconciliation_required`。官方 bot 普通成員角色下已實測收到 ADD 與管理員踢人的 REMOVE；不可因此保證每次事件都有 `union_openid`。

獨立 `status.json` 在事件交易前先標記不可用，完成後原子發布，包含世代、序號與連線狀態；網站讀取前後核對 status 與唯讀 SQLite snapshot，不使用瀏覽器的資格快取。每次維護 poll 更新 heartbeat，超过 15 秒未更新、讀取失敗、錯誤範圍或不安全檔案即拒絕。全部儲存寫入同時失效而無法發布拒絕標記時，舊標記最長仍須等 15 秒到期；不能宣稱此故障下即時回收。

受限已辨識帳號的頁面、登入、狀態核對及被拒絕功能訪問，存入既有 `panel_blocked_visits`，在同一個受限訪問紀錄介面查詢；不建立第二套介面。紀錄永久保留、分鐘合併計數，帳號關閉時按現有刪除規則清除。既有表只記訪問類型，沒有歷史限制原因欄位；畫面上的拉黑標記是目前狀態，不據此推斷當時限制原因。無法識別 QQ 身份的訪客不冒記成某個成員。

## 配置、備份與回退

`REBUILD_GROUP_ACCESS_DIRECTORY` 指向 bot 的私人觀測目錄；`REBUILD_GROUP_ACCESS_BOT_APP_ID`、`REBUILD_GROUP_ACCESS_QQ_APP_ID`、`REBUILD_GROUP_ACCESS_GROUP` 必須與觀測 metadata 及實際 QQ 登入應用一致。原生發布 `--web-group-access-mode enforce` 從正在運行的 bot 推導範圍，只在停止 web 後更新受管欄位，保全原環境 bytes。`REBUILD_GROUP_ACCESS_SINCE` 為固定 UTC 起點；初次設定須以 `--web-group-access-since` 明確指定，後續發布（包括停用再啟用）沿用原值，不能取當次 heartbeat 或啟動時間。既有部署升級須從原啟用證據取值。bot 與 web 必須有相同資料目錄讀取權限；保持 0700／0600、相同服務 owner。

啟用配置時，網站配對備份增加獨立 `membership.sqlite3`，manifest v3 標記 `independent_non_authoritative`。以唯讀 SQLite transaction serialize 保存已提交 WAL 頁，驗證範圍、16 MiB 上限及完整性。此檔是獨立群事件歷史，不自動覆蓋正在運行的觀測庫，也不構成可直接恢復的放行資格；正常 bot 重啟直接沿用現存觀測庫，無須新證據；人工恢復歷史觀測副本須另行核對漏過的退出事件，不能直接替換正式庫。v1／v2 備份讀取保留，包括拉黑功能產生的 schema 20 歷史備份；歷史備份只在獨立記憶體副本升級，不改寫原包。帳號關閉仍清除網站 QQ 身份、工作階段與受限訪問紀錄；群事件身份屬獨立 bot 觀測資料，網站 erasure 不宣稱已清除該資料庫。

回退使用保全的固定 web／frontend／bot 版本及原環境，不覆蓋業務資料庫、訪問歷史、outbox、刪除權威或觀測 SQLite。啟用准入時先更新 bot，再發布配套 API／frontend；舊 web 與新 bot 相容。回退舊 bot 前須先停用准入或回退 web，避免對沒有 status 契約的 bot 繼續採信資格。

## 多群候選的原群範圍

以上 schema 21 功能已納入 schema 22 本機候選，尚未完成多群正式切換。原群觀測來源必須與不可變遷移來源一致；原群及原有未分群資源保留資格限制，其他群路由仍驗證自己的群成員與資源權限。全域黑名單先於這個範圍判斷，任何群 ID 或公開 header 都不能授權。

共用帳號、裝置、歌曲與收款碼操作在帳號另有有效群的 active membership 時，不受原群 observer 限制。停用群不計入；裝置授權和切換帳號分別核對操作者與目標帳號。原群 membership 仍有效時，原 session 保留資格資訊，不能因另一群的存在移除原頁面的保護。帳號隱私入口沿用原生本人隱私例外，寫入仍核對帳號 scope、Origin 與 CSRF，註銷後收據只憑精確 body-secret proof 讀取。

配對備份以 schema 與 isolationSourceDigest 區分原生 21／多群 22，不能只看同為 version 3。獨立 membership snapshot 保持非權威資料。原管理路由僅可重用同一 DB／原群的私人綁定，其他 DB／群與直接重複綁定仍拒絕。

本機指定 11 檔／110 項測試、兩套型別及 HTTP／browser／錯誤文案生成檢查有通過結果；使用最小隔離資料，before factory 仍是合併中的原生 composition，不能冒稱固定正式執行包及最新正式資料的全部操作對照。原 bounded runner 收尾被中斷，原紀錄與暫存保全／還原失敗保持。完整單元回歸、B01–B15、PWA／草稿、在途授權／投遞、實際 Linux runBot 交接與保留新寫入回退仍阻擋發布。
