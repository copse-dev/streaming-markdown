import Core

-- Only the guarded hold_open scalar. The interpreter assumes primitive
-- Boolean/u32 guards and JS low-32-bit semantics on their valid inputs.
set_option Aeneas.customDoElab false
namespace Opener
open Aeneas Aeneas.Std CopseModel.hold

def actual : String := include_str "opener.mjs"
def emit (mask : Nat) : String :=
  "function $rust_hold_open(masked, slashes) {\n  $bool(masked);\n  $u32(slashes);\n  let v0;\n  if (!(masked)) {\n    return (((slashes & " ++
  toString mask ++ ") >>> 0)) === 0;\n  }\n  return false;\n}\n"

set_option maxRecDepth 32768 in
set_option maxHeartbeats 1000000 in
theorem bytes : emit 1 = actual := by rfl

def run (mask : Nat) (masked : Bool) (n : Nat) : Bool :=
  if masked then false else decide ((n &&& mask) % 2^32 = 0)

def execute (js : String) (masked : Bool) (n : Nat) : Option Bool :=
  if js = emit 1 then some (run 1 masked n) else none

theorem parity (m : Bool) (s : U32) :
    hold_open m s = .ok (!m && decide (s.val % 2 = 0)) := by
  cases m <;> simp [hold_open, lift]
  rw [UScalar.eq_equiv]
  simp

theorem extracted_agrees (m : Bool) (s : U32) :
    ∃ b, hold_open m s = .ok b ∧ execute actual m s.val = some b := by
  refine ⟨_, parity m s, ?_⟩
  have small : s.val % 2 < 4294967296 := by omega
  simp [execute, ← bytes, run, Nat.mod_eq_of_lt small]

#print axioms extracted_agrees
end Opener
