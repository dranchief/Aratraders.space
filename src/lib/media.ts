/**
 * Fast client-side image compression for avatars, cover images, and video posters.
 * Resizes large mobile camera photos (often 5-12 MB) into crisp <200 KB JPEG/WebP
 * so profile photo and poster uploads finish in under 1 second on cPanel/mobile networks.
 */
export async function compressImageFile(
  file: File,
  options: { maxDimension?: number; quality?: number; outputName?: string } = {}
): Promise<File> {
  const maxDimension = options.maxDimension ?? 720;
  const quality = options.quality ?? 0.84;

  // Skip compression for already-tiny files (< 180 KB)
  if (file.size <= 180 * 1024 && ['image/jpeg', 'image/webp', 'image/png'].includes(file.type)) {
    return file;
  }

  return new Promise<File>((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
    };

    img.onload = () => {
      try {
        let { naturalWidth: w, naturalHeight: h } = img;
        if (!w || !h) {
          cleanup();
          resolve(file);
          return;
        }
        if (w > maxDimension || h > maxDimension) {
          const ratio = Math.min(maxDimension / w, maxDimension / h);
          w = Math.max(1, Math.round(w * ratio));
          h = Math.max(1, Math.round(h * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup();
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);

        canvas.toBlob(
          (blob) => {
            cleanup();
            if (!blob || blob.size >= file.size) {
              resolve(file);
              return;
            }
            const baseName = (options.outputName || file.name || 'image').replace(/\.[^.]+$/, '');
            resolve(new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' }));
          },
          'image/jpeg',
          quality
        );
      } catch {
        cleanup();
        resolve(file);
      }
    };

    img.onerror = () => {
      cleanup();
      resolve(file);
    };

    img.src = objectUrl;
  });
}
