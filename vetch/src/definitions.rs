//! A separate map per namespace. Slots are one-based handles into the host's
//! ordered payload buffer. Never iterate this sorted index for presentation.
use std::collections::BTreeMap;

pub fn definitions() -> BTreeMap<String, u32> {
    BTreeMap::new()
}

/// A sealed label shadows every later occurrence. For a new label, return
/// the next one-based slot. A preview never reserves it. Checked addition
/// precedes insertion so overflow cannot publish the zero sentinel.
pub fn definition_slot(index: &mut BTreeMap<String, u32>, label: &str, commit: bool) -> u32 {
    if index.contains_key(label) {
        return 0;
    }
    let handle = index.len() as u32 + 1;
    if commit {
        index.insert(label.to_owned(), handle);
    }
    handle
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seal(index: &mut BTreeMap<String, u32>, label: &str) -> u32 {
        definition_slot(index, label, true)
    }

    #[test]
    fn previews_neither_reserve_nor_overwrite_slots() {
        let mut index = definitions();
        assert_eq!(definition_slot(&mut index, "a", false), 1);
        assert!(index.is_empty());
        assert_eq!(seal(&mut index, "b"), 1);
        assert_eq!(definition_slot(&mut index, "b", false), 0);
        assert_eq!(definition_slot(&mut index, "a", false), 2);
        assert_eq!(seal(&mut index, "c"), 2);
        assert_eq!(seal(&mut index, "a"), 3);
    }

    #[test]
    fn duplicates_do_not_advance_the_index() {
        let mut index = definitions();
        assert_eq!(seal(&mut index, "z"), 1);
        assert_eq!(seal(&mut index, "z"), 0);
        assert_eq!(seal(&mut index, "a"), 2);
        assert_eq!(index["z"], 1);
        assert_eq!(index["a"], 2);
    }

    #[test]
    fn namespaces_are_independent() {
        let (mut links, mut notes) = (definitions(), definitions());
        assert_eq!(seal(&mut links, "a"), 1);
        assert_eq!(seal(&mut links, "b"), 2);
        assert_eq!(seal(&mut notes, "b"), 1);
    }
}
