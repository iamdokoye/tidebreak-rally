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

/** Turn heights into a picture that is already lit from one side: light edges, dark gaps. `tone` is each spot's own brightness. */
function carved(size: number, height: Float32Array, tone: (i: number) => number, strength: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(size, size);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const edge = at(x + 1, y + 1) - at(x - 1, y - 1);
      const v = tone(i) * (1 + Math.max(-0.42, Math.min(0.3, edge * strength)));
      image.data.set([v, v, v, 255], i * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = tiled(canvas);
  texture.userData.height = height; // for its normal map
  return texture;
}

/** Driven sand: deep wandering ruts with tread marks and raised lips, footprints and small stones. Nine metres across. */
export function rutTexture(): CanvasTexture {
  const size = 512;
  const random = seeded(51);
  const wave = (Math.PI * 2) / size;
  const height = new Float32Array(size * size);
  const ruts = Array.from({ length: 5 }, (_, k) => ({ x: ((k + 0.1 + random() * 0.8) / 5) * size, a: random() * 6.28, b: random() * 6.28, sway: 4 + random() * 9, wide: 10 + random() * 6, deep: 0.3 + random() * 0.5 }));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let h = Math.sin((y + Math.sin(x * wave * 2) * 9) * wave * 26) * 0.05 + (random() - 0.5) * 0.16 + Math.sin(x * wave * 3 + y * wave * 2) * 0.08;
      for (const r of ruts) {
        let d = x - (r.x + Math.sin(y * wave + r.a) * r.sway + Math.sin(y * wave * 2 + r.b) * r.sway * 0.2);
        d -= Math.round(d / size) * size;
        const k = Math.abs(d) / r.wide;
        if (k < 1) h = h * 0.5 - r.deep * (1 - k ** 4) + ((y + Math.abs(d) * 0.8) % 12 < 5 ? 0.16 : 0);
        else if (k < 2) h += Math.sin((k - 1) * Math.PI) * 0.34 * r.deep;
      }
      height[y * size + x] = h;
    }
  }
  const dent = (cx: number, cy: number, rx: number, ry: number, deep: number) => {
    for (let y = -ry * 1.5; y <= ry * 1.5; y++) {
      for (let x = -rx * 1.5; x <= rx * 1.5; x++) {
        const d = Math.hypot(x / rx, y / ry);
        if (d < 1.5) height[((Math.round(cy + y) + size) % size) * size + ((Math.round(cx + x) + size) % size)] += d < 1 ? deep * (1 - d * d) : -deep * 0.25 * (1.5 - d);
      }
    }
  };
  for (let k = 0; k < 46; k++) dent(random() * size, random() * size, 2 + random() * 4, 2 + random() * 4, 0.5 + random() * 0.5);
  const step = { x: size * 0.3, y: 0 };
  for (let k = 0; k < 16; k++) dent(step.x + (k % 2 ? 7 : -7) + Math.sin(k * 0.8) * 9, (step.y += size / 16), 4, 8, -0.6);
  return carved(size, height, (i) => 216 + Math.max(-1, Math.min(0.6, height[i])) * 40 + (random() - 0.5) * 16, 0.34);
}

/** Worn round stones, packed tight, sandy in the gaps. Five metres across. */
export function cobbleTexture(): CanvasTexture {
  const size = 512;
  const random = seeded(63);
  const across = 11;
  const cell = size / across;
  const stones = Array.from({ length: across * across }, () => ({ x: 0.5 + (random() - 0.5) * 0.42, y: 0.5 + (random() - 0.5) * 0.42, tone: 176 + random() * 66 }));
  const height = new Float32Array(size * size);
  const tone = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let first = 9;
      let second = 9;
      let which = 0;
      const [cx, cy] = [Math.floor(x / cell), Math.floor(y / cell)];
      for (let a = -1; a <= 1; a++) {
        for (let b = -1; b <= 1; b++) {
          const k = ((cy + b + across) % across) * across + ((cx + a + across) % across);
          const d = Math.hypot(x / cell - (cx + a + stones[k].x), y / cell - (cy + b + stones[k].y));
          if (d < first) (second = first), (first = d), (which = k);
          else if (d < second) second = d;
        }
      }
      const gap = Math.min(1, (second - first) * 3.4);
      height[y * size + x] = Math.sqrt(gap) + (random() - 0.5) * 0.05;
      tone[y * size + x] = (gap < 0.22 ? 118 : stones[which].tone * (0.86 + 0.14 * gap)) + (random() - 0.5) * 14;
    }
  }
  return carved(size, height, (i) => tone[i], 1.5);
}

/** Rough blocks in uneven rows, with mortar, chips and stains. Five metres across. */
export function masonryTexture(): CanvasTexture {
  const size = 512;
  const random = seeded(74);
  const height = new Float32Array(size * size);
  const tone = new Float32Array(size * size).fill(120);
  const rows = 9;
  for (let r = 0; r < rows; r++) {
    const y0 = Math.round((r / rows) * size);
    const y1 = Math.round(((r + 1) / rows) * size);
    const cuts = [0];
    while (cuts[cuts.length - 1] < 0.86) cuts.push(cuts[cuts.length - 1] + 0.11 + random() * 0.13);
    const shift = random() * size;
    cuts.forEach((from, k) => {
      const x0 = from * size;
      const x1 = (cuts[k + 1] ?? 1) * size;
      const own = 172 + random() * 72;
      const out = 0.7 + random() * 0.5;
      const phase = random() * 9;
      for (let y = y0; y < y1; y++) {
        for (let x = Math.round(x0); x < Math.round(x1); x++) {
          const edge = Math.min(x - x0, x1 - x, y - y0, y1 - y) + Math.sin(x * 0.21 + phase) * 1.3 + Math.sin(y * 0.33 + phase) * 1.3;
          const i = y * size + ((Math.round(x + shift)) % size);
          const k2 = Math.max(0, Math.min(1, (edge - 2) / 5));
          height[i] = k2 * out + Math.sin(x * 0.16 + phase) * Math.sin(y * 0.19 + phase) * 0.12 * k2 + (random() - 0.5) * 0.1;
          tone[i] = k2 === 0 ? 112 : own + (random() - 0.5) * 20;
        }
      }
    });
  }
  return carved(size, height, (i) => tone[i], 0.55);
}

/** A rock face: broken ledges, upright cracks and flaked blocks. Eight metres across. */
export function rockTexture(): CanvasTexture {
  const size = 512;
  const random = seeded(85);
  const wave = (Math.PI * 2) / size;
  const height = new Float32Array(size * size);
  const tone = new Float32Array(size * size);
  const cells = Array.from({ length: 6 * 14 }, () => ({ x: random(), y: random(), out: random() }));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Flat, wide blocks, bent a little so no edge is straight.
      const u = (x + Math.sin(y * wave * 5) * 7 + Math.sin(y * wave * 13 + x * wave * 3) * 3 + size) / size * 6;
      const v = (y + Math.sin(x * wave * 3) * 12 + Math.sin(x * wave * 11) * 4 + size) / size * 14;
      let first = 9;
      let second = 9;
      let which = 0;
      for (let a = -1; a <= 1; a++) {
        for (let b = -1; b <= 1; b++) {
          const cx = Math.floor(u) + a;
          const cy = Math.floor(v) + b;
          const k = (((cy % 14) + 14) % 14) * 6 + (((cx % 6) + 6) % 6);
          const d = Math.abs(u - cx - cells[k].x * 0.8) + Math.abs(v - cy - cells[k].y * 0.8);
          if (d < first) (second = first), (first = d), (which = k);
          else if (d < second) second = d;
        }
      }
      const gap = Math.min(1, (second - first) * 5);
      height[y * size + x] = cells[which].out * 1.4 + gap * 0.5 + Math.sin(y * wave * 31 + Math.sin(x * wave * 4) * 2) * 0.1 + (random() - 0.5) * 0.12;
      tone[y * size + x] = 178 + cells[which].out * 48 + (gap < 0.25 ? -46 : 0) + (random() - 0.5) * 16;
    }
  }
  return carved(size, height, (i) => tone[i], 0.4);
}
