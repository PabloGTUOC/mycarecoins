-- User language and time zone (LG-3)
-- Recipient's preferred language and IANA time zone for push notifications and emails.

ALTER TABLE users ADD COLUMN IF NOT EXISTS language TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS time_zone TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_language_check'
  ) THEN
    ALTER TABLE users ADD CONSTRAINT users_language_check CHECK (language IN ('en', 'es', 'fr', 'de'));
  END IF;
END $$;
