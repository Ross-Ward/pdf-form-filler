/* FOUNDRY-BUILT · ZIP / DEFLATE — shared core engine (pure, zero dependencies).
   From scratch: CRC-32, a full RFC-1951 INFLATE (stored / fixed-Huffman / dynamic-Huffman)
   so we can READ real compressed .zip / .epub / .xlsx files, plus a ZIP reader and a ZIP
   writer. The writer uses the STORED method (no compression) for maximum compatibility —
   it bundles files into a valid archive every tool/OS can open; reading handles DEFLATE.
   Canonical copy at 6-file-archive/_zipcore.js; each tool ships its own as core.js.
   UMD: window.ZipCore / require. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ZipCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* ---------- CRC-32 ---------- */
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  /* ---------- INFLATE (RFC 1951) ---------- */
  const LEN_BASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
  const LEN_EXTRA = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
  const DIST_BASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
  const DIST_EXTRA = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
  const CL_ORDER = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];

  function inflate(data) {
    let pos = 0, bitBuf = 0, bitCnt = 0;
    const out = [];
    const bit = () => { if (bitCnt === 0) { bitBuf = data[pos++]; bitCnt = 8; } const b = bitBuf & 1; bitBuf >>= 1; bitCnt--; return b; };
    const bits = n => { let v = 0; for (let i = 0; i < n; i++) v |= bit() << i; return v; };
    const build = lengths => {
      const count = new Array(16).fill(0);
      for (const l of lengths) count[l]++;
      count[0] = 0;
      const symbols = new Array(lengths.length); const offs = new Array(16).fill(0);
      for (let i = 1; i < 15; i++) offs[i + 1] = offs[i] + count[i];
      for (let s = 0; s < lengths.length; s++) if (lengths[s]) symbols[offs[lengths[s]]++] = s;
      return { count, symbols };
    };
    const decode = h => {
      let code = 0, first = 0, index = 0;
      for (let len = 1; len <= 15; len++) {
        code |= bit();
        const c = h.count[len];
        if (code - first < c) return h.symbols[index + (code - first)];
        index += c; first += c; first <<= 1; code <<= 1;
      }
      throw new Error("bad Huffman code");
    };

    let last;
    do {
      last = bit();
      const type = bits(2);
      if (type === 0) {
        bitCnt = 0; // byte align
        const len = data[pos] | (data[pos + 1] << 8); pos += 4; // len + nlen
        for (let i = 0; i < len; i++) out.push(data[pos++]);
      } else {
        let litH, distH;
        if (type === 1) {
          const ll = new Array(288);
          for (let i = 0; i < 144; i++) ll[i] = 8; for (let i = 144; i < 256; i++) ll[i] = 9;
          for (let i = 256; i < 280; i++) ll[i] = 7; for (let i = 280; i < 288; i++) ll[i] = 8;
          litH = build(ll); distH = build(new Array(30).fill(5));
        } else if (type === 2) {
          const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
          const clLen = new Array(19).fill(0);
          for (let i = 0; i < hclen; i++) clLen[CL_ORDER[i]] = bits(3);
          const clH = build(clLen); const lengths = [];
          while (lengths.length < hlit + hdist) {
            const sym = decode(clH);
            if (sym < 16) lengths.push(sym);
            else if (sym === 16) { const r = bits(2) + 3, p = lengths[lengths.length - 1]; for (let i = 0; i < r; i++) lengths.push(p); }
            else if (sym === 17) { const r = bits(3) + 3; for (let i = 0; i < r; i++) lengths.push(0); }
            else { const r = bits(7) + 11; for (let i = 0; i < r; i++) lengths.push(0); }
          }
          litH = build(lengths.slice(0, hlit)); distH = build(lengths.slice(hlit));
        } else throw new Error("bad block type");
        for (;;) {
          const sym = decode(litH);
          if (sym === 256) break;
          if (sym < 256) out.push(sym);
          else {
            const s = sym - 257; const len = LEN_BASE[s] + bits(LEN_EXTRA[s]);
            const ds = decode(distH); const dist = DIST_BASE[ds] + bits(DIST_EXTRA[ds]);
            const start = out.length - dist;
            for (let i = 0; i < len; i++) out.push(out[start + i]);
          }
        }
      }
    } while (!last);
    return new Uint8Array(out);
  }

  /* ---------- ZIP reader ---------- */
  function u16(d, p) { return d[p] | (d[p + 1] << 8); }
  function u32(d, p) { return (d[p] | (d[p + 1] << 8) | (d[p + 2] << 16) | (d[p + 3] << 24)) >>> 0; }

  function readZip(data) {
    // find End Of Central Directory (sig 0x06054b50) scanning from the end
    let eocd = -1;
    for (let i = data.length - 22; i >= 0; i--) if (u32(data, i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error("Not a ZIP file (no EOCD)");
    const count = u16(data, eocd + 10);
    let p = u32(data, eocd + 16); // central dir offset
    const entries = [];
    for (let n = 0; n < count; n++) {
      if (u32(data, p) !== 0x02014b50) break;
      const method = u16(data, p + 10), crc = u32(data, p + 16);
      const compSize = u32(data, p + 20), size = u32(data, p + 24);
      const nameLen = u16(data, p + 28), extraLen = u16(data, p + 30), commentLen = u16(data, p + 32);
      const localOff = u32(data, p + 42);
      const name = new TextDecoder().decode(data.subarray(p + 46, p + 46 + nameLen));
      entries.push({ name, method, crc, compSize, size, localOff });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return {
      entries,
      // returns Uint8Array of an entry's bytes (inflated if needed)
      read(entry) {
        const lh = entry.localOff;
        if (u32(data, lh) !== 0x04034b50) throw new Error("bad local header");
        const nameLen = u16(data, lh + 26), extraLen = u16(data, lh + 28);
        const start = lh + 30 + nameLen + extraLen;
        const comp = data.subarray(start, start + entry.compSize);
        if (entry.method === 0) return comp.slice();
        if (entry.method === 8) return inflate(comp);
        throw new Error("unsupported method " + entry.method);
      }
    };
  }

  /* ---------- ZIP writer (STORED) ---------- */
  // files: [{ name, data:Uint8Array }] -> Uint8Array (.zip)
  function writeZip(files) {
    const enc = new TextEncoder();
    const locals = [], central = [];
    let offset = 0;
    const push = (arr, ...vals) => { for (const v of vals) arr.push(v); };
    const w16 = (arr, v) => { arr.push(v & 0xFF, (v >> 8) & 0xFF); };
    const w32 = (arr, v) => { arr.push(v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF); };
    const cdir = [];
    const parts = [];
    for (const f of files) {
      const name = enc.encode(f.name), data = f.data, crc = crc32(data);
      const lh = [];
      w32(lh, 0x04034b50); w16(lh, 20); w16(lh, 0); w16(lh, 0); w16(lh, 0); w16(lh, 0); // sig,ver,flags,method0,time,date
      w32(lh, crc); w32(lh, data.length); w32(lh, data.length); w16(lh, name.length); w16(lh, 0);
      const lhArr = new Uint8Array(lh.length + name.length + data.length);
      lhArr.set(lh, 0); lhArr.set(name, lh.length); lhArr.set(data, lh.length + name.length);
      parts.push(lhArr);
      const cd = [];
      w32(cd, 0x02014b50); w16(cd, 20); w16(cd, 20); w16(cd, 0); w16(cd, 0); w16(cd, 0); w16(cd, 0); // sig,verMade,verNeed,flags,method,time,date
      w32(cd, crc); w32(cd, data.length); w32(cd, data.length);
      w16(cd, name.length); w16(cd, 0); w16(cd, 0); w16(cd, 0); w16(cd, 0); w32(cd, 0); w32(cd, offset); // names/extra/comment/disk/attrs/extAttrs/localOffset
      const cdArr = new Uint8Array(cd.length + name.length); cdArr.set(cd, 0); cdArr.set(name, cd.length);
      cdir.push(cdArr);
      offset += lhArr.length;
    }
    const cdStart = offset;
    let cdSize = 0; for (const c of cdir) cdSize += c.length;
    const eocd = [];
    w32(eocd, 0x06054b50); w16(eocd, 0); w16(eocd, 0); w16(eocd, files.length); w16(eocd, files.length);
    w32(eocd, cdSize); w32(eocd, cdStart); w16(eocd, 0);
    const all = [...parts, ...cdir, new Uint8Array(eocd)];
    const total = all.reduce((a, c) => a + c.length, 0);
    const out = new Uint8Array(total); let p = 0;
    for (const c of all) { out.set(c, p); p += c.length; }
    return out;
  }

  return { crc32, inflate, readZip, writeZip };
});
