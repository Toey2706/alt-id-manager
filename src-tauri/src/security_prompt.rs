//! Pixel recognition for the English press-and-hold prompt supplied by the
//! user. No network calls, OCR, account data or reference IDs are involved.
//! Unknown layouts deliberately do not match.

const REFERENCE: &[u8] = include_bytes!("security_prompt.rgb");
const REFERENCE_WIDTH: usize = 310;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct SecurityButton {
    pub x: usize,
    pub y: usize,
    pub width: usize,
    pub height: usize,
}

fn blue(p: &[u8]) -> bool {
    // Input is BGRA. The reference button is RGB (35, 54, 121).
    p[0] > 95 && p[0] < 155 && p[1] < 95 && p[2] < 75 && i16::from(p[0]) - i16::from(p[2]) > 55
}

fn pixel(pixels: &[u8], width: usize, x: usize, y: usize) -> &[u8] {
    &pixels[(y * width + x) * 4..][..4]
}

/// Compare both the instruction and button lettering, separately from the
/// button's blue rectangle. A plain blue game button must never be sufficient.
fn lettering_matches(pixels: &[u8], width: usize, height: usize, b: SecurityButton) -> bool {
    // Browser/DPI scaling rounds rectangle edges to physical pixels. Snap to
    // 5% increments, allowing at most two pixels of edge rounding.
    let scale = (b.width as f64 / REFERENCE_WIDTH as f64 * 20.0).round() / 20.0;
    if !(0.65..=3.0).contains(&scale) || (b.height as f64 - 42.0 * scale).abs() > 3.0 * scale {
        return false;
    }
    if (b.width as f64 - 310.0 * scale).abs() > 2.0 {
        return false;
    }
    (-2..=2)
        .any(|dy| (-2..=2).any(|dx| lettering_at(pixels, width, height, b, scale, dx, dy, false)))
}

/// During a hold the button can show progress instead of its original label.
/// Watch the instruction so the mouse is released when the modal disappears.
pub(crate) fn instruction_visible(
    width: usize,
    height: usize,
    pixels: &[u8],
    b: SecurityButton,
) -> bool {
    if width.checked_mul(height).and_then(|n| n.checked_mul(4)) != Some(pixels.len()) {
        return false;
    }
    let scale = (b.width as f64 / 310.0 * 20.0).round() / 20.0;
    (-2..=2)
        .any(|dy| (-2..=2).any(|dx| lettering_at(pixels, width, height, b, scale, dx, dy, true)))
}

fn lettering_at(
    pixels: &[u8],
    width: usize,
    height: usize,
    b: SecurityButton,
    scale: f64,
    dx: i32,
    dy: i32,
    instruction_only: bool,
) -> bool {
    let origin_y = b.y as f64 - 40.0 * scale;
    if origin_y + f64::from(dy) < 0.0 || origin_y + 84.0 * scale + f64::from(dy) >= height as f64 {
        return false;
    }
    // (left, top, width, height, light letters on dark background).
    for (left, top, rw, rh, light) in [(0, 2, 270, 18, false), (99, 51, 112, 20, true)] {
        let (mut expected, mut observed, mut intersection) = (0usize, 0usize, 0usize);
        for ry in top..top + rh {
            for rx in left..left + rw {
                let i = (ry * REFERENCE_WIDTH + rx) * 3;
                let reference_light = REFERENCE[i..i + 3].iter().all(|v| *v > 180);
                let want_ink = reference_light == light;
                let x = (b.x as f64 + (rx as f64 * scale).ceil() + f64::from(dx)) as usize;
                let y = (origin_y + (ry as f64 * scale).ceil() + f64::from(dy)) as usize;
                if x >= width || y >= height {
                    return false;
                }
                let p = pixel(pixels, width, x, y);
                let is_light = p[..3].iter().all(|v| *v > 180);
                let ink = is_light == light;
                expected += usize::from(want_ink);
                observed += usize::from(ink);
                intersection += usize::from(want_ink && ink);
            }
        }
        // Dice overlap penalizes missing letters AND unrelated extra letters.
        if expected == 0 || 2 * intersection * 100 < 82 * (expected + observed) {
            return false;
        }
        if instruction_only {
            return true;
        }
    }
    true
}

pub(crate) fn find_security_button(
    width: usize,
    height: usize,
    pixels: &[u8],
) -> Option<SecurityButton> {
    let len = width.checked_mul(height)?.checked_mul(4)?;
    if width < 200 || height < 60 || pixels.len() != len {
        return None;
    }
    let mut checked = std::collections::HashSet::new();
    for y in (0..height).step_by(4) {
        let mut x = 0;
        while x < width {
            if !blue(pixel(pixels, width, x, y)) {
                x += 1;
                continue;
            }
            let start = x;
            while x < width && blue(pixel(pixels, width, x, y)) {
                x += 1;
            }
            let run = x - start;
            if run < 180 || run > 930 {
                continue;
            }
            // Away from the rounded corners and the centered white label.
            let probe_x = start + run / 8;
            let mut top = y;
            while top > 0 && blue(pixel(pixels, width, probe_x, top - 1)) {
                top -= 1;
            }
            let mut bottom = y;
            while bottom + 1 < height && blue(pixel(pixels, width, probe_x, bottom + 1)) {
                bottom += 1;
            }
            let bh = bottom - top + 1;
            if !(25..=126).contains(&bh) {
                continue;
            }
            let row = top + bh / 5;
            let mut left = probe_x;
            while left > 0 && blue(pixel(pixels, width, left - 1, row)) {
                left -= 1;
            }
            let mut right = probe_x;
            while right + 1 < width && blue(pixel(pixels, width, right + 1, row)) {
                right += 1;
            }
            let b = SecurityButton {
                x: left,
                y: top,
                width: right - left + 1,
                height: bh,
            };
            if checked.insert(b) && lettering_matches(pixels, width, height, b) {
                return Some(b);
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn screenshot(scale: f64) -> (usize, usize, Vec<u8>) {
        let (w, h) = ((600.0 * scale) as usize, (300.0 * scale) as usize);
        let mut pixels = vec![255; w * h * 4];
        for y in 0..(84.0 * scale) as usize {
            for x in 0..(310.0 * scale) as usize {
                let sx = (x as f64 / scale).floor() as usize;
                let sy = (y as f64 / scale).floor() as usize;
                let src = (sy * 310 + sx) * 3;
                let dst = (((50.0 * scale) as usize + y) * w + (100.0 * scale) as usize + x) * 4;
                pixels[dst..dst + 4].copy_from_slice(&[
                    REFERENCE[src + 2],
                    REFERENCE[src + 1],
                    REFERENCE[src],
                    255,
                ]);
            }
        }
        (w, h, pixels)
    }

    #[test]
    fn recognizes_reference_at_different_sizes_and_positions() {
        for scale in [1.0, 1.25, 1.5, 2.0] {
            let (w, h, pixels) = screenshot(scale);
            let b = find_security_button(w, h, &pixels).unwrap_or_else(|| panic!("scale {scale}"));
            assert!((b.x as f64 - 100.0 * scale).abs() <= 2.0);
            assert!((b.y as f64 - 90.0 * scale).abs() <= 2.0);
        }
    }

    #[test]
    fn rejects_blank_black_truncated_and_overflowing_images() {
        assert_eq!(
            find_security_button(600, 300, &vec![255; 600 * 300 * 4]),
            None
        );
        assert_eq!(
            find_security_button(600, 300, &vec![0; 600 * 300 * 4]),
            None
        );
        assert_eq!(find_security_button(600, 300, &[0; 8]), None);
        assert_eq!(find_security_button(usize::MAX, 100, &[]), None);
    }

    #[test]
    fn rejects_blue_buttons_without_both_matching_texts() {
        for (left, top, rw, rh, color) in [
            (0, 0, 270, 25, [255, 255, 255, 255]),
            (99, 51, 112, 20, [121, 54, 35, 255]),
        ] {
            let (w, h, mut p) = screenshot(1.0);
            for y in top..top + rh {
                for x in left..left + rw {
                    let at = ((50 + y) * w + 100 + x) * 4;
                    p[at..at + 4].copy_from_slice(&color);
                }
            }
            assert_eq!(find_security_button(w, h, &p), None);
        }
    }

    #[test]
    fn keeps_watching_instruction_while_button_displays_progress() {
        let (w, h, mut p) = screenshot(1.0);
        let b = find_security_button(w, h, &p).unwrap();
        assert!(instruction_visible(w, h, &p, b));
        for y in b.y..b.y + b.height {
            for x in b.x..b.x + b.width {
                let i = (y * w + x) * 4;
                p[i..i + 4].copy_from_slice(&[121, 54, 35, 255]);
            }
        }
        assert!(instruction_visible(w, h, &p, b));
        p.fill(255);
        assert!(!instruction_visible(w, h, &p, b));
    }
}
