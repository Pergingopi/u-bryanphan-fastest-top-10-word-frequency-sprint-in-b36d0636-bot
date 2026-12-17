// Fastest Top-10 Word Frequency Sprint in Node.
//
// Reads the single /input/<id>.in file (lowercase a-z words separated by
// whitespace) and writes the ten most frequent words to /output/<id>.out,
// one per line as "<word> <count>", count descending then word ascending
// in byte order. Fewer than ten distinct words: all of them are written.
//
// Least CPU wins, so the scan never builds a string per word occurrence:
// the input stays a Buffer, each word is hashed byte by byte as it is
// scanned, and counts live in a custom open-addressing table whose entries
// point back into the buffer (start + length). A probe only compares the
// actual bytes when the full 32-bit hash and the length both match, so
// hash collisions can never merge two different words, the word
// "constructor" is an ordinary entry, and counts are 32-bit.

import { readdirSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';

const inputName = readdirSync('/input').find((name) => name.endsWith('.in'));
const buf = readFileSync('/input/' + inputName);
const n = buf.length;

// Table capacity: a power of two comfortably above the distinct-word
// count any input of this size can hold, so probes stay near one step.
let cap = 4096;
while (cap < n / 4 && cap < 524288) cap <<= 1;
const mask = cap - 1;
const slots = new Int32Array(cap); // entry index + 1, 0 = empty
const starts = new Int32Array(cap);
const lens = new Int32Array(cap);
const hashes = new Int32Array(cap);
const counts = new Int32Array(cap);
// Latin1 text of each distinct long word, filled lazily: comparing two
// long words as strings runs in native code, far faster than a JS byte
// loop over a shared prefix of hundreds or thousands of letters. Short
// words never pay for a string; they compare byte by byte in place.
const longText = new Array(cap);
let distinct = 0;

function sameWord(entry, start, len) {
  if (len > 24) {
    let text = longText[entry];
    if (text === undefined) {
      text = buf.toString('latin1', starts[entry], starts[entry] + len);
      longText[entry] = text;
    }
    return text === buf.toString('latin1', start, start + len);
  }
  const other = starts[entry];
  for (let i = 0; i < len; i++) {
    if (buf[other + i] !== buf[start + i]) return false;
  }
  return true;
}

function addWord(start, len, hash) {
  // Finalizer so the slot index uses the whole hash, not only the low
  // bits the rolling hash leaves clustered for short words.
  let slot = (hash ^ (hash >>> 16)) & mask;
  for (;;) {
    const entry = slots[slot] - 1;
    if (entry < 0) {
      const id = distinct++;
      slots[slot] = id + 1;
      starts[id] = start;
      lens[id] = len;
      hashes[id] = hash;
      counts[id] = 1;
      return;
    }
    if (hashes[entry] === hash && lens[entry] === len && sameWord(entry, start, len)) {
      counts[entry]++;
      return;
    }
    slot = (slot + 1) & mask;
  }
}

// Scan: a word is a maximal run of bytes a-z; every other byte separates.
let wordStart = -1;
let hash = 0;
for (let i = 0; i < n; i++) {
  const c = buf[i];
  if (c >= 97 && c <= 122) {
    if (wordStart < 0) { wordStart = i; hash = 5381; }
    hash = ((hash << 5) + hash + c) | 0;
  } else if (wordStart >= 0) {
    addWord(wordStart, i - wordStart, hash);
    wordStart = -1;
  }
}
if (wordStart >= 0) addWord(wordStart, n - wordStart, hash);

// Byte-order comparison of two entries' words; a word that begins
// another comes first.
function wordLess(a, b) {
  const la = lens[a];
  const lb = lens[b];
  const shared = la < lb ? la : lb;
  const sa = starts[a];
  const sb = starts[b];
  for (let i = 0; i < shared; i++) {
    const d = buf[sa + i] - buf[sb + i];
    if (d !== 0) return d < 0;
  }
  return la < lb;
}

// Keep the best ten, sorted count descending then word ascending.
// Most entries are rejected by the count test alone; only a tie at the
// tenth count pays for a word comparison.
function bestTen() {
  const top = [];
  for (let id = 0; id < distinct; id++) {
    const count = counts[id];
    if (top.length === 10) {
      const last = top[9];
      if (count < counts[last]) continue;
      if (count === counts[last] && !wordLess(id, last)) continue;
    }
    let pos = top.length;
    while (pos > 0) {
      const prev = top[pos - 1];
      if (counts[prev] > count) break;
      if (counts[prev] === count && wordLess(prev, id)) break;
      pos--;
    }
    top.splice(pos, 0, id);
    if (top.length > 10) top.length = 10;
  }
  return top;
}

let out = '';
for (const id of bestTen()) {
  const text = longText[id] ?? buf.toString('latin1', starts[id], starts[id] + lens[id]);
  out += text + ' ' + counts[id] + '\n';
}
mkdirSync('/output', { recursive: true });
const outputPath = '/output/' + inputName.slice(0, -3) + '.out';
writeFileSync(outputPath, out, { mode: 0o644 });
chmodSync(outputPath, 0o644);
