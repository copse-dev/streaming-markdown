//! Classify a line after the host has skipped at most three ASCII spaces.
pub fn thematic_break(line: &[u8]) -> bool {
    if line.len() < 3 {
        return false;
    }
    let marker = line[0];
    if marker != b'-' && marker != b'*' && marker != b'_' {
        return false;
    }
    let mut count = 0u32;
    let mut offset = 0u32;
    while (offset as usize) < line.len() {
        let byte = line[offset as usize];
        if byte == marker {
            if count < 3 {
                count += 1;
            }
        } else if byte != b' ' && byte != b'\t' {
            return false;
        }
        offset += 1;
    }
    count == 3
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_same_marker_and_ascii_whitespace() {
        for yes in [b"---".as_slice(), b"* \t* * \t", b"____"] {
            assert!(thematic_break(yes));
        }
        for no in [b"--".as_slice(), b"-*_", b"- --\r", b" - - -", "---\u{a0}".as_bytes()] {
            assert!(!thematic_break(no));
        }
    }
}
