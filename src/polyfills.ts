// Old Android WebViews (Chrome 70-90): fill missing APIs and show any JS error on screen instead of hanging silently.
const w: any = window;
function def(obj: any, name: string, fn: any) { if (!obj[name]) Object.defineProperty(obj, name, { value: fn, writable: true, configurable: true }); }
def(Array.prototype, "at", function (this: any[], i: number) { i = Math.trunc(i) || 0; if (i < 0) i += this.length; return this[i]; });
def(String.prototype, "at", function (this: string, i: number) { i = Math.trunc(i) || 0; if (i < 0) i += this.length; return this.charAt(i); });
def(String.prototype, "replaceAll", function (this: string, a: any, b: any) {
  return a instanceof RegExp ? this.replace(a, b) : this.split(a).join(b);
});
def(Object, "hasOwn", (o: any, k: string) => Object.prototype.hasOwnProperty.call(o, k));
def(Array.prototype, "findLast", function (this: any[], f: any) { for (let i = this.length - 1; i >= 0; i--) if (f(this[i], i, this)) return this[i]; });
def(Array.prototype, "findLastIndex", function (this: any[], f: any) { for (let i = this.length - 1; i >= 0; i--) if (f(this[i], i, this)) return i; return -1; });
def(Array.prototype, "toSorted", function (this: any[], f: any) { return this.slice().sort(f); });
def(Array.prototype, "toReversed", function (this: any[]) { return this.slice().reverse(); });
def(Array.prototype, "flat", function (this: any[], d = 1): any[] { return d < 1 ? this.slice() : this.reduce((a: any[], x) => a.concat(Array.isArray(x) ? (x as any).flat(d - 1) : x), []); });
def(Promise, "allSettled", (ps: any[]) => Promise.all(ps.map((p) => Promise.resolve(p).then((value) => ({ status: "fulfilled", value }), (reason) => ({ status: "rejected", reason })))));
if (!w.structuredClone) w.structuredClone = (v: any) => JSON.parse(JSON.stringify(v));
if (w.crypto && !w.crypto.randomUUID) {
  w.crypto.randomUUID = () => "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0; return (c === "x" ? r : (r & 3) | 8).toString(16);
  });
}
if (!w.ResizeObserver) w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

function show(msg: string) {
  try {
    let box = document.getElementById("hp-err");
    if (!box) {
      box = document.createElement("pre");
      box.id = "hp-err";
      box.style.cssText = "position:fixed;left:0;right:0;bottom:0;max-height:45%;overflow:auto;margin:0;padding:10px;background:#7f1d1d;color:#fff;font:12px monospace;z-index:2147483647;white-space:pre-wrap;direction:ltr;text-align:left";
      box.onclick = () => box!.remove();
      document.body.appendChild(box);
    }
    box.textContent = (box.textContent || "") + msg + "\n";
  } catch { /* ignore */ }
}
window.addEventListener("error", (e) => show("JS error: " + (e.message || "") + " @" + (e.filename || "").split("/").pop() + ":" + e.lineno));
window.addEventListener("unhandledrejection", (e: any) => show("Promise error: " + (e.reason?.message || e.reason)));

// Force Western digits 0-9 for every locale-formatted number or date.
(function () {
  const AR = /[\u0660-\u0669\u06F0-\u06F9]/g;
  const fix = (v: string) => v.replace(AR, (d) => String(d.charCodeAt(0) & 0x0f));
  const wrap = (proto: any, name: string) => {
    const orig = proto[name];
    if (!orig) return;
    proto[name] = function (...a: any[]) { return fix(String(orig.apply(this, a))); };
  };
  try {
    ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"].forEach((n) => wrap(Date.prototype, n));
    wrap(Number.prototype, "toLocaleString");
  } catch { /* ignore */ }
})();
