# 群組受限頁面按鈕精簡

發布範圍 `web`（frontend）。移除群組受限頁面的「加入 QQ 群」與「重新加入 QQ 群」按鈕，以及重複的「切換 QQ 帳號」入口。已登入使用者只保留一個「登出」操作；原本的 QQ 登入／綁定、重新核對資格、聯絡營運者及必要群組指引保留。

六種受限狀態沿用原提示樣式。登入、綁定及登出保留原 pathname、query、hash；重新核對失敗仍可重試，管理驗證路徑及拉黑優先順序保持。僅前端元件與現有瀏覽器測試斷言變更，群組資格與資料保存規則沒有修改。

## 實際發布

前端於 2026-12-16 11:19:23（Asia/Taipei）切換；公開 HTTPS 2026-12-16 11:20:29、完整唯讀核對 2026-12-16 11:26:53 通過。原始碼先整合並同步兩個遠端 main，固定完整 SHA 來源檢查通過後，從乾淨 Git archive 建置。前端工具來源 `de164f7e892df9c1932ecb89c9a445020d1bf6e3`，沒有重啟 API 或 bot。

| 產物 | 完整來源 commit | manifest SHA256 | 程序 |
| --- | --- | --- | --- |
| frontend | `e2e9facbaf0e9dda2876f26b3cd2143cefa5ca67`；API pin `b9550a0ff83fd41352ee552f7a006126d76fae2b` | `d5288f0285fd720ca324f8c434502faea19af8443382e81811e0d758a1702206` | 靜態包 |
| API | `b9550a0ff83fd41352ee552f7a006126d76fae2b` | `9dbd29c268fec0e3e262eefdb1929c1cf49480bdf81d0d7fd193d2ee600a83f8` | PID 1626454（保持） |
| bot | `867e40008afbc4817bcfc62d06fa68cc080d096e` | `59a4c7d99a37f88c2f4c0d58605709042304646534af743912c3e524c30da0c3` | PID 1391792（保持） |

前端 build ID `57b593649e438441cdd50809aa617e383cc35ca5475f384e2246eb14d6a80a02`，安裝於 `/opt/qgroup-frontend/releases/e2e9facbaf0e9dda2876f26b3cd2143cefa5ca67-d5288f0285fd720c`。新版與正在運行 API 的後端輸入指紋相同；沒有變更共用核心、schema、outbox、群資格規則或 bot 入口。固定 Node v22.22.3、schema 21、完整 manifest／檔案、exe／cwd／current、健康及唯一 bot 投遞程序核對通過。

## 驗證與保全

服務程序核對腳本的寬鬆比對與錯誤入口匹配失敗已保全；依實際 `.rebuild-dist/bot/start.mjs` 投遞入口核對後，確認只有原 PID 的投遞者，服務沒有重啟。

TypeScript、前端完整建置、35 項前端 HTTP／工作階段測試與 12 項瀏覽器測試通過。兩次私人驗收腳本準備失敗（登出後未回到原頁、清理後靜態輸出已退役）已保全，修正準備流程後以正式固定產物驗收通過。覆蓋六種狀態、320／390／1440 寬度、登入／綁定返回位置、重新核對失敗與恢復原頁、登出、既有管理驗證及拉黑優先。正式前端包另外完成隔離瀏覽器驗收，核對移除入群／切換 QQ 連結、單一登出及原返回位置。效果驗收使用 2026-12-16 11:02:13 的最新正式一致性副本：87 帳號、44 活動、237 報名；正式憑證及待送工作已清除，外部投遞停用。副本內訪客與未確認帳號引導、已放行原頁及真實拉黑帳號均通過；沒有對正式群發送測試消息。

正式六個匿名面板／成分 API 仍拒絕，群准入 enforce 與長期保存起點保持。唯讀核對 20 個長期放行帳號、862 條群事件；原始事件摘要與實測 ADD／REMOVE 保持。正式全群名單 API 仍未開放，離線漏收退群的限制沿用[原有規則](2026-12-16-group-admission-persistent.md)。

私人索引 `artifacts/private/group-access-actions-20261216/stage-index.json` 保存固定來源、原成功／失敗、資料摘要及發布核對。副本兩輪獨立還原後保留單份壓縮包；後續驗證在 bounded stage 按需還原。重複 builder／staging payload 核對正式安裝後退役，保留原 manifest／結果及摘要，原 gzip 不再本機還原；目前及必要上一版正式前端包保持。

## 回退

前一版 frontend `b9550a0ff83fd41352ee552f7a006126d76fae2b`、manifest `d042cdddaea9bb87f96d1d781b6cb375a8f25721dfd36aa1ce9dd5d51c2be168`、API pin `b9550a0ff83fd41352ee552f7a006126d76fae2b` 保留於 `/opt/qgroup-frontend/releases/b9550a0ff83fd41352ee552f7a006126d76fae2b-d042cdddaea9bb87`。使用固定工具的 frontend activate 及目前 API SHA 核對後僅切回靜態包；API／bot 與業務資料不動。原 release manifest／activation receipt 保全於 `/opt/qgroup-releases/group-access-actions-e2e9facbaf0e`。
