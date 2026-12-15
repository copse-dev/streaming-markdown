//! Strict CommonMark marker prefix. The caller provides at most 14 UTF-16
//! units encoded as UTF-8. Only ASCII is consumed, so end is a code-unit index.
pub struct ListMarker {
    pub end: u32,
    pub delimiter: u32,
    pub number: u32,
}

pub fn list_marker(prefix: &[u8]) -> ListMarker {
    let mut i = 0u32;
    let len = prefix.len();
    while i < 3 && (i as usize) < len && prefix[i as usize] == b' ' {
        i += 1;
    }
    let mut number = 0u32;
    let mut digits = 0u32;
    while (i as usize) < len && digits < 9 {
        let byte = prefix[i as usize];
        if byte < b'0' || byte > b'9' {
            break;
        }
        number = number * 10 + (byte as u32 - 48);
        digits += 1;
        i += 1;
    }
    let mut end = 0u32;
    let mut delimiter = 0u32;
    if (i as usize) < len {
        let byte = prefix[i as usize];
        let allowed = if digits != 0 {
            byte == b'.' || byte == b')'
        } else {
            byte == b'-' || byte == b'*' || byte == b'+'
        };
        if allowed {
            i += 1;
            if (i as usize) == len || prefix[i as usize] == b' ' || prefix[i as usize] == b'\t' {
                end = i;
                delimiter = byte as u32;
            }
        }
    }
    ListMarker { end, delimiter, number }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marker_grammar_for_ordered_and_bullet_items() {
        let m = list_marker(b"   999999999)\t");
        assert_eq!((m.end, m.delimiter, m.number), (13, 41, 999999999));
        let m = list_marker(b" +");
        assert_eq!((m.end, m.delimiter, m.number), (2, 43, 0));
        for prefix in [b"0000000000.".as_slice(), b"    -", b"-\n", "1.\u{a0}".as_bytes(), b"7-"] {
            assert_eq!(list_marker(prefix).delimiter, 0);
        }
    }
}
