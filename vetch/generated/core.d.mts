// Generated from Charon LLBC.
declare const $mapKind: unique symbol;
export function advance(chunk: Uint8Array, units: number, complete: number): { units: number; complete: number };
export function safePrefix(events: Uint8Array): number;
export function codeSpan(input: Uint8Array, from: number): { open: number; width: number; close: number };
export function definitions(): { readonly [$mapKind]: "u32" };
export function definitionSlot(index: { readonly [$mapKind]: "u32" }, label: string, commit: boolean): number;
export function classifyFenceBytes(line: Uint8Array): { start: number; width: number; closing: boolean };
export function footnoteEnd(accepted: number, index: number, kind: number): number;
export function referenceGapBytes(input: Uint8Array, eof: boolean): { width: number; line: number; more: boolean };
export function holdOpen(masked: boolean, slashes: number): boolean;
export function holdLive(unit: number): boolean;
export function holdStep(unit: number, at: number, masked: boolean, latest: number, eligible: boolean, odd: boolean): { latest: number; eligible: boolean; odd: boolean };
export function indent(chunk: Uint8Array, col: number, strip: boolean): { consumed: number; col: number };
export function listMarker(prefix: Uint8Array): { end: number; delimiter: number; number: number };
export function labelStep(state: number, unit: number): number;
export function payloadEnd(input: Uint8Array, title: boolean, eof: boolean): { end: number; more: boolean };
export function scanReferenceBrackets(bytes: Uint8Array, depth: number, escaped: boolean): { end: number; depth: number; escaped: boolean };
export function thematicBreak(line: Uint8Array): boolean;
