//! Noticing that the page was turned, from the pictures alone.

/// Enough to tell pages apart, and quick to compare twice a second.
const COLUMNS: usize = 256;
const ROWS: usize = 160;
/// How much brighter or darker (of 255) a spot must be to count as changed.
const SPOT: u8 = 24;
/// The share of changed spots, in thousandths, from which the picture counts as changed. Turning
/// a page changed 165 to 296 of a thousand; a page left alone at most 9 (measured).
const CHANGED: usize = 10;

/// A small gray copy of a picture. The picture itself need not be kept to compare with.
#[derive(Clone)]
pub struct Sketch(Vec<u8>);

impl Sketch {
    /// From pixels of four bytes, blue, green, red and one unused, in rows of `stride` bytes.
    pub fn new(pixels: &[u8], width: usize, height: usize, stride: usize) -> Self {
        let mut spots = Vec::with_capacity(COLUMNS * ROWS);
        for row in 0..ROWS {
            let (top, bottom) = (row * height / ROWS, (row + 1) * height / ROWS);
            for column in 0..COLUMNS {
                let (left, right) = (column * width / COLUMNS, (column + 1) * width / COLUMNS);
                let (mut sum, mut count) = (0usize, 0usize);
                for y in top..bottom {
                    let line = &pixels[y * stride + left * 4..y * stride + right * 4];
                    for pixel in line.as_chunks::<4>().0 {
                        sum +=
                            usize::from(pixel[0]) + usize::from(pixel[1]) + usize::from(pixel[2]);
                        count += 3;
                    }
                }
                spots.push(sum.checked_div(count).unwrap_or(0) as u8);
            }
        }
        Self(spots)
    }

    fn differs(&self, other: &Self) -> bool {
        let changed = self
            .0
            .iter()
            .zip(&other.0)
            .filter(|(a, b)| a.abs_diff(**b) > SPOT)
            .count();
        changed * 1000 >= CHANGED * self.0.len()
    }
}

/// Follows the pictures as they come.
#[derive(Default)]
pub struct Turns {
    last: Option<Sketch>,
    moving: bool,
}

impl Turns {
    /// Takes the next picture (`None`: word that nothing changed). `true` once a changed picture
    /// has come to rest, so a page is not read in the middle of being turned.
    pub fn next(&mut self, picture: Option<Sketch>) -> bool {
        if let Some(picture) = picture {
            let changed = self
                .last
                .as_ref()
                .is_some_and(|last| last.differs(&picture));
            self.last = Some(picture);
            if changed {
                self.moving = true;
                return false;
            }
        }
        std::mem::take(&mut self.moving)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const WIDTH: usize = 600;
    const HEIGHT: usize = 400;
    // Rows of pixels are often padded.
    const STRIDE: usize = WIDTH * 4 + 32;

    /// A white picture with its first `dark_rows` rows black.
    fn picture(dark_rows: usize) -> Option<Sketch> {
        let mut pixels = vec![255; STRIDE * HEIGHT];
        pixels[..STRIDE * dark_rows].fill(0);
        Some(Sketch::new(&pixels, WIDTH, HEIGHT, STRIDE))
    }

    #[test]
    fn a_turn_is_told_once_after_it_came_to_rest() {
        let mut turns = Turns::default();
        assert!(!turns.next(picture(0)));
        assert!(!turns.next(picture(0)));
        assert!(!turns.next(picture(100)));
        assert!(!turns.next(picture(200)));
        assert!(turns.next(picture(200)));
        assert!(!turns.next(picture(200)));
    }

    #[test]
    fn word_that_nothing_changed_also_means_it_came_to_rest() {
        let mut turns = Turns::default();
        turns.next(picture(0));
        turns.next(picture(100));
        assert!(turns.next(None));
        assert!(!turns.next(None));
    }

    #[test]
    fn a_tiny_change_is_not_a_turn() {
        let mut turns = Turns::default();
        turns.next(picture(0));
        turns.next(picture(2));
        assert!(!turns.next(picture(2)));
    }

    #[test]
    fn a_picture_smaller_than_the_sketch_is_fine() {
        let pixels = [255; 4 * 10 * 10];
        let sketch = Sketch::new(&pixels, 10, 10, 40);
        assert_eq!(sketch.0.len(), COLUMNS * ROWS);
    }
}
