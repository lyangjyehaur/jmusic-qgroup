# Beta 分支整合 2026-12-28

2026-12-28 12:57:08（Asia/Taipei）意向調查已正式啟用；本文件下方的未安裝／未發布敘述保留當時狀態。目前版本、驗證、備份及恢復限制見[啟用紀錄](releases/2026-12-28-beta-survey-activation.md)。

發布範圍按 `web`（API + frontend）驗證。功能整合、修正及前端相容性工具已合入並雙推 main，2026-12-28 完成正式切換；實際 API／frontend／bot 版本、驗證與回退見[發布紀錄](releases/2026-12-28-beta-integration.md)。

## 整合來源

| 分支 | 固定來源 | 內容 |
| --- | --- | --- |
| `codex/beta-discovery-completion-20261227` | `10b2d917183ef0f3c7abc5d86ab1d1c5e00c8057` | 活動與參與流程、收款碼、興趣與同好、成分工具、番劇歌曲與詞條維護 |
| `codex/beta-activity-planning-p2a-20261227` | `05137cb932fc640afc91266ad4618195b9488b6a` | 個人中心、個人日程、歷史、共同活動與歌曲、重複活動及調查程式 |

基準 main 為 `669d3b6e81cec5299e2771936f679859ce1ae3a9`。上表同時包含 `beta-activity-p0`、`beta-activity-p1`、`beta-participation`、`beta-participation-p1` 和 `beta-payment-codes` 的完整歷史，不重複套入階段分支。

同好與成分詳情的合併保留按需搜尋、數字 QQ 查詢、原網址／焦點／位置、資料較少提示及新共同活動功能。帳號／QQ 綁定與找回成分沿用原入口。

## 調查啟用條件

本輪不安裝 `activity_plans`、`activity_plan_answers`、`activity_plan_notices`。調查程式保留原 opt-in 行為：未安裝時 API 回傳 `enabled: false`，前台不顯示發起入口，服務啟動與一般請求不遷移資料庫。

新表與新選票格式的帳號刪除、群組生命週期、備份／還原與軟體回退須另完成驗收，才可正式啟用。一般活動的發起人自動報名、名額、原投票、待送工作與 bot 功能保持；本輪驗證使用最新清理一致性副本。

## 其他未合併分支

本輪起始共有 15 個未合入 main 的本機分支。除兩個整合來源及五個已包含的階段分支外，下列保留：

| 分支 | 核對結果與處理 |
| --- | --- |
| `codex/android-qq-header-draft` | 舊頁面草稿，落後 main 957 個提交；保持原稿，現行 QQ 修正已有後續發布 |
| `codex/beta-live-monitor-20261220` | 舊直播分支，落後 main 354 個提交；其中介面整理須按現行直播實作另核對 |
| `codex/group-membership-access` | 舊群資格／觀測草稿，落後 main 429 個提交；現行正式觀測與授權維持 |
| `codex/multi-group-isolation` | 歷史驗證、維護與容量紀錄，含部分已以等價 patch 整合的提交；當前工作樹另有未提交工作，保持原狀 |
| `codex/multi-group-original-build` | 歷史固定版本驗證紀錄，保持原證據時間與版本 |
| `codex/anime-theme-id-lookup` | 唯一提交已有等價 patch，沒有待搬入的獨立功能 |
| `codex/multi-group-original-entry` | 兩個提交已有等價 patch，保持歷史證據分支 |
| `codex/multi-group-original-history` | 唯一提交已有等價 patch，保持歷史證據分支 |

其他工作樹的未提交修改不納入發布來源。完整 SHA、逐分支 patch 核對及本輪成功／失敗證據保存於忽略版控的 `artifacts/private/beta-integration-20261228`。
