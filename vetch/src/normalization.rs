//! One event per original UTF-16 unit. Preserve lone surrogates and
//! defer whole-string case conversion to the JavaScript host.
//! 0 = leading, 1 = pending space, 2 = copy, 3 = space then copy.
//! End of input simply drops a pending space.
pub fn label_step(state: u32, unit: u32) -> u32 {
    // ECMAScript WhiteSpace + LineTerminator. Unicode White_Space
    // differs at U+0085 and U+FEFF. Compare every unit in the JS tests.
    // List both short ranges explicitly so Vetch emits one switch.
    let space = matches!(
        unit,
        9 | 10
            | 11
            | 12
            | 13
            | 32
            | 0xa0
            | 0x1680
            | 0x2000
            | 0x2001
            | 0x2002
            | 0x2003
            | 0x2004
            | 0x2005
            | 0x2006
            | 0x2007
            | 0x2008
            | 0x2009
            | 0x200a
            | 0x2028
            | 0x2029
            | 0x202f
            | 0x205f
            | 0x3000
            | 0xfeff
    );
    if space {
        if state == 0 {
            0
        } else {
            1
        }
    } else if state == 1 {
        3
    } else {
        2
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_internal_gaps_emit_a_space() {
        let mut state = 0;
        for (unit, expected) in [
            (0xfeff, 0),
            (0x85, 2),
            (10, 1),
            (0x200a, 1),
            (0xd800, 3),
            (0x85, 2),
            (0x200a, 1),
        ] {
            state = label_step(state, unit);
            assert_eq!(state, expected);
        }
    }
}
