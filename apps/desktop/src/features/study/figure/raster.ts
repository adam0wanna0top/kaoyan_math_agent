/**
 * 立体图的填色和遮挡。把三角形从远到近逐个铺到一张小画布上（半透明叠加），
 * 同时记下每个像素最靠前的深度；画线时拿线的深度去比，就知道哪一截被挡住、
 * 该画虚线。这样任何形状都能自动分出实线和虚线，不用为每种立体单独写规则。
 */
export type Triangle = {
  /** 屏幕坐标和深度，三个顶点依次排：x, y, z。z 越大离眼睛越近。 */
  p: Float64Array | number[];
  color: readonly [number, number, number];
  alpha: number;
  shade: number;
};

const EMPTY = -1e30;

export class DepthRaster {
  readonly w: number;
  readonly h: number;
  readonly depth: Float32Array;
  private readonly rgba: Float32Array;

  constructor(w: number, h: number) {
    this.w = Math.max(1, Math.round(w));
    this.h = Math.max(1, Math.round(h));
    this.depth = new Float32Array(this.w * this.h).fill(EMPTY);
    this.rgba = new Float32Array(this.w * this.h * 4);
  }

  draw(triangles: Triangle[]): void {
    const order = triangles.map((triangle, i) => ({ i, z: triangle.p[2] + triangle.p[5] + triangle.p[8] })).sort((a, b) => a.z - b.z);
    for (const { i } of order) this.fill(triangles[i]);
  }

  private fill({ p, color, alpha, shade }: Triangle): void {
    const { w, h, depth, rgba } = this;
    // 顶点对齐到 1/16 像素，相邻三角形的公共边算出来才完全一样，不会漏缝或重叠。
    const snap = (v: number) => Math.round(v * 16) / 16;
    const [ax, ay, az] = [snap(p[0]), snap(p[1]), p[2]];
    let [bx, by, bz] = [snap(p[3]), snap(p[4]), p[5]];
    let [cx, cy, cz] = [snap(p[6]), snap(p[7]), p[8]];
    let area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (!area || !Number.isFinite(area)) return;
    if (area < 0) {
      [bx, by, bz, cx, cy, cz] = [cx, cy, cz, bx, by, bz];
      area = -area;
    }
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 0.5));
    const x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx) - 0.5));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy) - 0.5));
    const y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy) - 0.5));
    const edge = (sx: number, sy: number, ex: number, ey: number) => ({ dx: ex - sx, dy: ey - sy, sx, sy, own: ey < sy || (ey === sy && ex > sx) });
    const e0 = edge(bx, by, cx, cy);
    const e1 = edge(cx, cy, ax, ay);
    const e2 = edge(ax, ay, bx, by);
    const [r, g, b] = [color[0] * shade * alpha, color[1] * shade * alpha, color[2] * shade * alpha];
    const keep = 1 - alpha;
    for (let y = y0; y <= y1; y += 1) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x += 1) {
        const px = x + 0.5;
        const w0 = e0.dx * (py - e0.sy) - e0.dy * (px - e0.sx);
        if (w0 < 0 || (w0 === 0 && !e0.own)) continue;
        const w1 = e1.dx * (py - e1.sy) - e1.dy * (px - e1.sx);
        if (w1 < 0 || (w1 === 0 && !e1.own)) continue;
        const w2 = e2.dx * (py - e2.sy) - e2.dy * (px - e2.sx);
        if (w2 < 0 || (w2 === 0 && !e2.own)) continue;
        const at = y * w + x;
        const z = (w0 * az + w1 * bz + w2 * cz) / area;
        if (z > depth[at]) depth[at] = z;
        const c = at * 4;
        rgba[c] = r + rgba[c] * keep;
        rgba[c + 1] = g + rgba[c + 1] * keep;
        rgba[c + 2] = b + rgba[c + 2] * keep;
        rgba[c + 3] = alpha + rgba[c + 3] * keep;
      }
    }
  }

  /** 这一点前面有没有面挡着。看周围 3×3 里最浅的深度，面自己的边线才不会被自己挡住。 */
  hidden(x: number, y: number, z: number, bias: number): boolean {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    let nearest = Number.POSITIVE_INFINITY;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const px = cx + dx;
        const py = cy + dy;
        if (px < 0 || py < 0 || px >= this.w || py >= this.h) return false;
        nearest = Math.min(nearest, this.depth[py * this.w + px]);
      }
    }
    return nearest > z + bias;
  }

  /** 这一点上有没有填色。 */
  covers(x: number, y: number): boolean {
    const [px, py] = [Math.floor(x), Math.floor(y)];
    return px >= 0 && py >= 0 && px < this.w && py < this.h && this.depth[py * this.w + px] > EMPTY;
  }

  image(): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(this.w * this.h * 4);
    const { rgba } = this;
    for (let i = 0; i < rgba.length; i += 4) {
      const a = rgba[i + 3];
      if (a <= 0) continue;
      out[i] = rgba[i] / a;
      out[i + 1] = rgba[i + 1] / a;
      out[i + 2] = rgba[i + 2] / a;
      out[i + 3] = a * 255;
    }
    return out;
  }
}
