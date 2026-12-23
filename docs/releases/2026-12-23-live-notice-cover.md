# 直播通知封面與直達按鈕發布

發布範圍 **bot**。2026-12-23 20:40:02（Asia/Taipei）啟動新版，**2026-12-23 20:44:39** 完成唯讀核對。應用完整來源 44ba51f5f6524f3d6295005f188b12c157348e39 已先整合並同步 git.dan.tw／GitHub main，乾淨 checkout 通過 deploy/check_release_source.py。本文、服務總覽及直播文件同步範圍 none，不重新部署。

開播通知使用已保存且驗證過的 Bilibili 封面；啟用按鈕時正文保留主播與標題，移除可見網址，「進入直播」直接開啟該直播間。無有效封面保留文字與按鈕，未啟用按鈕的純文字模式保留網址。固定直播／封面網域僅限直播通知 worker，其他 bot 消息網域保持。

| 服務 | 完整來源 | Manifest SHA256 | 實際狀態 |
| --- | --- | --- | --- |
| web | 95354d39b8f267a3152cc2af4e94e4213f198f5e | afdd3b620ed79ea05fa1a716ed6733794363e772dc46d7aeca813591839b60fb | PID 1257450，active/running，NRestarts 0，healthy |
| bot | 44ba51f5f6524f3d6295005f188b12c157348e39 | 7499c1c3a3ececb59833c72d56b243aa5f4770fa8906a3b6a96df5db3ef8927c | PID 1287330，active/running，NRestarts 0，healthy |
| frontend | 95354d39b8f267a3152cc2af4e94e4213f198f5e | d14af4fe7aa3491d2f998d21a412a45ce74f72f1e505fd462770e99f52cf5290 | API pin 同 SHA，版本與路徑保持 |

web PID 1257450 保持，只有 bot 從 95354d39b8f267a3152cc2af4e94e4213f198f5e 更新。實際 exe／cwd、不可變包逐檔摘要、固定 Node 22.22.3／SHA e6ec2c188d83d813f81f2de8aea084d74dce603ac1abedd0a30ad941b10087b2 與唯一正式投遞 PID 1287330 通過。部署工具固定 b6e390e5838a7a843e34a0c63e19711cbfc3798f，備份 adapter 固定 95354d39b8f267a3152cc2af4e94e4213f198f5e；工具來源不冒用成應用版本。

共用 schema 22、直播 schema 2 保持，沒有 API、共用核心、schema、outbox 格式或監控／租約變更。新版 bot 與現有 web 的執行程式差異只有直播通知準備及直播 worker 設定，共用契約來源保持。原群路由、授權、限流、勿擾、已送與未確認投遞語意保持。正式五間名單、排序／啟用／設定版本及通知已啟用狀態保持，未重新匯入或重設。非版本欄位環境與憑證、原設定及終態／直播投遞核對通過。

Runtime 型別檢查及直播、consumer、outbox、原群 outbox 相關 70 項測試通過。使用 2026-12-23 20:29:02（Asia/Taipei）正式清理一致性副本，保留刪除紀錄、業務 typed values／rowid／schema／sequence，移除憑證與待送工作、停用外部投遞；五間均通過封面、正文無網址、直達按鈕與純文字回退。測試群先前實際接受 Markdown（HTTP 200），手機視覺顯示與導航仍待使用者核對，不冒稱已独立驗證 QQ 客戶端效果。

server4 從固定 Git archive 建置，1.5 GiB memory／0 swap／1 CPU／128 tasks／600 秒，實測新增高峰 480,714,752 bytes，在聲明的 512 MiB 內。Archive SHA256 0b4e051145f5ac92db4b14bfc922bddccf2d17132b47b3f5c1e182d2c0046f26 直接串流到 server2，沒有本機 runtime 副本。server2 staging 高峰 378,687,488 bytes，96 MiB／0 swap／0.5 CPU；包根目錄 0755，以 qgroupsvc 核對版本／native ABI 後才停止舊 bot。Builder 展開包兩次逐 byte／mode 還原通過後退役，npm cache 退役；固定 transport、manifest 及原成功／失敗保持。

首輪在 prebackup 因既有 scoped verifier 超過原 60 秒期限失敗，未停止 web 或 bot，原失敗 stage、activation log 與 backup journal 保持。同樣期限、資源及設定重試備份成功，再用新保全目錄完成切換。唯讀核對初次使用舊 bot 入口名稱失敗，改以實際 .rebuild-dist/bot/start.mjs 核對唯一程序後通過；原失敗 log 保持。

切換前後新成套備份與直播 SQLite 一致副本通過完整摘要、schema、五間名單及投遞狀態；原 timer、配置、adapter、期限與資源限制保持。公開 HTTPS health／API 版本及兩個原生健康探測通過。

回退為原 bot 95354d39b8f267a3152cc2af4e94e4213f198f5e（manifest d4ed06e2be44f536ff8a6cb8dd1c00ee1c718964d52b5b2e8990ec0da9b0c356），與原 web／frontend 953 組合相容。上一版不可變包與私人環境保持，用 /opt/qgroup-releases/live-notice-cover-20261223-retry2-44ba51f5f652 執行既有 native rollback；不得覆蓋目前業務／直播庫、待送／未確認工作或刪除權威。

私人索引為 artifacts/private/live-notice-deploy-20261223/ 的 source-approval、actual-live-validation、build-results、deploy/staging、activation、verification；擷取包在所引用的 bounded stage。必要 transport、失敗資料與保全結果有具體用途，成功展開測試／builder 及重複傳輸已退役。私人資料、設定與憑證不提交或公開。
