export const COMPANY_LOGO_SRC =
  '/assets/aistudio/WhatsApp_Image_2026-12-01_at_21.57.27_6da0f6cd.jpeg';

export const FULL_LOGO_WIDTH = 774;
export const FULL_LOGO_HEIGHT = 658;
export const EMBLEM_LOGO_WIDTH = 774;
export const EMBLEM_LOGO_HEIGHT = 580;

export interface ProcessedLogoAsset {
  dataUrl: string;
  width: number;
  height: number;
  aspectRatio: number;
}

export interface LoadLogoOptions {
  onDark?: boolean;
  crop?: 'full' | 'emblem';
}

let rawImagePromise: Promise<HTMLImageElement> | null = null;
const processedCache = new Map<string, Promise<ProcessedLogoAsset>>();

function loadRawLogoImage(): Promise<HTMLImageElement> {
  if (rawImagePromise) return rawImagePromise;

  rawImagePromise = new Promise((resolve, reject) => {
    if (typeof Image === 'undefined') {
      reject(new Error('Image API unavailable'));
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load company logo asset'));
    img.src = COMPANY_LOGO_SRC;
  });

  return rawImagePromise;
}

function processLogoCanvas(
  img: HTMLImageElement,
  onDark: boolean,
  crop: 'full' | 'emblem'
): ProcessedLogoAsset {
  const srcWidth = img.naturalWidth || FULL_LOGO_WIDTH;
  const srcHeight = img.naturalHeight || FULL_LOGO_HEIGHT;
  const targetHeight =
    crop === 'emblem' ? Math.round(srcHeight * (EMBLEM_LOGO_HEIGHT / FULL_LOGO_HEIGHT)) : srcHeight;

  const canvas = document.createElement('canvas');
  canvas.width = srcWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      dataUrl: COMPANY_LOGO_SRC,
      width: srcWidth,
      height: targetHeight,
      aspectRatio: srcWidth / targetHeight,
    };
  }

  ctx.drawImage(img, 0, 0, srcWidth, targetHeight, 0, 0, srcWidth, targetHeight);
  const imageData = ctx.getImageData(0, 0, srcWidth, targetHeight);
  const data = imageData.data;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    const maxRgb = Math.max(r, g, b);
    const minRgb = Math.min(r, g, b);
    const chroma = maxRgb - minRgb;

    if (!onDark) {
      // Light / white media: smoothly knock out near-white background pixels so logo blends seamlessly
      if (minRgb >= 244 && chroma < 22) {
        data[i + 3] = 0;
      } else if (minRgb > 218 && chroma < 24) {
        const t = (244 - minRgb) / (244 - 218);
        data[i + 3] = Math.max(0, Math.min(255, Math.round(t * 255)));
      }
    } else {
      // Dark media (e.g. #0B1324 sidebar): knock out white background & brighten navy ink cleanly
      if (minRgb >= 240 && chroma < 24) {
        data[i + 3] = 0;
      } else if (b - Math.max(r, g) > 22 && minRgb < 185) {
        // Navy ink + anti-aliased navy-to-white edges -> crisp white with smooth coverage alpha
        const coverage = Math.min(1, Math.max(0, (245 - minRgb) / 145));
        data[i] = 248;
        data[i + 1] = 250;
        data[i + 2] = 252;
        data[i + 3] = Math.round(coverage * 255);
      } else {
        // Grey hexagon outline & silver bevel highlights -> cool metallic slate fading smoothly at bright edge
        const coverage =
          minRgb > 165 ? Math.min(1, Math.max(0, (240 - minRgb) / (240 - 165))) : 1;
        data[i] = Math.min(235, Math.round(r * 0.72 + 78));
        data[i + 1] = Math.min(242, Math.round(g * 0.72 + 86));
        data[i + 2] = Math.min(249, Math.round(b * 0.72 + 98));
        data[i + 3] = Math.round(coverage * 255);
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: srcWidth,
    height: targetHeight,
    aspectRatio: srcWidth / targetHeight,
  };
}

export async function loadCompanyLogoPng(
  options: LoadLogoOptions = {}
): Promise<ProcessedLogoAsset> {
  const onDark = Boolean(options.onDark);
  const crop = options.crop ?? 'full';
  const cacheKey = `${onDark ? 'dark' : 'light'}:${crop}`;

  const existing = processedCache.get(cacheKey);
  if (existing) return existing;

  const task = loadRawLogoImage()
    .then((img) => processLogoCanvas(img, onDark, crop))
    .catch(() => {
      const width = crop === 'emblem' ? EMBLEM_LOGO_WIDTH : FULL_LOGO_WIDTH;
      const height = crop === 'emblem' ? EMBLEM_LOGO_HEIGHT : FULL_LOGO_HEIGHT;
      return {
        dataUrl: COMPANY_LOGO_SRC,
        width,
        height,
        aspectRatio: width / height,
      };
    });

  processedCache.set(cacheKey, task);
  return task;
}
