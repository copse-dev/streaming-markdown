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
  let v0, invalid, i, v16, start, marker, v29, v30, v31, v32, v33, v34, v35, v36, v37, v38, v39, width, v41, v42, v43, v44, v45, closing, newline, v48, v49, v50, v51, v52, b, v54, v55, v56, v57, v58, v59, v60, v61, v62, v63, v64, v65, v66, v67, v68, v69, v70, v72, v74, v76, v78, v80, v82;
  invalid = { start: 0, width: 0, closing: false };
  i = 0;
  $loop0: while (i < line.length) {
    if (!($lt(i, 3))) {
      break $loop0;
    }
    v72 = $index(line, i);
    if (!((v72) === 32)) {
      break $loop0;
    }
    i = ($add(i, 1));
  }
  v16 = (i >= (line.length));
  if (v16) {
    v0 = invalid;
  } else {
    start = i;
    v82 = $index(line, i);
    marker = v82;
    if (marker !== 96) {
      if (marker !== 126) {
        v0 = invalid;
      } else {
        $loop0: while (true) {
          v31 = i;
          v30 = v31;
          v33 = line;
          v32 = v33.length;
          v29 = v30 < v32;
          if (v29) {
            v37 = i;
            v36 = v37;
            v74 = $index(line, v36);
            v35 = v74;
            v38 = marker;
            v34 = v35 === v38;
            if (v34) {
              v39 = $add(i, 1);
              i = v39;
              continue $loop0;
            } else {
              break $loop0;
            }
          } else {
            break $loop0;
          }
        }
        v41 = i;
        v42 = start;
        v43 = $sub(v41, v42);
        width = v43;
        v45 = width;
        v44 = $lt(v45, 3);
        if (v44) {
          v0 = invalid;
        } else {
          closing = true;
          newline = false;
          $loop0: while (true) {
            v50 = i;
            v49 = v50;
            v52 = line;
            v51 = v52.length;
            v48 = v49 < v51;
            if (!(v48)) {
              v68 = start;
              v69 = width;
              v70 = closing;
              return { start: v68, width: v69, closing: v70 };
            }
            v55 = i;
            v54 = v55;
            v76 = $index(line, v54);
            b = v76;
            v57 = b;
            v56 = v57 === 10;
            if (v56) {
              newline = true;
              v67 = $add(i, 1);
              i = v67;
              continue $loop0;
            } else {
              v59 = b;
              v58 = v59 !== 32;
              if (v58) {
                v61 = b;
                v60 = v61 !== 9;
                if (v60) {
                  v62 = newline;
                  if (v62) {
                    break $loop0;
                  } else {
                    v64 = b;
                    v63 = v64 === 96;
                    if (v63) {
                      v66 = marker;
                      v65 = v66 === 96;
                      if (v65) {
                        break $loop0;
                      } else {
                        closing = false;
                        v67 = $add(i, 1);
                        i = v67;
                        continue $loop0;
                      }
                    } else {
                      closing = false;
                      v67 = $add(i, 1);
                      i = v67;
                      continue $loop0;
                    }
                  }
                } else {
                  v67 = $add(i, 1);
                  i = v67;
                  continue $loop0;
                }
              } else {
                v67 = $add(i, 1);
                i = v67;
                continue $loop0;
              }
            }
          }
          v0 = invalid;
        }
      }
    } else {
      $loop0: while (true) {
        v31 = i;
        v30 = v31;
        v33 = line;
        v32 = v33.length;
        v29 = v30 < v32;
        if (v29) {
          v37 = i;
          v36 = v37;
          v78 = $index(line, v36);
          v35 = v78;
          v38 = marker;
          v34 = v35 === v38;
          if (v34) {
            v39 = $add(i, 1);
            i = v39;
            continue $loop0;
          } else {
            break $loop0;
          }
        } else {
          break $loop0;
        }
      }
      v41 = i;
      v42 = start;
      v43 = $sub(v41, v42);
      width = v43;
      v45 = width;
      v44 = $lt(v45, 3);
      if (v44) {
        v0 = invalid;
      } else {
        closing = true;
        newline = false;
        $loop0: while (true) {
          v50 = i;
          v49 = v50;
          v52 = line;
          v51 = v52.length;
          v48 = v49 < v51;
          if (!(v48)) {
            v68 = start;
            v69 = width;
            v70 = closing;
            return { start: v68, width: v69, closing: v70 };
          }
          v55 = i;
          v54 = v55;
          v80 = $index(line, v54);
          b = v80;
          v57 = b;
          v56 = v57 === 10;
          if (v56) {
            newline = true;
            v67 = $add(i, 1);
            i = v67;
            continue $loop0;
          } else {
            v59 = b;
            v58 = v59 !== 32;
            if (v58) {
              v61 = b;
              v60 = v61 !== 9;
              if (v60) {
                v62 = newline;
                if (v62) {
                  break $loop0;
                } else {
                  v64 = b;
                  v63 = v64 === 96;
                  if (v63) {
                    v66 = marker;
                    v65 = v66 === 96;
                    if (v65) {
                      break $loop0;
                    } else {
                      closing = false;
                      v67 = $add(i, 1);
                      i = v67;
                      continue $loop0;
                    }
                  } else {
                    closing = false;
                    v67 = $add(i, 1);
                    i = v67;
                    continue $loop0;
                  }
                }
              } else {
                v67 = $add(i, 1);
                i = v67;
                continue $loop0;
              }
            } else {
              v67 = $add(i, 1);
              i = v67;
              continue $loop0;
            }
          }
        }
        v0 = invalid;
      }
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
  let v0, i, len, number, digits, byte, v31, end, delimiter, v47, allowed, v75, v76, v81, v83, v85, v87, v89;
  i = 0;
  len = prefix.length;
  $loop0: while (true) {
    if ($lt(i, 3)) {
      if (!(i < len)) {
        break $loop0;
      }
      v81 = $index(prefix, i);
      if (!((v81) === 32)) {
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
      v83 = $index(prefix, i);
      byte = v83;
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
    v89 = $index(prefix, i);
    v47 = v89;
    if (digits !== 0) {
      if (v47 === 46) {
        allowed = true;
      } else {
        allowed = v47 === 41;
      }
    } else {
      if (v47 === 45) {
        allowed = true;
      } else {
        if (v47 === 42) {
          allowed = true;
        } else {
          allowed = v47 === 43;
        }
      }
    }
    if (allowed) {
      i = ($add(i, 1));
      if (i === len) {
        v75 = i;
        end = v75;
        v76 = v47;
        delimiter = v76;
      } else {
        v87 = $index(prefix, i);
        if ((v87) === 32) {
          v75 = i;
          end = v75;
          v76 = v47;
          delimiter = v76;
        } else {
          v85 = $index(prefix, i);
          if ((v85) === 9) {
            v75 = i;
            end = v75;
            v76 = v47;
            delimiter = v76;
          }
        }
      }
    }
  }
  return { end: end, delimiter: delimiter, number: number };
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

export { $rust_advance as advance, $rust_safe_prefix as safePrefix, $rust_code_span as codeSpan, $rust_definitions as definitions, $rust_definition_slot as definitionSlot, $rust_classify_fence as classifyFenceBytes, $rust_footnote_end as footnoteEnd, $rust_reference_gap as referenceGapBytes, $rust_indent as indent, $rust_list_marker as listMarker, $rust_payload_end as payloadEnd, $rust_scan_reference_brackets as scanReferenceBrackets, $rust_thematic_break as thematicBreak };
