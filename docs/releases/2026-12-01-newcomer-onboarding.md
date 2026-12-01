# 新人引導與官方 bot 入口

本次發布範圍為 `both`：新增網站 `/welcome` 新人引導頁，並把官方 bot Markdown 與 keyboard 的成分入口改為該頁。共用 `packages/domain` 的 bot 內容已變更，獨立前端工具也拒絕把新前端標記為與舊 API 相容，因此 web API、獨立 frontend 與唯一正式 bot 於 2026-12-01 13:40（Asia/Taipei）完成成套切換。schema、outbox 格式與群設定語意不變，沒有資料遷移。

## 行為

- 未登入使用者開啟 `/welcome` 時先登入並返回原頁。
- 已登入但尚未保存成分時，只提供「開始／繼續填寫成分」；保存至少一個音樂詞條後才顯示「查看群友成分」。
- 已保存成分但有未保存修改時，明確提示群友仍看到上次保存內容；編輯頁可回到新人引導。
- 官方 bot 歡迎 Markdown 維持簡體中文，三個入口為「查看活动并报名」「发起活动」「填写成分后查看群友」；第三個 keyboard 按鈕為「填写成分」，指向 `/welcome`，不再把未填寫新人直接送到 `/people`。
- 沒有新增宣傳、口號或裝飾性文案。

## 來源與正式版本

功能來源為 `86b705445e98059e579137a26220e1ebb58a287d`，tree `be3ebccb092db2278f4f10b3e3f81ae839a8d527`。提交已先整合並推送至 git.dan.tw 與 GitHub 的 `main`，兩端 SHA 相同；乾淨工作目錄的 `deploy/check_release_source.py` 通過後，只從該完整提交封存、建置與發布。

| 項目 | 發布前 | 發布後 |
| --- | --- | --- |
| web API | `5bd82112408e3404cf495799430ea5b76c76d4fd`／`sha256:dcea2dee3acf0c2cd6fe1cae36be9ed78b7f2cdba5d13db45f7b5316b6a252e1` | `86b705445e98059e579137a26220e1ebb58a287d`／`sha256:b5396714d56e4fb7ff7efc262e58ba90875a2bac19477fbf0bb6c56eff338514` |
| 官方 bot | `c926fb07c57e677103db30c23e99848eda36c4f9`／`sha256:8882e2e785f3924ce5650f95fc0db68aaec8219b713fde5e1b6c8cb938ff5980` | 同上新版來源與映像 |
| 獨立前端 | `5bd82112408e3404cf495799430ea5b76c76d4fd-b468ba320937d91f` | `86b705445e98059e579137a26220e1ebb58a287d-64f4a594e9987fa7` |

新版 web 容器為 `762eff8f7162abab75b7bcd4a633a9bcc8b38c7fcbae24cb763914238263608b`，bot 容器為 `b6fbfd56c0d6711eae14aa219d5c8c4449b3a1ae0afd0ad2e1e101d8a1b124f3`；兩者均為候選 image ID、healthy、restart count 0。前端 build ID 為 `652613bb31a3739c1620a21b5bddd5f07d10448d7ca06a0c6650afb77f797c41`，manifest SHA-256 為 `64f4a594e9987fa7868f71ed269b24233e59305936ecdb2dfcbe8b5ede8cc447`。

映像 tar SHA-256 為 `ba99f3ec8e321bdbccdd5d07d21c8dfc95977c2d41e8b70c5109e98b672eb7bd`；來源 context tar 為 `2f2b32ee3f8059055afa73201cfd2afcfe6d75487cde69eddb6ce1e03061b6d3`；前端 archive 為 `d6356c79c9dec9031b2c0c2b2e922927b8d33d4b232115e0045e5c1d77baca3b`。server2 載入後核對 image ID、linux/amd64、非 root 使用者與完整來源標籤。context tar 解包顯示 macOS provenance xattr 警告，但三個傳輸摘要、前端逐檔驗證及最終 image ID 均一致。

## 驗證與切換

- TypeScript 型別、完整建置、bot dispatch／worker、新人頁元件、Python bot 群組測試與完整瀏覽器 UI fixture 通過。較大批次中的既有單項逾時及舊契約斷言已分別重跑或確認與本功能無關，沒有放寬新功能斷言。
- 2026-12-01 13:10（Asia/Taipei）擷取並清理的正式一致性副本包含 26 場活動、148 筆報名與 68 個帳號；桌面及 390px 手機預覽、已保存／未保存狀態、返回引導與零 console error 均通過。副本不含正式憑證、待送工作或外部投遞。
- 發布鎖內先停止唯一 bot，確認 `sending=0`，再停止 web。候選 web 正確拒絕掛載仍綁定舊 API 的前端，因此在 bot 保持停止時，用核准工具離線原子切換完整前端，再重新建立 web；API 啟動後以本機版本端點完成第二次在線驗證並更新 runtime manifest。舊、新 bot 從未同時運行。
- `/api/v2/version` 與 `/frontend-version.json` 均回報核准 SHA；本機與正式 HTTPS `/welcome` 都為 200，`assets/newcomer-BrgVrWkt.js` 可取。web 與 bot 日誌沒有 error、fatal、traceback 或 rejected。
- 新 bot 啟動後取得 gateway READY、heartbeat ACK 並持續完成通知 poll。正式設定維持 revision 7、Markdown 與 keyboard 均開啟；兩個已配置群中只有正式廣播群開啟歡迎，mention 保持開啟。
- schema 維持 18，SQLite 完整性為 `ok`、外鍵錯誤 0；outbox 維持 pending 11、sent 188、skipped 12、sending 0，沒有重置或重播既有工作。
- 發布前備份為 `/var/backups/qgroup-unified/kanban-20261201-053232-408055.complete.json`，marker SHA-256 `970a39be3831bbe71f900aa98fd61aedc329307e29965bcd5a728fa8427f4865`；發布後為 `/var/backups/qgroup-unified/kanban-20261201-054005-316432.complete.json`，marker SHA-256 `2ee2a5fc6d9076a8756d839a58c1cd1865380957cccfd3b9c8b10e7930dbbf80`。兩份刪除權威與 checkpoint 摘要一致，備份 timer 保持 active。
- 正式環境沒有偽造真人入群或向真實群發測試歡迎消息，因此不宣稱本輪已有真實新人投遞回執。

實際版本組合、服務與前端指標、備份及回退點已寫入 `/opt/qgroup/release-manifest.json`；受限發布產物與切換前後 inspect 保留於 `/opt/qgroup-releases/newcomer-onboarding-20261201-86b7054`。

## 回退

回退前先取得同一部署鎖、確認沒有後續發布並新增完整備份；停止 bot 後，恢復保存的 `runtime.env.before` 與 release manifest，web 指回 `sha256:dcea2dee3acf0c2cd6fe1cae36be9ed78b7f2cdba5d13db45f7b5316b6a252e1`，bot 指回 `sha256:8882e2e785f3924ce5650f95fc0db68aaec8219b713fde5e1b6c8cb938ff5980`，前端切回 `releases/5bd82112408e3404cf495799430ea5b76c76d4fd-b468ba320937d91f`。先驗證舊 web 與前端綁定，再啟動唯一 bot 並要求新的健康、READY、ACK 與 poll。schema 與資料契約沒有變更；不得用舊備份覆蓋發布後的正式資料、刪除權威或 checkpoint。

## 空成分檔案判定修正

2026-12-01 14:04（Asia/Taipei）完成純 `web (frontend)` 修正。登入或其他成分相關流程可能先建立沒有任何選擇的空檔案；原新人頁只檢查檔案物件是否存在，因而把空檔案誤判為「成分已保存」。新版改為要求服務端已保存的 `selections` 至少一項；本機尚未保存的草稿不會被當成已完成，既有非空成分則維持原流程。

修正來源為 `2431edda336b752e3f6c9fcb2f007c1bc3d640f9`，已雙推 `main`。正式一致性副本共有 68 個帳號、59 個有效成分檔案，其中 4 個為零選擇空檔案、55 個至少有一項選擇；回歸測試涵蓋 `null`、空檔案及非空檔案。新人元件 4 項、TypeScript 型別與正式前端建置通過。

前端 release 為 `2431edda336b752e3f6c9fcb2f007c1bc3d640f9-0c134aad48dfc1d4`，build ID `8c36e5992f13116b880ac86fc1ab238bb393ce1db8cb9b2fea9c1a15e5abd3c2`，manifest SHA-256 `0c134aad48dfc1d494b70c07696f6ef89cc5d8d719585f6bd77e048c9e501d81`，archive SHA-256 `00e31f85ec1f30effa081a145890afb4ed29d44e27fca3d18eff6ff062e4b80a`。API 保持 `86b705445e98059e579137a26220e1ebb58a287d`；web 與 bot 容器 ID、映像、啟動時間、restart count 均未變且保持 healthy。正式本機與 HTTPS `/welcome` 均為 200，新 `assets/newcomer-DcZ8I7yq.js` 可取。

本次沒有修改資料、schema、outbox、bot 或群設定，也沒有重啟容器，因此沒有建立新的業務資料備份。切換前後指標與 runtime manifest 保留於 `/opt/qgroup-releases/newcomer-empty-profile-fix-20261201-2431edd`。需要回退時只將前端切回 `releases/86b705445e98059e579137a26220e1ebb58a287d-64f4a594e9987fa7`；API、bot 與資料庫不跟隨回退。
