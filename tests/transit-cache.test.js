import { describe, it, expect, vi } from 'vitest';
import {
    TransitRouteCache, TransitCacheStore,
    cellsForBounds, missingCells, boundsForCells, padBounds,
    parseOverpassTransit, relationToFeature, mergeFeatures, normalizeRouteColour, chainSegments
} from '../js/map/transit-cache.js';

const sampleOverpass = {
    elements: [
        { type: 'way', id: 1, geometry: [{ lat: 45.4, lon: 11.87 }, { lat: 45.41, lon: 11.88 }] },
        { type: 'way', id: 2, geometry: [{ lat: 45.41, lon: 11.88 }, { lat: 45.42, lon: 11.89 }] },
        { type: 'relation', id: 100, tags: { route: 'bus', ref: '14', name: 'Bus 14', colour: '#0284c7', from: 'A', to: 'B' },
            members: [{ type: 'way', ref: 1, role: 'forward' }, { type: 'way', ref: 2, role: 'forward' }] },
        { type: 'node', id: 7, lat: 45.4, lon: 11.87, tags: { highway: 'bus_stop', name: 'Central' } },
        { type: 'node', id: 8, lat: 45.41, lon: 11.88, tags: { railway: 'tram_stop', name: 'Piazza' } },
        { type: 'node', id: 9, lat: 45.42, lon: 11.89, tags: { shop: 'bakery' } }
    ]
};

describe('transit cache cells', () => {
    it('computes cells covering a bounds and finds only missing ones', () => {
        const bounds = { west: 11.87, south: 45.4, east: 11.92, north: 45.45 };
        const cells = cellsForBounds(bounds);
        expect(cells.length).toBeGreaterThan(1);
        expect(missingCells(bounds, new Set(cells.slice(0, 1)))).toEqual(cells.slice(1));
        expect(missingCells(bounds, new Set(cells))).toEqual([]);
    });

    it('round-trips cells to a bounding box', () => {
        const b = boundsForCells(cellsForBounds({ west: 11.87, south: 45.4, east: 11.92, north: 45.45 }));
        expect(b.west).toBeLessThanOrEqual(11.87);
        expect(b.east).toBeGreaterThanOrEqual(11.92);
        expect(b.south).toBeLessThanOrEqual(45.4);
        expect(b.north).toBeGreaterThanOrEqual(45.45);
    });

    it('pads bounds and clamps to the world', () => {
        expect(padBounds({ west: 179, south: 89, east: 180, north: 90 })).toEqual({ west: 178.8, south: 88.8, east: 180, north: 90 });
        expect(padBounds(null)).toBeNull();
    });
});

describe('parseOverpassTransit', () => {
    it('assembles relation ways into one LineString and keeps stops only', () => {
        const { routes, stops } = parseOverpassTransit(sampleOverpass);
        expect(routes).toHaveLength(1);
        expect(routes[0].geometry.coordinates).toEqual([[11.87, 45.4], [11.88, 45.41], [11.89, 45.42]]);
        expect(routes[0].properties).toMatchObject({ id: 'relation:100', ref: '14', route: 'bus', colour: '#0284c7' });
        expect(stops.map(s => s.properties.name).sort()).toEqual(['Central', 'Piazza']);
        expect(stops.find(s => s.properties.name === 'Central').properties.routeType).toBe('bus');
    });

    it('chains ways by shared endpoints regardless of member order', () => {
        // Member order is arbitrary in OSM; joining in that order used to
        // draw straight lines between unrelated endpoints.
        const ways = new Map([[1, [[0, 0], [1, 1]]], [2, [[1, 1], [2, 2]]], [3, [[2, 2], [3, 3]]]]);
        const f = relationToFeature({ type: 'relation', id: 5, tags: { route: 'tram' }, members: [{ type: 'way', ref: 3, role: 'forward' }, { type: 'way', ref: 1, role: 'forward' }, { type: 'way', ref: 2, role: 'backward' }] }, ways);
        expect(f.geometry.type).toBe('LineString');
        expect(f.geometry.coordinates).toEqual([[0, 0], [1, 1], [2, 2], [3, 3]]);
        expect(mergeFeatures([f], [f])).toHaveLength(1);
    });

    it('keeps disjoint segments as a MultiLineString instead of bridging them', () => {
        const ways = new Map([[1, [[0, 0], [1, 1]]], [2, [[5, 5], [6, 6]]]]);
        const f = relationToFeature({ type: 'relation', id: 6, tags: { route: 'bus' }, members: [{ type: 'way', ref: 1, role: 'forward' }, { type: 'way', ref: 2, role: 'forward' }] }, ways);
        expect(f.geometry.type).toBe('MultiLineString');
        expect(f.geometry.coordinates).toHaveLength(2);
    });

    it('ignores platform/stop way members and duplicate ways', () => {
        const ways = new Map([[1, [[0, 0], [1, 1]]], [2, [[9, 9], [10, 10]]]]);
        const f = relationToFeature({ type: 'relation', id: 7, tags: { route: 'bus' }, members: [{ type: 'way', ref: 1, role: 'forward' }, { type: 'way', ref: 2, role: 'platform' }, { type: 'way', ref: 1, role: 'forward' }] }, ways);
        expect(f.geometry.coordinates).toEqual([[0, 0], [1, 1]]);
    });

    it('normalizes colours so unrenderable values become null (fallback, not black)', () => {
        expect(normalizeRouteColour('')).toBeNull();
        expect(normalizeRouteColour('??')).toBeNull();
        expect(normalizeRouteColour('unknown')).toBeNull();
        expect(normalizeRouteColour(undefined)).toBeNull();
        expect(normalizeRouteColour('#0284c7')).toBe('#0284c7');
        expect(normalizeRouteColour('E30613')).toBe('#E30613');
        expect(normalizeRouteColour('red')).toBe('red');
        const ways = new Map([[1, [[0, 0], [1, 1]]]]);
        const noColour = relationToFeature({ type: 'relation', id: 8, tags: { route: 'bus' }, members: [{ type: 'way', ref: 1, role: 'forward' }] }, ways);
        expect(noColour.properties.colour).toBeNull();
    });

    it('chainSegments connects head-to-tail in either direction', () => {
        expect(chainSegments([[[2, 2], [3, 3]], [[0, 0], [1, 1]], [[1, 1], [2, 2]]]))
            .toEqual([[[0, 0], [1, 1], [2, 2], [3, 3]]]);
    });

    it('returns empty arrays for malformed input', () => {
        expect(parseOverpassTransit(null)).toEqual({ routes: [], stops: [] });
    });
});

describe('TransitRouteCache', () => {
    it('fetches only uncovered cells and serves zoom changes from cache', async () => {
        const fetchBounds = vi.fn(async () => sampleOverpass);
        const cache = new TransitRouteCache({ fetchBounds, store: new TransitCacheStore('test-zoom-cache') });
        const bounds = { west: 11.87, south: 45.4, east: 11.92, north: 45.45 };
        expect((await cache.refresh(bounds)).fetched).toBe(3); // 1 route + 2 stops
        // Zooming in/out is the same bounds in cache terms: no refetch.
        expect((await cache.refresh(bounds)).fetched).toBe(0);
        expect(fetchBounds).toHaveBeenCalledTimes(1);
        const { routes, stops } = await cache.getFeatures();
        expect(routes).toHaveLength(1);
        expect(stops).toHaveLength(2);
    });

    it('does not mark cells fetched when the fetch fails', async () => {
        const fetchBounds = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(sampleOverpass);
        const cache = new TransitRouteCache({ fetchBounds, store: new TransitCacheStore('test-fail-cache') });
        const bounds = { west: 11.87, south: 45.4, east: 11.92, north: 45.45 };
        expect((await cache.refresh(bounds)).fetched).toBe(0);
        expect((await cache.refresh(bounds)).fetched).toBe(3);
        expect(fetchBounds).toHaveBeenCalledTimes(2);
    });
});

describe('TransitOverlay cache layers', () => {
    it('adds GeoJSON cache layers with no minzoom/maxzoom', async () => {
        const { TransitOverlay } = await import('../js/map/transit-overlay.js');
        const layers = {}, sources = {};
        const mockMap = {
            getSource: vi.fn(id => sources[id]),
            addSource: vi.fn((id, s) => { sources[id] = s; }),
            getLayer: vi.fn(id => layers[id]),
            addLayer: vi.fn(l => { layers[l.id] = l; }),
            setLayoutProperty: vi.fn(),
            on: vi.fn(),
            getCanvas: vi.fn(() => ({ style: {} }))
        };
        sources.openmaptiles = {};
        TransitOverlay.eventsBound = false; TransitOverlay.cache = null;
        TransitOverlay.setup(mockMap, true);
        for (const id of TransitOverlay.cacheLayerIds) {
            expect(layers[id], id).toBeDefined();
            expect(layers[id].minzoom, id).toBeUndefined();
            expect(layers[id].maxzoom, id).toBeUndefined();
        }
        expect(sources['transit-cache-routes-source'].type).toBe('geojson');
        TransitOverlay.cache = null;
    });
});
