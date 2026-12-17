// Batch driver for check-normalization.mjs. Each input word is an
// original UTF-16 code unit or 0x10000 to start a fresh label.
#[path = "src/normalization.rs"]
mod normalization;

use std::io::{self, Read, Write};

fn main() {
    let mut input = Vec::new();
    io::stdin().read_to_end(&mut input).unwrap();
    assert_eq!(input.len() % 4, 0);
    let mut state = 0;
    let mut output = Vec::with_capacity(input.len() / 4);
    for word in input.chunks_exact(4) {
        let unit = u32::from_le_bytes(word.try_into().unwrap());
        state = match unit {
            0x10000 => 0,
            _ => normalization::label_step(state, unit),
        };
        output.push(state as u8);
    }
    io::stdout().write_all(&output).unwrap();
}
