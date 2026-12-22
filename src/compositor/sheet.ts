// A contact sheet: frames drawn one after another, side by side in one picture, each with a label.

const GAP = 6;

/** The page can only hand text back, so files leave it in base64. */
export async function base64(data: Blob | Uint8Array) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export function createSheet(source: HTMLCanvasElement) {
  let sheet: HTMLCanvasElement | null = null;
  return {
    /** Puts the frame on `source` in place `index` of `count`; the first one starts a new sheet. */
    tile(index: number, count: number, columns: number, cell: number, label: string) {
      const height = Math.round((cell * source.height) / source.width);
      if (index === 0 || !sheet) {
        sheet = document.createElement('canvas');
        sheet.width = columns * (cell + GAP) - GAP;
        sheet.height = Math.ceil(count / columns) * (height + GAP) - GAP;
        const c = sheet.getContext('2d')!;
        c.fillStyle = '#202226';
        c.fillRect(0, 0, sheet.width, sheet.height);
      }
      const c = sheet.getContext('2d')!;
      const x = (index % columns) * (cell + GAP), y = Math.floor(index / columns) * (height + GAP);
      c.imageSmoothingQuality = 'high';
      c.drawImage(source, x, y, cell, height);
      const size = Math.max(11, Math.round(cell / 34));
      c.font = `600 ${size}px system-ui, sans-serif`;
      c.textBaseline = 'middle';
      const width = Math.min(cell - size, c.measureText(label).width + size);
      c.fillStyle = 'rgba(0, 0, 0, 0.62)';
      c.beginPath();
      c.roundRect(x + size * 0.5, y + height - size * 2.1, width, size * 1.6, size * 0.4);
      c.fill();
      c.fillStyle = '#ffffff';
      c.fillText(label, x + size, y + height - size * 1.25, width - size);
    },
    async picture() {
      if (!sheet) throw new Error('The sheet has no frames.');
      const blob = await new Promise<Blob | null>((done) => sheet!.toBlob(done, 'image/png'));
      sheet = null;
      if (!blob) throw new Error('The sheet could not be saved as an image; ask for fewer frames.');
      return base64(blob);
    },
  };
}
