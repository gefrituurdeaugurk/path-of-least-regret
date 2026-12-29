import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNavMesh, findPath, isWalkable, isSegmentWalkable, distanceToRegionBoundary } from '../lib/api.js';
import { DONUT, L_SHAPE, ROOM, pathLength } from './helpers.mjs';

function random(seed) {
    let s = seed;
    return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

/** A 400 square with up to nine irregular obstacles in it. */
function clutteredRoom(rnd) {
    const holes = [];
    for (let i = 0; i < 9; i++) {
        if (rnd() < 0.3) continue;
        const cx = 70 + (i % 3) * 130;
        const cy = 70 + Math.floor(i / 3) * 130;
        holes.push(Array.from({ length: 6 }, (_, k) => {
            const r = 20 + rnd() * 38;
            return { x: cx + Math.cos((k * Math.PI) / 3) * r, y: cy + Math.sin((k * Math.PI) / 3) * r };
        }));
    }
    return { outline: ROOM, holes };
}

function pointOnFloor(mesh, rnd) {
    for (;;) {
        const p = { x: rnd() * 400, y: rnd() * 400 };
        if (isWalkable(mesh, p) && distanceToRegionBoundary(p, mesh.region) > 1) return p;
    }
}

/** Shortest distance by brute force: Dijkstra over every corner that can see another. */
function shortestByVisibility(mesh, start, end) {
    const pts = [start, end, ...mesh.region.outline, ...mesh.region.holes.flat()];
    const dist = pts.map(() => Infinity);
    const done = new Set();
    dist[0] = 0;
    for (;;) {
        let k = -1;
        for (let i = 0; i < pts.length; i++) if (!done.has(i) && (k < 0 || dist[i] < dist[k])) k = i;
        if (k === 1) return dist[1];
        done.add(k);
        for (let i = 0; i < pts.length; i++) {
            if (done.has(i) || !isSegmentWalkable(mesh, pts[k], pts[i])) continue;
            dist[i] = Math.min(dist[i], dist[k] + Math.hypot(pts[k].x - pts[i].x, pts[k].y - pts[i].y));
        }
    }
}

test('paths are as short as an exhaustive search can make them', () => {
    const rnd = random(11);
    for (let n = 0; n < 12; n++) {
        const mesh = buildNavMesh(clutteredRoom(rnd));
        for (let i = 0; i < 12; i++) {
            const s = pointOnFloor(mesh, rnd);
            const e = pointOnFloor(mesh, rnd);
            const got = pathLength(findPath(mesh, s, e).path);
            const want = shortestByVisibility(mesh, s, e);
            assert.ok(Math.abs(got - want) < 1e-6, `room ${n}: ${got} should be ${want}`);
        }
    }
});

test('no combination of smoothing and clearance leaves the floor', () => {
    const rnd = random(5);
    for (let n = 0; n < 12; n++) {
        const mesh = buildNavMesh(clutteredRoom(rnd));
        for (let i = 0; i < 12; i++) {
            const s = pointOnFloor(mesh, rnd);
            const e = pointOnFloor(mesh, rnd);
            for (const opts of [{ smooth: 1 }, { smooth: 3, clearance: 6 }, { clearance: 12 }]) {
                const res = findPath(mesh, s, e, { ...opts, errorMode: 'code' });
                if (!res.ok) continue; // too tight for that clearance
                for (let k = 1; k < res.path.length; k++) {
                    assert.ok(isSegmentWalkable(mesh, res.path[k - 1], res.path[k]), `room ${n}, ${JSON.stringify(opts)}`);
                }
            }
        }
    }
});

test('a corner with room to spare is still rounded', () => {
    const mesh = buildNavMesh(L_SHAPE);
    const sharp = findPath(mesh, { x: 350, y: 50 }, { x: 50, y: 350 }, { clearance: 20 }).path;
    const round = findPath(mesh, { x: 350, y: 50 }, { x: 50, y: 350 }, { clearance: 20, smooth: 1 }).path;
    const corner = sharp[1];
    assert.ok(!round.some((p) => Math.hypot(p.x - corner.x, p.y - corner.y) < 1e-6));
    assert.ok(pathLength(round) < pathLength(sharp));
});

test('isSegmentWalkable is blocked by scenery but not by touching it', () => {
    const mesh = buildNavMesh(DONUT);
    assert.equal(isSegmentWalkable(mesh, { x: 50, y: 200 }, { x: 350, y: 200 }), false);
    assert.equal(isSegmentWalkable(mesh, { x: 50, y: 150 }, { x: 350, y: 150 }), true, 'along the edge of the desk');
    assert.equal(isSegmentWalkable(mesh, { x: 150, y: 150 }, { x: 250, y: 250 }), false, 'corner to corner through it');
    assert.equal(isSegmentWalkable(mesh, { x: 50, y: 50 }, { x: 500, y: 50 }), false, 'out of the room');
});

test('a NaN coordinate is not walkable', () => {
    assert.equal(isWalkable(buildNavMesh(ROOM), { x: NaN, y: 10 }), false);
});
