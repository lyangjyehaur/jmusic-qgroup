# 前端樣式來源與生成

發布範圍：`web`（`frontend`）；本文件不代表正式發布。

`docs/unified-rebuild/kimi-source/` 是原型快照與摘要，僅用於來源核對。運行程式不匯入其中的 CSS、模擬資料或 AppStore。

`apps/web/src/kimi/prototype.css` 是可編輯來源，已接入共用配色、幾何與具名斷點。修改此檔後執行 `node tools/rebuild/scope-kimi-css.mjs`，由 PostCSS 保留 media、狀態與 keyframe 並生成 `scoped.css`。不直接編輯生成檔。

`node tools/rebuild/scope-kimi-css.mjs --check` 逐位元比較生成內容；不同就失敗，不重寫來源或產物。`npm run build:frontend` 先生成再建置；版本控制同時保存來源與產物供 review，runtime 僅匯入 `scoped.css`。相同來源生成相同內容。

`kimi/theme.css` 持有 runtime 配色，`kimi/geometry.css` 持有間距、字階、三種密度、三組容器曲線與層級；頁面 CSS 負責排列及功能狀態。`apps/web/breakpoint-css.ts` 持有具名 media 條件，Vite PostCSS 將它們展開為標準 media query。公開 Yahha token 由 adapter 對接，圖形與套件內部幾何不手動複製。

`style-ownership.test.ts` 核對來源與產物一致、scope／keyframes 保全、未知斷點拒絕及自有 CSS 間距引用；`theme-tokens.test.ts`／`geometry-tokens.test.ts` 核對配色唯一來源、密度限制與層級順序。
