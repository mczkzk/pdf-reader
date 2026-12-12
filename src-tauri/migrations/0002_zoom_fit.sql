-- The viewer can fit pages to the window instead of using a fixed zoom.
-- NULL: use zoom_level (1 = 100%). 'width' or 'page': fit the page that way, and zoom_level only
-- records the zoom that fitting gave last time.
ALTER TABLE reading_progress ADD COLUMN zoom_fit TEXT CHECK (zoom_fit IN ('width', 'page'));
