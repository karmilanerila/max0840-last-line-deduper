// Last-Line Deduper: keep each distinct line's last occurrence, byte-exact.
// Backward byte walk over the whole buffer. Lines of at most 2 bytes hit
// a direct seen-table; lines up to 6 bytes use an exact packed key in an
// open-addressing table; longer lines use a 32-bit hash confirmed by a
// full byte compare. Kept segments are compacted in place against the
// tail of the buffer, so the answer is the buffer's suffix. A long
// line's table slot points at its tail copy, which later copies (all
// written below it) never overwrite.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const names = readdirSync(inDir);
let name = names[0];
for (const n of names) if (n.endsWith(".in")) { name = n; break; }
const buf = readFileSync(inDir + "/" + name);
const len = buf.length;
const outName = name.endsWith(".in") ? name.slice(0, -3) + ".out" : name + ".out";

if (len === 0) {
  writeFileSync(outDir + "/" + outName, buf);
} else {
  let cap = 1024;
  while (cap < (len >> 3) && cap < 2097152) cap <<= 1;
  let mask = cap - 1;
  // tag > 0: exact key for a line of 3..6 bytes (length in the top bits);
  // tag < 0: -(hash32 + 1) for a longer line. poss: line start + 1.
  let tags = new Float64Array(cap);
  let poss = new Int32Array(cap);
  let count = 0;

  const seen1 = new Uint8Array(256);
  const seen2 = new Uint8Array(65536);
  let seen0 = 0;

  const mixOf = (tag, lineLen, firstByte) => {
    let mix = Math.imul((tag | 0) ^ (firstByte << 8) ^ Math.imul(lineLen + 1, 0x27d4eb2f), 0x85ebca6b);
    return mix ^ (mix >>> 13);
  };

  const growTable = () => {
    const oTags = tags, oPoss = poss, oCap = cap;
    cap <<= 1; mask = cap - 1;
    tags = new Float64Array(cap); poss = new Int32Array(cap);
    for (let i = 0; i < oCap; i++) {
      const p = oPoss[i];
      if (p === 0) continue;
      const tag = oTags[i];
      let lineLen;
      if (tag > 0) lineLen = ((tag - 1) / 281474976710656) | 0;
      else { lineLen = 0; while (buf[p - 1 + lineLen] !== 10) lineLen++; }
      let idx = mixOf(tag, lineLen, buf[p - 1]) & mask;
      while (poss[idx] !== 0) idx = (idx + 1) & mask;
      poss[idx] = p; tags[idx] = tag;
    }
  };

  let cursor = len; // kept segments occupy buf[cursor..len)
  let end = len - 1; // exclusive end of current line (byte before its LF)
  for (let i = len - 2; i >= -1; i--) {
    if (i >= 0 && buf[i] !== 10) continue;
    const start = i + 1;
    const lineLen = end - start;
    let dup = false;
    let slot = -1;
    if (lineLen <= 2) {
      if (lineLen === 2) {
        const k = buf[start] | (buf[start + 1] << 8);
        if (seen2[k]) dup = true; else seen2[k] = 1;
      } else if (lineLen === 1) {
        const k = buf[start];
        if (seen1[k]) dup = true; else seen1[k] = 1;
      } else if (seen0) dup = true; else seen0 = 1;
    } else {
      let tag;
      if (lineLen <= 6) {
        let key = 0;
        for (let j = end - 1; j >= start; j--) key = key * 256 + buf[j];
        tag = key + lineLen * 281474976710656 + 1;
      } else {
        let h = 0x811c9dc5 ^ lineLen;
        for (let j = start; j < end; j++) h = Math.imul(h ^ buf[j], 0x01000193);
        tag = -(Math.imul(h ^ (h >>> 13), 0x85ebca6b) >>> 0) - 1;
      }
      let idx = mixOf(tag, lineLen, buf[start]) & mask;
      for (;;) {
        const p = poss[idx];
        if (p === 0) {
          poss[idx] = start + 1; tags[idx] = tag;
          count++; slot = idx;
          break;
        }
        if (tags[idx] === tag) {
          if (tag > 0) { dup = true; break; }
          const q = p - 1;
          let same = buf[q + lineLen] === 10;
          if (same) {
            for (let j = 0; j < lineLen; j++) {
              if (buf[q + j] !== buf[start + j]) { same = false; break; }
            }
          }
          if (same) { dup = true; break; }
        }
        idx = (idx + 1) & mask;
      }
    }
    if (!dup) {
      const segLen = lineLen + 1;
      const dest = cursor - segLen;
      if (dest !== start) {
        for (let j = segLen - 1; j >= 0; j--) buf[dest + j] = buf[start + j];
        if (slot >= 0 && lineLen > 6) poss[slot] = dest + 1;
      }
      cursor = dest;
      if (count > (cap * 7) / 10) growTable();
    }
    end = i;
  }

  writeFileSync(outDir + "/" + outName, buf.subarray(cursor));
}
