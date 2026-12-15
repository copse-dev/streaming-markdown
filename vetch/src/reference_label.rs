// UTF-8 multibyte bytes never look like ASCII syntax. Skipping the first
// byte after a backslash therefore has the same bracket effect as skipping
// one UTF-16 unit, including beside astral or replaced lone surrogates.
// 0: clean, 1: found a bracket, 2: trailing escape to carry across chunks.
pub fn scan_reference_brackets(bytes: &[u8], mut escaped: bool) -> u32 {
    let mut i = 0usize;
    while i < bytes.len() {
        let byte = bytes[i];
        i += 1;
        if escaped {
            escaped = false;
        } else if byte == b'\\' {
            escaped = true;
        } else if byte == b'[' || byte == b']' {
            return 1;
        }
    }
    if escaped { 2 } else { 0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn brackets_follow_escape_parity() {
        for raw in ["x[", "x]", r"\\[", r"\😀]"] {
            assert_eq!(scan_reference_brackets(raw.as_bytes(), false), 1, "{raw:?}");
        }
        for raw in ["", r"\[", r"\\\]", "\\", "😀"] {
            assert_ne!(scan_reference_brackets(raw.as_bytes(), false), 1, "{raw:?}");
        }
        assert_eq!(scan_reference_brackets(b"\\", false), 2);
        assert_eq!(scan_reference_brackets(b"]", true), 0);
    }
}
