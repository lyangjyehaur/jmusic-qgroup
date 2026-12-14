/** Exhaustive classification of single-group schemas 19/20. Unknown tables block migration. */
export const groupOwnedTables = [
  'activity_playlists', 'activity_song_replies', 'activity_songs', 'admin_audit', 'admin_role_history',
  'admin_user_metadata', 'anime_entries', 'anime_preferences', 'anime_related', 'anime_sharing',
  'anime_song_skills', 'anime_songs', 'anime_themes', 'appearance_actions', 'attendee_claims',
  'attendee_consents', 'attendee_payment_origins', 'attendees', 'bot_outbox', 'bot_settings',
  'bot_settings_history', 'event_access', 'event_audit', 'event_conditions', 'event_roles',
  'event_room_plans', 'events', 'finance_entries', 'finance_report_actions', 'finance_reports',
  'management_invitations', 'music_account_epochs', 'music_catalog_actions', 'music_claim_intents',
  'music_contact_history', 'music_documents', 'music_entries', 'music_entry_creations',
  'music_entry_details', 'music_field_history', 'music_legacy_erasures', 'music_legacy_identity',
  'music_legacy_profiles', 'music_ownership_history', 'music_pin_history', 'music_profile_audit',
  'music_profile_contacts', 'music_profile_creation', 'music_profile_fields', 'music_profile_receipts',
  'music_profiles', 'music_selections', 'music_shout_authors', 'music_shout_deletions', 'music_shouts',
  'notifications', 'registrations', 'roster_parties', 'settlement_code_images', 'settlement_details',
  'settlement_history', 'settlement_receipt_images', 'settlement_receipts', 'settlements', 'site_settings',
  'time_poll_ballots', 'time_poll_history', 'time_poll_options', 'time_poll_votes', 'time_polls',
  'wallpaper_config', 'wallpaper_items',
] as const;
export type GroupOwnedTable = typeof groupOwnedTables[number];
export const globalTables = [
  'account_audit', 'admin_sessions', 'anime_poster_assets', 'anime_poster_sources', 'auth_requests',
  'bot_group_ignores', 'bot_groups', 'bot_runtime', 'browser_accounts', 'browser_sessions', 'device_links',
  'erasure_applied', 'external_identities', 'external_profiles', 'external_unionids', 'image_assets',
  'login_attempts', 'migration_map', 'migration_runs', 'music_claim_attempts', 'panel_blacklist', 'panel_blacklist_history', 'panel_blocked_visits', 'personal_song_libraries',
  'personal_songs', 'privacy_consents', 'privacy_receipts', 'privacy_requests', 'qq_accounts', 'qq_attempts',
  'rebuild_schema', 'rebuild_storage', 'request_results', 'schema_migrations', 'unified_privacy_consents',
  'unified_privacy_receipts', 'user_admin_roles', 'user_payment_codes', 'users', 'visitor_sessions', 'wallpaper_assets',
] as const;
