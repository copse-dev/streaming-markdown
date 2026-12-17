//! One original UTF-16 unit at a time. The most recent eligible opener
//! wins. Store its one-based offset (the position of the caret), or zero.
//! Only the mask at '[' matters. A close or whitespace is unconditional.
pub struct Hold {
    pub latest: u32,
    pub eligible: bool,
    pub odd: bool,
}

/// Resolve a candidate located by reverse literal search. The run length
/// counts contiguous backslashes immediately before the opening bracket.
pub fn hold_open(masked: bool, slashes: u32) -> bool {
    !masked && (slashes & 1) == 0
}

/// Once the last eligible opener is known, the suffix can only release it.
/// In state zero the normalizer stays at zero exactly for ECMAScript space.
pub fn hold_live(unit: u32) -> bool {
    unit != 93 && crate::normalization::label_step(0, unit) != 0
}

pub fn hold_step(
    unit: u32,
    at: u32,
    masked: bool,
    mut latest: u32,
    eligible: bool,
    odd: bool,
) -> Hold {
    let mut next_eligible = false;
    let mut next_odd = false;
    match unit {
        91 => next_eligible = hold_open(masked, if odd { 1 } else { 0 }), // [
        92 => next_odd = !odd,                                            // backslash
        94 => {
            if eligible {
                latest = at;
            }
        }
        _ => {
            if latest != 0 && !hold_live(unit) {
                latest = 0;
            }
        }
    }
    Hold {
        latest,
        eligible: next_eligible,
        odd: next_odd,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scan(text: &str, masked_at: Option<usize>) -> usize {
        let mut state = Hold {
            latest: 0,
            eligible: false,
            odd: false,
        };
        let mut len = 0;
        for (at, unit) in text.encode_utf16().enumerate() {
            state = hold_step(
                unit as u32,
                at as u32,
                masked_at == Some(at),
                state.latest,
                state.eligible,
                state.odd,
            );
            len += 1;
        }
        if state.latest == 0 {
            len
        } else {
            state.latest as usize - 1
        }
    }

    #[test]
    fn most_recent_unmasked_unescaped_opener() {
        assert_eq!(scan("😀[^a[^", None), 5);
        assert_eq!(scan("😀[^a[^", Some(5)), 2);
        assert_eq!(scan("😀[^a[^", Some(6)), 5);
        assert_eq!(scan(r"[^a\[^", None), 0);
        assert_eq!(scan(r"[^a\\[^", None), 5);
        assert_eq!(scan(&("\\".repeat(65537) + "[^"), None), 65539);
    }

    #[test]
    fn release_does_not_consult_the_mask_or_escape_state() {
        assert_eq!(scan(r"[^a\]", Some(4)), 5);
        assert_eq!(scan("[^a\u{feff}", Some(3)), 4);
        assert_eq!(scan("[^a\u{85}\u{200b}", None), 0);
        assert_eq!(scan("[^a \n[^b", None), 5);
    }
}
