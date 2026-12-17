// Batch driver for check-footnotes.mjs. One row of event tags per case.
#[path = "src/footnote.rs"]
mod footnote;
use std::io::{self, BufRead};

fn main() {
    for line in io::stdin().lock().lines() {
        let mut accepted = 1;
        for (i, kind) in line.unwrap().bytes().enumerate() {
            let end = footnote::footnote_end(accepted, i as u32 + 1, u32::from(kind - b'0'));
            if end == 0 {
                break;
            }
            accepted = end;
        }
        println!("{accepted}");
    }
}
