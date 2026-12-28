# Beta 興趣與同好交接

[音樂](http://localhost:5101/beta/interests/music)、[番劇](http://localhost:5101/beta/interests/anime)和[同好](http://localhost:5101/beta/people)已接上 Beta 詳情。當前流程與資格規則見[詳情與探索資格](beta-discovery-details.md)。

2026-12-23 已正式發布，API／frontend 固定來源 `95354d39b8f267a3152cc2af4e94e4213f198f5e`，見[退群過濾與直播發布](releases/2026-12-23-beta-access-live.md)。Beta 興趣、同好匹配與統計排除確認退群者；有效成員、原群歷史成分查看及跨群隔離保持。以下預覽資料和範本驗證描述其原開發階段，不代替正式版本。

2026-12-27 的本機補全見 [興趣與同好補全](beta-discovery-completion-development.md)：QQ 查詢／比較、番劇同好、音樂分類篩選、年份排序、完整歌曲及會唱標記、詞條直接選取與資料不足提示。這批尚未部署；以下固定預覽位置與發布來源描述各自的歷史階段，不代表本輪已上線。

2026-12-27 接續補全的 [成分資料、聯絡 QQ 與分享](beta-music-tools-development.md) 使用 Beta 同頁編輯與按需展開；帳號與 QQ 綁定、找回成分暫緩。這批仍為本機開發，沒有部署。

2026-12-27 的 [番劇歌曲與相關作品](beta-anime-browse-development.md) 接續歌曲搜尋、用途篩選及作品導航；條件、展開與返回位置保留在原流程。這批僅本機開發，尚未部署。

## 接手位置

- 本機工作樹位於 `/Users/danersaka/Projects/qgroup/.rebuild-data/beta-personal-20261220`，分支為 `codex/beta-unified-20261222`。範本提交為 `5aa5e13462a292ab1a4fc2ec7d150b9109b14d60`，本文件在其後。接手時保留後續提交和其他人的修改，先用 `git merge-base --is-ancestor 5aa5e13462a292ab1a4fc2ec7d150b9109b14d60 HEAD` 核對。主目錄的其他分支沒有這份範本。
- 原範本階段範圍為 `web` 前端，後續已整合與發布；繼續工作從最新 main 建立新 codex 分支，保留本機預覽修改，不在已整合分支開發。
- 5101 使用 2026-12-21 19:01:51（台北時間）的清理副本及保留的本機修改。此帳號有管理權限，只用於查看實際分布。不要更換資料庫、登入身份或啟動投遞。5101 服務的是已建置的檔案，編輯原始碼不會自動更新畫面。
- 先讀主目錄與工作樹的 AGENTS.md、[發布規則](deployment-policy.md)、[設計規範](beta-design.md)、[表單控件](beta-form-controls.md) 和[成分權限](music-access-policy.md)。採用現有 React、Base UI、React Query 與群路由，不另建 UI 套件。

## 已定下的畫面與行為

[活動](http://localhost:5101/beta/activities)仍是預設入口。桌面頁首與手機底部共用「活動、興趣、同好、我的」。興趣直接開啟首個可用分類。音樂和番劇平級，遊戲已預留且隱藏。個人收藏與探索分開，分類列右方只留一個個人入口。詳情以頁內返回取代主導航，手機不堆疊第二條底欄。

[音樂列表](../apps/web/src/beta-interest-music.tsx)是視覺範本。中央單欄最寬 680px，一組資料共用一個面板。每列只有一個主要去向。音樂用唱片、番劇用原海報、同好用頭像。主行顯示名稱，次行保留辨識所需的分類、譯名或共同項。數量靠右。資料少時保留空白，避免另外添加摘要卡、口號或整排操作。詳情先放名稱和主要操作，次資訊按需要展開。

| 可共用的部分 | 位置與約定 |
| --- | --- |
| 導航 | [BetaShell、BetaBack](../apps/web/src/beta-shell.tsx) 與 [betaNavigation](../apps/web/src/beta-navigation.ts)。使用 `./router` 的 Link、useLocation、useNavigate。群路徑由 router 補齊 |
| 列表 | [InterestList、DiscoveryList、DiscoveryRow](../apps/web/src/beta-discovery.tsx) 和[樣式](../apps/web/src/beta-discovery.css)。只在 Beta 範圍使用主題色。整列連結裡不再放按鈕 |
| 搜尋 | 在全部資料上比對後按關聯度與所選排序排列。每次顯示 24 筆。`q`、`sort=new`、`take` 以 replace 寫入網址。音樂支援假名、羅馬字、譯名和別名，番劇涵蓋原名與別名 |
| 返回 | 進新詳情時傳 `state.betaFrom`，記住 pathname、search、hash。只接受本模組已知的來源。直接貼入網址時回自己的列表。用 [useBetaListPosition](../apps/web/src/beta-list-navigation.ts) 在資料就緒後還原位置與焦點 |
| 控件 | [BetaButton、BetaInput](../apps/web/src/beta-ui.tsx)、[BetaSelect](../apps/web/src/beta-fields.tsx)、[BetaDialog](../apps/web/src/beta-dialog.tsx)。照顧鍵盤、輸入法、減少動態效果與安全區。沿用既有錯誤、重試、草稿與 toast |
| 權限 | HTTP client 綁定當頁 viewer，私人快取分 scope，音樂資料按原契約帶 musicEpoch。切帳號、切群與撤回權限時不得短暫露出上一人的資料。API 回傳空值時不推算隱藏數字 |

## 已接上的詳情

| 路由 | 實作 | 保留入口 |
| --- | --- | --- |
| `/beta/interests/music/:id` | `beta-music-entry.tsx`，詞條名稱、譯名、別名、同樣喜歡的成員，返回原搜尋列 | 我的成分沿用 `BetaMyMusic` 的保存控制器 |
| `/beta/interests/anime/:id` | `beta-anime-entry.tsx`，海報、觀看狀態、喜好和集數；歌曲搜尋、用途篩選與會唱標記；相關作品導航；沿用既有草稿格式與保存請求 | 我的番劇進 `/beta/me/anime`；番劇與歌曲編輯仍標示「舊版」 |
| `/beta/me/anime` | `beta-my-anime.tsx`，個人紀錄搜尋、狀態、排序、分批顯示與分享 | 新舊原稿共用；歌曲閱讀進 Beta 詳情，編輯仍使用原頁 |
| `/beta/people/:id` | `beta-person.tsx`，共同喜好、雙方程度與展開比較 | 保留原有聯絡與留言可見範圍 |

同好新增全清單搜尋與每批 24 位；`q`、`sort`、`take` 保留在網址。所有新詳情使用 `state.betaFrom` 和本模組白名單，直接進入時返回自己的列表。新版來源和驗證索引保存在主目錄私人 `artifacts/private/beta-discovery-details-20261222`。前端只有建置並重新啟動預覽後才會更新。

## 交付檢查

1. 各自提供頁面、局部樣式、模組測試和對照用的舊版路徑。單獨接手可接好該模組的路由與列表連結。多份工作合併時統一核對 `main.tsx` 的 lazy route、返回白名單、群前綴與建置生成的分析清單。未完成的路徑保留舊版連結。
2. 用主目錄的容量工具按 AGENTS.md 做開始及結束清理和計量。隔離測試用 `auto_cleanup.py run`，按當次範圍估算增量。進本工作樹後設 `TSX_DISABLE_CACHE=1`、獨立的 `REBUILD_TEST_PORT` 和 `REBUILD_TEST_STATIC_ROOT="$QGROUP_STAGE_DIR/web"`。在同一階段跑以下命令並加入自己的 spec。不要覆寫 5101 的產物。
3. 核對 320、390、731、768、1440px，明暗模式、觸控與鍵盤。從搜尋或排序後的長清單進詳情，返回要看得見原列。另測直達詳情、失敗重試及原版入口。實際資料驗收記錄副本時間、權限及範圍。不得提交私人資料、截圖或憑證。

```sh
npm run build:frontend -- --outDir "$REBUILD_TEST_STATIC_ROOT"
npm run test:rebuild -- --maxWorkers=1 apps/web/src/beta-navigation.test.ts packages/domain/src/music-search.test.ts
npm run test:e2e:rebuild -- --trace off --reporter=list --output "$QGROUP_STAGE_DIR/test" apps/web/tests/beta-discovery.spec.ts
```

## 列表範本的歷史驗證

上述副本有 167 筆音樂詞條、116 部番劇。測試帳號可查看 82 位推薦與 11 位資料較少的同好。用 320、390、731、768、1440px 檢查活動、音樂、番劇和同好共 20 個畫面，含窄版深色。初測發現平板頁首換行及海報索引缺少對應檔案。調整平板導航、核對本機素材後重測，未發現橫向溢出、頁首換行或海報請求錯誤。音樂載入第二批後開啟第 36 列，瀏覽器返回能還原可見位置和焦點。

瀏覽器驗證只允許本機讀取，外站頭像會顯示姓名首字。權限邊界、寫入及重試另用隔離案例。私人結果的位置見[服務分布](service-map.md)。這些檢查只涵蓋本輪範本，其他頁面與正式切換仍需各自驗收。
