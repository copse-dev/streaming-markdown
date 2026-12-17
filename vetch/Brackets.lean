-- A deliberately small semantics for this emitted loop on a stable byte
-- view, after the three type guards. Checked u32 addition faults at max.
-- The JS engine, scalar helpers, Rust extraction and host projection are
-- assumptions, not conclusions of this proof.
namespace Label
abbrev Result := Option (Nat × Nat × Bool) -- none denotes arithmetic failure
def max32 : Nat := 4294967295

-- Independent delimiter specification. A raw label stops at either
-- bracket. A nested label stops on the first unmatched closing bracket.
def spec : List Nat → Nat → Nat → Bool → Result
  | [], _, d, e => some (0, d, e)
  | b :: bs, i, d, e =>
    if e then spec bs (i+1) d false
    else if b = 92 then spec bs (i+1) d true
    else if b = 91 then
      if d = 0 then some (i+1, 0, false)
      else if d < max32 then spec bs (i+1) (d+1) false else none
    else if b = 93 then
      if d ≤ 1 then some (i+1, 0, false) else spec bs (i+1) (d-1) false
    else spec bs (i+1) d false

inductive Test where
  | escape | byte (n : Nat) | zero | nonzero

inductive Code where
  | skip | setEscape (e : Bool) | inc | dec | stop
  | branch (test : Test) (yes no : Code)
  | seq (a b : Code)

def body : Code :=
  .branch .escape (.setEscape false) <|
  .branch (.byte 92) (.setEscape true) <|
  .branch (.byte 91) (.seq (.branch .zero .stop .skip) .inc) <|
  .branch (.byte 93) (.seq (.branch .nonzero .dec .skip) (.branch .zero .stop .skip)) .skip

def test (b d : Nat) (e : Bool) : Test → Bool
  | .escape => e
  | .byte n => b == n
  | .zero => d == 0
  | .nonzero => d != 0

-- The last component signals a labeled break. Sequence propagates it.
def eval (b d : Nat) (e : Bool) : Code → Option (Nat × Bool × Bool)
  | .skip => some (d, e, false)
  | .setEscape x => some (d, x, false)
  | .inc => if d < max32 then some (d+1, e, false) else none
  | .dec => if d = 0 then none else some (d-1, e, false)
  | .stop => some (d, e, true)
  | .branch t y n => if test b d e t then eval b d e y else eval b d e n
  | .seq a c =>
    match eval b d e a with
    | some (d', e', false) => eval b d' e' c
    | r => r

def run (c : Code) : List Nat → Nat → Nat → Bool → Result
  | [], _, d, e => some (0, d, e)
  | b :: bs, i, d, e =>
    match eval b d e c with
    | none => none
    | some (d', e', true) => some (i+1, d', e')
    | some (d', e', false) => run c bs (i+1) d' e'

theorem all_inputs (bs : List Nat) (i d : Nat) (e : Bool) :
    run body bs i d e = spec bs i d e := by
  unfold body
  induction bs generalizing i d e with
  | nil => rfl
  | cons b bs ih =>
    cases e
    · by_cases h : b = 92
      · subst b; simp [run, eval, test, spec, ih]
      · by_cases a : b = 91
        · subst b
          by_cases z : d = 0
          · subst d; rfl
          · by_cases k : d < max32 <;> simp [run, spec, test, eval, z, k, ih]
        · by_cases c : b = 93
          · subst b
            cases d with
            | zero => rfl
            | succ d =>
              cases d with
              | zero => rfl
              | succ d => simp [run, spec, test, eval, ih]
          · simp [run, spec, test, eval, a, h, c, ih]
    · simp [run, spec, test, eval, ih]

def condText : Test → String
  | .escape => "escaped"
  | .byte n => "byte === " ++ toString n
  | .zero => "depth === 0"
  | .nonzero => "depth !== 0"

def render (s : String) : Code → String
  | .skip => ""
  | .setEscape e => s ++ "escaped = " ++ toString e ++ ";\n"
  | .inc => s ++ "depth = ($add(depth, 1));\n"
  | .dec => s ++ "depth = ($sub(depth, 1));\n"
  | .stop => s ++ "end = i;\n" ++ s ++ "break $loop0;\n"
  | .seq a b => render s a ++ render s b
  | .branch t a b =>
    s ++ "if (" ++ condText t ++ ") {\n" ++ render (s ++ "  ") a ++ s ++ "}" ++
      match b with
      | .skip => "\n"
      | _ => " else {\n" ++ render (s ++ "  ") b ++ s ++ "}\n"

def emit (c : Code) : String :=
  "function $rust_scan_reference_brackets(bytes, depth, escaped) {\n" ++
  "  $bytes(bytes);\n  $u32(depth);\n  $bool(escaped);\n" ++
  "  let v0, i, end, byte;\n  i = 0;\n  end = 0;\n" ++
  "  $loop0: while (i < bytes.length) {\n    byte = bytes[i];\n    i += 1;\n" ++
  render "    " c ++
  "  }\n  return { end: end, depth: depth, escaped: escaped };\n}\n"

def actual : String := include_str "brackets.mjs"
set_option maxRecDepth 32768 in
set_option maxHeartbeats 1000000 in
theorem exact_bytes : emit body = actual := by rfl

-- Only the particular printed program is recognized. No JS parser or
-- claim about arbitrary programs is needed for this check.
def execute (source : String) (bs : List Nat) (d : Nat) (e : Bool) : Option Result :=
  if emit body = source then some (run body bs 0 d e) else none

theorem checked_scan (bs : List Nat) (d : Nat) (e : Bool) :
    execute actual bs d e = some (spec bs 0 d e) := by
  rw [execute, ite_eq_left exact_bytes, all_inputs]

#print axioms checked_scan
end Label
