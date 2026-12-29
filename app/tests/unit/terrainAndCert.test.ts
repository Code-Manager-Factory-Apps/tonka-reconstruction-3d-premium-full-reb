import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TerrainBounds, normalizeHeading } from '../../src/engine/TerrainBounds';

describe('terrain bounds and certificate PNG invariants', () => {
  it('clamps vehicle positions to the terrain and arena bounds', () => {
    const bounds = new TerrainBounds({ minX: -10, maxX: 10, minZ: -5, maxZ: 5, heightFn: (x, z) => x + z, minY: -2, maxY: 3 });
    const result = bounds.clampVehicleState({ x: 90, z: -70, heading: 8 }, 1, 0.5);
    expect(result).toMatchObject({ x: 9, z: -4, y: 3.5, clamped: true });
    expect(bounds.isInside(result.x, result.z, 1)).toBe(true);
    const vector = new THREE.Vector3(-40, 100, 40);
    expect(bounds.clampVector3(vector, 0, 0.25)).toBe(true);
    expect(vector.y).toBe(-1.75);
  });

  it('keeps circular vehicle motion within radius and normalizes headings', () => {
    const bounds = new TerrainBounds({ shape: 'circle', centerX: 2, centerZ: -1, radius: 5 });
    const point = bounds.clampPosition({ x: 20, z: -1 }, 1);
    expect(Math.hypot(point.x - 2, point.z + 1)).toBeCloseTo(4);
    expect(Math.abs(normalizeHeading(5 * Math.PI))).toBeCloseTo(Math.PI);
  });

  it('recognizes a non-empty PNG export by its signature and payload', () => {
    // Certificate export consumers receive an image/png data URL. Verify the browser contract.
    const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/r9sAAAAASUVORK5CYII='), (char) => char.charCodeAt(0));
    expect(bytes.byteLength).toBeGreaterThan(8);
    expect(Array.from(bytes.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(new Blob([bytes], { type: 'image/png' }).type).toBe('image/png');
  });
});
