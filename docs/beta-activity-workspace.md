# 活動分房與歌單

2026-12-21 本機開發，發布範圍 `web`（`frontend`）。本輪不推送、不部署；API、schema、outbox 與 bot 契約保持既有版本。基底為遠端 main 的 `416eaac8a8b7f5fac330a60007e3430cadc5c32a`，分支 `codex/beta-activity-rooms-playlist-20261221`。

## 佈局與入口

活動詳情增加「活動／分房／歌單」檢視。活動仍為預設；分房和歌單依選取才載入模組及資料，以同一場活動完成工作。次要檢視保留標題、時間與可展開的活動資訊／報名，不新增管理首頁或展示卡片。沿用 BetaShell、Base UI 及既有字級、間距、深淺色與浮層。

| 網址 | 內容 |
| --- | --- |
| `/beta/activities/:id` | 原活動詳情、報名、名冊及快捷修改 |
| `/beta/activities/:id?view=rooms` | 預分／實際包間、本人包間、人員與待分配清單 |
| `/beta/activities/:id?view=songs` | 活動歌單、回覆、統計及依權限開放的管理 |

切換保留其他 query，支援直接開啟、重新整理、上一頁與鍵盤焦點。讀取失敗可在原處重試。歷史、成分分房試算及本版結算仍連向原版，入口明示「舊版」。

## 保留的操作

分房管理在 BetaDialog 內使用原 `useReviewedDraft`、room API 與儲存 key；每人只有一個包間選擇器，移動時同步移出原包間。房名、付款人、調整原因、核對確認、版本、原稿、未知結果及原請求重試保持。預分仍不登記付款；實際包間以原結算結果為準。關閉回到分配按鈕並更新概覽，載入與保存期間保護關閉，初次讀取失敗仍可退出。

歌單沿用原控制器、durable records 與 API，保留搜尋、自訂、匯入、投稿／採納、回覆／想唱、統計、篩選／排序、鎖定及權限。只在 Beta surface 使用 Beta／Base UI 控件與簡潔歌曲列；原版入口仍使用原控件。新增歌單與分房模組按需載入，不增加預設詳情的次要資料請求。

主要程式為 `beta-activities.tsx`、`beta-activity-rooms.tsx`、`beta-room-fields.tsx`、`beta-compatible-workspace.tsx`、`beta-workspace-loader.tsx` 與 `beta-activity-workspace.css`；共用控制器修改限制於外觀選擇及關閉狀態回報。

## 驗證與限制

前端 production build、嚴格 TypeScript、HTTP 綁定檢查與既有載入預算通過。41 項房間／歌單／原稿單元測試、8 項新增 Beta 瀏覽器案例、13 項原歌單／匯入與15 項原包間／Beta 活動案例通過。涵蓋每人只分配一次、原稿恢復、遺失回應原請求重試、投稿採納、訪客限制、讀取失敗退出、鍵盤與焦點。

效果另使用 2026-12-21 **19:01:51（Asia/Taipei）**從 server2 唯讀取得的最新清理一致性副本，schema 22，來源 API `c87c3a2d164aa858cb8cdbc994d5ac643186851d`。副本含 51 場活動、282 筆報名、89 位使用者；已核對檔案摘要、SQLite integrity／外鍵與刪除紀錄。只在私人本機資料庫替換登入／授權、清除待送並停用通知、bot 與外部請求。以實際既有包間及歌曲核對 390px、1440px 與深淺色；合成瀏覽器案例另涵蓋 320px。

本機互動入口為 `http://localhost:5101/__preview`，只開放選定活動分房／歌單寫入。原 5098／5099 預覽保留。私人來源、成功／失敗結果、畫面、固定來源摘要及程序狀態記錄於主工作目錄 `artifacts/private/beta-activity-rooms-playlist-20261221/`。資料、身份及畫面不進版控。

以上是本輪功能與效果驗證；未宣稱全部原群操作逐項對照或完整 bot 功能矩陣已重新驗收。正式發布前仍依部署政策核對實際 API／bot 組合、原群一致性與固定 main 來源，不把本機結果當成正式切換核准。
