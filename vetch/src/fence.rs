//! Fence recognition. Marker offsets precede any non-ASCII text and are
//! therefore also UTF-16 offsets. The caller maps non-space JS whitespace to
//! tab, except LF (which ends the info string).
pub struct Fence {
    pub start: u32,
    pub width: u32,
    pub closing: bool,
}

pub fn classify_fence(line: &[u8]) -> Fence {
    let invalid = Fence {
        start: 0,
        width: 0,
        closing: false,
    };
    let mut i = 0u32;
    while (i as usize) < line.len() && i < 3 && line[i as usize] == b' ' {
        i += 1;
    }
    if (i as usize) >= line.len() {
        return invalid;
    }
    let start = i;
    let marker = line[i as usize];
    if !matches!(marker, b'`' | b'~') {
        return invalid;
    }
    while (i as usize) < line.len() && line[i as usize] == marker {
        i += 1;
    }
    let width = i - start;
    if width < 3 {
        return invalid;
    }
    let mut closing = true;
    let mut newline = false;
    while (i as usize) < line.len() {
        let b = line[i as usize];
        if b == b'\n' {
            newline = true;
        } else if b != b' ' && b != b'\t' {
            if newline || (b == b'`' && marker == b'`') {
                break;
            }
            closing = false;
        }
        i += 1;
    }
    // A break leaves the invalidating byte unconsumed.
    if (i as usize) < line.len() {
        return invalid;
    }
    Fence {
        start,
        width,
        closing,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_fence_rules() {
        let open = classify_fence(b"   ~~~~js `meta`");
        assert_eq!((open.start, open.width, open.closing), (3, 4, false));
        assert!(classify_fence(b"```` \t\n\t").closing);
        assert_eq!(classify_fence(b"```js `meta`").width, 0);
        assert_eq!(classify_fence(b"    ~~~").width, 0);
        assert_eq!(classify_fence(b"~~~\ninfo").width, 0);
    }
}
