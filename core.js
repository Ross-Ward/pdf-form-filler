/* FOUNDRY-BUILT · PDF Reader/Editor — shared core engine (pure, zero dependencies).
   Parses an existing PDF by brute-scanning "N 0 obj" (robust against broken xref), walks the
   page tree, decodes FlateDecode streams (via our INFLATE), extracts text from content-stream
   Tj/TJ operators, and re-serializes — enabling merge, split and overlay/stamp by copying and
   renumbering objects. Pairs with PdfCore (writer). UMD: window.PdfReadCore / require.
   Note: text extraction is best-effort (simple/standard-font PDFs); complex CID fonts vary. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../6-file-archive/_zipcore.js"));
  } else root.PdfReadCore = factory(root.ZipCore);
})(typeof self !== "undefined" ? self : this, function (ZipCore) {
  "use strict";
  const latin1 = b => { let s = ""; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
  const bytesOf = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 0xFF; return u; };

  function load(data) {
    const s = latin1(data);
    const objects = {}; // num -> { dict:string, stream:Uint8Array|null }
    const re = /(\d+)\s+\d+\s+obj/g; let m;
    const starts = [];
    while ((m = re.exec(s)) !== null) starts.push({ num: +m[1], at: m.index, bodyAt: m.index + m[0].length });
    for (let i = 0; i < starts.length; i++) {
      const cur = starts[i], end = s.indexOf("endobj", cur.bodyAt);
      const body = s.slice(cur.bodyAt, end < 0 ? s.length : end);
      const sIdx = body.indexOf("stream");
      let dict, stream = null;
      if (sIdx >= 0) {
        dict = body.slice(0, sIdx);
        let ds = cur.bodyAt + sIdx + 6;
        if (s[ds] === "\r") ds++; if (s[ds] === "\n") ds++;
        // length: prefer /Length N (numeric); else search "endstream"
        const lm = dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
        let de;
        if (lm) de = ds + +lm[1];
        else { de = s.indexOf("endstream", ds); }
        stream = data.subarray(ds, de);
        dict = dict; // dict already sliced
      } else dict = body;
      objects[cur.num] = { dict, stream };
    }
    // find catalog
    let rootNum = null;
    const tr = s.lastIndexOf("/Root");
    if (tr >= 0) { const rm = s.slice(tr).match(/\/Root\s+(\d+)\s+\d+\s+R/); if (rm) rootNum = +rm[1]; }
    if (rootNum == null) for (const n in objects) if (/\/Type\s*\/Catalog/.test(objects[n].dict)) { rootNum = +n; break; }

    // walk page tree
    const pageNums = [];
    const resolvePages = num => {
      const o = objects[num]; if (!o) return;
      if (/\/Type\s*\/Page(?![sR])/.test(o.dict) || (/\/MediaBox/.test(o.dict) && !/\/Kids/.test(o.dict))) { pageNums.push(num); return; }
      const kids = (o.dict.match(/\/Kids\s*\[([^\]]*)\]/) || [, ""])[1];
      const refs = kids.match(/(\d+)\s+\d+\s+R/g) || [];
      for (const r of refs) resolvePages(+r.match(/\d+/)[0]);
    };
    if (rootNum != null) { const cat = objects[rootNum]; const pm = cat && cat.dict.match(/\/Pages\s+(\d+)\s+\d+\s+R/); if (pm) resolvePages(+pm[1]); }
    if (!pageNums.length) for (const n in objects) if (/\/Type\s*\/Page(?![sR])/.test(objects[n].dict)) pageNums.push(+n);

    function streamBytes(num) {
      const o = objects[num]; if (!o || !o.stream) return new Uint8Array(0);
      if (/\/Filter\s*\/FlateDecode/.test(o.dict)) { try { return ZipCore.inflate(o.stream); } catch { return o.stream; } }
      return o.stream;
    }
    function pageContent(num) {
      const o = objects[num]; if (!o) return new Uint8Array(0);
      const cm = o.dict.match(/\/Contents\s+(\d+)\s+\d+\s+R/);
      if (cm) return streamBytes(+cm[1]);
      const arr = o.dict.match(/\/Contents\s*\[([^\]]*)\]/);
      if (arr) { const refs = arr[1].match(/(\d+)\s+\d+\s+R/g) || []; let out = []; for (const r of refs) out.push(...streamBytes(+r.match(/\d+/)[0])); return new Uint8Array(out); }
      return new Uint8Array(0);
    }

    return { data, objects, rootNum, pageNums, streamBytes, pageContent,
      extractText() { return pageNums.map(n => extractTextFromContent(latin1(pageContent(n)))).join("\n\n"); } };
  }

  function unescapePdfStr(str) {
    return str.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (m, c) => {
      if (c === "n") return "\n"; if (c === "r") return "\r"; if (c === "t") return "\t";
      if (c === "b") return "\b"; if (c === "f") return "\f"; if (c === "(" || c === ")" || c === "\\") return c;
      return String.fromCharCode(parseInt(c, 8));
    });
  }
  function hexToStr(h) { h = h.replace(/\s/g, ""); if (h.length % 2) h += "0"; let s = ""; for (let i = 0; i < h.length; i += 2) s += String.fromCharCode(parseInt(h.substr(i, 2), 16)); return s; }

  function extractTextFromContent(content) {
    let out = "";
    // tokenise text-show operators in order
    const re = /\((?:\\.|[^\\()]|\([^)]*\))*\)\s*Tj|\[((?:[^\]]|\\\])*)\]\s*TJ|<([0-9A-Fa-f\s]*)>\s*Tj|(Td|TD|T\*|')/g;
    let m;
    while ((m = re.exec(content)) !== null) {
      const tok = m[0];
      if (tok.endsWith("Tj") && tok[0] === "(") { out += unescapePdfStr(tok.slice(1, tok.lastIndexOf(")"))); }
      else if (tok.endsWith("TJ")) {
        const inner = m[1] || "";
        const parts = inner.match(/\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]*>|-?\d+\.?\d*/g) || [];
        for (const p of parts) {
          if (p[0] === "(") out += unescapePdfStr(p.slice(1, -1));
          else if (p[0] === "<") out += hexToStr(p.slice(1, -1));
          else if (+p < -100) out += " "; // large negative kerning ~ space
        }
      }
      else if (tok[0] === "<") out += hexToStr(m[3] || "");
      else out += "\n"; // Td/TD/T*/' = new line/position
    }
    return out.replace(/\n{3,}/g, "\n\n").trim();
  }

  // ---- merge: combine multiple loaded docs into one PDF (Uint8Array) ----
  function serialize(allObjs, pageRefs) {
    // allObjs: [{dict, stream}] in new order; refs already remapped; page /Parent set later
    const N = allObjs.length + 2; // +catalog +pages
    const catalogN = 1, pagesN = 2;
    const chunks = []; let offset = 0; const offsets = [];
    const pushS = s => { const b = bytesOf(s); chunks.push(b); offset += b.length; };
    const pushB = b => { chunks.push(b); offset += b.length; };
    const writeObj = (n, dict, stream) => {
      offsets[n] = offset; pushS(`${n} 0 obj\n`); pushS(dict.trim());
      if (stream) { pushS("\nstream\n"); pushB(stream); pushS("\nendstream"); }
      pushS("\nendobj\n");
    };
    pushS("%PDF-1.7\n%\xE2\xE3\xCF\xD3\n");
    writeObj(catalogN, "<< /Type /Catalog /Pages 2 0 R >>");
    writeObj(pagesN, `<< /Type /Pages /Kids [${pageRefs.map(r => r + " 0 R").join(" ")}] /Count ${pageRefs.length} >>`);
    allObjs.forEach((o, i) => writeObj(i + 3, o.dict, o.stream));
    const xo = offset;
    let xref = `xref\n0 ${N + 1}\n0000000000 65535 f \n`;
    for (let n = 1; n <= N; n++) xref += String(offsets[n] || 0).padStart(10, "0") + " 00000 n \n";
    pushS(xref); pushS(`trailer\n<< /Size ${N + 1} /Root 1 0 R >>\nstartxref\n${xo}\n%%EOF\n`);
    const total = chunks.reduce((a, c) => a + c.length, 0), out = new Uint8Array(total); let p = 0;
    for (const c of chunks) { out.set(c, p); p += c.length; }
    return out;
  }

  // build merged/selected pdf from [{doc, pages:[indices]|null}]
  function assemble(selections) {
    const newObjs = []; const pageRefs = [];
    for (const sel of selections) {
      const doc = sel.doc;
      const oldNums = Object.keys(doc.objects).map(Number);
      // assign new dense object numbers in push order (index+3 == new number)
      let next = newObjs.length + 3; const localMap = {};
      for (const n of oldNums) localMap[n] = next++;
      const remap = dict => dict.replace(/(\d+)\s+0\s+R/g, (mm, num) => (localMap[+num] != null ? localMap[+num] : 0) + " 0 R");
      for (const n of oldNums) {
        let dict = remap(doc.objects[n].dict);
        if (/\/Type\s*\/Page(?![sR])/.test(dict)) dict = dict.replace(/\/Parent\s+\d+\s+0\s+R/, "/Parent 2 0 R").replace(/(<<)(?![\s\S]*\/Parent)/, "$1 /Parent 2 0 R");
        newObjs.push({ dict, stream: doc.objects[n].stream });
      }
      const wanted = sel.pages == null ? doc.pageNums : sel.pages.map(i => doc.pageNums[i]).filter(x => x != null);
      for (const pn of wanted) if (localMap[pn] != null) pageRefs.push(localMap[pn]);
    }
    return serialize(newObjs, pageRefs);
  }

  // ---- stamp: overlay text onto an existing PDF's pages (keeps original content) ----
  // overlays: array indexed by page order; each = [{x,y,text,size,color:[r,g,b]}] in top-left points
  function stamp(doc, overlays) {
    const esc = s => String(s).replace(/[\\()]/g, c => "\\" + c).replace(/[\r\n]/g, " ");
    const oldNums = Object.keys(doc.objects).map(Number);
    let next = 3; const localMap = {};
    for (const n of oldNums) localMap[n] = next++;
    const remap = d => d.replace(/(\d+)\s+0\s+R/g, (mm, num) => (localMap[+num] != null ? localMap[+num] : 0) + " 0 R");
    const newObjs = [];
    const pageRefsByOld = doc.pageNums.map(n => localMap[n]);
    for (const n of oldNums) {
      let dict = remap(doc.objects[n].dict);
      if (/\/Type\s*\/Page(?![sR])/.test(dict)) dict = dict.replace(/\/Parent\s+\d+\s+0\s+R/, "/Parent 2 0 R");
      newObjs.push({ _old: n, dict, stream: doc.objects[n].stream });
    }
    // shared overlay font
    const fontNum = newObjs.length + 3;
    newObjs.push({ dict: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>", stream: null });

    doc.pageNums.forEach((oldPageNum, pi) => {
      const ops = overlays && overlays[pi]; if (!ops || !ops.length) return;
      const obj = newObjs.find(o => o._old === oldPageNum); if (!obj) return;
      const H = (obj.dict.match(/\/MediaBox\s*\[\s*[\d.]+\s+[\d.]+\s+[\d.]+\s+([\d.]+)/) || [, "792"])[1];
      let content = "";
      for (const op of ops) {
        const c = op.color || [0, 0, 0], size = op.size || 12;
        content += `q BT /FF1 ${size} Tf ${c[0]} ${c[1]} ${c[2]} rg 1 0 0 1 ${op.x} ${(+H - op.y - size)} Tm (${esc(op.text)}) Tj ET Q\n`;
      }
      const cb = bytesOf(content);
      const ovlNum = newObjs.length + 3;
      newObjs.push({ dict: `<< /Length ${cb.length} >>`, stream: cb });
      // patch page /Contents to include overlay
      if (/\/Contents\s*\[/.test(obj.dict)) obj.dict = obj.dict.replace(/(\/Contents\s*\[[^\]]*)\]/, `$1 ${ovlNum} 0 R]`);
      else obj.dict = obj.dict.replace(/\/Contents\s+(\d+)\s+0\s+R/, `/Contents [$1 0 R ${ovlNum} 0 R]`);
      // ensure /FF1 font in resources
      if (/\/Font\s*<</.test(obj.dict)) obj.dict = obj.dict.replace(/\/Font\s*<</, `/Font << /FF1 ${fontNum} 0 R`);
      else if (/\/Resources\s*<</.test(obj.dict)) obj.dict = obj.dict.replace(/\/Resources\s*<</, `/Resources << /Font << /FF1 ${fontNum} 0 R >>`);
      else obj.dict = obj.dict.replace(/>>\s*$/, `/Resources << /Font << /FF1 ${fontNum} 0 R >> >>`);
    });
    newObjs.forEach(o => delete o._old);
    return serialize(newObjs, pageRefsByOld);
  }

  // ---- detect AcroForm-ish text fields: page index, name, rect(bottom-left), size ----
  function findFields(doc) {
    const fields = [];
    doc.pageNums.forEach((pn, pi) => {
      const annots = (doc.objects[pn].dict.match(/\/Annots\s*\[([^\]]*)\]/) || [, ""])[1];
      const refs = annots.match(/(\d+)\s+\d+\s+R/g) || [];
      for (const r of refs) {
        const an = doc.objects[+r.match(/\d+/)[0]]; if (!an) continue;
        if (!/\/Subtype\s*\/Widget/.test(an.dict)) continue;
        const name = (an.dict.match(/\/T\s*\(([^)]*)\)/) || [, ""])[1];
        const rect = (an.dict.match(/\/Rect\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/) || []).slice(1).map(Number);
        if (rect.length === 4) fields.push({ page: pi, name: name || `field${fields.length + 1}`, rect });
      }
    });
    return fields;
  }

  return { load, assemble, serialize, stamp, findFields, extractTextFromContent };
});
