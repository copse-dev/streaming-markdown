//! CommonMark indentation uses absolute four-column tab stops. Every
//! consumed byte is ASCII, so its offset is also a UTF-16 code unit count.
pub struct Indent {
    pub consumed: u32,
    pub col: u32,
}

pub fn indent(chunk: &[u8], mut col: u32, strip: bool) -> Indent {
    let mut consumed = 0u32;
    while (consumed as usize) < chunk.len() {
        let byte = chunk[consumed as usize];
        if strip && col >= 4 {
            break;
        }
        if byte == b'\t' {
            // Round to the last column before the next four-column stop.
            // The common checked increment still traps on u32 overflow.
            col |= 3;
        } else if byte != b' ' {
            break;
        }
        col += 1;
        consumed += 1;
    }
    Indent { consumed, col }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strip_only_the_first_stop() {
        let first = indent(b"  \t\tcode", 0, true);
        assert_eq!((first.consumed, first.col), (3, 4));
        let full = indent(b"  \t\tcode", 0, false);
        assert_eq!((full.consumed, full.col), (4, 8));
    }

    #[test]
    fn resume_after_marker_and_stop_before_unicode() {
        let first = indent(b"  ", 3, false);
        let next = indent("\té".as_bytes(), first.col, false);
        assert_eq!((next.consumed, next.col), (1, 8));
    }
}
