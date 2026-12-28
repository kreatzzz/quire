import { isLinuxApp } from "../native";

// Puts a rendered page on a canvas and frees it. WebKitGTK (2.50) copies the picture later, and by then
// may copy another page's: with two pages in view, one showed the other. A canvas meant for reading
// back is drawn at once.
export function paint(canvas: HTMLCanvasElement, bmp: ImageBitmap) {
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  canvas.getContext("2d", { willReadFrequently: isLinuxApp })!.drawImage(bmp, 0, 0);
  bmp.close();
}
