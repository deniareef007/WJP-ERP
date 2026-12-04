export interface CompressedImageResult {
  fileName: string;
  dataUrl: string;
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Gagal membaca file ${file.name}`));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error(`File ${file.name} bukan gambar yang valid.`));
      img.onload = () => resolve(img);
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export async function compressDesignImage(
  file: File,
  maxDimension = 960,
  maxChars = 400000
): Promise<CompressedImageResult> {
  const img = await loadImageFromFile(file);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung pemrosesan gambar.');
  }

  let width = img.naturalWidth || img.width || 800;
  let height = img.naturalHeight || img.height || 800;

  if (width > maxDimension || height > maxDimension) {
    if (width >= height) {
      height = Math.round((height * maxDimension) / width);
      width = maxDimension;
    } else {
      width = Math.round((width * maxDimension) / height);
      height = maxDimension;
    }
  }

  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  let quality = 0.78;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);

  while (dataUrl.length > maxChars && quality > 0.35) {
    quality -= 0.12;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }

  let downscaleAttempts = 0;
  while (dataUrl.length > maxChars && downscaleAttempts < 4) {
    downscaleAttempts += 1;
    const scale = 0.68;
    canvas.width = Math.max(120, Math.round(canvas.width * scale));
    canvas.height = Math.max(120, Math.round(canvas.height * scale));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    dataUrl = canvas.toDataURL('image/jpeg', 0.6);
  }

  return {
    fileName: file.name.slice(0, 140),
    dataUrl,
  };
}
