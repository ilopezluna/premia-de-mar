import { LANDMARKS } from './places';
import { getBoundsCenterOffset } from './terrain';
import type { WorldMeta } from './types';

export class MinimapRenderer {
  private orthoImg: HTMLImageElement | null = null;
  private offsetX: number;
  private offsetZ: number;

  constructor(
    private miniCanvas: HTMLCanvasElement,
    private townCanvas: HTMLCanvasElement,
    private meta: WorldMeta,
    orthoUrl: string,
    onSelectWorldPoint: (x: number, z: number) => void,
  ) {
    const off = getBoundsCenterOffset(meta);
    this.offsetX = off.offsetX;
    this.offsetZ = off.offsetZ;

    const img = new Image();
    img.src = orthoUrl;
    img.onload = () => {
      this.orthoImg = img;
    };

    this.townCanvas.addEventListener('click', (e) => {
      const rect = this.townCanvas.getBoundingClientRect();
      const u = (e.clientX - rect.left) / rect.width;
      const v = (e.clientY - rect.top) / rect.height;
      const x = (u - 0.5) * this.meta.widthM + this.offsetX;
      const z = (v - 0.5) * this.meta.heightM + this.offsetZ;
      onSelectWorldPoint(x, z);
    });
  }

  private worldToUv(x: number, z: number): [number, number] {
    return [(x - this.offsetX) / this.meta.widthM + 0.5, (z - this.offsetZ) / this.meta.heightM + 0.5];
  }

  renderMini(camX: number, camZ: number, headingRad: number) {
    const ctx = this.miniCanvas.getContext('2d');
    if (!ctx) return;
    const w = this.miniCanvas.width;
    const h = this.miniCanvas.height;
    ctx.clearRect(0, 0, w, h);

    if (this.orthoImg) {
      const [u, v] = this.worldToUv(camX, camZ);
      const cropW = this.orthoImg.width * 0.34;
      const cropH = cropW;
      const sx = u * this.orthoImg.width - cropW / 2;
      const sy = v * this.orthoImg.height - cropH / 2;
      ctx.drawImage(this.orthoImg, sx, sy, cropW, cropH, 0, 0, w, h);
    } else {
      ctx.fillStyle = '#1e2930';
      ctx.fillRect(0, 0, w, h);
    }

    // Camera view cone + marker at center
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(headingRad);

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 34, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 212, 133, 0.32)';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 4);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fillStyle = '#ffd485';
    ctx.strokeStyle = '#1d252b';
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  renderTownMap(camX: number, camZ: number, headingRad: number) {
    const ctx = this.townCanvas.getContext('2d');
    if (!ctx) return;
    const w = this.townCanvas.width;
    const h = this.townCanvas.height;
    ctx.clearRect(0, 0, w, h);

    if (this.orthoImg) {
      ctx.drawImage(this.orthoImg, 0, 0, w, h);
    } else {
      ctx.fillStyle = '#1b262c';
      ctx.fillRect(0, 0, w, h);
    }

    // Subtle dark vignette for crisp pin readability
    ctx.fillStyle = 'rgba(14, 22, 27, 0.22)';
    ctx.fillRect(0, 0, w, h);

    // Landmarks
    ctx.font = '600 11px Inter, sans-serif';
    for (const lm of LANDMARKS) {
      const [u, v] = this.worldToUv(lm.x, lm.z);
      const px = u * w;
      const py = v * h;
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd485';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#1a2228';
      ctx.stroke();

      const label = lm.name.split(' (')[0];
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(22, 30, 36, 0.84)';
      ctx.beginPath();
      ctx.roundRect(px + 8, py - 9, tw + 10, 18, 6);
      ctx.fill();
      ctx.fillStyle = '#f3f6f8';
      ctx.fillText(label, px + 13, py + 4);
    }

    // Live camera position + cone
    const [cu, cv] = this.worldToUv(camX, camZ);
    const cx = cu * w;
    const cy = cv * h;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(headingRad);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 40, -Math.PI / 2 - 0.42, -Math.PI / 2 + 0.42);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 212, 133, 0.42)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
  }
}
