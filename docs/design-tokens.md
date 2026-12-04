# 統一前端的 runtime token 清單

變更範圍：`web`（`frontend`）。2026-12-04 第九步的本機實作，尚未正式發布。

`apps/web/src/kimi/theme.css` 是執行中 `--app-*` 色彩的唯一來源。`style.css`、`kimi.css` 與 `kimi/adapter.css` 保留業務排列並取用 token，不再定義自己的 app 配色。主題／preset 沿用根元素的 `data-theme`／`data-preset`，沒有新增偏好格式。

掃描全部前端 CSS：修改前有 205 筆 `--app-*` 宣告、36 個名稱；修改後為 166 筆、44 個名稱。新增的 8 個名稱來自既有相容顏色與分隔線，沒有增加新配色。155 筆宣告在 theme，10 筆頁面標題幾何宣告在 `page-header.css`，1 筆系統焦點色覆寫在 `kimi/accessibility.css`。原始掃描、computed style 與資料副本存於忽略版控的私人目錄。

## 名稱、用途與使用位置

下表色彩的定義與主題覆寫均在 theme，使用頁不重複指定值。數值見後續配色表。

| token | 用途 | 允許的覆寫 | 使用位置例子 |
| --- | --- | --- | --- |
| `--app-bg` | 全站底色、中性唯讀底色 | 模式／preset | wallpaper、頂欄、唯讀 textarea |
| `--app-surface` | 紙面、彈窗、浮動提示 | 模式／preset | 活動側欄、表單區、Dialog |
| `--app-field` | 可編輯欄位底色 | 模式／preset | 成分聯絡 QQ、搜尋與選單 |
| `--app-ink` | 正文與欄位文字 | 模式／preset | 活動標題、Yahha Heading／Input |
| `--app-muted` | 次要資料、placeholder | 模式／preset | 活動日期、匹配副標、側欄 |
| `--app-line` | 紙面分隔線 | 模式／preset | 清單、表格、紙面 |
| `--app-sidebar` | 導覽與搜尋背景 | 模式／preset | sidebar、頂欄搜尋 |
| `--app-button`、`--app-button-hover` | 按鈕填色與 hover | 模式／preset | 操作按鈕、詞條氣泡 |
| `--app-soft` | 選中／強調的淺填色 | 模式／preset | 成分、未讀項目、投票 |
| `--app-accent`、`--app-accent-hover` | 強調文字、導覽、連結 | 模式／preset | 選中導覽、連結、狀態線 |
| `--app-contour` | 強調邊界 | 模式／preset | 詞條、搜尋、提示外框 |
| `--app-nav-ink` | 強調底色上的文字 | 模式／preset | 選中導覽、帳單摘要 |
| `--app-error`、`--app-error-soft` | 錯誤文字／底色 | 僅 light／dark | 驗證、錯誤 Alert |
| `--app-success` | 成功語義文字 | 僅 light／dark | 成功提示；報名 Badge 另取 Yahha success 組 |
| `--app-notice-line` | 舊提示的語義邊界 | 僅 light／dark | retained 提示；一般提示已取 accent |
| `--app-chart-1` 至 `--app-chart-5` | 五組資料序列色 | 僅 light／dark | 活動統計圖與圖例 |
| `--app-rust`、`--app-rust-soft` | 既有棕色語義 | 僅 light／dark | prototype 相容名稱 |
| `--app-amber`、`--app-amber-soft` | 既有提醒色 | 僅 light／dark | prototype 提醒與投票 |
| `--app-blue`、`--app-blue-soft` | 既有資訊色 | 僅 light／dark | prototype 資訊區 |
| `--app-shadow` | 陰影顏色 | light preset／dark | popup、卡片陰影 |
| `--app-line-soft` | 淡分隔線 | theme 衍生 | prototype line-soft |
| `--app-panel-tint` | 大區塊淺填色 | theme 衍生 | 活動總覽、成分搜尋、一般提示 |
| `--app-control-line` | 控制項邊界 | theme 衍生 | Input、Select、Checkbox、Switch |
| `--app-scrim` | 壁紙遮罩底色 | theme 衍生 | wallpaper-layer |
| `--app-focus-ring`、`--app-focus` | 鍵盤焦點 | theme 衍生；forced-colors 例外 | 控制項、卡片連結、portal |

## 實際配色值

以下欄名是 `--app-` 後的名稱。未在 preset 指定的值繼承同模式的 pink 基底；例如 light blue／yellow 的 nav-ink 繼承 #fff8fb。

| 模式／preset | bg | surface | field | ink | muted | line | sidebar |
| --- | --- | --- | --- | --- | --- | --- | --- |
| light pink | #faf4f6 | #fffafb | #ffffff | #30272d | #756770 | #e4d9df | #f3eaf0 |
| light gunju | #f3f5f0 | #fafcf8 | #ffffff | #252e27 | #606d61 | #dce3d7 | #eaf0e5 |
| light blue | #f2f6fa | #fafcff | #ffffff | #28313a | #5f6d7d | #d9e2eb | #e8eff6 |
| light yellow | #faf7ef | #fffdf7 | #ffffff | #342f25 | #726a5a | #e7e0d0 | #f3eddf |
| dark pink | #272126 | #312930 | #292329 | #f2eaf0 | #c2b3be | #51444d | #2b2329 |
| dark gunju | #212723 | #2a322b | #232a25 | #e9f1e8 | #b6c2b5 | #445146 | #252d27 |
| dark blue | #20262c | #29323b | #232a32 | #e8eff6 | #b3c0cf | #435262 | #242c35 |
| dark yellow | #29251f | #332f26 | #2c281f | #f3eee1 | #c6beaa | #554d3e | #2e291f |

| 模式／preset | button | button-hover | soft | accent | accent-hover | contour | nav-ink |
| --- | --- | --- | --- | --- | --- | --- | --- |
| light pink | #ffc3d9 | #ffb3cf | #fff0f6 | #8c4766 | #71384f | #b57d95 | #fff8fb |
| light gunju | #cfe1cd | #bbd3b8 | #eef4ec | #355441 | #263f30 | #82947c | #f8f9f5 |
| light blue | #d7eaf5 | #c3dfee | #edf4f8 | #41657d | #2e4b60 | #96aebb | #fff8fb |
| light yellow | #f8e5a7 | #f3da89 | #faf4e3 | #806329 | #614b1e | #b8a06a | #fff8fb |
| dark pink | #614452 | #765466 | #392c33 | #efb4d0 | #ffd8e9 | #8f6f7e | #2b1722 |
| dark gunju | #415944 | #506c54 | #2e3b30 | #b4d5b0 | #d5ebd1 | #748c71 | #18301f |
| dark blue | #3d5568 | #4d6a7e | #2b3641 | #b1d5ef | #d1e9fa | #7492a7 | #17334b |
| dark yellow | #605537 | #766842 | #3b3528 | #ead391 | #f6e7b9 | #9d8b5d | #372b10 |

| token 後綴 | light（所有 preset） | dark（所有 preset） |
| --- | --- | --- |
| error | #a33e4f | #ffb0bd |
| error-soft | #f6e9e6 | #432b35 |
| success | #506a3b | #a4dac3 |
| notice-line | #c58ba1 | #80aca5 |
| chart-1 | #ad345d | #f59abb |
| chart-2 | #4256c7 | #a7b6ff |
| chart-3 | #187c79 | #79cfca |
| chart-4 | #a05c0d | #e3b779 |
| chart-5 | #8353b6 | #c5a3e9 |
| rust | #9a5d43 | #d6a48c |
| rust-soft | #f4eae4 | #44332d |
| amber | #86652c | #e0c480 |
| amber-soft | #f4eedf | #3b3528 |
| blue | #4d6877 | #b1d5ef |
| blue-soft | #e8eef0 | #2b3641 |

shadow 在 light pink／gunju／blue／yellow 分別為 `rgb(58 35 48 / 8%)`、`rgb(36 53 37 / 8%)`、`rgb(33 52 73 / 8%)`、`rgb(65 53 26 / 8%)`；所有 dark 均為 `rgb(0 0 0 / 24%)`。

| 衍生 token 後綴 | 公式／值 |
| --- | --- |
| line-soft | `color-mix(in srgb, var(--app-line) 64%, transparent)` |
| panel-tint | `color-mix(in srgb, var(--app-soft) 38%, var(--app-surface))` |
| control-line | `color-mix(in srgb, var(--app-line) 50%, var(--app-ink))` |
| scrim | `color-mix(in srgb, var(--app-bg) 92%, transparent)` |
| focus-ring | `var(--app-accent)` |
| focus | `var(--app-focus-ring)`；既有名稱的相容入口 |

## 相容映射與覆寫邊界

theme 的 `.kimi, .kimi-shell` 將 prototype 名稱映射到 app token。bg→bg、paper→surface、paper-strong→field、ink→ink、muted/faint→muted、line→line、line-soft→line-soft、moss→accent、moss-dark→accent-hover、moss-soft→soft；rust、amber、blue 及 soft 名稱、red→error／red-soft→error-soft、shadow 亦取對應 app token，共 20 個相容名稱。

`prototype.css` 與生成的 `scoped.css` 保留參考稿的 fallback 色值。它們沒有重新定義 app palette；執行時由 theme 的相容映射覆蓋。沒有手改生成檔，也沒有宣稱所有 prototype 字面色值都已刪除。

theme 的 `:root [data-yahha-theme]` 統一 ink、muted、surface、field-background、焦點與紙面／中性邊界。唯讀 textarea 使用套件的 neutral-surface，映射到 app-bg；可編輯欄位使用 app-field。adapter 的 `.kimi-theme` 仍保留同值的紙面／中性映射作為相容接法，不另持有配色。

Yahha 套件保留 light success／warning／error／info 組的基底；dark 相容語義值在 theme：success surface／ink／line 為 #213d36／#b3e5cf／#72aa94，warning 為 #443820／#f3d8a0／#ad925b，info 為 #263c50／#c7e4f7／#7ca6c2，error surface／field 均為 #432b35。錯誤與成功色不隨 preset 改成強調色。

`kimi/accessibility.css` 只在 `(forced-colors: active)` 將 app-focus-ring 設為系統 Highlight，這是唯一 app 色彩覆寫例外。控制項邊界、錯誤狀態與焦點均保留原行為。

## 非色彩 token 與尚未收斂的範圍

| token | 定義層 | 值／覆寫 | 用途 |
| --- | --- | --- | --- |
| `--app-focus-width`、`--app-focus-offset` | theme | 2px／3px | 焦點外框 |
| `--app-font-meta`、`--app-font-compact` | theme | 14px／12px | 資料輔助文字／短標記 |
| `--app-page-title-size` | page-header.css | 28px；手機 24px | 頁面 h1 |
| `--app-section-title-size` | page-header.css | 20px | 內嵌 h2 |
| `--app-page-header-gap` | page-header.css | 16px；手機／compact 12px | 標題 slot 間距 |
| `--app-page-header-after` | page-header.css | 24px；手機 20px；compact 16px | 標題後距 |

頁面標題幾何是明確的局部 owner。其餘套件尺寸、字階、圓角與陰影形狀保留在既有層，V-06 尚未完成；例如 kimi.css 的 Yahha overlay `rgb(27 31 26 / 42%)`、popup／dialog 陰影組合仍屬既有元件設定。本步只收斂 app runtime 配色，不改造元件的幾何或套件預設。原生控制項遷移另行處理。

## 驗證方法

`theme-tokens.test.ts` 掃描 CSS，阻擋新增 retained app 配色宣告，僅允許上述頁面標題與 forced-colors 例外；亦核對 theme 的 app 引用均有定義。`theme-tokens.spec.ts` 在 320／1440px 的分享彈窗切換八組配色，檢查根值、相容映射、紙面／唯讀欄位實際色彩、原分享文字、偏好重載、溢出及未發出 API 寫入。

修改前保存第八步 `8bedaedc2716a4da19872c5e76de9c21d919d56e` 的乾淨建置。使用 2026-12-04 18:30:48（Asia/Taipei）唯讀擷取並清除憑證／投遞工作的正式資料副本，在兩版的成分聯絡 QQ 頁核對八組配色、28 個既有色彩 token、20 個相容名稱，以及編輯欄位的文字、底色、邊界與 color-scheme。等待既有換色動畫結束後逐值相等，並檢閱 pink light／dark 前後截圖；沒有以動畫中的暫態值或放寬容差代替結果。

同一副本的活動／音樂／同好／收件匣、活動總覽／成員／歌單、分享彈窗及聯絡設定共 90 組配色／尺寸／密度檢查通過，核對實際繪製色彩與 API 資料、無溢出或寫入、業務資料摘要不變。完整回歸與 bot 版本組合結果見 [第九步修復紀錄](frontend-ui-ux-fixes-2026-12-03.md#第九項v-05集中-runtime-配色來源)。
