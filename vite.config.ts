import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import tailwindcss from "@tailwindcss/vite";
import postcss from "postcss";
import layers from "@csstools/postcss-cascade-layers";
import oklab from "@csstools/postcss-oklab-function";
import cmix from "@csstools/postcss-color-mix-function";

// Old Android WebViews (Chrome 70-90) ignore whole stylesheets that use @layer / oklch / color-mix.
// Lower the CSS so it renders there, and give @property variables plain defaults.
// CIE Lab (D50, CSS) -> sRGB hex, for browsers without lab().
function labToHex(L: number, a: number, b: number): string {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const e = 216 / 24389, k = 24389 / 27;
  const f3 = (t: number) => (t ** 3 > e ? t ** 3 : (116 * t - 16) / k);
  const X = f3(fx) * 0.3457 / 0.3585, Y = L > 8 ? fy ** 3 : L / k, Z = f3(fz) * (1 - 0.3457 - 0.3585) / 0.3585;
  // D50 XYZ -> linear sRGB (Bradford-adapted matrix)
  const r = 3.1341359 * X - 1.6173866 * Y - 0.4906622 * Z;
  const g = -0.9787954 * X + 1.9161415 * Y + 0.0334540 * Z;
  const bl = 0.0719453 * X - 0.2289914 * Y + 1.4052427 * Z;
  const gam = (c: number) => { c = Math.min(1, Math.max(0, c)); return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; };
  return "#" + [r, g, bl].map((c) => Math.round(gam(c) * 255).toString(16).padStart(2, "0")).join("");
}
function lowerLab(css: string): string {
  return css.replace(/lab\(\s*([\d.]+)%?\s+(-?[\d.]+)\s+(-?[\d.]+)\s*(?:\/\s*([\d.]+%?))?\s*\)/g, (m, L, a, b, al) => {
    if (m.includes("var(")) return m;
    const hex = labToHex(parseFloat(L), parseFloat(a), parseFloat(b));
    if (al === undefined) return hex;
    const n = al.endsWith("%") ? parseFloat(al) / 100 : parseFloat(al);
    return n >= 1 ? hex : hex + Math.round(n * 255).toString(16).padStart(2, "0");
  });
}
const legacyProps = () => ({
  name: "legacy-props",
  enforce: "post" as const,
  async generateBundle(_: any, bundle: any) {
    for (const f of Object.values<any>(bundle)) {
      if (!f.fileName.endsWith(".css")) continue;
      let css: string = f.source.toString();
      css = (await postcss([layers(), oklab({ preserve: false }), cmix({ preserve: false })]).process(css, { from: undefined })).css;
      css = lowerLab(css);
      const defs: string[] = [];
      css = css.replace(/@property\s+(--[\w-]+)\s*\{([^}]*)\}/g, (_m, name, body) => {
        const iv = /initial-value\s*:\s*([^;}]*)/.exec(body);
        if (iv && iv[1].trim()) defs.push(`${name}:${iv[1].trim()}`);
        return "";
      });
      if (defs.length) css += `\n*,::before,::after,::backdrop{${defs.join(";")}}\n`;
      f.source = css;
    }
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), legacyProps()],
  base: "./",
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  css: { transformer: "lightningcss", lightningcss: { targets: { chrome: 69 << 16 } } },
  build: { outDir: "dist", emptyOutDir: true, target: "es2017", cssTarget: "chrome69" },
});
