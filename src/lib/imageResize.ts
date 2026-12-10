// Product photos: a clear full-size JPEG for the product page and a small one for the list.
// The big one stays sharp enough to recognise a phone model or a garment detail.
export function fileToJpeg(file: File, max = 1080, quality = 0.85): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * s)), h = Math.max(1, Math.round(img.naturalHeight * s));
        const c = document.createElement("canvas"); c.width = w; c.height = h;
        const ctx = c.getContext("2d")!;
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/jpeg", quality));
      } catch (e) { URL.revokeObjectURL(url); reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad-image")); };
    img.src = url;
  });
}

// Small version for the product list / grid, so long lists stay fast.
export function fileToThumb(file: File, max = 240, quality = 0.7): Promise<string> {
  return fileToJpeg(file, max, quality);
}

// Kept for older callers: small JPEG, same behaviour as before.
export function fileToSmallJpeg(file: File, max = 360, quality = 0.72): Promise<string> {
  return fileToJpeg(file, max, quality);
}
