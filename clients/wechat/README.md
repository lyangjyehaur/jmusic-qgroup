# 微信活動預約／報名小程序

2027-01-02：個人主體 1.0.4 因自由內容記錄／分享被判定屬「社交 → 筆記」而未通過。使用者已選擇縮減為活動預約／報名工具。1.0.5 已上傳並核對為體驗版，配套 API 已發布；實際範圍、後台材料及未完成條件見 [整改說明](../../docs/miniprogram-review-readiness.md)。历史功能及發布保存在 [1.0.4 紀錄](../../docs/releases/2027-01-01-wechat-submit.md)和 Git 完整歷史。

小程序只保留活動發起、草稿、具體活動邀請、報名／候補／退出、名冊、取消及帳號權益。自由看板、看板代碼、興趣、歌曲、調查及一般記錄分享頁面已從來源移除。所有環境一致；網站與既有資料保留。

普通新使用者以本人微信登入並建立帳號，可直接發起活動，不要求網站身份或 QQ 群資格。參與者只接受具體活動邀請。帳號的固定私人活動範圍由服務端建立，沒有自由命名、入群或成員管理入口。

## 驗證

`tools/validate.mjs` 執行 TypeScript、微信 Babel／ES5、wcc／wcsc。`tools/check-registration.mjs` 使用清理一致性副本、模擬微信身份及真實 API／頁面程式，驗證活動與權益流程、失聯恢復及範圍隔離。不得對正式資料執行测试。

隔離工具須在主專案 `auto_cleanup.py run --growth-mib 192 --` 中啟動，並明確設定工作樹 cwd、`QGROUP_API_SOURCE`、`QGROUP_PREVIEW_SNAPSHOT`。runner 提供 `QGROUP_STAGE_DIR` 與短 `TMPDIR`；主維護器的子程序 cwd 是主專案，因此不能只依賴呼叫端 cwd。

固定提交、乾淨工作樹及最新副本驗證完成後，`tools/verify-service.mjs` 核對 API、帳號持久化、原群備份及獨立服務包逐檔摘要。`tools/prepare-service.mjs` 不會部署或送審，產出的 `SERVICE_BUILD=true` 固定使用 `https://kanban.danndann.cn`。

## 發布

功能先合入並同步兩個遠端 main，使用核准完整 SHA 建置。API 與實際前端／保留 bot 必須完成版本組合驗證，按 [原生發布](../../docs/native-runtime.md)保全資料及切換。微信使用官方 CLI 上傳經核對的固定服務包，後台與真機驗證完成後才送審。

小程序仍有使用者文字和稱呼，須如實保留 UGC、內容安全與隱私聲明。介紹的管理員掃碼、隱私最終協議、實際手機驗收及平台審核結果均以已觀察的狀態為準，不以程式編譯代替。
