// UTF-8 multibyte bytes never look like ASCII syntax. Skipping the first
// byte after a backslash therefore has the same bracket effect as skipping
// one UTF-16 unit, including beside astral or replaced lone surrogates.
// 0: clean, 1: found a bracket, 2: trailing escape, 3: invalid byte length.
pub fn scan_reference_brackets(bytes: &[u8], len: u32, mut escaped: bool) -> u32 {
    let len = len as usize;
    if len > bytes.len() {
        return 3;
    }
    let mut i = 0usize;
    while i < len {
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
            assert_eq!(scan_reference_brackets(raw.as_bytes(), raw.len() as u32, false), 1, "{raw:?}");
        }
        for raw in ["", r"\[", r"\\\]", "\\", "😀"] {
            assert_ne!(scan_reference_brackets(raw.as_bytes(), raw.len() as u32, false), 1, "{raw:?}");
        }
        assert_eq!(scan_reference_brackets(b"\\", 1, false), 2);
        assert_eq!(scan_reference_brackets(b"]", 1, true), 0);
        assert_eq!(scan_reference_brackets(b"safe[", 4, false), 0);
    }
}
