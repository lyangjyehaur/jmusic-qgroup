# 2026-12-05 前端稽核完整發布

狀態：已正式發布。2026-12-05 21:15:57 切換網站，2026-12-05 21:24:08 完成外部 HTTPS 與版面核對（Asia/Taipei）。發布範圍 `web`（`frontend`＋`api`）；官方 bot 保留原容器。來源 `ed87af4bc1c243a9ac79960a42f5b5e350155942` 已合入兩個遠端 main，完整 SHA 來源檢查通過，從乾淨 Git archive 建置正式映像，前端封存包取自該實際映像。

原始程式稽核 **26／26 完成**，分步紀錄見[修復紀錄](../frontend-ui-ux-fixes-2026-12-03.md)及[階段追蹤](../frontend-audit-remaining-2026-12-04.md)。Tabs／導覽、控制項與可及性、密度／手機斷點、載入與輪詢、按需契約、樣式拆分、壁紙快取與效能預算均已整合。保留報名、成分門檻、原稿、UUID、身份隔離、完整 query／hash 與既有 bot 功能；門檻原因說明及最低一個保存詞條不變，正式值維持 enabled／revision 1。

## 審查與驗證

- 補正 Docker COPY 與 context 白名單缺少的建置工具，來源回歸追蹤 14 個工具及其本機依賴。補上 npm 下載快取與重試、來源版本檔及編譯產物讀取權限，避免私人來源目錄的權限讓非 root 服務啟動或 PWA 圖示讀取失敗。
- 早期載入程式明確使用 `tsconfig.rebuild.json`；gzip 沿用既有 Mac 產物的 OS 標記，避免同一 immutable 資產名稱因建置主機不同而碰撞。正式映像的 **641 個前端檔案與最終稽核產物逐檔摘要完全一致**，不是只比較解壓後內容。
- 269 檔／4,451 項單元均有通過結果。初輪 4 項失敗含三項預設 5 秒逾時及一項舊載入器；修正載入器並按 CI 的單 worker／30 秒時限補跑 4 檔／124 項通過，不能稱全套單次通過。後續封裝來源、早期載入與預算 3 檔／7 項及 strict TypeScript 通過。
- 245 個 HTTP 契約、106 個 browser bindings、生成 CSS 與 diff 檢查通過。原稽核最終批的 114 個不同瀏覽器情境、48 組實際資料全文／連結／樣式比對、四種 client／API 組合共 72 次讀取、9,240 組 validator 與 1,470 組 transport 比對通過；18 個業務表保持一致，0 API writes。
- 同資料副本的受控手機 4G／CPU 配對量測 FCP 1,032ms、TBT 8ms、CLS 0，固定體積預算通過；這是本機量測，沒有宣稱正式真人指標。
- 最新補驗副本擷取於 2026-12-05 21:07:48，31 場活動、170 筆報名、74 個帳號；清除正式憑證與待送、停用外部投遞、保留刪除紀錄並核對完整性與摘要。新會員、空成分、已保存、已報名、至少一項、原稿恢復、原 query／hash 返回、後台關閉與 360／390／768／1280px 引導通過。實際運行 bot 的 800 次公開查詢及活動／名冊／帳務／群設定摘要保持一致，沒有真實 QQ 投遞。
- 同一正式映像在本機空隔離資料庫驗證非 root、唯讀 rootfs、權威鎖／檢查點、靜態 HTTP 的 identity／br／gzip／HEAD、完整 PWA 程式與圖示清單、24 次語言入口、4 次錯誤顯示、歌單匯入及精確重送、成分門檻與正常停止。演練禁止外部網路，512 MiB、1 CPU、128 PID；合成 imgproxy 設定沒有使用正式金鑰。PWA 編譯後才產生的預算報告另驗摘要，不當作離線程式依賴；所有其他清單斷言保留。跨架構的完整 HTTP 檢查使用較長執行時限，沒有刪除斷言。
- 正式 HTTPS 的健康、API／前端來源及門檻核對通過；匿名活動／投票／同好 API 均 401。Chrome 的 360／390／768／1280px 門檻頁無橫向溢出，原因說明可見，0 page errors。外部驗收攔截全部非 GET／HEAD 請求，僅觀察到已識別的匿名統計 POST（`u.danndann.cn/api/send`），未送出正式業務寫入。iPhone QQ 內建瀏覽器、iOS 與讀屏真機仍待補驗，Chrome 模擬不能取代。

## 實際版本與保全

| 服務 | 發布前 | 發布後 |
| --- | --- | --- |
| server2 web API | `b22b140e3398e7c0e639f34cc83ea46ee10027d8`；`sha256:86b3e69d317bd87556546f2d2febb44bb8b4ae7ff7186f310a10c4a8d8c6ab32` | `ed87af4bc1c243a9ac79960a42f5b5e350155942`；`sha256:97a1b1f34022fb4df5778e03d480af7deb3177694a883a57ca7ed70a47f11e64` |
| server2 官方 bot | `05c57a6505f30e4727ac37efe47aaa4c2ae2c077`；`sha256:0dc8572b05f779aa44bcada26c626bc66bd3c72fe6dda5fae7d7014137bea80b` | 相同來源、映像、容器與啟動時間 |
| server2 前端 | `22011c3e688defb3a22e6d49b089e1d2a615f8db`；`releases/22011c3e688defb3a22e6d49b089e1d2a615f8db-43533fb77ae455e9` | `ed87af4bc1c243a9ac79960a42f5b5e350155942`；`releases/ed87af4bc1c243a9ac79960a42f5b5e350155942-922c0cf2a5bfff25`，相容 API 同提交 |

web 容器 `55b040c5059ba0ad89580335b97a8f61d8e7e4e18859f93d77f4b218bc7b3953`，restart 0／healthy。bot 容器 `9204aceb5f2cd3f42f1cb04fc7c5f6060448bd2f84422eb734cd099536e96352`，啟動時間 `2026-12-02T08:47:48.745793564Z`，restart 0／healthy，連線、輪詢與 ACK 正常；2026-12-05 21:25:58 再次唯讀核對兩個實際容器、來源、前端指標、健康及成分門檻通過。沒有為同版而重啟 bot；server4／server5 常駐服務及設定未切換，建置用的臨時下載代理已關閉。

前端 root `/opt/qgroup-frontend`，build ID `54b932c1600a5179fae5deed1112992e1e7377f5e718c33709f26e94b06b77f4`，manifest SHA-256 `922c0cf2a5bfff259afec3685b854a53c4e74f052061967abde2f3c769b68abe`。映像架構 amd64／服務帳號 qgroupsvc，image／source／frontend 三個封存包傳輸摘要核對，先保存原固定映像及前端資產，再持有部署鎖僅重建 web。

schema 前後均 19，未執行遷移；SQLite 完整性、外鍵、bot 設定摘要、網站私人環境與成分門檻保持一致，正式待送工作及原投遞者保留。切換前 `kanban-20261205-131550-656260.complete.json`、切換後 `kanban-20261205-131607-039389.complete.json` 兩份成套備份成功標記，資料庫、圖片、刪除權威與檢查點摘要均核對。發布／恢復證據保存在 server2 `/opt/qgroup-releases/frontend-audit-20261205-ed87af4`、正式 manifest 及本機私人忽略目錄，不提交資料庫、使用者圖片或憑證。

回退使用已保存的 API `b22b140e3398e7c0e639f34cc83ea46ee10027d8`／映像 `sha256:86b3e69d317bd87556546f2d2febb44bb8b4ae7ff7186f310a10c4a8d8c6ab32` 與原前端 `22011c3e688defb3a22e6d49b089e1d2a615f8db`；bot 保持上述原版本。先核對當時 schema 19 與版本組合，再恢復保存的 runtime.env、前端指標／activation 與 manifest，僅重建 web。不得用歷史資料庫覆蓋發布後寫入，亦不得回退最新刪除權威。

本紀錄、README、服務總覽及稽核狀態的後續文件同步範圍 `none`，不再次部署。文件 main 的後續 SHA 不代表線上服務版本。
