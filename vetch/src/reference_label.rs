// One byte per UTF-16 unit. Only ASCII brackets and backslashes matter.
// A nonzero end is the first matching delimiter's exclusive window offset.
// Until then, carry depth and escape parity into the next window.
#[cfg_attr(test, derive(Debug, PartialEq))]
pub struct Brackets {
    pub end: u32,
    pub depth: u32,
    pub escaped: bool,
}

// Start at depth one just after '[' to find its matching ']'. At depth
// zero the caller is validating raw label content, so either bracket ends
// the search. Valid host depth is bounded by the original JS string length.
pub fn scan_reference_brackets(bytes: &[u8], mut depth: u32, mut escaped: bool) -> Brackets {
    let mut i = 0u32;
    let mut end = 0u32;
    while (i as usize) < bytes.len() {
        let byte = bytes[i as usize];
        i += 1;
        if escaped {
            escaped = false;
        } else if byte == b'\\' {
            escaped = true;
        } else if byte == b'[' {
            if depth == 0 {
                end = i;
                break;
            }
            depth += 1;
        } else if byte == b']' {
            if depth != 0 {
                depth -= 1;
            }
            if depth == 0 {
                end = i;
                break;
            }
        }
    }
    Brackets {
        end,
        depth,
        escaped,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_or_balance() {
        for raw in ["x[", "x]", r"\\[", r"\😀]"] {
            assert_ne!(
                scan_reference_brackets(raw.as_bytes(), 0, false).end,
                0,
                "{raw:?}"
            );
        }
        for raw in ["", r"\[", r"\\\]", "\\", "😀"] {
            assert_eq!(
                scan_reference_brackets(raw.as_bytes(), 0, false).end,
                0,
                "{raw:?}"
            );
        }
        assert_eq!(scan_reference_brackets(b"[]]tail", 1, false).end, 3);
        assert_eq!(scan_reference_brackets(b"[]]tail", 0, false).end, 1);
        assert_eq!(
            scan_reference_brackets(b"\\", 1, false),
            Brackets {
                end: 0,
                depth: 1,
                escaped: true
            }
        );
        assert_eq!(scan_reference_brackets(b"]]", 1, true).end, 2);
    }

    #[test]
    fn every_split_preserves_nested_and_escaped_brackets() {
        for bytes in [
            &b"[]]tail"[..],
            br"[\]]]",
            br"\\[x]]",
            br"\\\[]",
            br"[incomplete\",
            br"[[a][]]]",
        ] {
            for depth in 0..=2 {
                for escaped in [false, true] {
                    let expected = scan_reference_brackets(bytes, depth, escaped);
                    for i in 0..=bytes.len() {
                        let mut state = scan_reference_brackets(&bytes[..i], depth, escaped);
                        if state.end == 0 {
                            state =
                                scan_reference_brackets(&bytes[i..], state.depth, state.escaped);
                            if state.end != 0 {
                                state.end += i as u32;
                            }
                        }
                        assert_eq!(state, expected, "split at {i} in {bytes:?}");
                    }
                }
            }
        }
    }
}
