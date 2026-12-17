import Scanner
import Brackets

-- Relate Aeneas's extracted loop to the exact printer-checked function.
-- The input bound is the emitted byte view guard. No bound on nesting
-- beyond the Rust u32 argument is required, including at overflow.
set_option Aeneas.customDoElab false
set_option maxHeartbeats 2000000
namespace LabelBridge
open Aeneas Aeneas.Std CopseModel.reference_label

abbrev Triple := U32 × Bool × U32
def view (s : Slice U8) := s.val.map (·.val)

private theorem success {r : Result U32} {post : U32 → Prop} (h : WP.spec r post) :
    ∃ z, r = .ok z ∧ post z := by
  cases r with
  | ret z => exact ⟨z, rfl, (WP.spec_ok z).mp h⟩
  | vis e k => exact False.elim ((WP.spec_vis e k).mp h)
  | div => exact False.elim (WP.spec_div.mp h)

theorem plus (x : U32) (h : x.val < U32.max) :
    ∃ y : U32, (x + 1#u32 : Result U32) = .ok y ∧ y.val = x.val + 1 := by
  exact success (U32.add_spec (x := x) (y := 1#u32) (by scalar_tac))

theorem minus (x : U32) (h : x.val ≠ 0) :
    ∃ y : U32, (x - 1#u32 : Result U32) = .ok y ∧ y.val = x.val - 1 := by
  obtain ⟨y, hy, value, _⟩ := success (U32.sub_spec (x := x) (y := 1#u32) (by scalar_tac))
  exact ⟨y, hy, value⟩

theorem overflow (x : U32) (h : ¬ x.val < Label.max32) :
    (x + 1#u32 : Result U32) = .fail .integerOverflow := by
  show UScalar.add x 1#u32 = _
  unfold Label.max32 at h
  have : ¬ (x.val + 1 < 4294967296) := by omega
  simp [UScalar.add, UScalar.tryMk, UScalar.tryMkOpt, this]

theorem unroll (s : Slice U8) (d : U32) (e : Bool) (i : U32) :
    scan_reference_brackets_loop s d e i = (do
      let r ← scan_reference_brackets_loop.body s d e i
      match r with
      | .cont (x,y,z) => scan_reference_brackets_loop s x y z
      | .done t => .ok t) := by
  conv_lhs => unfold scan_reference_brackets_loop; rw [loop.eq_def]
  congr 1
  funext r
  rcases r with ⟨x,y,z⟩ | t <;> rfl

def Rel (r : Result Triple) : Label.Result → Prop
  | none => r = .fail .integerOverflow
  | some (n,d,e) => ∃ x i : U32, r = .ok (x,e,i) ∧ x.val = d ∧ i.val = n

theorem scan (s : Slice U8) (small : s.length ≤ U32.max) :
    ∀ (n : Nat) (d : U32) (e : Bool) (i : U32), i.val + n = s.length →
    Rel (scan_reference_brackets_loop s d e i)
      (Label.spec ((view s).drop i.val) i.val d.val e) := by
  have vl : (view s).length = s.length := by simp [view, Slice.length]
  intro n
  induction n with
  | zero =>
    intro d e i len
    have done : (view s).drop i.val = [] := List.drop_of_length_le (by omega)
    have hge : ¬ UScalar.cast .Usize i < s.len := by scalar_tac
    rw [unroll, done]
    simp only [scan_reference_brackets_loop.body, lift, bind_ok, hge, ite_false, bind_tc_ok]
    exact ⟨d, 0#u32, rfl, rfl, rfl⟩
  | succ n ih =>
    intro d e i len
    have inside : i.val < s.length := by omega
    have peel : (view s).drop i.val =
        (s.val[i.val]'inside).val :: (view s).drop (i.val+1) := by
      rw [List.drop_eq_getElem_cons (by omega : i.val < (view s).length)]
      simp [view]
    have lt : UScalar.cast .Usize i < s.len := by scalar_tac
    have cast : (UScalar.cast .Usize i).val = i.val := by scalar_tac
    have idx : s.index_usize (UScalar.cast .Usize i) = .ok (s.val[i.val]'inside) := by
      have bound : i.val < s.val.length := inside
      simp [Slice.index_usize, cast, List.getElem?_eq_getElem bound]
    obtain ⟨j, hj, jv⟩ := plus i (by omega)
    have next (x : U32) (y : Bool) := ih x y j (by omega)
    simp only [jv] at next
    rw [unroll, peel]
    simp only [scan_reference_brackets_loop.body, lift, bind_ok, lt, ite_true, idx, hj]
    generalize (s.val[i.val]'inside) = b
    cases e with
    | true =>
      simpa only [Label.spec, ite_true, bind_tc_ok] using next d false
    | false =>
      by_cases sl : b.val = 92
      · have hb : b = 92#u8 := by scalar_tac
        subst b
        simpa only [Label.spec, ite_true, ite_false, Bool.false_eq_true, bind_tc_ok, sl] using next d true
      · have hb : b ≠ 92#u8 := by scalar_tac
        simp only [Label.spec, Bool.false_eq_true, ite_false, hb, sl]
        by_cases op : b.val = 91
        · have ob : b = 91#u8 := by scalar_tac
          rw [ite_eq_left op, ite_eq_left ob]
          by_cases z : d.val = 0
          · have dz : d = 0#u32 := by scalar_tac
            rw [ite_eq_left z, ite_eq_left dz, bind_tc_ok]
            exact ⟨d, j, rfl, z, jv⟩
          · have dz : d ≠ 0#u32 := by scalar_tac
            simp only [z, dz, ite_false]
            by_cases room : d.val < Label.max32
            · obtain ⟨x, hx, xv⟩ := plus d (by unfold Label.max32 at room; scalar_tac)
              simpa only [room, ite_true, hx, bind_ok, bind_tc_ok, xv] using next x false
            · simp only [overflow d room, bind_fail, bind_tc_fail, Rel, room, ite_false]
        · have ob : b ≠ 91#u8 := by scalar_tac
          simp only [op, ob, ite_false]
          by_cases cl : b.val = 93
          · have cb : b = 93#u8 := by scalar_tac
            rw [ite_eq_left cl, ite_eq_left cb]
            by_cases z : d.val = 0
            · have dz : d = 0#u32 := by scalar_tac
              subst d
              simp [Rel, jv]
            · have dz : d ≠ 0#u32 := by scalar_tac
              obtain ⟨x, hx, xv⟩ := minus d z
              have nz : (d != 0#u32) = true := by simp [dz]
              simp only [nz, ite_true, hx, bind_ok]
              by_cases one : d.val ≤ 1
              · have xx : x = 0#u32 := by scalar_tac
                simp only [xx, one, ite_true, bind_tc_ok]
                exact ⟨0#u32, j, rfl, rfl, jv⟩
              · have xx : x ≠ 0#u32 := by scalar_tac
                simpa only [xx, one, ite_false, bind_tc_ok, xv] using next x false
          · have cb : b ≠ 93#u8 := by scalar_tac
            simpa only [cb, cl, ite_false, bind_tc_ok] using next d false

-- Distinguish overflow from all other failures or divergence.
def output (r : Result Brackets) : Option Label.Result :=
  match r.match with
  | .ok b => some (some (b.end.val, b.depth.val, b.escaped))
  | .vis (.fail .integerOverflow) _ => some none
  | _ => none

theorem extracted_agrees (s : Slice U8) (d : U32) (e : Bool)
    (small : s.length ≤ U32.max) :
    output (scan_reference_brackets s d e) =
      Label.execute Label.actual (view s) d.val e := by
  rw [Label.checked_scan]
  have rel := scan s small s.length d e 0#u32 (by simp)
  rw [show (0#u32 : U32).val = 0 from rfl, List.drop_zero] at rel
  revert rel
  cases Label.spec (view s) 0 d.val e with
  | none =>
    intro rel
    simp [Rel] at rel
    simp [scan_reference_brackets, rel, output]
  | some triple =>
    obtain ⟨k, depth, flag⟩ := triple
    intro rel
    obtain ⟨x, j, h, hx, hj⟩ := rel
    simp [scan_reference_brackets, h, output, hx, hj]

#print axioms extracted_agrees
end LabelBridge
