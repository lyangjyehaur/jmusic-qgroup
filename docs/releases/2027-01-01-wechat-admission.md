# 微信小程序群資格登入修正

2027-01-01 已發布 `web`（API 與相容前端）並上傳小程序 **1.0.2**；微信後台於 2027-01-01T03:36:53.137814+00:00 核對為體驗版。管理員已回報手機登入、活動與喜好保存／重新開啟讀取正常。先由管理員驗收，其他體驗成員由使用者自行加入。未提交審核或公開正式上架；後台備案沿用此前「管局審核中」的觀察。

## 修正與實際版本

1.0.1 管理員在活動與登入頁看到「請使用入群的 QQ 帳號登入；群組資格尚未確認」。原 admission fence 在微信裝置尚未綁定前阻擋登入 bootstrap 與網站綁定頁。現在只放行精確 start/status/finish 與綁定 shell/script；對應網站帳號仍須通過原 QQ 群資格與黑名單檢查，活動及其他群業務繼續受原 fence 保護。

小程序活動／我的頁提供登入與具體資格恢復指引。強制 QQ 群資格時，未綁定微信引導綁定已合資格的既有網站帳號，隱藏獨立帳號建立入口；不授予群或管理權限。登入後重新讀取資格，保留原 requestId、未知結果及裝置隔離。服務包固定正常 HTTPS API，不依賴私人預覽或本機電腦。

| 項目 | 發布前 | 發布後 |
| --- | --- | --- |
| API | `6c1955691425034a9ba8b120e393e8e960ba5e61` | `6eb0cb0bc7a1180866803d38dd738d9d1b3483a3`，PID 279961 |
| 前端 | `74c54d3483ca63d0d46359f5b11a1e09a6c4aa08` | `3d662e1c1e36acc209521cd62d4cf44f68a91841` |
| bot | `44ba51f5f6524f3d6295005f188b12c157348e39` | 同一來源及 PID 588 |

前端保留已發布的名冊姓名／頭像及獨立編輯圖示；1,171 個 frontend manifest 檔案逐檔一致，build ID `a1d444d658fd8a5d8be60df99609fbb1efa2aa424843f6274549edf041fca8cb` 保持。新版前端 metadata 只固定新 API 與已驗證 bot 相容組合。

API archive SHA256 `7b03ef24dca8b896539a1880d097ce8d1df35cbeb8378b0881d7e929a526c8ef`，native manifest `9dbbc29da8e512951184d368415406db8dafd6c5126d5310d9e20e7d81a4b1b9`。前端 archive `ceea07e0c6063a281d01c15f855babfa46bde49473fa3f2da16f3bedda621708`，manifest `b7ac91c034a33883ab1abe88c28ab775ccecc82a46285cdd909eca5bf688d1e9`。應用來源先合入並同步兩個遠端 main，兩個版本各通過 check_release_source；部署工具固定 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`，Node 22.22.3 固定摘要與目前版本核對。

## 驗證與保全

190 項後端測試、TypeScript、473 HTTP 契約、235 browser bindings、小程序 37 checks／29 JS／17 WXML／18 WXSS 通過。2027-01-01 10:47:26（Asia/Taipei）正式資料的最新清理一致性副本，94 users／56 events／309 attendees，完成 572 原讀取、16 QQ 登入／登出、78 retained bot 回覆、12 微信資格案例及 12 桌面／手機 UI 頁面對照。無正式測試寫入或外部投遞；模擬微信資格案例不冒用真機結果。

切換前後每日成套備份、schema22／live2、settings、terminal outbox、刪除權威及固定 checkpoint 摘要通過；微信兩個私密檔和原業務設定保持。11:12 啟動時最近配對備份 10:22:59 尚未滿一小時，依既有規則沿用；249 個 member 完整摘要、主庫／原群投影 integrity/FK 通過。2027-01-01 12:12:52.195（Asia/Taipei）自然週期產生新配對備份，12:15:08.419 完成 249 個檔案摘要、原群配對 manifest、主庫／原群投影 integrity/FK 核對；沒有強制捕捉、改動 timer 或重啟服務。新配對 manifest SHA256 `5acfa60378e231279c8297ce1e9735a7b9a68a8361e2cefcb59d3baf7372ab0c`，原群 manifest `612e87ad534fd27721c10516baefc504985f2e128d2d629a1c08267519e8cbf7`。原驗證器誤要求每次重啟必產生新備份的失敗紀錄保留，補充驗證依實際排程規則更正。

公開 HTTPS 161 項核對通過：health／實際版本／frontend API pin／靜態檔案摘要、微信綁定 shell/script、正確裝置 scope 的狀態讀取、錯誤 scope 拒絕，以及原匿名活動拒絕保持。原 verifier 另外假設未註冊的 /g/ 前綴；失敗保留，改以實際註冊路由與 X-Account-Scope 核對，不更改 runtime。

API／前端／bot 實際 native manifest 全量核對，服務 healthy、restartCount 0，bot 未重啟。固定發布包保留在 builder，逐檔／mode 與 archive 核對後退役展開包和可重建快取；中止與原失敗證據保留。私人索引只引用 SHA 與既有證據，不提交資料、憑證或個人身份。

12:15 的自然週期核對仍為 API PID 279961、bot PID 588，實際版本組合與上表一致。本次補充文件的發布範圍為 `none`，不重新發布運行產物。

## 體驗驗收與回退

管理員已明確回報「登入、活動與喜好保存都正常」，對應本次要求的微信綁定、活動／我的及保存後關閉再開驗收。其他頁面、圖片和未迁移功能沒有因此記成通過。可加入其他體驗成員，仍須有原 QQ 群資格。

其他成員掃微信後台最新 1.0.2 體驗碼：同意隱私並微信登入，複製綁定連結；在網站用原本可進看板的 QQ 帳號登入，核對配對碼並確認，再回小程序確認登入。核對活動／我的，保存自己的喜好，關閉再開確認資料仍在。平台管理員身份不取代 QQ 群資格。

保全入口 `/opt/qgroup-releases/mini-wechat-admission-20270101-6eb0cb0bc7a1-3d662e1c-window`。必要回退組合為 API `6c1955691425034a9ba8b120e393e8e960ba5e61`、前端 `74c54d3483ca63d0d46359f5b11a1e09a6c4aa08`、現行 bot；恢復固定程序／前端／環境，保留微信金鑰，不回退發布後資料庫、待送或最新刪除權威。原 5139 及 SSH 私人預覽維持；費用／結算／分房及尚未迁移的管理編輯器不宣稱支援。
