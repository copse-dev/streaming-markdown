//! Carry the exclusive end of the accepted definition across lines.
//! A blank is tentative. Indentation commits the whole gap, while lazy
//! content is valid only directly after the last accepted line.
//! A zero result ends the block without consuming the current line.
pub fn footnote_end(accepted: u32, index: u32, kind: u32) -> u32 {
    if kind == 0 {
        accepted
    } else if kind == 1 || (kind == 2 && accepted == index) {
        index + 1
    } else {
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blank_runs_are_tentative() {
        let first = 1;
        assert_eq!(footnote_end(first, 1, 0), first);
        assert_eq!(footnote_end(first, 2, 0), first);
        assert_eq!(footnote_end(first, 3, 2), 0);
        assert_eq!(footnote_end(first, 3, 1), 4);
        assert_eq!(footnote_end(4, 4, 2), 5);
        assert_eq!(footnote_end(5, 5, 3), 0);
    }
}
