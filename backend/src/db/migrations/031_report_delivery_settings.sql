-- Migration 031: Automatic and on-demand executive report delivery settings (idempotent)

CREATE TABLE IF NOT EXISTS report_delivery_settings (
  settings_id INT PRIMARY KEY DEFAULT 1 CHECK (settings_id = 1),
  recipients TEXT NOT NULL DEFAULT '',
  whatsapp_phone TEXT NOT NULL DEFAULT '',
  daily_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  daily_time TEXT NOT NULL DEFAULT '17:00',
  weekly_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  weekly_day INT NOT NULL DEFAULT 5 CHECK (weekly_day BETWEEN 1 AND 7),
  weekly_time TEXT NOT NULL DEFAULT '17:00',
  last_daily_sent_date TEXT,
  last_weekly_sent_key TEXT,
  last_sent_at TIMESTAMPTZ,
  last_error TEXT,
  updated_by BIGINT REFERENCES users(user_id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_report_delivery_settings_updated_by
  ON report_delivery_settings (updated_by);

INSERT INTO report_delivery_settings (settings_id)
VALUES (1)
ON CONFLICT (settings_id) DO NOTHING;
