//! Offsets are UTF-16 code units into the original JS string, never UTF-8 bytes.
mod boundary;
mod code_span;
mod definitions;
mod fence;
mod footnote;
mod gap;
mod hold;
mod indent;
mod list_marker;
mod normalization;
mod payload;
mod reference_label;
mod thematic;
pub use boundary::safe_prefix;
pub use code_span::code_span;
pub use definitions::{definition_slot, definitions};
pub use fence::classify_fence;
pub use footnote::footnote_end;
pub use gap::reference_gap;
pub use hold::{hold_live, hold_open, hold_step};
pub use indent::indent;
pub use list_marker::list_marker;
pub use normalization::label_step;
pub use payload::payload_end;
pub use reference_label::scan_reference_brackets;
pub use thematic::thematic_break;

pub struct ScanState {
    pub units: u32,
    pub complete: u32,
}

/// Input is one independently TextEncoder-encoded chunk. A split surrogate
/// becomes a replacement character on each side, still one unit per side.
/// Only LF seals a line. Never reconstruct the original string from the bytes.
pub fn advance(chunk: &[u8], mut units: u32, mut complete: u32) -> ScanState {
    let mut offset = 0u32;
    while (offset as usize) < chunk.len() {
        let byte = chunk[offset as usize];
        offset += 1;
        if byte < 128 {
            units += 1;
            if byte == 10 {
                complete = units;
            }
        } else if byte >= 240 {
            units += 2;
        } else if byte >= 192 {
            units += 1;
        }
    }
    ScanState { units, complete }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crlf_across_chunks() {
        let first = advance("é😀\r".as_bytes(), 0, 0);
        assert_eq!((first.units, first.complete), (4, 0));
        let last = advance(b"\ntail", first.units, first.complete);
        assert_eq!((last.units, last.complete), (9, 5));
    }
}
