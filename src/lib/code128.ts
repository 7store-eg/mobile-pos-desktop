// Code 128 (Code Set B) — توليد باركود SVG بدون أي مكتبة خارجية
const PATTERNS = ["212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313", "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111", "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141", "114131", "311141", "411131", "211412", "211214", "211232", "2331112"];

/** يرجّع عروض الشرايط/المسافات (بالـ modules) بادئًا بشريط */
export function code128Widths(text: string): number[] {
  const values: number[] = [104]; // Start B
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    values.push(c >= 32 && c <= 126 ? c - 32 : 0);
  }
  let sum = values[0];
  for (let i = 1; i < values.length; i++) sum += values[i] * i;
  values.push(sum % 103, 106); // checksum + Stop
  return values.flatMap((v) => PATTERNS[v].split("").map(Number));
}

/** SVG جاهز للطباعة (أسود على أبيض) */
export function code128Svg(text: string, opts: { height?: number; module?: number } = {}): string {
  const h = opts.height ?? 40, mod = opts.module ?? 1.6, quiet = 10 * mod;
  const widths = code128Widths(text);
  let x = quiet, bars = "";
  widths.forEach((w, i) => {
    const wpx = w * mod;
    if (i % 2 === 0) bars += `<rect x="${x.toFixed(2)}" y="0" width="${wpx.toFixed(2)}" height="${h}"/>`;
    x += wpx;
  });
  const total = x + quiet;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total.toFixed(2)} ${h}" width="${total.toFixed(2)}" height="${h}" preserveAspectRatio="none" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${bars}</g></svg>`;
}
