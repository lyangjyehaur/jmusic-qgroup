# 2026-12-03 成分門檻原因說明

狀態：已正式發布。2026-12-03 14:20:14（Asia/Taipei）切換前端並核對 API／bot 健康及版本；正式頁面已確認顯示新說明。發布範圍 `web`（`frontend`）。來源 `22011c3e688defb3a22e6d49b089e1d2a615f8db` 已合入兩個遠端 main，完整 SHA 來源檢查通過，從乾淨 archive 建置不可變前端檔案包。

門檻頁及強制填寫流程補充：「為減少無關人員打擾、維持日音交流與活動秩序，請先填寫成分。」簡繁使用說明同步更新。只說明設置門檻的原因，沒有新增審核、身份驗證或填寫條件；成分門檻維持開啟、revision 1，原有最低一個保存詞條、選填欄位及保存返回流程不變。

- strict TypeScript、244 個 HTTP 契約與前端建置通過。既有成分門檻兩項瀏覽器回歸通過，涵蓋保存返回原報名連結、不可空白完成、開關及失敗恢復。
- 2026-12-03 13:50:31（Asia/Taipei）最新正式一致性副本：28 場活動、156 筆報名、69 個帳號。清除正式憑證與待送、停用投遞，保存刪除紀錄並核對摘要。在該私人副本搭配正式前端產物核對門檻頁與填寫頁的原因說明，360px 門檻頁無橫向溢出；手冊簡繁內容核對通過。
- 同一正式 API 映像 `sha256:86b3e69d317bd87556546f2d2febb44bb8b4ae7ff7186f310a10c4a8d8c6ab32` 在本機使用空隔離資料庫與新前端產物驗證 328 次靜態 HTTP、壓縮／快取／HEAD、逐檔原始內容、PWA worker、API／前端版本綁定及正常停止；禁止網路、512 MiB、1 CPU、128 PID。演練容器及 volume 已清理，未重建映像。
- 正式前後 web／bot 的映像、容器、啟動時間及 restart 0／healthy 保持一致，bot 連線、輪詢及 ACK 正常。門檻值不變，沒有 schema 遷移、正式資料修改、真實 QQ 測試投遞或其他服務操作。

| 服務 | 發布前 | 發布後 |
| --- | --- | --- |
| 前端 | `b22b140e3398e7c0e639f34cc83ea46ee10027d8`；`releases/b22b140e3398e7c0e639f34cc83ea46ee10027d8-342fc1a34bbc4ae7` | `22011c3e688defb3a22e6d49b089e1d2a615f8db`；`releases/22011c3e688defb3a22e6d49b089e1d2a615f8db-43533fb77ae455e9` |
| API | `b22b140e3398e7c0e639f34cc83ea46ee10027d8`；`sha256:86b3e69d317bd87556546f2d2febb44bb8b4ae7ff7186f310a10c4a8d8c6ab32` | 同一來源、映像與容器 |
| bot | `05c57a6505f30e4727ac37efe47aaa4c2ae2c077`；`sha256:0dc8572b05f779aa44bcada26c626bc66bd3c72fe6dda5fae7d7014137bea80b` | 同一來源、映像與容器 |

前端相容 API `b22b140e3398e7c0e639f34cc83ea46ee10027d8`，build ID `3c59c4129f5f2d23f6a793b7979ed4c6fb2f1277007b3e0f4d8ba3a71a2efd8f`，manifest SHA-256 `43533fb77ae455e96cbc6b77f510aa125b29eb97d9ce951aad8b5faba8a238ee`，封裝包 SHA-256 `90a2ec2c39c9927cd3375696bafe0592df6cf1b41b3885ffd524dfb96b36f6ea`。前端根目錄 `/opt/qgroup-frontend`，傳輸摘要與完整檔案清單核對後以發布工具切換 `current`，保留舊資源供已開頁面使用。

web 容器 `983daa65a87b033678d363db5009f4be8b45060c1bdf578af479e650062c1967`，啟動時間 `2026-12-03T05:26:48.44028866Z`；bot 容器 `9204aceb5f2cd3f42f1cb04fc7c5f6060448bd2f84422eb734cd099536e96352`，啟動時間 `2026-12-02T08:47:48.745793564Z`。schema 維持 19，outbox／bot 設定及公開指令契約不變，沒有重啟服務。

回退使用保留的 `releases/b22b140e3398e7c0e639f34cc83ea46ee10027d8-342fc1a34bbc4ae7`、原 manifest 摘要 `342fc1a34bbc4ae7a54954911120bc315fe84da5ba03e38ccd63e2e61bb8dd4e` 與目前 API SHA，按前端發布工具驗證後切回；只移除本次原因說明，既有成分門檻仍有效，不還原資料庫、不重啟 API／bot。私人發布證據位於 server2 `/opt/qgroup-releases/music-access-reason-20261203-22011c3` 及本機忽略版控目錄，保留切換前 manifest／activation。

本紀錄、README 與服務總覽的後續同步範圍 `none`，不再次部署。
