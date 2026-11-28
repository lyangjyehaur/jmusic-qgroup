# 表單、活動操作入口與全站體驗發布

正式切換時間：2026-11-29 03:30:35（Asia/Taipei），UTC `2026-11-28T19:30:35.499084+00:00`。發布範圍 **`web/frontend`**，只切換不可變靜態前端；API、bot、資料庫、群設定及待送工作不變。

## 內容與來源

- 活動管理提供編輯、暫停／恢復、成團、取消、結束並結算等常用入口；進階操作保留完整功能與既有網址。
- `/activities/:id/signup` 改用新版表單布局，本人確認參加直接提交，同行／代報仍預覽。管理報名、認領、分房、出席、結算、帳本、帳號、詞條、恢復、隱私及管理後台統一欄位分組與操作區。
- 搜尋與列表無結果恢復、投票卡片、同好查詢返回、收件匣待辦直達與一般保存提示一併發布；領域與細分都保留程度選擇。

功能分支已整合 main，origin（git.dan.tw）與 GitHub 的 main 均核對為 `dbfb8100ac4782fe9d5d3d5ec52831f130cd103f`。乾淨工作目錄通過 `python3 deploy/check_release_source.py --commit dbfb8100ac4782fe9d5d3d5ec52831f130cd103f`，`frontend_release.py build` 再次檢查來源並僅封存该提交，在乾淨暫存目錄建置一次。

| 項目 | 發布前 | 發布後 |
| --- | --- | --- |
| 前端來源 | `59a3b95027682bea15354ae18dd93dcedefcd6b9` | `dbfb8100ac4782fe9d5d3d5ec52831f130cd103f` |
| API 來源 | `59a3b95027682bea15354ae18dd93dcedefcd6b9` | 不變 |
| bot 來源 | `59a3b95027682bea15354ae18dd93dcedefcd6b9` | 不變 |
| API／bot 實際映像 | `sha256:a1288daf2ad468f238d118650ff903bbe7fef2151380189c65279f0880d55657` | 不變 |
| rebuild schema | 16 | 16，沒有遷移 |

前端 PWA build ID：`72e92715873d077d04e844cffab6d04bdf96c3e457ae7ec1ed0bd48d00544ad4`。

Manifest SHA-256：`095a55843afcbf50748cc50c60149d624f7523718e5b3ba4d978e084e9c6bd47`。傳輸包 SHA-256：`6977b0f703fe31f119d8cef2f236ffaab35a334f45dc6704f3c27f7dc2c512f6`。

正式前端目錄 `/opt/qgroup-frontend/releases/dbfb8100ac4782fe9d5d3d5ec52831f130cd103f-095a55843afcbf50`；發布包與切換前後驗證紀錄保存於 `/opt/qgroup-releases/forms-20261129-dbfb810`。Runtime manifest 為 `/opt/qgroup/release-manifest.json`，只更新其中 frontend 區塊。

## 相容性與驗證

- API／bot／共用套件／依賴與 API 建置輸入指紋相同：`38a54dfa21cebdf4ce7aea3c331b448ab5bd64aa37ca7655949b2f0be0cedbc0`。沒有改動權限、報名、結算、schema、outbox 或 bot 深連結契約。
- 建置包含 HTTP 契約與 TypeScript 檢查，通過；保留既有 Vite 大區塊及靜態／動態匯入提示。
- 前期活動操作與全站操作驗證見[活動操作](../activity-action-navigation.md)、[全站收尾](../site-usability-20261129.md)。本次表單驗證見[整理紀錄](../form-usability-20261129.md)，最新報名、詞條及五個尺寸的 26 項回歸全部通過；記錄中保留前輪失敗原因與修正，不宣稱最後建置重跑全倉測試。
- 使用 2026-11-29 01:29:30 GMT+8 的正式一致性副本，含 21 場活動、117 筆報名、63 個帳號及刪除紀錄；先核對檔案摘要再另複製到可丟棄的私人資料庫。憑證替換、outbox 清空，沒有啟動 bot 或真實投遞。
- 從正式 web 容器唯讀取得現行 API 編譯產物，在本機隔離副本搭配此次不可變前端包驗證版本、schema、九個入口與 98 個未壓縮公開檔案摘要。瀏覽器核對本人報名與管理報名提交區。該驗證代理封鎖全部業務寫入；沒有使用正式憑證或修改正式資料。
- 隔離預覽首次使用與另一個預覽相同的 IPv6 cookie 主機，登入 cookie 被其他預覽干擾；改用獨立於該 IPv6 預覽的 localhost 主機後核對通過。沒有因此修改正式登入行為。
- 切換前在全域部署鎖內核對前端指標、兩個實際容器、版本、schema、產物及既有工具摘要，保留切換前 runtime manifest 和 activation。既有核准來源工具驗證完整包後原子切換 current，保留舊 hash 資源。
- 外網 `/frontend-version.json`、`/api/v2/version`、health、九個頁面與 98 個未壓縮公開檔案摘要均通過。正式瀏覽器透過既有應用程式更新流程啟用已下載版本，核對 shell build ID 與活動頁正常；沒有強制其他使用者更新或清除草稿。

兩個實際容器發布前後逐欄一致，皆 running／healthy，restartCount 為 0：

| 服務 | 容器 ID | 啟動時間（UTC） |
| --- | --- | --- |
| web | `7dc46def8b4ba8fc1e8d09ed638e79b967ff53af6360206359d5a6031c49874a` | `2026-11-28T16:52:57.511927293Z` |
| bot | `a092c067e68c5df33fdbbbe5a875f37ce3834b9538da51219a3505912e102b79` | `2026-11-28T16:53:04.251928482Z` |

Bot 保留[歌單發布時已驗證的版本組合](2026-11-29-activity-playlist-mvp.md)，本次未改其運行輸入，未向真實 QQ 發送測試消息。沒有部署正式寫入測試、重建映像或重啟服务。

## 回退

切換前已核對上一版完整包與目前 API 的相容版本。回退目標 `/opt/qgroup-frontend/releases/59a3b95027682bea15354ae18dd93dcedefcd6b9-cd52086c89ebac25`，manifest 摘要 `cd52086c89ebac25e1e00c16018b1bca27ec9ee47c9b2e78614cd548e9622eac`。

沿用[前端獨立發布](../frontend-release.md)的 activate 流程，以目前固定 API `59a3b95027682bea15354ae18dd93dcedefcd6b9` 再次驗證後切回。只改前端指標，不還原資料庫或啟動舊 bot；API 日後改版時須重新核對回退相容性。
