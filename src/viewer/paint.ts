// WebKitGTK (2.50), the engine of the Linux app and GNOME Web, copies a picture to a canvas later, and by
// then may copy another page's: with two pages in view, one showed the other. A canvas meant for reading
// back is drawn at once.
const ua = navigator.userAgent;
const drawsLate = /Linux.*AppleWebKit/.test(ua) && !/Chrome|Android/.test(ua);

// Puts a rendered page on a canvas and frees it.
export function paint(canvas: HTMLCanvasElement, bmp: ImageBitmap) {
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  canvas.getContext("2d", { willReadFrequently: drawsLate })!.drawImage(bmp, 0, 0);
  bmp.close();
}
