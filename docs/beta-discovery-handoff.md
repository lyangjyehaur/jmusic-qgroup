# Beta 興趣與同好交接

先看 [音樂](http://localhost:5101/beta/interests/music)，再切到 [番劇](http://localhost:5101/beta/interests/anime) 和 [同好](http://localhost:5101/beta/people)。三頁都有可操作的列表。這次只定了入口與閱讀方式，下一步各做一條從列表進詳情再返回的路徑。由使用者分派 A、B、C，最後統一檢查。

## 接手位置

- 本機工作樹位於 `/Users/danersaka/Projects/qgroup/.rebuild-data/beta-personal-20261220`，分支為 `codex/beta-unified-20261222`。範本提交為 `5aa5e13462a292ab1a4fc2ec7d150b9109b14d60`，本文件在其後。接手時保留後續提交和其他人的修改，先用 `git merge-base --is-ancestor 5aa5e13462a292ab1a4fc2ec7d150b9109b14d60 HEAD` 核對。主目錄的其他分支沒有這份範本。
- 本輪變更範圍為 `web` 前端。這是未合併的本機開發版。既有整合分支的 API、session 與 bot 相容性仍須另行驗證。不要推送或發布。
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

## 三份可直接分派的任務

每段可單獨複製。建議依序接手同一工作樹。若同時分工，各自只改模組檔案與專屬測試，把共用路由和入口差異交給整合者。共用檔的最終版本由整合者核對，避免覆蓋別人的修改。

### A 音樂詞條詳情

> 請在 /Users/danersaka/Projects/qgroup/.rebuild-data/beta-personal-20261220 讀 docs/beta-discovery-handoff.md，依「接手位置」及「交付檢查」只做 A。從 /beta/interests/music 進單一詞條，實作 /beta/interests/music/:id。沿用列表的唱片和名稱層級，先看譯名與類別，展開別名，按權限查看同樣喜歡的成員。提供進入既有「我的成分」的捷徑，回到原詞條再回到搜尋位置。不要改個人編輯器、推薦演算法、趨勢或投稿。完成後列出修改、測試、未驗證項與待整合點，不自行委派、推送或部署。

目前點列進 `/music/entries/:id`。對照 [music-entry.tsx](../apps/web/src/music-entry.tsx)、[名稱顯示](../apps/web/src/music-name-display.tsx)。用既有 catalog 和授權後的 `GET /api/v2/music/entries/:id/members`。保留訪客與無成分限制。建議新增 `beta-music-entry.tsx`、同名 CSS 和 `beta-music-entry.spec.ts`。測試同名、無譯名、無權查看成員及第二批資料返回。

### B 番劇詳情與觀看進度

> 請在 /Users/danersaka/Projects/qgroup/.rebuild-data/beta-personal-20261220 讀 docs/beta-discovery-handoff.md，依「接手位置」及「交付檢查」只做 B。從 /beta/interests/anime 打開 /beta/interests/anime/:id。標題旁保留原海報，下方放觀看狀態和集數進度，簡介可展開。沿用舊版觀看保存、衝突與重試邏輯。保留原本歌曲、個人番劇和編輯入口，未遷移操作接舊版。不要擴到匯入、歌曲管理或整個個人中心。完成後列出修改、測試、未驗證項與待整合點，不自行委派、推送或部署。

目前 [番劇列表](../apps/web/src/beta-interest-anime.tsx) 點列進 `/anime/:id`，「我的番劇」進 `/me/anime`。對照 [anime.tsx](../apps/web/src/anime.tsx) 的 watch、personal、原稿與 revision，使用 `GET /api/v2/anime/:id` 與 `/api/v2/me/anime`。建議新增 `beta-anime-entry.tsx`、同名 CSS 和 `beta-anime-entry.spec.ts`。核對無海報、長片名、未知集數、不可見人數、保存後返回和回應遺失。5101 限制寫入，保存流程用隔離測試。

### C 同好成分與比較

> 請在 /Users/danersaka/Projects/qgroup/.rebuild-data/beta-personal-20261220 讀 docs/beta-discovery-handoff.md，依「接手位置」及「交付檢查」只做 C。從 /beta/people 進 /beta/people/:id，先顯示頭像、稱呼與共同喜好，再提供「比較成分」。以活動名冊內的我／對方對照和四段程度為基準。保留登入、成分、分享與聯絡資料的原有權限，返回時保留排序、捲動與焦點。不要改配對公式、另做社群首頁或增加私訊。完成後列出修改、測試、未驗證項與待整合點，不自行委派、推送或部署。

目前 [同好推薦](../apps/web/src/beta-people.tsx) 點列進 `/people/:id`。對照 [people.tsx](../apps/web/src/people.tsx)、[music-matches.tsx](../apps/web/src/music-matches.tsx) 與 [BetaRoster](../apps/web/src/beta-roster.tsx)。沿用 `GET /api/v2/music/profiles/:id` 與其 `/comparison`。保留少量資料分組，不列出未授權資訊。建議新增 `beta-person.tsx`、同名 CSS 和 `beta-person.spec.ts`。測試登入失效、未設定成分、拒絕存取、撤回分享與帳號切換。

## 交付檢查

1. 各自提供頁面、局部樣式、模組測試和對照用的舊版路徑。單獨接手可接好該模組的路由與列表連結。多份工作合併時統一核對 `main.tsx` 的 lazy route、返回白名單、群前綴與建置生成的分析清單。未完成的路徑保留舊版連結。
2. 用主目錄的容量工具按 AGENTS.md 做開始及結束清理和計量。隔離測試用 `auto_cleanup.py run`，按當次範圍估算增量。進本工作樹後設 `TSX_DISABLE_CACHE=1`、獨立的 `REBUILD_TEST_PORT` 和 `REBUILD_TEST_STATIC_ROOT="$QGROUP_STAGE_DIR/web"`。在同一階段跑以下命令並加入自己的 spec。不要覆寫 5101 的產物。
3. 核對 320、390、731、768、1440px，明暗模式、觸控與鍵盤。從搜尋或排序後的長清單進詳情，返回要看得見原列。另測直達詳情、失敗重試及原版入口。實際資料驗收記錄副本時間、權限及範圍。不得提交私人資料、截圖或憑證。

```sh
npm run build:frontend -- --outDir "$REBUILD_TEST_STATIC_ROOT"
npm run test:rebuild -- --maxWorkers=1 apps/web/src/beta-navigation.test.ts packages/domain/src/music-search.test.ts
npm run test:e2e:rebuild -- --trace off --reporter=list --output "$QGROUP_STAGE_DIR/test" apps/web/tests/beta-discovery.spec.ts
```

## 本輪範本驗證

上述副本有 167 筆音樂詞條、116 部番劇。測試帳號可查看 82 位推薦與 11 位資料較少的同好。用 320、390、731、768、1440px 檢查活動、音樂、番劇和同好共 20 個畫面，含窄版深色。初測發現平板頁首換行及海報索引缺少對應檔案。調整平板導航、核對本機素材後重測，未發現橫向溢出、頁首換行或海報請求錯誤。音樂載入第二批後開啟第 36 列，瀏覽器返回能還原可見位置和焦點。

瀏覽器驗證只允許本機讀取，外站頭像會顯示姓名首字。權限邊界、寫入及重試另用隔離案例。私人結果的位置見[服務分布](service-map.md)。這些檢查只涵蓋本輪範本，其他頁面與正式切換仍需各自驗收。
