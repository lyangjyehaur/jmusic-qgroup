# 微信小程序體驗版與持久化 API

2027-01-01（Asia/Taipei）已發布 `web`（API 與必要前端），小程序 1.0.1 已上傳並設為體驗版。只由管理員先驗收，其他成員由使用者自行加入。管理員真機回報卡在「請使用入群的 QQ 帳號登入；群組資格尚未確認」。目前確認正式 admission fence 缺少微信 bootstrap 與綁定頁例外，活動首頁也沒有登入入口；手機登入、綁定與偏好持久化尚未通過，修正另行驗證與發布。尚未提交版本審核或正式公開上架。微信後台顯示備案「管局審核中」。

## 實際版本

| 對象 | 來源 | 產物與程序 |
| --- | --- | --- |
| API | `6c1955691425034a9ba8b120e393e8e960ba5e61` | manifest `542b3b1daa4520002e7687d6cebb13247e80cea5f320d9d3ce4525fbfaf843f2`；PID 272308，active/running、healthy、NRestarts 0 |
| 前端 | `aa25e8a793505df1d5acb7b760c48378d97582e6` | API pin `6c1955691425034a9ba8b120e393e8e960ba5e61`；manifest `5b848f386cd2f80555d6e0f4be6201430a1b25dffc43c0d960adcf4c88e04607`；PWA build `32bf04525b2f01f322767c124b89be46af8f84b9038d05d5062052d571c87fca` |
| 官方 bot | `44ba51f5f6524f3d6295005f188b12c157348e39` | manifest `7499c1c3a3ececb59833c72d56b243aa5f4770fa8906a3b6a96df5db3ef8927c`；PID 588 與切換前一致，active/running、healthy、NRestarts 0 |

API 使用固定 Node 22.22.3，Node SHA256 `e6ec2c188d83d813f81f2de8aea084d74dce603ac1abedd0a30ad941b10087b2`。部署工具仍為 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`，應用與工具來源分別記錄。來源已合入並核對兩個遠端 main，正式包只由核准的完整 SHA 建置；本文件的後續 main 提交不再次部署。

## 行為與保全

小程序體驗包固定使用 `https://kanban.danndann.cn`；未綁定微信的通用流程可明確建立獨立帳號；目前正式原群另要求 QQ 群資格，因此應使用正常 `/beta/login` 的既有網站帳號完成配對，不得以獨立微信帳號繞過 QQ 資格。登入與偏好沿用正式持久化 SQLite，沒有搬入私人預覽資料，也不依賴本機電腦或 SSH。原 QQ、原群入群與成分門檻、既有管理權限、bot 設定與投遞保留。未迁移的費用／結算／分房及活動管理編輯器等不宣稱支援。

私密 AppSecret 與独立微信簽署金鑰分開存放於 `/etc/qgroup-native/wechat-app-secret`、`wechat-session-secret`，0600、服務帳號所有；環境檔只保存路徑。父目錄 root:qgroupsvc 0710 供必要遍歷。金鑰跨發布保持，另以私密憑證備份保全，未放入原始碼、產物、網站可下載備份或日誌。原環境的非 managed 行與 bot／備份配置摘要保持。

schema22、activity-plans-v1、live schema2 及既有設定保持，未變更表結構或 outbox 格式。切換前後均執行原每日成套備份，兩份 marker、業務／圖片／checkpoint／刪除權威摘要重新核對。原有 terminal outbox 狀態與 live 設定保持，沒有模擬轉真送或第二個 bot。

正常啟動排程在 2027-01-01T02:22:59.192Z 產生新的 v3 配對備份，包含原群 schema21 精確父資料與會員獨立快照；249 個 member 摘要及主庫／原群投影的 integrity／FK 通過。manifest SHA256 `14b421c8323768362e0b5cecca09b50e25cbddef483998b637be01ad0deca249`，原群 manifest `40023313217e34c5b7ba73cbc92142f1145b5d13aca7a77ee4d921319f5f99a1`。這是實際排程成功，後續週期仍持續監測。

## 驗證與限制

最新清理一致性副本擷取於 2027-01-01 09:52:57（Asia/Taipei），清除正式登入／授權及真實待送工作。微信獨立帳號、配對、重啟、完整配對備份、SQLite 還原、另一裝置、重播與登出撤銷通過；提供者使用 mock，禁止外部投遞。121 張實際圖片依摘要／權限核對後共用，不新增圖片 payload。

實際固定正式 API 与候選有 572 個讀取及 16 個 pending QQ／scope／finish／logout 對照，保留 bot 有 78 個 public replies 對照；151 項測試、473 個 HTTP 契約與 235 個 browser bindings 通過。HTTPS logout 清除同名同 path cookie 時多了 Secure 屬性，撤銷效果一致，沒有將此差異隱藏。新舊前端各 12 個手機／桌面頁面通過同一份副本驗證。新前端 registry 新增微信路由導致 chunk hashes 連動；沒有冒稱所有資源 bytes 不變。

公開 HTTPS 157 個唯讀檢查核對 health、API／前端版本、PWA cache policy、主要頁面及實際 assets SHA。匿名活動保持原 403／GROUP_ACCESS_REQUIRED。正式環境沒有寫入測試活動、偏好或對真實群發送測試通知。

小程序服務包通過 35 checks、TypeScript、微信 Babel、17 WXML 與18 WXSS。服務包 SERVICE_BUILD 固定，忽略舊開發 override；不帶憑證、依賴、私人配置或資料。CLI upload 1.0.1 与後台體驗版狀態另行核對。手機新服務包驗收仍待完成，不以舊私人預覽的基本手機結果代替。

本輪保留原失敗：隔離探針的資料欄位／browser 地址／manifest 讀取錯誤及第一次固定工具函式介面不符；第一次切換嘗試在停止服務與建立保全目錄前退出，修正呼叫介面後才成功。原結果與 logs 保持。來源、產物、測試与發布私人索引在 `artifacts/private/mini-release-20270101`。

## 回退與整理

保留切換前 API `2edb077abd0c4d5693ff02bd8c5ef942025eda1e`、前端 `4b24071e0e12cca5bd5d88034377bd6038ab2498`、現行 bot 的固定組合、原環境與原 release manifest。保全入口 `/opt/qgroup-releases/mini-wechat-20270101-6c1955691425-aa25e8a7-window`。回退只恢復固定程序／前端／環境，不覆蓋發布後資料庫、待送或最新刪除權威；微信金鑰保持私密與可恢復。原 5139 的記憶體、登入及 SSH 保持，不作體驗後端。

server4／server5 的已結束展開包與可再生 cache 已退役，完整 tar、manifest 與原建置結果保留；server5 本輪按需建立的 SDK／乾淨 clone 也已核對後退役。server2 前端 staging 在逐檔核對 installed 包及無程序引用後退役。遠端建置分別實際回收 377,212,928、376,922,112 bytes；server2 共用 immutable Node 回收 124,825,600 bytes，前端 staging 回收10,276,864 bytes。正式切換新增58,523,648 bytes，小於聲明256 MiB。不可把這些遠端數字當成本機淨差額。
