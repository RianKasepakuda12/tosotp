-- ==================== TABEL PANEL ====================
CREATE TABLE IF NOT EXISTS panels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    auth_type TEXT DEFAULT 'query',
    api_key TEXT,
    provider_type TEXT DEFAULT 'thirdwave',
    enabled INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- ==================== TABEL GRUP TELEGRAM ====================
CREATE TABLE IF NOT EXISTS groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id TEXT NOT NULL UNIQUE,
    group_type TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- ==================== RIWAYAT HEALTH CHECK ====================
CREATE TABLE IF NOT EXISTS panel_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    panel_id INTEGER NOT NULL,
    status TEXT NOT NULL,
    checked_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (panel_id) REFERENCES panels(id)
);

-- ==================== SESSION BOT ====================
CREATE TABLE IF NOT EXISTS bot_sessions (
    user_id TEXT PRIMARY KEY,
    data TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- ==================== PENGATURAN (LINK PANEL/CHANNEL, DLL) ====================
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
);

-- ==================== ANTI-DUPLIKAT SMS ====================
CREATE TABLE IF NOT EXISTS seen_sms (
    sms_id TEXT PRIMARY KEY,
    panel_id INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- ==================== INDEX ====================
CREATE INDEX IF NOT EXISTS idx_panels_enabled
ON panels(enabled);

CREATE INDEX IF NOT EXISTS idx_panel_checks_panel
ON panel_checks(panel_id);

CREATE INDEX IF NOT EXISTS idx_groups_type
ON groups(group_type);

CREATE INDEX IF NOT EXISTS idx_seen_sms_panel
ON seen_sms(panel_id);
