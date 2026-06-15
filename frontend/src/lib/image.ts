/**
 * Photos are redrawn in the browser before upload. That turns PNG, WebP and HEIC into the JPEG the server accepts,
 * keeps them small on a phone connection, and drops the GPS position phones store inside pictures.
 */
export async function toJpeg(file: File, longestEdge: number, square = false): Promise<File> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('This picture cannot be read. Try a JPEG or PNG, or a PDF.');
  });
  const side = Math.min(bitmap.width, bitmap.height);
  const [sw, sh] = square ? [side, side] : [bitmap.width, bitmap.height];
  const scale = Math.min(1, longestEdge / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  canvas
    .getContext('2d')!
    .drawImage(bitmap, (bitmap.width - sw) / 2, (bitmap.height - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
  if (!blob) throw new Error('This picture could not be prepared.');
  return new File([blob], 'photo.jpg', { type: 'image/jpeg' });
}

export const prepareDocument = async (file: File) => (file.type === 'application/pdf' ? file : toJpeg(file, 2600));
