//! Walk the unsealed suffix after each tokenizer pass. Zero means incomplete.
//! A blank's tag describes the preceding nonblank, even if it is still open.
const AFTER_EXTENDABLE: u8 = 1;
const AFTER_ORDINARY: u8 = 2;
const BLOCK: u8 = 3;
const BLOCK_WITH_BLANK: u8 = 4;

/// Return the safe token count relative to the start of the suffix.
pub fn safe_prefix(events: &[u8]) -> u32 {
    let mut safe = 0;
    let mut candidate = 0;
    let mut i = 0u32;
    while (i as usize) < events.len() {
        let event = events[i as usize];
        i += 1;
        if event == AFTER_EXTENDABLE {
            candidate = i;
        } else if event == AFTER_ORDINARY {
            candidate = i;
            safe = i;
        } else if event >= BLOCK {
            // A complete nonblank settles the earlier candidate, even when
            // this block immediately opens another tentative boundary.
            safe = candidate;
            if event == BLOCK_WITH_BLANK {
                candidate = i;
            }
        }
    }
    safe
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_tails_do_not_confirm_blanks() {
        assert_eq!(safe_prefix(&[1, 1, 0]), 0);
        assert_eq!(safe_prefix(&[1, 1, 3]), 2);
        assert_eq!(safe_prefix(&[2, 2, 0]), 2);
    }

    #[test]
    fn open_code_can_precede_complete_blanks() {
        assert_eq!(safe_prefix(&[0, 1]), 0);
        assert_eq!(safe_prefix(&[0, 1, 3]), 2);
    }

    #[test]
    fn swallowed_blank_can_promote_and_defer_in_one_step() {
        assert_eq!(safe_prefix(&[3, 2, 4, 4, 0]), 3);
        assert_eq!(safe_prefix(&[3, 2, 4, 4, 3]), 4);
    }
}
