//! Each input byte represents one JS code unit, clamped at 255. Only
//! ASCII backticks are significant. Return offsets into the original text.
pub struct CodeSpan {
    pub open: u32,
    pub width: u32,
    pub close: u32,
}

/// A zero width means no opener. A zero close means no matching run
/// (a closer must always start strictly after its opener).
pub fn code_span(input: &[u8], mut from: u32) -> CodeSpan {
    let mut open = 0;
    let mut width = 0;
    let mut close = 0;
    while (from as usize) < input.len() {
        if input[from as usize] == b'`' {
            let start = from;
            from += 1;
            while (from as usize) < input.len() {
                if input[from as usize] != b'`' {
                    break;
                }
                from += 1;
            }
            let run = from - start;
            if width == 0 {
                open = start;
                width = run;
            } else if width == run {
                close = start;
                break;
            }
        } else {
            from += 1;
        }
    }
    CodeSpan { open, width, close }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_whole_equal_run_closes() {
        let span = code_span(b"a``x`y```z\n``", 0);
        assert_eq!((span.open, span.width, span.close), (1, 2, 11));
        let interior = code_span(b"```x``", 1);
        assert_eq!((interior.open, interior.width, interior.close), (1, 2, 4));
    }

    #[test]
    fn empty_open_and_absent_are_distinct() {
        assert_eq!(code_span(b"", 0).width, 0);
        assert_eq!(code_span(b"abc", 0).width, 0);
        assert_eq!(code_span(b"`abc`", u32::MAX).width, 0);
        let open = code_span(b"``x```", 0);
        assert_eq!((open.open, open.width, open.close), (0, 2, 0));
    }
}
