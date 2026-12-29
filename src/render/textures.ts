import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import { seeded } from '../core/math';

/** Tiling grain and wind ripples, near white so it multiplies over any sand colour. */
export function sandTexture(rippleStrength: number, seed: number): CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(size, size);
  const random = seeded(seed);
  const wave = (Math.PI * 2) / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Whole numbers of waves across the tile keep it seamless.
      const warp = Math.sin(x * wave * 2) * 9 + Math.sin(x * wave * 5 + y * wave * 2) * 4;
      const ripple = Math.sin((y + warp) * wave * 22);
      const blotch = Math.sin(x * wave * 2 + 1) * Math.sin(y * wave * 3) + Math.sin(x * wave * 3 + y * wave * 2);
      const v = 236 + ripple * rippleStrength + blotch * 6 + (random() - 0.5) * 22;
      image.data.set([v, v, v, 255], (y * size + x) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  return tiled(canvas);
}

/** Tarmac: stones of every grey, darker patches and a few sealed cracks. Its brightness also serves as its relief. */
export function asphaltTexture(): CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(size, size);
  const random = seeded(29);
  const wave = (Math.PI * 2) / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const blotch = Math.sin(x * wave * 2 + Math.sin(y * wave * 3) * 2) + Math.sin(y * wave * 2 + Math.sin(x * wave) * 3 + 2);
      const stone = random() ** 3 * 46;
      const v = 196 + stone + blotch * 4 - random() * 34;
      image.data.set([v, v, v, 255], (y * size + x) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  ctx.lineCap = 'round';
  for (let k = 0; k < 7; k++) {
    let x = 40 + random() * (size - 80);
    let y = 40 + random() * (size - 80);
    ctx.strokeStyle = 'rgba(70,68,70,0.5)';
    ctx.lineWidth = 1 + random() * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let i = 0; i < 7; i++) ctx.lineTo((x += (random() - 0.5) * 44), (y += (random() - 0.4) * 34));
    ctx.stroke();
  }
  return tiled(canvas);
}

/** Pale paving slabs with dark joints. */
export function pavingTexture(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const random = seeded(8);
  const slab = size / 4;
  for (let r = 0; r < 4; r++) {
    for (let c = -1; c < 4; c++) {
      const v = 214 + random() * 32;
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(c * slab + (r % 2) * (slab / 2) + 1.5, r * slab + 1.5, slab - 3, slab - 3);
    }
    ctx.fillStyle = 'rgb(226,226,226)';
    ctx.fillRect(-1.5, r * slab + 1.5, (r % 2) * (slab / 2), slab - 3);
  }
  for (let k = 0; k < 1600; k++) {
    ctx.fillStyle = `rgba(${random() < 0.5 ? '90,84,80' : '255,255,255'},0.16)`;
    ctx.fillRect(random() * size, random() * size, 1 + random() * 2, 1 + random() * 2);
  }
  return tiled(canvas);
}

function tiled(canvas: HTMLCanvasElement) {
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Brushed metal planks running across the road, one tile per four metres. */
export function plankTexture(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const random = seeded(12);
  const planks = 5;
  for (let i = 0; i < planks; i++) {
    const v = 226 + random() * 24;
    const y = (i / planks) * size;
    ctx.fillStyle = `rgb(${v},${v},${v - 3})`;
    ctx.fillRect(0, y, size, size / planks);
    for (let k = 0; k < 60; k++) {
      const g = random() < 0.5 ? 255 : 190;
      ctx.fillStyle = `rgba(${g},${g},${g},0.13)`;
      ctx.fillRect(random() * size, y + random() * (size / planks), 30 + random() * 120, 1);
    }
    ctx.fillStyle = 'rgba(92,80,72,0.85)';
    ctx.fillRect(0, y, size, 4);
  }
  return tiled(canvas);
}

/** A soft round blob, dark in the middle: the alpha of a contact shadow. */
export function blobTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.72)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}
