//! Both offsets are ASCII widths from the same point in a reference.
//! A gap can cross one LF, while a complete definition stops at that LF.
pub struct Gap {
    pub width: u32,
    pub line: u32,
    pub more: bool,
}

/// A zero line means a dirty tail, except for an empty input at EOF.
/// A second LF ends the gap before a potential title on the next block.
/// A short projection ending in whitespace needs another window.
pub fn reference_gap(input: &[u8], eof: bool) -> Gap {
    let mut width = 0u32;
    let mut line = 0u32;
    while (width as usize) < input.len() {
        let byte = input[width as usize];
        if byte == b'\n' {
            if line != 0 {
                break;
            }
            line = width + 1;
        } else if byte != b' ' && byte != b'\t' {
            break;
        }
        width += 1;
    }
    let mut more = false;
    if width as usize == input.len() {
        if !eof {
            more = true;
        } else if line == 0 {
            line = width;
        }
    }
    Gap { width, line, more }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_line_junk_and_next_line_fallback_differ() {
        let inline = reference_gap(b" \t\"title\" junk", true);
        assert_eq!((inline.width, inline.line), (2, 0));
        let next = reference_gap(b" \n \t\"title\" junk", true);
        assert_eq!((next.width, next.line), (4, 2));
        let blank = reference_gap(b"\t\n \t\n \"title\"", true);
        assert_eq!((blank.width, blank.line, blank.more), (4, 2, false));
    }

    #[test]
    fn whitespace_at_a_window_edge_is_not_eof() {
        assert!(reference_gap(&[b' '; 64], false).more);
        assert_eq!(reference_gap(&[b' '; 64], true).line, 64);
        assert_eq!(reference_gap(b"\n \t", true).line, 1);
        assert_eq!(reference_gap(b" \r\n", true).line, 0);
        assert_eq!(reference_gap(" \u{a0}".as_bytes(), false).line, 0);
    }
}
