# 前端樣式來源與生成

發布範圍：`web`（`frontend`）；本文件不代表正式發布。

`docs/unified-rebuild/kimi-source/` 是原型快照與摘要，僅用於來源核對。運行程式不匯入其中的 CSS、模擬資料或 AppStore。

`apps/web/src/kimi/prototype.css` 是可編輯來源，已接入共用配色、幾何與具名斷點。修改此檔後執行 `node tools/rebuild/scope-kimi-css.mjs`，由 PostCSS 保留 media、狀態與 keyframe 並生成 `scoped.css`。不直接編輯生成檔。

`node tools/rebuild/scope-kimi-css.mjs --check` 逐位元比較生成內容；不同就失敗，不重寫來源或產物。工具同時呼叫 `split-page-css.mjs`，將 `style.css`、`kimi.css`、`scoped.css`、`adapter.css` 及 `forms.css` 分配到 `kimi/generated/`。這些檔案只由來源生成；runtime 匯入共用部分，各頁匯入所屬部分，不再整份匯入 `scoped.css`。`npm run build:frontend` 先生成再建置，版本控制保存來源及產物；相同來源生成相同內容。

分類保留所有規則、狀態、media 與動畫；跨頁混合 selector 留在共用部分，`:is`／`:where`／`:not`／`:has` 內的類名不作為頁面歸屬依據。共用工作區、對話框與恢復頁仍由原入口載入，不從頁面移除功能。

`vendor-styles.ts` 根據完整路由的實際套件類名保留可達樣式，再區分首屏與延後載入規則；全域 token、字體及動畫保持原語意。首屏 vendor CSS 是獨立資產；`page-style-order.ts` 將延後載入的 vendor 與頁面樣式放在原共用覆寫之前，維持原 specificity 與 cascade，不引入新的 CSS layer。

`kimi/theme.css` 持有 runtime 配色，`kimi/geometry.css` 持有間距、字階、三種密度、三組容器曲線與層級；頁面 CSS 負責排列及功能狀態。`apps/web/breakpoint-css.ts` 持有具名 media 條件，Vite PostCSS 將它們展開為標準 media query。公開 Yahha token 由 adapter 對接，圖形與套件內部幾何不手動複製。

`style-ownership.test.ts` 核對來源與產物一致、scope／keyframes 保全、未知斷點拒絕及自有 CSS 間距引用；`page-styles.test.ts` 核對分區前後規則完整、vendor 可達性與各狀態歸屬，瀏覽器 `page-styles.spec.ts` 核對載入順序與幾何；`theme-tokens.test.ts`／`geometry-tokens.test.ts` 核對配色唯一來源、密度限制與層級順序。

## 首屏骨架與舊版 iPhone CSS

`apps/web/initial-shell.ts` 從 palette／geometry／shell／density 來源擷取所需變數；`initial-shell.css` 僅定義不可互動的形狀與載入提示。外部 `initial-appearance.ts` 和 React 共用 `appearance-storage.ts`，避免兩套偏好解析。產物內的短變數名稱屬骨架專用，不覆寫正式 app palette。

`css-compatibility.ts` 統一 Vite、vendor 與 critical CSS 的目標，防止 minifier 重新引入 iOS 16.4 前不支援的 media range。正式 CSS 使用 min/max，具名斷點先由 `breakpointCSS` 展開；生成檢查涵蓋所有 CSS 資產及 HTML 內嵌 style。首屏 CSS 預算須包含內嵌部分，依賴閉包亦包含外部 classic bootstrap。
