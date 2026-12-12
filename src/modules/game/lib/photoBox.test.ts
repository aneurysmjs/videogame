import { describe, expect, it } from 'vitest';
import {
  blur,
  type BoxMesh,
  boxMesh,
  compose,
  type FaceCorners,
  facesOf,
  type Homography,
  homography,
  type Islands,
  layOutFaces,
  normalMap,
  type Pixel,
  project,
  type Raster,
  raster,
  reliefOf,
  straighten,
} from '@/modules/game/lib/photoBox';

/** A face seen at an angle: no two sides parallel. */
const CORNERS: FaceCorners = {
  topLeft: { x: 10, y: 20 },
  topRight: { x: 90, y: 10 },
  bottomRight: { x: 85, y: 70 },
  bottomLeft: { x: 12, y: 80 },
};

/** A raster of one channel, each pixel `value(column, row)`. */
function rasterOf(
  width: number,
  height: number,
  value: (column: number, row: number) => number,
): Raster {
  const out = raster(width, height, 1);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      out.data[row * width + column] = value(column, row);
    }
  }
  return out;
}

function at(source: Raster, column: number, row: number): number[] {
  const start = (row * source.width + column) * source.channels;
  return [...source.data.slice(start, start + source.channels)];
}

/** A 3×3 matrix's inverse (up to its scale, which a homography does not care about). */
function invert(m: Homography): Homography {
  const [a, b, c, d, e, f, g, h, i] = m;
  return [
    e * i - f * h,
    c * h - b * i,
    b * f - c * e,
    f * g - d * i,
    a * i - c * g,
    c * d - a * f,
    d * h - e * g,
    b * g - a * h,
    a * e - b * d,
  ];
}

interface Segment {
  from: Pixel;
  to: Pixel;
}

/** Where two lines cross. */
function crossing(one: Segment, other: Segment): Pixel {
  const [p, r] = [one.from, { x: one.to.x - one.from.x, y: one.to.y - one.from.y }];
  const [q, s] = [other.from, { x: other.to.x - other.from.x, y: other.to.y - other.from.y }];
  const t = ((q.x - p.x) * s.y - (q.y - p.y) * s.x) / (r.x * s.y - r.y * s.x);
  return { x: p.x + t * r.x, y: p.y + t * r.y };
}

describe('homography', () => {
  it("takes the unit square's corners to the face's", () => {
    const h = homography(CORNERS);
    const { topLeft, topRight, bottomRight, bottomLeft } = CORNERS;

    for (const [s, t, corner] of [
      [0, 0, topLeft],
      [1, 0, topRight],
      [1, 1, bottomRight],
      [0, 1, bottomLeft],
    ] as const) {
      const point = project(h, s, t);
      expect(point.x).toBeCloseTo(corner.x, 9);
      expect(point.y).toBeCloseTo(corner.y, 9);
    }
  });

  it("takes the square's middle to where the face's diagonals cross, not to the corners' mean", () => {
    const { topLeft, topRight, bottomRight, bottomLeft } = CORNERS;
    const middle = project(homography(CORNERS), 0.5, 0.5);
    const expected = crossing(
      { from: topLeft, to: bottomRight },
      { from: topRight, to: bottomLeft },
    );

    expect(middle.x).toBeCloseTo(expected.x, 9);
    expect(middle.y).toBeCloseTo(expected.y, 9);
    expect(middle.x).not.toBeCloseTo(
      (topLeft.x + topRight.x + bottomRight.x + bottomLeft.x) / 4,
      1,
    );
  });
});

describe('straighten', () => {
  it('reads back a face drawn in perspective as it is', () => {
    // Every pixel of the photo holds where it is on the face: (s, t), back through the map.
    const back = invert(homography(CORNERS));
    const photo = raster(100, 100, 2);
    for (let y = 0; y < 100; y += 1) {
      for (let x = 0; x < 100; x += 1) {
        const { x: s, y: t } = project(back, x + 0.5, y + 0.5);
        photo.data.set([s, t], (y * 100 + x) * 2);
      }
    }

    const face = straighten({ photo, corners: CORNERS, width: 20, height: 10 });

    expect(face).toMatchObject({ width: 20, height: 10, channels: 2 });
    for (const [column, row] of [
      [0, 0],
      [19, 0],
      [7, 4],
      [19, 9],
      [0, 9],
    ]) {
      const [s, t] = at(face, column, row);
      expect(s).toBeCloseTo((column + 0.5) / 20, 2);
      expect(t).toBeCloseTo((row + 0.5) / 10, 2);
    }
  });

  it('leaves `inset` pixels off each side of the face', () => {
    // Each pixel holds where it is across the photo.
    const photo = rasterOf(100, 100, (column) => (column + 0.5) / 100);
    const whole = { x: 0, y: 0 };
    const corners: FaceCorners = {
      topLeft: whole,
      topRight: { x: 100, y: 0 },
      bottomRight: { x: 100, y: 100 },
      bottomLeft: { x: 0, y: 100 },
    };

    const [plain] = at(straighten({ photo, corners, width: 10, height: 10 }), 0, 5);
    const [inset] = at(straighten({ photo, corners, width: 10, height: 10, inset: 10 }), 0, 5);

    expect(plain).toBeCloseTo(0.05, 9);
    expect(inset).toBeCloseTo(0.14, 9);
  });
});

describe('blur', () => {
  it('leaves an even raster as it is', () => {
    const even = rasterOf(12, 8, () => 0.4);

    expect([...blur(even, 3).data].every((value) => Math.abs(value - 0.4) < 1e-12)).toBe(true);
  });

  it('spreads a point round it, evenly, without losing any of it', () => {
    const point = rasterOf(21, 21, (column, row) => (column === 10 && row === 10 ? 1 : 0));

    const blurred = blur(point, 2);
    const sum = blurred.data.reduce((total, value) => total + value, 0);

    expect(sum).toBeCloseTo(1, 9);
    expect(at(blurred, 10, 10)[0]).toBeLessThan(0.2);
    expect(at(blurred, 7, 10)[0]).toBeCloseTo(at(blurred, 13, 10)[0], 12);
    expect(at(blurred, 10, 7)[0]).toBeCloseTo(at(blurred, 7, 10)[0], 12);
  });
});

describe('reliefOf', () => {
  it('keeps a pit and leaves out a stain larger than `detail`', () => {
    // A broad, even darkening across it (a stain), and a small dark pit.
    const shade = rasterOf(60, 60, (column, row) => {
      const pit = Math.abs(column - 45) <= 1 && Math.abs(row - 45) <= 1;
      return 0.5 + 0.005 * column - (pit ? 0.5 : 0);
    });

    const relief = reliefOf(shade, { grain: 1, detail: 4 });

    expect(Math.abs(at(relief, 20, 20)[0])).toBeLessThan(1e-9);
    expect(at(relief, 45, 45)[0]).toBeLessThan(-0.1);
  });
});

describe('normalMap', () => {
  it('faces straight out where the height is flat', () => {
    const normals = normalMap(
      rasterOf(5, 5, () => 0.3),
      10,
    );

    expect(at(normals, 2, 2)).toEqual([0.5, 0.5, 1]);
    expect(at(normals, 0, 4)).toEqual([0.5, 0.5, 1]);
  });

  it('leans away from a rise: left from one to the right, up the texture from one down it', () => {
    const rightward = normalMap(
      rasterOf(5, 5, (column) => column * 0.01),
      10,
    );
    const downward = normalMap(
      rasterOf(5, 5, (_, row) => row * 0.01),
      10,
    );

    const [x, y] = at(rightward, 2, 2);
    expect(x).toBeLessThan(0.5);
    expect(y).toBe(0.5);
    const [x2, y2] = at(downward, 2, 2);
    expect(x2).toBe(0.5);
    expect(y2).toBeGreaterThan(0.5);
    // At the edges, the same slope.
    expect(at(rightward, 0, 2)[0]).toBeCloseTo(x, 12);
  });
});

describe("the faces' pixels and where they go", () => {
  // 6 wide, 4 high: each pixel is 10 × its row + its column.
  const front = rasterOf(6, 4, (column, row) => row * 10 + column);
  const faces = facesOf(front, 2);

  it('takes the top and the ends from the front, mirrored at the edge they share with it', () => {
    expect(faces.front).toBe(front);
    // The top, from its front edge back: the front's top rows, going down.
    expect(faces.top).toMatchObject({ width: 6, height: 2 });
    expect([...faces.top.data]).toEqual([0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15]);
    // Each end, from its front edge back: the front's columns from that side in, top first.
    expect(faces.leftEnd).toMatchObject({ width: 4, height: 2 });
    expect([...faces.leftEnd.data]).toEqual([0, 10, 20, 30, 1, 11, 21, 31]);
    expect([...faces.rightEnd.data]).toEqual([5, 15, 25, 35, 4, 14, 24, 34]);
  });

  it('lays them out down the texture, `gap` apart, and refuses a texture too small', () => {
    expect(layOutFaces(faces, { side: 16, gap: 2 })).toEqual({
      front: { row: 0, width: 6, height: 4 },
      top: { row: 6, width: 6, height: 2 },
      leftEnd: { row: 10, width: 4, height: 2 },
      rightEnd: { row: 14, width: 4, height: 2 },
    });
    expect(() => layOutFaces(faces, { side: 14, gap: 2 })).toThrow('16 rows of a 14 px texture');
    expect(() => layOutFaces(faces, { side: 5, gap: 0 })).toThrow('6 px wide, on a 5 px texture');
  });

  it('grows each island by its own edge into the gap, and fills the rest', () => {
    const islands = layOutFaces(faces, { side: 16, gap: 2 });

    const texture = compose(faces, { islands, side: 16, gap: 2, fill: [-1] });

    expect(at(texture, 2, 1)).toEqual([12]);
    expect(at(texture, 6, 1)).toEqual([15]); // right of the front: its last column again
    expect(at(texture, 2, 4)).toEqual([32]); // under it: its last row again
    expect(at(texture, 2, 5)).toEqual([2]); // over the top: the top's first row
    expect(at(texture, 9, 0)).toEqual([-1]);
    expect(at(texture, 15, 15)).toEqual([-1]);
  });
});

describe('boxMesh', () => {
  const size = { length: 4, height: 2, thickness: 1 };
  const side = 16;
  // Made by hand: the box only reads where each face is.
  const islands: Islands = {
    front: { row: 0, width: 16, height: 8 },
    top: { row: 8, width: 16, height: 4 },
    leftEnd: { row: 12, width: 8, height: 2 },
    rightEnd: { row: 14, width: 8, height: 2 },
  };
  const mesh = boxMesh({ size, islands, side });

  /** The points of the face whose normal is `normal`, with their texture coordinates. */
  function faceOf({ positions, normals, uvs }: BoxMesh, normal: readonly number[]) {
    return Array.from({ length: positions.length / 3 }, (_, i) => i)
      .filter((i) =>
        [0, 1, 2].every((axis) => Math.abs(normals[i * 3 + axis] - normal[axis]) < 1e-6),
      )
      .map((i) => ({
        point: [...positions.slice(i * 3, i * 3 + 3)],
        uv: [...uvs.slice(i * 2, i * 2 + 2)],
      }));
  }

  it('is the box: 24 points, 12 triangles, from the floor up, across about 0', () => {
    expect(mesh.positions.length / 3).toBe(24);
    expect(mesh.indices.length / 3).toBe(12);
    const xs = faceOf(mesh, [0, 0, 1]).map(({ point }) => point[0]);
    expect(Math.min(...xs)).toBe(0);
    expect(Math.max(...xs)).toBe(4);
    const all = [...mesh.positions];
    expect(Math.max(...all.filter((_, i) => i % 3 === 1))).toBe(2);
    expect(Math.min(...all.filter((_, i) => i % 3 === 2))).toBe(-0.5);
  });

  it('turns every triangle out of the box, as its normals say', () => {
    for (let t = 0; t < mesh.indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [
        ...mesh.positions.slice(mesh.indices[t + k] * 3, mesh.indices[t + k] * 3 + 3),
      ]);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const turn = [
        u[1] * v[2] - u[2] * v[1],
        u[2] * v[0] - u[0] * v[2],
        u[0] * v[1] - u[1] * v[0],
      ];
      const normal = [...mesh.normals.slice(mesh.indices[t] * 3, mesh.indices[t] * 3 + 3)];
      const centre = [a[0] - 2, a[1] - 1, a[2]];

      expect(turn[0] * normal[0] + turn[1] * normal[1] + turn[2] * normal[2]).toBeGreaterThan(0);
      expect(centre[0] * normal[0] + centre[1] * normal[1] + centre[2] * normal[2]).toBeGreaterThan(
        0,
      );
    }
  });

  it("puts each face on its island, the front's edges meeting the first rows of the others", () => {
    const front = faceOf(mesh, [0, 0, 1]);
    const back = faceOf(mesh, [0, 0, -1]);
    const top = faceOf(mesh, [0, 1, 0]);
    const leftEnd = faceOf(mesh, [-1, 0, 0]);
    const bottom = faceOf(mesh, [0, -1, 0]);
    const uvAt = (face: typeof front, point: number[]) =>
      face.find((corner) => corner.point.every((value, axis) => value === point[axis]))?.uv;

    // The front takes the texture's whole width, its top edge on the first row.
    expect(uvAt(front, [0, 2, 0.5])).toEqual([0, 0]);
    expect(uvAt(front, [4, 0, 0.5])).toEqual([1, islands.front.height / side]);
    // The back is the same pixels at the same x: mirrored, seen from behind.
    expect(uvAt(back, [4, 0, -0.5])).toEqual(uvAt(front, [4, 0, 0.5]));
    // The top's front edge and the left end's front edge are on their islands' first rows.
    expect(uvAt(top, [4, 2, 0.5])).toEqual([1, islands.top.row / side]);
    expect(uvAt(top, [0, 2, -0.5])).toEqual([0, (islands.top.row + islands.top.height) / side]);
    expect(uvAt(leftEnd, [0, 2, 0.5])).toEqual([0, islands.leftEnd.row / side]);
    expect(uvAt(leftEnd, [0, 0, -0.5])).toEqual([
      islands.leftEnd.width / side,
      (islands.leftEnd.row + islands.leftEnd.height) / side,
    ]);
    // The bottom is never seen: one point.
    expect(new Set(bottom.map(({ uv }) => uv.join())).size).toBe(1);
  });
});
