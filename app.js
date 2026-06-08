/* FOUNDRY-BUILT · PDF Form Filler — Foundry Tools (web). Uses PdfReadCore (+ZipCore).
   Detects AcroForm text-field widgets (name + rect + page), lets you type values, and
   flattens them onto the PDF as overlay text. All local. */
(function () {
  "use strict";
  const { el, download, dropzone, readFile } = RW;
  const app = document.getElementById("app");
  let doc = null, fields = [];

  function render() {
    const dz = el("div.rw-drop", null, "Drop a fillable PDF form, or click to choose.");
    dropzone(dz, load, { accept: ".pdf,application/pdf" });
    app.replaceChildren(el("div.rw-card", null, dz, el("div", { id: "form", style: { marginTop: ".8rem" } })));
    document.getElementById("rw-year").textContent = new Date().getFullYear();
  }
  async function load(files) {
    doc = PdfReadCore.load(new Uint8Array(await readFile(files[0], "buffer")));
    fields = PdfReadCore.findFields(doc);
    const f = document.getElementById("form");
    if (!fields.length) {
      f.replaceChildren(el("p.rw-warn", null, "No AcroForm text fields detected in this PDF."),
        el("p.rw-note", null, "If it's a flat (non-interactive) form, use the PDF Editor to stamp text by coordinates instead."));
      return;
    }
    f.replaceChildren(
      el("p.rw-note", null, `${fields.length} field(s) found on ${doc.pageNums.length} page(s):`),
      ...fields.map((fl, i) => el("div.rw-field", { style: { margin: ".3rem 0" } },
        el("label.rw-label", null, `${fl.name}  `, el("span.rw-note", null, `(page ${fl.page + 1})`)),
        el("input", { id: "f" + i, type: "text", placeholder: "value" }))),
      el("button.rw-btn", { style: { marginTop: ".6rem" }, onclick: save }, "Fill & download"));
  }
  function save() {
    const overlays = doc.pageNums.map(() => []);
    fields.forEach((fl, i) => {
      const v = document.getElementById("f" + i).value; if (!v) return;
      const [x1, y1, , y2] = fl.rect; // bottom-left rect
      const H = pageHeight(fl.page);
      const size = Math.min(12, Math.max(8, (y2 - y1) * 0.7));
      // convert field baseline (bottom-left) to stamp top-left y
      overlays[fl.page].push({ x: x1 + 2, y: H - y1 - size - 2, size, text: v, color: [0, 0, 0] });
    });
    download(new Blob([PdfReadCore.stamp(doc, overlays)], { type: "application/pdf" }), "filled.pdf");
  }
  function pageHeight(pi) {
    const d = doc.objects[doc.pageNums[pi]].dict;
    return +(d.match(/\/MediaBox\s*\[\s*[\d.]+\s+[\d.]+\s+[\d.]+\s+([\d.]+)/) || [, 842])[1];
  }
  render();
})();
