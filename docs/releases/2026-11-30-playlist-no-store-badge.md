# 移除歌單商店徽章

正式切換時間 `2026-11-29T16:15:41.893243+00:00`（Asia/Taipei 2026-11-30 00:15）。發布範圍 **`web`（frontend）**。依使用者要求移除歌單、投稿及搜尋結果的商店徽章與單曲連結，保留歌曲封面、搜尋直選、自訂輸入及原操作；此決定不代表 Apple 素材條款改變。

來源 `91684b5e31a56fd39b8862cef8f7a3a5d53f47cf` 已整合並雙推 origin（git.dan.tw）與 GitHub main，核對相同完整 SHA；通過 `deploy/check_release_source.py`，僅從核准來源 archive 在乾淨暫存目錄建置前端。後端輸入指紋與指定 API 相同。PWA build ID `4654c636360491a8139fddd5924a92e9d3fe7362ada8b8d1e07f1c8a58232239`，manifest SHA-256 `d517bd3f5f05a29fea2a2818df4c36f927037acd8cfaf1123cc36b47cc9447b2`，正式目錄 `/opt/qgroup-frontend/releases/91684b5e31a56fd39b8862cef8f7a3a5d53f47cf-d517bd3f5f05a29f`。產物與切換證據保留於 `/opt/qgroup-releases/playlist-no-badge-20261130-91684b5`。

| 服務 | 發布前後來源 | 發布前後實際映像 |
| --- | --- | --- |
| API | `573107e44617bb458f43e6cff1b314efc07f1522` | `sha256:1aedebbfc0e101f7ca95ddf771778e36cd1b31813a0314593748efdf93e3d4c0` |
| bot | `790bca235a1fe05b6e5431f47ae677814855a45b` | `sha256:61c6f2bf5e0a8a34cea1b09f6e0e2ed133a9ec13a7f276efe285d0024f6eefac` |

API 容器 `27bfe5b9b5193a2943f689b3e07bff56c72606699750fd6ed0bede82e6c90bae`、startedAt `2026-11-29T16:07:02.967007263Z`；bot 容器 `4d60ac4c33b02b2387f0f5c11bd8ec058e90d89ce8a13cd9939262b936b324aa`、startedAt `2026-11-29T15:39:08.363958471Z`。切換前後兩個容器 ID／映像／啟動時間／restartCount 均未變，兩者 healthy、bot health check 通過。schema 18、不涉及資料遷移、outbox、設定、外部投遞或資料庫寫入。runtime manifest 僅更新 frontend 區塊。

strict TypeScript、完整前端建置及 233 個 HTTP 契約檢查通過，六項歌單瀏覽器流程通過。以 `2026-11-29T16:13:03.148326+00:00` 唯讀擷取的最新正式一致性副本（21 場活動、117 筆報名、65 個帳號）搭配**實際線上 API 映像**與核准前端包驗證；已清除正式憑證／待送並停用通知。真實搜尋／封面、直選、原 UUID 重播、投稿採納與回覆通過，101 個非歌單資料表未變；390／1440px 驗證無商店徽章／連結、無 pageerror 或橫向溢出。沒有啟動正式 bot 或真實 QQ 測試投遞。

回退目標為前一個不可變前端包 `releases/573107e44617bb458f43e6cff1b314efc07f1522-90bbe0c7b5517d4c`，原 manifest `90bbe0c7b5517d4c5cf5fa6a1e25e02642608ff9e4531d746c33589060a52d8e`，相容 API 仍為 `573107e44617bb458f43e6cff1b314efc07f1522`。使用核准的 frontend_release.py activate 驗證後切回，無須重啟 API／bot 或恢復資料庫。原前端及 hash 資源保留，既有頁面和草稿更新流程沿用。
