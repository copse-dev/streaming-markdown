// Batch driver for pending-footnote.test.mjs. Each row contains a u32
// length followed by (UTF-16 low byte, high byte, mask) triples.
#[path = "src/hold.rs"]
mod hold;
#[path = "src/normalization.rs"]
mod normalization;

use hold::{hold_live, hold_open, hold_step, Hold};
use std::io::{self, Read, Write};

fn advance(mut state: Hold, bytes: &[u8], start: usize) -> Hold {
    for (i, item) in bytes.chunks_exact(3).enumerate() {
        let unit = u16::from_le_bytes([item[0], item[1]]);
        state = hold_step(
            unit as u32,
            (start + i) as u32,
            item[2] != 0,
            state.latest,
            state.eligible,
            state.odd,
        );
    }
    state
}

// Drive the production predicates natively, independently of the forward
// fold and the adapter's literal search and prefix reuse.
fn reverse(row: &[u8]) -> u32 {
    let unit = |i: usize| u16::from_le_bytes([row[3 * i], row[3 * i + 1]]) as u32;
    let len = row.len() / 3;
    for caret in (1..len).rev() {
        if unit(caret) != 94 || unit(caret - 1) != 91 {
            continue;
        }
        let opener = caret - 1;
        let slashes = (0..opener).rev().take_while(|&i| unit(i) == 92).count();
        if hold_open(row[3 * opener + 2] != 0, slashes as u32) {
            return if (caret + 1..len).all(|i| hold_live(unit(i))) {
                caret as u32
            } else {
                0
            };
        }
    }
    0
}

fn main() {
    let mut input = Vec::new();
    io::stdin().read_to_end(&mut input).unwrap();
    let mut output = io::BufWriter::new(io::stdout());
    let mut rows = input.as_slice();
    while !rows.is_empty() {
        let len = u32::from_le_bytes(rows[..4].try_into().unwrap()) as usize;
        let (row, rest) = rows[4..].split_at(3 * len);
        for end in 0..=len {
            let expected = reverse(&row[..3 * end]);
            for cut in 0..=end {
                let (first, last) = row[..3 * end].split_at(3 * cut);
                let initial = Hold {
                    latest: 0,
                    eligible: false,
                    odd: false,
                };
                let state = advance(advance(initial, first, 0), last, cut);
                assert_eq!(state.latest, expected);
                // The configuration gate and EOF belong to the host.
                output.write_all(&state.latest.to_le_bytes()).unwrap();
            }
        }
        rows = rest;
    }
}
