CREATE TABLE IF NOT EXISTS system_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  global_logo_url TEXT,
  global_background_url TEXT,
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO system_settings (id, global_logo_url, global_background_url)
VALUES (1, NULL, NULL)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE empresas
  ADD COLUMN IF NOT EXISTS company_logo_url TEXT,
  ADD COLUMN IF NOT EXISTS company_background_url TEXT;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'companies'
      AND table_type = 'BASE TABLE'
  ) THEN
    ALTER TABLE companies
      ADD COLUMN IF NOT EXISTS company_logo_url TEXT,
      ADD COLUMN IF NOT EXISTS company_background_url TEXT;
  END IF;
END $$;

DO $$
DECLARE
  constraint_rec RECORD;
BEGIN
  FOR constraint_rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'storage_files'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%upload_type%'
  LOOP
    EXECUTE format('ALTER TABLE storage_files DROP CONSTRAINT IF EXISTS %I', constraint_rec.conname);
  END LOOP;

  ALTER TABLE storage_files
    ADD CONSTRAINT chk_storage_files_upload_type
    CHECK (
      upload_type IN (
        'product_photo',
        'profile_picture',
        'brand_logo',
        'brand_background',
        'hr_document',
        'chat_attachment',
        'spreadsheet'
      )
    );
EXCEPTION
  WHEN undefined_table THEN
    NULL;
END $$;
