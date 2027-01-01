/* ============================================================================
   Foundry Tools — shared micro-helpers (hand-written, zero dependencies).
   No framework, no build step. ~2KB of plain DOM + file utilities that every
   tool reuses. Everything runs in the browser; nothing is ever uploaded.
   ========================================================================== */
(function (g) {
  "use strict";
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  /* element factory: el('button.rw-btn', {onclick}, 'Go') */
  function el(spec, attrs, ...kids) {
    const m = spec.match(/^([a-z0-9]+)?(.*)$/i);
    const tag = m[1] || "div";
    const node = document.createElement(tag);
    (m[2].match(/[.#][^.#]+/g) || []).forEach(t => {
      if (t[0] === ".") node.classList.add(t.slice(1));
      else node.id = t.slice(1);
    });
    if (attrs) for (const k in attrs) {
      if (k === "style" && typeof attrs[k] === "object") Object.assign(node.style, attrs[k]);
      else if (k.startsWith("on") && typeof attrs[k] === "function")
        node.addEventListener(k.slice(2).toLowerCase(), attrs[k]);
      else if (attrs[k] != null) node.setAttribute(k, attrs[k]);
    }
    kids.flat().forEach(c => node.append(c instanceof Node ? c : document.createTextNode(c)));
    return node;
  }

  /* trigger a client-side download from a Blob/string — no server round-trip */
  function download(data, filename, mime) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime || "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = el("a", { href: url, download: filename });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  /* copy text to clipboard, resolves to boolean */
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch { return false; }
  }

  /* wire a drop zone + hidden file input to one callback(FileList) */
  function dropzone(node, onFiles, opts) {
    opts = opts || {};
    const input = el("input", { type: "file", accept: opts.accept || "", multiple: opts.multiple ? "" : null,
      style: { display: "none" } });
    node.append(input);
    node.addEventListener("click", () => input.click());
    input.addEventListener("change", () => { if (input.files.length) onFiles(input.files); input.value = ""; });
    ["dragenter", "dragover"].forEach(e => node.addEventListener(e, ev => { ev.preventDefault(); node.classList.add("drag"); }));
    ["dragleave", "drop"].forEach(e => node.addEventListener(e, ev => { ev.preventDefault(); node.classList.remove("drag"); }));
    node.addEventListener("drop", ev => { if (ev.dataTransfer.files.length) onFiles(ev.dataTransfer.files); });
    return input;
  }

  /* human-readable byte size */
  function bytes(n) {
    if (n < 1024) return n + " B";
    const u = ["KB", "MB", "GB", "TB"]; let i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
    return n.toFixed(n < 10 ? 2 : 1) + " " + u[i];
  }

  const readFile = (file, as) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result); r.onerror = rej;
    if (as === "buffer") r.readAsArrayBuffer(file);
    else if (as === "url") r.readAsDataURL(file);
    else r.readAsText(file);
  });

  /* Tie each visible label to its field, so screen readers can name the field and clicking
     the label focuses it. Looks at the label just before the field, or just before its row. */
  let labelId = 0;
  function linkLabels() {
    $$("input:not([type=file]):not([type=hidden]),select,textarea").forEach(f => {
      if ((f.labels && f.labels.length) || f.hasAttribute("aria-label") || f.hasAttribute("aria-labelledby")) return;
      const row = f.parentElement;
      const l = [f.previousElementSibling, row && row.previousElementSibling].find(x => x && x.tagName === "LABEL" && !x.htmlFor && !x.control);
      if (!l) return;
      if (!f.id) f.id = "rw-f" + (++labelId);
      l.htmlFor = f.id;
    });
  }
  function watchLabels() {
    linkLabels();
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => { queued = false; linkLabels(); });
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState !== "loading") watchLabels();
  else document.addEventListener("DOMContentLoaded", watchLabels);

  g.RW = { $, $$, el, download, copy, dropzone, bytes, readFile };

  /* Optional, privacy-first monetization — entirely OFF unless window.RW_CONFIG is set.
     No cookies, no third-party scripts by default, and Do-Not-Track is always honoured,
     so the "no tracking" promise holds out of the box. Configure per deploy (see MONETIZATION.md). */
  function initExtras() {
    const cfg = g.RW_CONFIG || {};
    const dnt = navigator.doNotTrack === "1" || navigator.doNotTrack === "yes" || g.doNotTrack === "1";
    if (cfg.analytics && !dnt) {
      try { navigator.sendBeacon(cfg.analytics, JSON.stringify({ p: location.pathname, r: document.referrer, t: Date.now() })); } catch (e) {}
    }
    if (cfg.ads) {
      const slot = el("div.rw-ad", { id: "rw-ad", "aria-label": "Advertisement" }, el("span", null, "Advertisement"));
      const main = document.querySelector("main");
      if (main) main.appendChild(slot);
      if (typeof cfg.ads === "function") cfg.ads(slot); // hook to inject your ad network into the slot
    }
  }
  if (document.readyState !== "loading") initExtras();
  else document.addEventListener("DOMContentLoaded", initExtras);
})(window);
