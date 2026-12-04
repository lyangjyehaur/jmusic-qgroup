# 統一前端的 runtime token 清單

變更範圍：`web`（`frontend`）。2026-12-04 第九步配色、第十一步幾何與第十二步觸控的本機實作，尚未正式發布。

`apps/web/src/kimi/theme.css` 是執行中 `--app-*` 色彩的唯一來源。`style.css`、`kimi.css` 與 `kimi/adapter.css` 保留業務排列並取用 token，不再定義自己的 app 配色。主題／preset 沿用根元素的 `data-theme`／`data-preset`，沒有新增偏好格式。

第九步當時掃描全部前端 CSS：修改前有 205 筆 `--app-*` 宣告、36 個名稱；修改後為 166 筆、44 個名稱。新增的 8 個名稱來自既有相容顏色與分隔線，沒有增加新配色。當時 155 筆宣告在 theme、10 筆頁面標題幾何宣告在 `page-header.css`、1 筆系統焦點色覆寫在 `kimi/accessibility.css`。第十一步將非色彩定義移到 `kimi/geometry.css` 並新增幾何名稱，這組數字只記錄第九步的歷史結果。原始掃描、computed style 與資料副本存於忽略版控的私人目錄。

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

## 共用幾何與密度（第十六步更新）

`kimi/geometry.css` 持有共用定義與 default／compact／手機覆寫，並把公開 Yahha 變數映射到相同標尺，包含 portal。`page-header.css` 只保留內嵌標題和 compact slot 的局部覆寫。偏好新增 `default`（標準），保留既有 `comfortable`（舒適）預設與 `compact`（緊湊）；既有偏好不被重設。

| token／組別 | 一般值 | compact／手機 | 用途 |
| --- | --- | --- | --- |
| `--app-space-1` 至 `--app-space-8` | 4、8、12、16、20、24、28、32px | 相同 | 4px 間距階梯 |
| `--app-radius-control` | `8px 11px 9px 7px` | 相同 | 欄位、操作、選項與小標記 |
| `--app-radius-panel` | `14px 18px 15px 12px` | 相同 | 卡片、提示、下拉面板 |
| `--app-radius-dialog` | `18px 22px 19px 15px` | 全螢幕彈窗保留 0 | 一般彈窗 |
| `--app-control-height`／`-sm`／`-lg` | 44／36／52px | 手機 44／44／52px；密度不改變尺寸 | 一般／明確小型／大型控制項 |
| `--app-font-body`／`-body-lg`／`-meta`／`-compact`／`-subsection` | 15／16／14／12／17px | 相同 | 正文、資料與既有字階 |
| `--app-leading-body`／`-heading` | 1.6／1.45 | 相同 | Yahha 正文／標題行高 |
| `--app-focus-width`／`-offset` | 2／3px | 相同 | 焦點外框 |
| `--app-page-title-size`／`--app-section-title-size` | 28／20px | 手機頁名 24px | 頁面／內嵌標題 |
| `--app-page-header-gap`／`-after` | 16／24px | 手機 12／20px；compact 12／16px | 標題 slot 與後距 |
| `--app-row-padding`／`-gap`／`-min-height` | 12／12／68px | 8／8／60px | 詞條、成員、選取、個人歌曲列表；最小高度依適用列使用 |
| `--app-activity-row-padding` | 20px | 手機 16px；compact 12px | 主活動列表垂直內距；個人活動使用一般 row token |
| `--app-panel-padding` | 20px | 手機 16px；compact 桌面 16px／手機 12px | 同好卡片、報名者、彈窗內文 |
| `--app-form-gap`／`--app-section-gap` | 16／24px | 12／16px | 共用表單 grid／區塊間距 |

三組圓角沿用既有 Yahha 曲線，沒有重畫品牌形狀。頭像、膠囊、圖形、無框區域及全螢幕邊界保留語義形狀。Select v0.2.0 的 popup 使用套件字面圓角，透過現有公開 `.yj-select-popup` 類名取 panel token，不依賴套件雜湊名稱。套件其餘 bubble、skeleton、stamp 保留原本圖形；頭像、QQ 訊息形狀、進度條與零圓角不視為第四種功能容器。

| 主要層級 token 後綴 | 值 | 使用情境 |
| --- | ---: | --- |
| background／content／local-sticky | -1／1／3 | 背景、局部抬升、頁內 sticky |
| sticky／topbar／sidebar／backtop／dock | 20／25／30／39／40 | 固定導覽與頁面操作 |
| dialog-feedback／feedback／skip／popover | 50／90／100／110 | 彈窗內提示、全站回饋、跳至內容、選單 |
| confirm-backdrop／confirm／select／toast | 119／120／130／200 | 確認遮罩、確認框、下拉選單與既有 toast |

其餘 legacy、draft、save、activity-menu 名稱依原本數值保留於 geometry，包含原型的全部層級。套件內部由 Yahha 管理；站點不依賴套件雜湊類名改寫其層級。`--app-status-notice-height` 初始為 0，由 PWA ResizeObserver 量測，卸載時移除 inline 值，保留浮動提示與返回頂部的避讓。

全站自有 CSS 的 margin／padding／gap 使用 4px token。`--app-space-N` = N × 4px，額外使用的 9–12、14、16、18–20、22、30、64 同在 owner 定義；1–3px 的邊框／圖示／文字光學位移另用 `--app-optical-N`，不作內容密度。百分比、auto、視口／safe-area／動態量測仍保留。自有字階使用共同變數，響應式 clamp 的上下界也引用 token；資料數字為 24／28px，展示資料上界 32px，密度不改字體。

| 密度 | row 最小高／垂直內距 | panel 桌面／手機 | section gap | 功能列／連結列最小高 |
| --- | --- | --- | --- | --- |
| comfortable | 68／12px | 20／16px | 24px | 88／56px |
| default | 64／12px | 16／16px | 20px | 80／52px |
| compact | 60／8px | 16／12px | 16px | 76／48px |

主活動垂直內距依序 20／16／12px，手機前兩種均 16px。個人資料橫向內距依序 24／20／20px，手機 16／16／12px；其負 margin 與同一值配對。表單 gap 前兩種為 16px、compact 12px。明確局部 slot 可保留固定階梯，三種密度不是每個間距都必須不同。

media query 統一引用 `apps/web/breakpoint-css.ts` 的名稱，Vite PostCSS 在建置時展開為標準條件，不依賴瀏覽器支援 custom media；未知名稱阻擋建置。主要 mobile 768、tablet 1100、content-narrow 640px；手機邊界 360／390／430、表單 520／560／1040、分欄 860、設定 1000、寬同好 1400px 依內容用途保留。tablet-only 為 769–1100px。舊 600–650 與 700–768 分散邊界分別收斂為 640、768px。陰影與圖形尺寸仍由各元件語義決定。

第十二步將頂欄搜尋、外觀、收件匣與帳號入口統一為 44px 高；手機四個操作均為 44×44px，操作間距為 8px。側欄與帳號／活動選單、返回操作、活動詳情側欄連結使用同一高度。768px 以下，共用 Button／IconButton、頁籤與下拉選項最小命中範圍為 44×44px；成分列的移除欄同步加寬為 44px，避免只有按鈕擴大造成重疊。原型的兩個手機成分列斷點及獨立 editor 的 640／360px 欄位分配保留，第三欄改讀控制項 token；生成稿仍由原型產生。報名「查看安排」在原句附近擴大內距，沒有將一般內文連結全部改為區塊。

## 驗證方法

`theme-tokens.test.ts` 掃描 CSS，阻擋新增 retained app 配色宣告；非色彩名稱僅允許 geometry owner 與局部頁面標題覆寫，forced-colors 保留焦點色例外；亦核對 theme 的 app 引用均有定義。`theme-tokens.spec.ts` 在 320／1440px 的分享彈窗切換八組配色，檢查根值、相容映射、紙面／唯讀欄位實際色彩、原分享文字、偏好重載、溢出及未發出 API 寫入。

`geometry-tokens.test.ts` 核對 4px 階梯、三組共用曲線、密度不得更改字體／控制項／焦點／層級、高頻列與表單引用，以及既有主要層級順序。`geometry.spec.ts` 在 320／390／1440px 核對 light／dark × 三種密度的實際列內距、表單間距、下拉／彈窗曲線、手機字體、焦點返回與無寫入；`geometry-boundaries.spec.ts` 另核對 320、639／640／641、767／768／769、1099／1100／1101、1440px 的設定與表單；`style-ownership.test.ts` 阻擋自有間距與 width query 漂移，核對所有 token 與 deterministic 生成。實際資料比較範圍見第十六步修復紀錄。

修改前保存第八步 `8bedaedc2716a4da19872c5e76de9c21d919d56e` 的乾淨建置。使用 2026-12-04 18:30:48（Asia/Taipei）唯讀擷取並清除憑證／投遞工作的正式資料副本，在兩版的成分聯絡 QQ 頁核對八組配色、28 個既有色彩 token、20 個相容名稱，以及編輯欄位的文字、底色、邊界與 color-scheme。等待既有換色動畫結束後逐值相等，並檢閱 pink light／dark 前後截圖；沒有以動畫中的暫態值或放寬容差代替結果。

同一副本的活動／音樂／同好／收件匣、活動總覽／成員／歌單、分享彈窗及聯絡設定共 90 組配色／尺寸／密度檢查通過，核對實際繪製色彩與 API 資料、無溢出或寫入、業務資料摘要不變。完整回歸與 bot 版本組合結果見 [第九步修復紀錄](frontend-ui-ux-fixes-2026-12-03.md#第九項v-05集中-runtime-配色來源)。
