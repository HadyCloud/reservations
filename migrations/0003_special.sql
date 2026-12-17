-- Special nights (e.g. "Open Wings"): the restaurant's custom booking button, configured in settings.special
-- (name, description, hours) by the platform admin. The restaurant adds the dates.
CREATE TABLE special_dates (
  restaurant_id INTEGER NOT NULL REFERENCES restaurants (id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  PRIMARY KEY (restaurant_id, date)
);
-- Name of the special night a booking belongs to (copied when booked), NULL for a regular booking.
ALTER TABLE reservations ADD COLUMN special TEXT;
