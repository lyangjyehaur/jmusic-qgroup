# 微信小程序 1.0.4 送審候選

2027-01-01 18:28:16（Asia/Taipei）完成正式 API 與相容前端切換，發布範圍 `web (api + frontend)` 加微信客戶端；bot 保持原版本與 PID 588。本文件更新範圍 `none`。尚未提交微信審核，材料與未完成條件見 [提審準備](../miniprogram-review-readiness.md)。

API 候選 `9b75271e818d7ebe56f2ff9f521c37668e9813da` 保留取消／內容安全拒絕時的輸入，對斷線與未知結果保持原請求。已成功的完全相同命令可在內容安全接口故障期間恢復原回執，原處理器仍重新核對權限。編碼群路由使用已註冊路由與解析参数校驗。普通微信帳號可自行建立、加入、切換看板，不降低原 QQ 群資格。

最新清理副本的 248 後端測試、77 客戶端流程、11 微信協定組、型別與官方編譯通過；完整配對備份、原群投影、121 份圖片與重啟／還原／另一裝置登入／登出通過。572 原群讀取、16 QQ 授權步驟、78 實際保留 bot 回覆、11 微信資格與 12 實際前端頁面對照通過；原失敗證據保持。相容版本與固定證據見 [bot 審閱](2027-01-01-wechat-submit-bot-compatibility.json)。

真實文字安全提供者在 2027-01-01 17:09:32（Asia/Taipei）確認 pass、risky 與不可用拒絕；未寫正式業務資料。歷史内容／圖片來源、平台類目與隱私／UGC 申報、備案與本次包真機驗收尚未因此通過。

目前實際 API `9b75271e818d7ebe56f2ff9f521c37668e9813da`（PID 344446）、前端 `13f5858a337f1d6b41becbfd89e6497739f432cd`、bot `44ba51f5f6524f3d6295005f188b12c157348e39`。兩個發布來源已合入並推送兩邊 main，固定 SHA 來源檢查通過。API manifest `a67c7188e87ad2a7e6e651e831145eb83151ae8614f783f669e34a44a9fbcf30`；前端 manifest `cf702d78e7486f918ab6fed261eff19015960638c360a0e813ff2b9d641b64bb`，build ID `48c346e954572fe4e9215f6f21d2f141f8abe16e225742c427c5767998bc75c0`。

18:30:23 唯讀核對固定 Node 22.22.3、實際 exe/cwd、兩服務健康且 restartCount 0、全部前端檔案、schema 22／直播 schema 2、原設定及 terminal outbox 保持；微信憑證 bytes、權限與服務帳號保持。切換前後完整備份及刪除權威摘要通過，配對備份全部 249 檔、原群投影 integrity/FK 通過。啟動依原規則沿用 18:12:52 未滿一小時備份；自然週期產生新版備份仍待監測，沒有強制擷取或改 timer。公開 HTTPS 的 161 個請求核對通過，含新版來源、前端檔案摘要、未登入資格及微信綁定／裝置 scope。

最終前端 1,173 檔逐檔核對，12 個桌面／手機頁面無錯誤或溢出。API 在 server4、前端在 server5 從固定提交建置；成功包留存，來源／依賴／SDK 展開副本與快取已核對退役。前端第一次缺少 builder、第二次超出 512 MiB 的原失敗保持；重試峰值 446,771,200 bytes，正式包通過。

server2 保全位置 `/opt/qgroup-releases/mini-wechat-submit-20270101-9b75271e818d-13f5858a-window`；私人 `artifacts/private/mini-submit-20270101/activate.json`、`post.json`、`public-verify.json` 記錄完整摘要。必要前一版 API `6eb0cb0bc7a1180866803d38dd738d9d1b3483a3` 與前端 `3d662e1c1e36acc209521cd62d4cf44f68a91841` 保留作相容回退，bot 版本保持；回退不倒退發布後業務資料、刪除權威或待送狀態。

官方 CLI 已上傳客戶端 1.0.4 並產生正常 HTTPS 服務預覽碼；150 檔、1,291,283 bytes 的留存服務包 manifest SHA256 `f7fee183850a9a9e58e97ca6073f01173a6006f9b13022b1769bfc4e002bd71d`，微信回報上傳包 579,963 bytes。私人 `bounded-stage-i_ux48i1/upload-result.json` 保留上傳與預覽結果。尚未在後台設為體驗版、完成本次手機流程、保存申報或送審；登入後須核對實際類目／隱私／UGC 與備案。
