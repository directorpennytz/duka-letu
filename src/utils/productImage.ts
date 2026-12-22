import { isSafeImageDataUrl } from './security';

const PRODUCT_IMAGE_SIZE = 420;
const MAX_RAW_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_PRODUCT_IMAGE_DATA_URL_LEN = 150000;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Validates and compresses a product photo client-side using a clean white-padded
 * square canvas so tall or wide products are never awkwardly cropped and payloads
 * stay compact for mobile shoppers and Firestore quotas.
 */
export function processProductImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      reject(new Error('INVALID_TYPE'));
      return;
    }
    if (file.size > MAX_RAW_IMAGE_BYTES) {
      reject(new Error('FILE_TOO_LARGE'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('READ_FAILED'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('DECODE_FAILED'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = PRODUCT_IMAGE_SIZE;
        canvas.height = PRODUCT_IMAGE_SIZE;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('CANVAS_UNAVAILABLE'));
          return;
        }

        // Crisp white backdrop keeps transparent PNG/WebP cutouts clean
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, PRODUCT_IMAGE_SIZE, PRODUCT_IMAGE_SIZE);

        // Fit inside square with gentle padding (contain, never distort or clip)
        const pad = 16;
        const box = PRODUCT_IMAGE_SIZE - pad * 2;
        const scale = Math.min(box / Math.max(1, img.width), box / Math.max(1, img.height));
        const drawW = Math.round(img.width * scale);
        const drawH = Math.round(img.height * scale);
        const dx = Math.round((PRODUCT_IMAGE_SIZE - drawW) / 2);
        const dy = Math.round((PRODUCT_IMAGE_SIZE - drawH) / 2);

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, dx, dy, drawW, drawH);

        const tryEncode = (mime: 'image/webp' | 'image/jpeg', qualities: number[]): string | null => {
          for (const q of qualities) {
            const url = canvas.toDataURL(mime, q);
            if (url.startsWith(`data:${mime};base64,`) && url.length <= MAX_PRODUCT_IMAGE_DATA_URL_LEN) {
              return url;
            }
          }
          return null;
        };

        // Prefer smaller WebP when browser supports it, fall back to JPEG
        const webp = tryEncode('image/webp', [0.82, 0.7, 0.56, 0.42]);
        const jpeg = webp ?? tryEncode('image/jpeg', [0.82, 0.7, 0.56, 0.42, 0.32]);
        if (!jpeg || !isSafeImageDataUrl(jpeg)) {
          reject(new Error('TOO_LARGE_AFTER_COMPRESS'));
          return;
        }
        resolve(jpeg);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Returns the product image URL only if it passes strict raster base64 validation.
 */
export function getSafeProductImageUrl(value: string | null | undefined): string {
  return value && isSafeImageDataUrl(value) ? value : '';
}
