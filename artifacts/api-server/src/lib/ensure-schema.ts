import { pool } from "@workspace/db";

/**
 * Replit Publish / older deploys can miss drizzle push. These helpers
 * are idempotent and run on every boot so missing columns/tables do
 * not 500 live traffic.
 */
export async function ensureBlockedDatesContactColumns(): Promise<void> {
  await pool.query(`
    ALTER TABLE blocked_dates
      ADD COLUMN IF NOT EXISTS name text,
      ADD COLUMN IF NOT EXISTS surname text,
      ADD COLUMN IF NOT EXISTS phone text,
      ADD COLUMN IF NOT EXISTS vehicle text
  `);
}

export async function ensureBookingPhotosTable(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS booking_photos (
      id serial PRIMARY KEY,
      booking_id integer NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      mime text NOT NULL,
      data bytea NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS booking_photos_booking_id_idx
      ON booking_photos (booking_id)
  `);
}

export async function ensurePickupWorkflow(): Promise<void> {
  await pool.query(`
    ALTER TABLE bookings
      ADD COLUMN IF NOT EXISTS in_progress_at timestamptz,
      ADD COLUMN IF NOT EXISTS ready_at timestamptz,
      ADD COLUMN IF NOT EXISTS pickup_at timestamptz,
      ADD COLUMN IF NOT EXISTS completed_at timestamptz,
      ADD COLUMN IF NOT EXISTS detail_duration_minutes integer
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS shop_settings (
      id integer PRIMARY KEY DEFAULT 1,
      business_name text NOT NULL DEFAULT 'Apex Detailing',
      business_phone text NOT NULL DEFAULT '(417) 527-6165',
      review_link text NOT NULL DEFAULT 'https://g.page/r/CQphdJbRExhREAE/review',
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    INSERT INTO shop_settings (id, review_link)
    VALUES (1, 'https://g.page/r/CQphdJbRExhREAE/review')
    ON CONFLICT (id) DO NOTHING
  `);
  await pool.query(`
    UPDATE shop_settings
    SET review_link = 'https://g.page/r/CQphdJbRExhREAE/review'
    WHERE id = 1 AND (review_link IS NULL OR review_link = '')
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS notification_templates (
      key text PRIMARY KEY,
      name text NOT NULL,
      sms_body text NOT NULL,
      email_subject text NOT NULL,
      email_body text NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS communications (
      id serial PRIMARY KEY,
      booking_id integer NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      customer_email text NOT NULL DEFAULT '',
      message_type text NOT NULL,
      channel text NOT NULL,
      direction text NOT NULL DEFAULT 'outbound',
      body text NOT NULL DEFAULT '',
      status text NOT NULL DEFAULT 'pending',
      provider_message_id text,
      error text,
      scheduled_at timestamptz,
      sent_at timestamptz,
      delivered_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS communications_booking_id_idx
      ON communications (booking_id)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS communications_scheduled_idx
      ON communications (status, scheduled_at)
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS appointment_events (
      id serial PRIMARY KEY,
      booking_id integer NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      occurred_at timestamptz NOT NULL DEFAULT now(),
      actor text NOT NULL,
      action text NOT NULL,
      channel text,
      status text,
      detail text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS appointment_events_booking_id_idx
      ON appointment_events (booking_id)
  `);
}

export async function ensureInvoiceTables(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS invoice_clients (
      id serial PRIMARY KEY,
      label text NOT NULL,
      bill_to text NOT NULL DEFAULT '',
      phone text NOT NULL DEFAULT '',
      email text NOT NULL DEFAULT '',
      notes text NOT NULL DEFAULT '',
      sheets_webhook text NOT NULL DEFAULT '',
      next_number integer NOT NULL DEFAULT 20,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    ALTER TABLE invoice_clients
      ADD COLUMN IF NOT EXISTS sheets_webhook text NOT NULL DEFAULT ''
  `);
  await pool.query(`
    ALTER TABLE invoice_clients
      ADD COLUMN IF NOT EXISTS next_number integer NOT NULL DEFAULT 20
  `);
  await pool.query(`
    UPDATE invoice_clients c
    SET next_number = GREATEST(
      c.next_number,
      20,
      COALESCE((SELECT MAX(i.invoice_no) + 1 FROM invoices i WHERE i.client_id = c.id), 20)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS invoice_draft_lines (
      id serial PRIMARY KEY,
      client_id integer NOT NULL REFERENCES invoice_clients(id) ON DELETE CASCADE,
      date_label text NOT NULL DEFAULT '',
      description text NOT NULL,
      hours_label text NOT NULL DEFAULT '',
      rate_cents integer NOT NULL,
      sort_order integer NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS invoice_draft_lines_client_id_idx
      ON invoice_draft_lines (client_id)
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS invoices (
      id serial PRIMARY KEY,
      client_id integer NOT NULL REFERENCES invoice_clients(id) ON DELETE CASCADE,
      invoice_no integer NOT NULL,
      invoice_date text NOT NULL,
      sheet_tab_name text NOT NULL DEFAULT '',
      sheet_url text,
      sheet_webhook text NOT NULL DEFAULT '',
      grand_total_cents integer NOT NULL,
      snapshot jsonb NOT NULL,
      filename text NOT NULL,
      xlsx bytea NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS invoices_client_id_idx
      ON invoices (client_id)
  `);
  await pool.query(`
    ALTER TABLE invoices
      ADD COLUMN IF NOT EXISTS sheet_webhook text NOT NULL DEFAULT ''
  `);
  await pool.query(`
    ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_invoice_no_unique
  `);
  await pool.query(`
    ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_invoice_no_key
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS invoices_client_invoice_no_uidx
      ON invoices (client_id, invoice_no)
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS invoice_settings (
      id integer PRIMARY KEY DEFAULT 1,
      from_name text NOT NULL DEFAULT 'Michail Gurov',
      from_address text NOT NULL DEFAULT '1114 E Lakota st, Nixa, MO 65714',
      phone text NOT NULL DEFAULT '(417) 527-6165',
      tax_id text NOT NULL DEFAULT '84-4805066',
      account_info text NOT NULL DEFAULT 'BANK AGCU 286582740 : 1900023943007, Michail Gurov',
      sheets_webhook text NOT NULL DEFAULT '',
      next_number integer NOT NULL DEFAULT 20,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    INSERT INTO invoice_settings (id, next_number)
    VALUES (1, 20)
    ON CONFLICT (id) DO NOTHING
  `);
  await pool.query(`
    UPDATE invoice_settings
    SET next_number = 20
    WHERE id = 1 AND next_number < 20
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS site_assets (
      key text PRIMARY KEY,
      mime text NOT NULL DEFAULT 'image/png',
      data bytea NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  const { ensureInvoiceLogosInDb } = await import("./invoice-logo");
  await ensureInvoiceLogosInDb();
}
