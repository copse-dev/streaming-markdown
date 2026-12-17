// Generated from Charon LLBC.
import { addU32 as $add, subU32 as $sub, ltU32 as $lt, gtU32 as $gt } from "./scalar.mjs";

function $bool(value) {
  if (typeof value !== "boolean") throw new TypeError("Expected a Rust bool");
}

function $bytes(value) {
  if (!(value instanceof Uint8Array) || value.length > 0xffffffff) {
    throw new TypeError("Expected a Rust byte slice");
  }
}

function $index(array, index) {
  if (index >= array.length) throw new Error("Rust panic");
  return array[index];
}

function $u32(value) {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new RangeError("Expected a Rust u32");
  }
}

function $u32_mul(left, right) {
  const product = left * right;
  if (product > 0xffffffff) throw new Error("Rust panic");
  return product;
}
function $u32_div(left, right) {
  if (right === 0) throw new Error("Rust panic");
  return Math.floor(left / right);
}
function $u32_rem(left, right) {
  if (right === 0) throw new Error("Rust panic");
  return left % right;
}

const $utf8 = new TextEncoder();
function $text(value) {
  return typeof value === "string" && value.isWellFormed();
}
function $list(value, accepts) {
  if (!Array.isArray(value)) return false;
  for (let i = 0; i < value.length; i++) if (!accepts(value[i])) return false;
  return true;
}
function $remove(value, index) {
  if (index >= value.length) throw new Error("Rust panic");
  return value.splice(index, 1)[0];
}

const $maps = { text: new WeakMap(), u32: new WeakMap() };
function $newMap(store) {
  const token = {};
  store.set(token, new Map());
  return token;
}
function $mapOption(value) {
  return value === undefined ? null : { value };
}
function $mapInsert(map, key, value) {
  const old = map.get(key);
  map.set(key, value);
  return $mapOption(old);
}
function $mapRemove(map, key) {
  const old = map.get(key);
  map.delete(key);
  return $mapOption(old);
}

function $rust_advance(chunk, units, complete) {
  $bytes(chunk);
  $u32(units);
  $u32(complete);
  let v0, offset, byte, v20, v23;
  offset = 0;
  $loop0: while (offset < chunk.length) {
    byte = chunk[offset];
    offset += 1;
    if ((byte < 128)) {
      units = ($add(units, 1));
      if (byte === 10) {
        complete = units;
      }
    } else {
      v20 = (byte >= 240);
      if (v20) {
        units = ($add(units, 2));
      } else {
        v23 = (byte >= 192);
        if (v23) {
          units = ($add(units, 1));
        }
      }
    }
  }
  return { units: units, complete: complete };
}

function $rust_safe_prefix(events) {
  $bytes(events);
  let v0, safe, candidate, i, event, v14, v17, v21, v24;
  safe = 0;
  candidate = 0;
  i = 0;
  $loop0: while (i < events.length) {
    event = events[i];
    i += 1;
    v14 = event === 1;
    if (v14) {
      candidate = i;
    } else {
      v17 = event === 2;
      if (v17) {
        candidate = i;
        safe = i;
      } else {
        v21 = (event >= 3);
        if (v21) {
          safe = candidate;
          v24 = event === 4;
          if (v24) {
            candidate = i;
          }
        }
      }
    }
  }
  return safe;
}

function $rust_code_span(input, from) {
  $bytes(input);
  $u32(from);
  let v0, open, width, close, start, run, v44, v46;
  open = 0;
  width = 0;
  close = 0;
  $loop0: while (from < input.length) {
    v46 = $index(input, from);
    if ((v46) === 96) {
      start = from;
      from = ($add(from, 1));
      $loop1: while (true) {
        if (from < (input.length)) {
          v44 = $index(input, from);
          if ((v44) !== 96) {
            break $loop1;
          } else {
            from = ($add(from, 1));
            continue $loop1;
          }
        } else {
          break $loop1;
        }
      }
      run = ($sub(from, start));
      if (width === 0) {
        open = start;
        width = run;
      } else {
        if (width === run) {
          close = start;
          break $loop0;
        }
      }
    } else {
      from = ($add(from, 1));
    }
  }
  return { open: open, width: width, close: close };
}

function $rust_definitions() {
  let v0;
  return $newMap($maps.u32);
}

function $rust_definition_slot(index, label, commit) {
  if (!($maps.u32.has(index))) throw new TypeError("Invalid Rust value");
  if (!($text(label))) throw new TypeError("Invalid Rust value");
  $bool(commit);
  let v0, v4, handle, v13, v15;
  v4 = $maps.u32.get(index).has(label);
  if (!(v4)) {
    handle = ($add((($maps.u32.get(index).size)), 1));
    if (commit) {
      v15 = label;
      v13 = $mapInsert($maps.u32.get(index), v15, handle);
    }
    return handle;
  }
  return 0;
}

function $rust_classify_fence(line) {
  $bytes(line);
  let v0, invalid, i, v16, start, marker, v25, v32, width, closing, newline, b, v64, v74, v76, v78, v80;
  invalid = { start: 0, width: 0, closing: false };
  i = 0;
  $loop0: while (i < line.length) {
    if (!($lt(i, 3))) {
      break $loop0;
    }
    v74 = $index(line, i);
    if (!((v74) === 32)) {
      break $loop0;
    }
    i = ($add(i, 1));
  }
  v16 = (i >= (line.length));
  if (v16) {
    v0 = invalid;
  } else {
    start = i;
    v80 = $index(line, i);
    marker = v80;
    switch (marker) {
      case 96:
      case 126: {
        v25 = true;
        break;
      }
      default: {
        v25 = false;
        break;
      }
    }
    if (v25) {
      $loop0: while (true) {
        if (i < (line.length)) {
          v76 = $index(line, i);
          v32 = v76;
          if (v32 === marker) {
            i = ($add(i, 1));
            continue $loop0;
          } else {
            break $loop0;
          }
        } else {
          break $loop0;
        }
      }
      width = ($sub(i, start));
      if ($lt(width, 3)) {
        v0 = invalid;
      } else {
        closing = true;
        newline = false;
        $loop0: while (true) {
          if (i < (line.length)) {
            v78 = $index(line, i);
            b = v78;
            if (b === 10) {
              newline = true;
              v64 = $add(i, 1);
              i = v64;
              continue $loop0;
            } else {
              if (b !== 32) {
                if (b !== 9) {
                  if (newline) {
                    break $loop0;
                  } else {
                    if (b === 96) {
                      if (marker === 96) {
                        break $loop0;
                      } else {
                        closing = false;
                        v64 = $add(i, 1);
                        i = v64;
                        continue $loop0;
                      }
                    } else {
                      closing = false;
                      v64 = $add(i, 1);
                      i = v64;
                      continue $loop0;
                    }
                  }
                } else {
                  v64 = $add(i, 1);
                  i = v64;
                  continue $loop0;
                }
              } else {
                v64 = $add(i, 1);
                i = v64;
                continue $loop0;
              }
            }
          } else {
            break $loop0;
          }
        }
        if (!(i < (line.length))) {
          return { start: start, width: width, closing: closing };
        }
        v0 = invalid;
      }
    } else {
      v0 = invalid;
    }
  }
  return v0;
}

function $rust_footnote_end(accepted, index, kind) {
  $u32(accepted);
  $u32(index);
  $u32(kind);
  let v0, v13, v14;
  if (!(kind === 0)) {
    if (kind === 1) {
      v13 = index;
      v14 = $add(v13, 1);
      v0 = v14;
    } else {
      if (kind === 2) {
        if (accepted === index) {
          v13 = index;
          v14 = $add(v13, 1);
          v0 = v14;
        } else {
          v0 = 0;
        }
      } else {
        v0 = 0;
      }
    }
    return v0;
  }
  return accepted;
}

function $rust_reference_gap(input, eof) {
  $bytes(input);
  $bool(eof);
  let v0, width, line, byte, more, v38;
  width = 0;
  line = 0;
  $loop0: while (width < input.length) {
    v38 = $index(input, width);
    byte = v38;
    if (byte === 10) {
      if (line !== 0) {
        break $loop0;
      }
      line = ($add(width, 1));
    } else {
      if (byte !== 32) {
        if (byte !== 9) {
          break $loop0;
        }
      }
    }
    width = ($add(width, 1));
  }
  more = false;
  if (width === (input.length)) {
    if (eof) {
      if (line === 0) {
        line = width;
      }
    } else {
      more = true;
    }
  }
  return { width: width, line: line, more: more };
}

function $rust_hold_open(masked, slashes) {
  $bool(masked);
  $u32(slashes);
  let v0;
  if (!(masked)) {
    return (((slashes & 1) >>> 0)) === 0;
  }
  return false;
}

function $rust_hold_live(unit) {
  $u32(unit);
  let v0;
  if (!(unit !== 93)) {
    return false;
  }
  return ($rust_label_step(0, unit)) !== 0;
}

function $rust_hold_step(unit, at, masked, latest, eligible, odd) {
  $u32(unit);
  $u32(at);
  $bool(masked);
  $u32(latest);
  $bool(eligible);
  $bool(odd);
  let v0, next_eligible, next_odd, v10, v11, v18;
  next_eligible = false;
  next_odd = false;
  switch (unit) {
    case 91: {
      v10 = masked;
      if (odd) {
        v11 = 1;
      } else {
        v11 = 0;
      }
      next_eligible = ($rust_hold_open(v10, v11));
      break;
    }
    case 92: {
      next_odd = !(odd);
      break;
    }
    case 94: {
      if (eligible) {
        latest = at;
      }
      break;
    }
    default: {
      if (latest !== 0) {
        v18 = $rust_hold_live(unit);
        if (!(v18)) {
          latest = 0;
        }
      }
      break;
    }
  }
  return { latest: latest, eligible: next_eligible, odd: next_odd };
}

function $rust_indent(chunk, col, strip) {
  $bytes(chunk);
  $u32(col);
  $bool(strip);
  let v0, consumed, byte, v14, v25;
  consumed = 0;
  $loop0: while (consumed < chunk.length) {
    v25 = $index(chunk, consumed);
    byte = v25;
    if (strip) {
      v14 = (col >= 4);
      if (v14) {
        break $loop0;
      }
    }
    if (byte === 9) {
      col = ((col | 3) >>> 0);
    } else {
      if (byte !== 32) {
        break $loop0;
      }
    }
    col = ($add(col, 1));
    consumed = ($add(consumed, 1));
  }
  return { consumed: consumed, col: col };
}

function $rust_list_marker(prefix) {
  $bytes(prefix);
  let v0, i, len, number, digits, byte, v31, end, delimiter, v47, allowed, v67, v68, v73, v75, v77, v79, v81;
  i = 0;
  len = prefix.length;
  $loop0: while (true) {
    if ($lt(i, 3)) {
      if (!(i < len)) {
        break $loop0;
      }
      v73 = $index(prefix, i);
      if (!((v73) === 32)) {
        break $loop0;
      }
      i = ($add(i, 1));
      continue $loop0;
    } else {
      break $loop0;
    }
  }
  number = 0;
  digits = 0;
  $loop0: while (true) {
    if (i < len) {
      if (!($lt(digits, 9))) {
        break $loop0;
      }
      v75 = $index(prefix, i);
      byte = v75;
      if ((byte < 48)) {
        break $loop0;
      }
      if ((byte > 57)) {
        break $loop0;
      }
      v31 = ($u32_mul(number, 10));
      number = ($add(v31, (($sub(byte, 48)))));
      digits = ($add(digits, 1));
      i = ($add(i, 1));
      continue $loop0;
    } else {
      break $loop0;
    }
  }
  end = 0;
  delimiter = 0;
  if (i < len) {
    v81 = $index(prefix, i);
    v47 = v81;
    if (digits !== 0) {
      switch (v47) {
        case 46:
        case 41: {
          allowed = true;
          break;
        }
        default: {
          allowed = false;
          break;
        }
      }
    } else {
      switch (v47) {
        case 45:
        case 42:
        case 43: {
          allowed = true;
          break;
        }
        default: {
          allowed = false;
          break;
        }
      }
    }
    if (allowed) {
      i = ($add(i, 1));
      if (i === len) {
        v67 = i;
        end = v67;
        v68 = v47;
        delimiter = v68;
      } else {
        v79 = $index(prefix, i);
        if ((v79) === 32) {
          v67 = i;
          end = v67;
          v68 = v47;
          delimiter = v68;
        } else {
          v77 = $index(prefix, i);
          if ((v77) === 9) {
            v67 = i;
            end = v67;
            v68 = v47;
            delimiter = v68;
          }
        }
      }
    }
  }
  return { end: end, delimiter: delimiter, number: number };
}

function $rust_label_step(state, unit) {
  $u32(state);
  $u32(unit);
  let v0, space;
  switch (unit) {
    case 9:
    case 10:
    case 11:
    case 12:
    case 13:
    case 32:
    case 160:
    case 5760:
    case 8192:
    case 8193:
    case 8194:
    case 8195:
    case 8196:
    case 8197:
    case 8198:
    case 8199:
    case 8200:
    case 8201:
    case 8202:
    case 8232:
    case 8233:
    case 8239:
    case 8287:
    case 12288:
    case 65279: {
      space = true;
      break;
    }
    default: {
      space = false;
      break;
    }
  }
  if (!(space)) {
    if (state === 1) {
      v0 = 3;
    } else {
      v0 = 2;
    }
    return v0;
  }
  if (state === 0) {
    v0 = 0;
  } else {
    v0 = 1;
  }
  return v0;
}

function $rust_payload_end(input, title, eof) {
  $bytes(input);
  $bool(title);
  $bool(eof);
  let v0, i, close, b, v18, depth, escaped, after_lf, end, v32, v80, v81, v82, more, v97, v99;
  i = 0;
  close = 0;
  if ((input.length) !== 0) {
    v97 = $index(input, 0);
    b = v97;
    if (title) {
      if (b === 40) {
        close = 41;
      } else {
        if (b === 34) {
          v18 = b;
          close = v18;
        } else {
          if (b === 39) {
            v18 = b;
            close = v18;
          }
        }
      }
    } else {
      if (b === 60) {
        close = 62;
      }
    }
  }
  if (close !== 0) {
    i = 1;
  }
  depth = 0;
  escaped = false;
  after_lf = false;
  end = 0;
  $loop0: while (i < input.length) {
    v99 = $index(input, i);
    v32 = v99;
    if (title) {
      if (close === 0) {
        break $loop0;
      }
    }
    if (escaped) {
      if (title) {
        if (v32 === 10) {
          break $loop0;
        }
        if (v32 === 13) {
          break $loop0;
        }
      }
      escaped = false;
    } else {
      if (v32 === 92) {
        escaped = true;
        after_lf = false;
      } else {
        if (close !== 0) {
          if (v32 === close) {
            end = ($add(i, 1));
            break $loop0;
          }
          if (v32 === 10) {
            if (!(title)) {
              break $loop0;
            }
            if (after_lf) {
              break $loop0;
            }
            after_lf = true;
          } else {
            if (v32 !== 32) {
              if (v32 !== 9) {
                if (close === 41) {
                  if (v32 === 40) {
                    break $loop0;
                  }
                }
                after_lf = false;
              }
            }
          }
        } else {
          if (v32 === 40) {
            depth = ($add(depth, 1));
          } else {
            if (v32 === 41) {
              if (depth === 0) {
                end = i;
                break $loop0;
              }
              depth = ($sub(depth, 1));
            } else {
              if (v32 === 32) {
                v81 = depth;
                v80 = v81 === 0;
                if (v80) {
                  v82 = i;
                  end = v82;
                }
                break $loop0;
              }
              if (v32 === 10) {
                v81 = depth;
                v80 = v81 === 0;
                if (v80) {
                  v82 = i;
                  end = v82;
                }
                break $loop0;
              }
              if (v32 === 9) {
                v81 = depth;
                v80 = v81 === 0;
                if (v80) {
                  v82 = i;
                  end = v82;
                }
                break $loop0;
              }
            }
          }
        }
      }
    }
    i = ($add(i, 1));
  }
  more = false;
  if (i === (input.length)) {
    if (eof) {
      if (close === 0) {
        end = i;
      }
    } else {
      more = true;
    }
  }
  return { end: end, more: more };
}

function $rust_scan_reference_brackets(bytes, depth, escaped) {
  $bytes(bytes);
  $u32(depth);
  $bool(escaped);
  let v0, i, end, byte;
  i = 0;
  end = 0;
  $loop0: while (i < bytes.length) {
    byte = bytes[i];
    i += 1;
    if (escaped) {
      escaped = false;
    } else {
      if (byte === 92) {
        escaped = true;
      } else {
        if (byte === 91) {
          if (depth === 0) {
            end = i;
            break $loop0;
          }
          depth = ($add(depth, 1));
        } else {
          if (byte === 93) {
            if (depth !== 0) {
              depth = ($sub(depth, 1));
            }
            if (depth === 0) {
              end = i;
              break $loop0;
            }
          }
        }
      }
    }
  }
  return { end: end, depth: depth, escaped: escaped };
}

function $rust_thematic_break(line) {
  $bytes(line);
  let v0, marker, count, offset, byte, v36, v38;
  if (!((line.length) < 3)) {
    v38 = $index(line, 0);
    marker = v38;
    if (marker !== 45) {
      if (marker !== 42) {
        if (marker !== 95) {
          return false;
        }
      }
    }
    count = 0;
    offset = 0;
    $loop0: while (offset < line.length) {
      v36 = $index(line, offset);
      byte = v36;
      if (byte === marker) {
        if ($lt(count, 3)) {
          count = ($add(count, 1));
        }
      } else {
        if (byte !== 32) {
          if (byte !== 9) {
            return false;
          }
        }
      }
      offset = ($add(offset, 1));
    }
    return count === 3;
  }
  return false;
}

export { $rust_advance as advance, $rust_safe_prefix as safePrefix, $rust_code_span as codeSpan, $rust_definitions as definitions, $rust_definition_slot as definitionSlot, $rust_classify_fence as classifyFenceBytes, $rust_footnote_end as footnoteEnd, $rust_reference_gap as referenceGapBytes, $rust_hold_open as holdOpen, $rust_hold_live as holdLive, $rust_hold_step as holdStep, $rust_indent as indent, $rust_list_marker as listMarker, $rust_label_step as labelStep, $rust_payload_end as payloadEnd, $rust_scan_reference_brackets as scanReferenceBrackets, $rust_thematic_break as thematicBreak };
