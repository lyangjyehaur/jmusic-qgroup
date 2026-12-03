"""Fixed failure codes; never serialize upstream responses or exception text."""
MESSAGES = {
    "upstream_rate_limited": "音樂平台暫時限制讀取，請稍後重試。",
    "upstream_blocked": "平台要求登入或限制讀取，請核對公開分享與地區。",
    "upstream_changed": "音樂平台資料格式改變，請聯絡管理者或改用自訂歌曲。",
    "upstream_error": "音樂平台暫時無法讀取，請稍後重試。",
    "upstream_timeout": "音樂平台回應逾時，請稍後重試或使用較小的歌單。",
    "upstream_connection": "暫時無法連線至音樂平台，請稍後重試。",
    "upstream_too_large": "平台回應過大，請使用較小的公開歌單。",
    "relay_unavailable": "Spotify 轉送服務暫時無法連線，請稍後重試。",
    "relay_auth": "Spotify 轉送服務授權異常，請聯絡管理者。",
    "relay_busy": "Spotify 轉送服務忙碌中，請稍後重試。",
    "relay_timeout": "Spotify 轉送服務回應逾時，請稍後重試。",
    "relay_protocol": "Spotify 轉送回應格式異常，請聯絡管理者。",
    "relay_upstream": "Spotify 出口暫時無法取得平台資料，請稍後重試。",
    "playlist_not_found": "歌單不存在或未公開，請核對分享設定與地區。",
}


class ParseError(ValueError):
    def __init__(self, code, message=None, status=422):
        self.code, self.message, self.status = code, message or MESSAGES.get(code, MESSAGES["upstream_error"]), status
        super().__init__(self.message)
