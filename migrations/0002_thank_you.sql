-- Day-after thank-you email (with the restaurant's Google review link).
-- thanked_at: when the email went out, so that it is never sent twice.
ALTER TABLE reservations ADD COLUMN thanked_at TEXT;
-- The customer clicked "Ne plus recevoir ces emails" (booking confirmations still go out).
ALTER TABLE customers ADD COLUMN email_opt_out INTEGER NOT NULL DEFAULT 0;
