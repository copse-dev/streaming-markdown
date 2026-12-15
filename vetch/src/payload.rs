//! One clamped byte per UTF-16 unit. The host maps the two JS Unicode line
//! separators to CR so escaped title characters follow RegExp dot semantics.
pub struct Payload {
    pub end: u32,
    pub more: bool,
}

/// Relative end includes the closing delimiter. Zero means invalid unless
/// more bytes are needed. The caller retries a longer prefix only in that case.
pub fn payload_end(input: &[u8], title: bool, eof: bool) -> Payload {
    let mut i = 0u32;
    let mut close = 0u8;
    if input.len() != 0 {
        let b = input[0];
        if title {
            if b == b'(' {
                close = b')';
            } else if b == b'"' || b == b'\'' {
                close = b;
            }
        } else if b == b'<' {
            close = b'>';
        }
    }
    if close != 0 {
        i = 1;
    }
    let mut depth = 0u32;
    let mut escaped = false;
    let mut after_lf = false;
    let mut end = 0u32;
    while (i as usize) < input.len() {
        let b = input[i as usize];
        if title && close == 0 {
            break;
        }
        if escaped {
            if title && (b == b'\n' || b == b'\r') {
                break;
            }
            escaped = false;
        } else if b == b'\\' {
            escaped = true;
            after_lf = false;
        } else if close != 0 {
            if b == close {
                end = i + 1;
                break;
            }
            if b == b'\n' {
                if !title || after_lf {
                    break;
                }
                after_lf = true;
            } else if b != b' ' && b != b'\t' {
                if close == b')' && b == b'(' {
                    break;
                }
                after_lf = false;
            }
        } else if b == b'(' {
            depth += 1;
        } else if b == b')' {
            if depth == 0 {
                end = i;
                break;
            }
            depth -= 1;
        } else if b == b' ' || b == b'\n' || b == b'\t' {
            if depth == 0 {
                end = i;
            }
            break;
        }
        i += 1;
    }
    let mut more = false;
    if (i as usize) == input.len() {
        // The shipping parser accepts bare open parentheses and a trailing
        // backslash at EOF, even though whitespace inside open parens fails.
        if !eof {
            more = true;
        } else if close == 0 {
            end = i;
        }
    }
    Payload { end, more }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn destinations_keep_the_original_eof_rule() {
        assert!(payload_end(b"/a(b", false, false).more);
        assert_eq!(payload_end(b"/a(b", false, true).end, 4);
        assert_eq!(payload_end(b"/a(b ", false, false).end, 0);
        assert_eq!(payload_end(b"/a(b))", false, true).end, 5);
        assert_eq!(payload_end(b"a\\", false, true).end, 2);
        assert_eq!(payload_end(b"<x\\> y>", false, true).end, 7);
        assert_eq!(payload_end(b"<x\ny>", false, true).end, 0);
        assert_eq!(payload_end(b"<x\\\ny>", false, true).end, 6);
    }

    #[test]
    fn title_delimiters_escapes_and_blank_lines() {
        assert!(payload_end(b"\"a\\", true, false).more);
        assert_eq!(payload_end(b"\"a\\\"b\"", true, true).end, 6);
        assert_eq!(payload_end(b"'a\n b' x", true, false).end, 6);
        assert_eq!(payload_end(b"(a\\(b)", true, true).end, 6);
        for text in [
            "(a(b)",
            "\"a\n \t\nb\"",
            "'a\\\nb'",
            "'a\\\rb'",
            "\"a",
            "word",
        ] {
            assert_eq!(payload_end(text.as_bytes(), true, true).end, 0);
        }
    }
}
