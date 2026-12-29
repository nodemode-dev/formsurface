const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

async function inflate(parts: Uint8Array<ArrayBuffer>[]): Promise<Uint8Array> {
  const stream = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The samples of a grayscale PNG of 8 or 16 bits, 0 to 1. A canvas would cut 16 bits down to 8, which shows as steps in a height map. */
export async function readGrayPng(blob: Blob): Promise<{ w: number; h: number; data: Float32Array }> {
  const file = new Uint8Array(await blob.arrayBuffer());
  if (SIGNATURE.some((b, i) => file[i] !== b)) throw new Error('Not a PNG file');
  const view = new DataView(file.buffer);
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let w = 0, h = 0, bits = 0;
  for (let at = 8; at + 8 <= file.length;) {
    const length = view.getUint32(at);
    const kind = String.fromCharCode(...file.subarray(at + 4, at + 8));
    if (kind === 'IHDR') {
      w = view.getUint32(at + 8);
      h = view.getUint32(at + 12);
      bits = file[at + 16];
      if (file[at + 17] !== 0 || file[at + 20] !== 0 || (bits !== 8 && bits !== 16)) throw new Error('Only plain grayscale PNG files of 8 or 16 bits are read here');
    } else if (kind === 'IDAT') parts.push(file.slice(at + 8, at + 8 + length));
    else if (kind === 'IEND') break;
    at += length + 12;
  }
  const raw = await inflate(parts);
  const step = bits / 8, row = w * step;
  if (raw.length < (row + 1) * h) throw new Error('The PNG file is not complete');
  const data = new Float32Array(w * h);
  let above = new Uint8Array(row);
  let line = new Uint8Array(row);
  for (let y = 0; y < h; y++) {
    const start = y * (row + 1);
    const filter = raw[start];
    for (let x = 0; x < row; x++) {
      const left = x >= step ? line[x - step] : 0, up = above[x], corner = x >= step ? above[x - step] : 0;
      let guess = 0;
      if (filter === 1) guess = left;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - corner);
        guess = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      line[x] = raw[start + 1 + x] + guess;
    }
    for (let x = 0; x < w; x++) data[y * w + x] = step === 2 ? (line[x * 2] * 256 + line[x * 2 + 1]) / 65535 : line[x] / 255;
    [above, line] = [line, above];
  }
  return { w, h, data };
}
