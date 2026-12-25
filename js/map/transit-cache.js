// maps Transit Route Cache - js/map/transit-cache.js
// Zoom-independent public-transport cache.
//
// Why: every tile-based renderer (OpenMapTiles `transportation`, the
// transit.pmtiles vector archive, the Memomaps raster) only carries
// tram/rail at low zooms and bus routes only at high zooms, and gates
// layers behind `minzoom`. Zooming out therefore drops lines that were
// fetched while zoomed in, and zooming in refetches them.
//
// This module instead fetches route relations + stops once per
// geographic cell from Overpass (full `out geom` geometry, so the data
// is already at street-level detail), persists them in IndexedDB, and
// renders them as plain GeoJSON sources with NO minzoom/maxzoom. Once a
// cell is cached, zooming in/out never refetches or hides it; only
// panning into an uncovered cell triggers a fetch.

export const TRANSIT_CACHE_CELL_SIZE = 0.05; // degrees (~5 km)
export const TRANSIT_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export function isValidBounds(bounds) {
    if (!bounds || typeof bounds !== 'object') return false;
    const { west, south, east, north } = bounds;
    return [west, south, east, north].every(v => typeof v === 'number' && Number.isFinite(v))
        && west < east && south < north;
}

export function cellKeyFor(lng, lat, cellSize = TRANSIT_CACHE_CELL_SIZE) {
    return `${Math.floor(lng / cellSize)},${Math.floor(lat / cellSize)}`;
}

export function cellsForBounds(bounds, cellSize = TRANSIT_CACHE_CELL_SIZE) {
    if (!isValidBounds(bounds)) return [];
    const keys = [];
    for (let lng = bounds.west; lng <= bounds.east; lng += cellSize) {
        for (let lat = bounds.south; lat <= bounds.north; lat += cellSize) {
            keys.push(cellKeyFor(lng, lat, cellSize));
        }
    }
    // Edge cells: the loop above can miss the far edge when the bound
    // lands exactly on a cell boundary; include it explicitly.
    const last = cellKeyFor(bounds.east - 1e-9, bounds.north - 1e-9, cellSize);
    if (!keys.includes(last)) keys.push(last);
    return [...new Set(keys)];
}

export function missingCells(bounds, fetchedKeys, cellSize = TRANSIT_CACHE_CELL_SIZE) {
    const fetched = fetchedKeys instanceof Set ? fetchedKeys : new Set(fetchedKeys || []);
    return cellsForBounds(bounds, cellSize).filter(k => !fetched.has(k));
}

export function boundsForCells(cellKeys, cellSize = TRANSIT_CACHE_CELL_SIZE) {
    if (!cellKeys || cellKeys.length === 0) return null;
    let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
    for (const key of cellKeys) {
        const [cx, cy] = String(key).split(',').map(Number);
        if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue;
        west = Math.min(west, cx * cellSize);
        south = Math.min(south, cy * cellSize);
        east = Math.max(east, (cx + 1) * cellSize);
        north = Math.max(north, (cy + 1) * cellSize);
    }
    return Number.isFinite(west) ? { west, south, east, north } : null;
}

export function padBounds(bounds, fraction = 0.2) {
    if (!isValidBounds(bounds)) return null;
    const lngPad = (bounds.east - bounds.west) * fraction;
    const latPad = (bounds.north - bounds.south) * fraction;
    return {
        west: Math.max(-180, bounds.west - lngPad),
        south: Math.max(-90, bounds.south - latPad),
        east: Math.min(180, bounds.east + lngPad),
        north: Math.min(90, bounds.north + latPad)
    };
}

export function isFresh(timestamp, now = Date.now(), ttlMs = TRANSIT_CACHE_TTL_MS) {
    return typeof timestamp === 'number' && now - timestamp < ttlMs;
}

// ---------------------------------------------------------------------------
// Overpass -> GeoJSON conversion
// ---------------------------------------------------------------------------

function wayCoords(way) {
    if (!way || !Array.isArray(way.geometry)) return [];
    return way.geometry
        .filter(p => typeof p.lat === 'number' && typeof p.lon === 'number')
        .map(p => [p.lon, p.lat]);
}

// Only accept colours MapLibre can actually render. Anything else
// (empty string, '??', 'unknown', ...) must become null so that the
// style's `coalesce(['get','colour'], <route fallback>)` falls through
// to the route-type colour instead of painting the line black.
const NAMED_COLOURS = new Set(['red', 'green', 'blue', 'yellow', 'orange', 'purple', 'pink', 'brown', 'grey', 'gray', 'cyan', 'magenta', 'black', 'white']);
export function normalizeRouteColour(value) {
    if (!value || typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^#[0-9a-fA-F]{3}$|^#[0-9a-fA-F]{4}$|^#[0-9a-fA-F]{6}$|^#[0-9a-fA-F]{8}$/.test(trimmed)) return trimmed;
    if (/^[0-9a-fA-F]{6}$/.test(trimmed) || /^[0-9a-fA-F]{3}$/.test(trimmed)) return `#${trimmed}`;
    if (/^rgba?\(\s*[0-9.]+/.test(trimmed) || /^hsla?\(\s*[0-9.]+/.test(trimmed)) return trimmed;
    if (NAMED_COLOURS.has(trimmed.toLowerCase())) return trimmed.toLowerCase();
    return null;
}

const samePoint = (a, b, eps = 1e-7) => Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps;
const segmentKey = coords => {
    const forward = coords.map(c => c.join(',')).join(';');
    const backward = [...coords].reverse().map(c => c.join(',')).join(';');
    return forward < backward ? forward : backward;
};

// Join way segments by shared endpoints, NOT by relation member order
// (OSM lists members arbitrarily, and some are not route geometry at
// all). Segments that cannot be connected start a new part, so the
// result is a MultiLineString rather than a straight line cutting
// across blocks between two unrelated endpoints.
export function chainSegments(segments) {
    const unique = [];
    const seen = new Set();
    for (const seg of segments) {
        if (!Array.isArray(seg) || seg.length < 2) continue;
        const key = segmentKey(seg);
        if (seen.has(key)) continue; // same way listed twice: draw it once
        seen.add(key);
        unique.push(seg);
    }
    const parts = [];
    let remaining = [...unique];
    while (remaining.length) {
        let chain = remaining.shift();
        let progressed = true;
        while (progressed && remaining.length) {
            progressed = false;
            for (let i = 0; i < remaining.length; i++) {
                const seg = remaining[i];
                if (samePoint(seg[0], chain[chain.length - 1])) {
                    chain = [...chain, ...seg.slice(1)];
                } else if (samePoint(seg[seg.length - 1], chain[chain.length - 1])) {
                    chain = [...chain, ...[...seg].reverse().slice(1)];
                } else if (samePoint(seg[seg.length - 1], chain[0])) {
                    chain = [...seg, ...chain.slice(1)];
                } else if (samePoint(seg[0], chain[0])) {
                    chain = [...[...seg].reverse(), ...chain.slice(1)];
                } else {
                    continue;
                }
                remaining.splice(i, 1);
                progressed = true;
                break;
            }
        }
        if (chain.length >= 2) parts.push(chain);
    }
    return parts;
}

export function relationToFeature(relation, waysById) {
    if (!relation || relation.type !== 'relation' || !Array.isArray(relation.members)) return null;
    const segments = [];
    for (const member of relation.members) {
        if (member.type !== 'way') continue;
        // Only route geometry: forward/backward (or untagged) members.
        // 'platform', 'stop', 'subroute' ways would add straight jumps.
        if (member.role && member.role !== 'forward' && member.role !== 'backward') continue;
        const memberCoords = waysById.get(member.ref);
        if (memberCoords?.length >= 2) segments.push(memberCoords);
    }
    const parts = chainSegments(segments);
    if (!parts.length) return null;
    const tags = relation.tags || {};
    return {
        type: 'Feature',
        id: `relation:${relation.id}`,
        properties: {
            id: `relation:${relation.id}`,
            osmId: relation.id,
            ref: tags.ref || '',
            name: tags.name || '',
            route: tags.route || tags.type || 'transit',
            // null (not '') when unknown/invalid: `coalesce` in the style
            // then falls back to the route-type colour.
            colour: normalizeRouteColour(tags.colour || tags.color),
            from: tags.from || '',
            to: tags.to || '',
            operator: tags.operator || '',
            network: tags.network || '',
            cached: true
        },
        geometry: parts.length === 1
            ? { type: 'LineString', coordinates: parts[0] }
            : { type: 'MultiLineString', coordinates: parts }
    };
}

function stopRouteType(tags = {}) {
    if (tags.highway === 'bus_stop') return 'bus';
    if (tags.railway === 'tram_stop') return 'tram';
    if (tags.railway === 'station' || tags.railway === 'halt') return 'train';
    if (tags.public_transport === 'platform') return tags.route || 'transit';
    return 'transit';
}

export function parseOverpassTransit(data) {
    const elements = Array.isArray(data?.elements) ? data.elements : [];
    const waysById = new Map();
    for (const el of elements) {
        if (el.type === 'way' && typeof el.id === 'number') waysById.set(el.id, wayCoords(el));
    }
    const routes = [];
    const stops = [];
    const seen = new Set();
    for (const el of elements) {
        if (el.type === 'relation' && el.tags && el.tags.route) {
            const feature = relationToFeature(el, waysById);
            if (feature && !seen.has(feature.id)) { seen.add(feature.id); routes.push(feature); }
        } else if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number' && el.tags) {
            const t = el.tags;
            const isStop = t.highway === 'bus_stop'
                || ['tram_stop', 'station', 'halt'].includes(t.railway)
                || ['platform', 'stop_position'].includes(t.public_transport);
            if (!isStop) continue;
            const id = `node:${el.id}`;
            if (seen.has(id)) continue;
            seen.add(id);
            stops.push({
                type: 'Feature',
                id,
                properties: {
                    id,
                    osmId: el.id,
                    name: t.name || t['name:en'] || '',
                    ref: t.ref || '',
                    routeType: stopRouteType(t),
                    class: stopRouteType(t),
                    operator: t.operator || '',
                    network: t.network || '',
                    cached: true
                },
                geometry: { type: 'Point', coordinates: [el.lon, el.lat] }
            });
        }
    }
    return { routes, stops };
}

export function mergeFeatures(existing = [], incoming = []) {
    const byId = new Map();
    for (const f of [...existing, ...incoming]) {
        if (f?.properties?.id) byId.set(f.properties.id, f);
    }
    return [...byId.values()];
}

// ---------------------------------------------------------------------------
// Persistence: IndexedDB when available, in-memory fallback (tests / SSR).
// ---------------------------------------------------------------------------

function idbRequest(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

export class TransitCacheStore {
    // v2: v1 stored empty-string colours and member-order geometry;
    // abandoning the old database forces one clean refetch.
    constructor(dbName = 'maps-transit-cache-v2') {
        this.dbName = dbName;
        this.db = null;
        this.memoryFeatures = new Map(); // id -> feature
        this.memoryCells = new Map();    // key -> fetchedAt
        this._available = typeof indexedDB !== 'undefined';
    }

    async _open() {
        if (this.db) return this.db;
        if (!this._available) return null;
        try {
            const req = indexedDB.open(this.dbName, 1);
            req.onupgradeneeded = () => {
                req.result.createObjectStore('features', { keyPath: 'id' });
                req.result.createObjectStore('cells', { keyPath: 'key' });
            };
            this.db = await idbRequest(req);
            return this.db;
        } catch {
            this._available = false;
            return null;
        }
    }

    async load() {
        const db = await this._open();
        if (!db) return;
        try {
            const features = await idbRequest(db.transaction('features').objectStore('features').getAll());
            for (const f of features) if (f?.id) this.memoryFeatures.set(f.id, f);
            const cells = await idbRequest(db.transaction('cells').objectStore('cells').getAll());
            for (const c of cells) if (c?.key) this.memoryCells.set(c.key, c.fetchedAt);
        } catch { /* fall back to whatever is in memory */ }
    }

    async _put(storeName, records) {
        const db = await this._open();
        if (!db || records.length === 0) return;
        try {
            const tx = db.transaction(storeName, 'readwrite');
            const store = tx.objectStore(storeName);
            for (const r of records) store.put(r);
            await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
        } catch { /* memory copy is authoritative for this session */ }
    }

    async putFeatures(features) {
        for (const f of features) if (f?.properties?.id) this.memoryFeatures.set(f.properties.id, f);
        await this._put('features', features.filter(f => f?.properties?.id).map(f => ({ ...f, id: f.properties.id })));
    }

    async markCells(cellKeys, fetchedAt = Date.now()) {
        for (const key of cellKeys) this.memoryCells.set(key, fetchedAt);
        await this._put('cells', cellKeys.map(key => ({ key, fetchedAt })));
    }

    async clear() {
        this.memoryFeatures.clear();
        this.memoryCells.clear();
        const db = await this._open();
        if (!db) return;
        try {
            await new Promise((res, rej) => {
                const tx = db.transaction(['features', 'cells'], 'readwrite');
                tx.objectStore('features').clear();
                tx.objectStore('cells').clear();
                tx.oncomplete = res; tx.onerror = () => rej(tx.error);
            });
        } catch { /* ignore */ }
    }

    getFeatures() {
        return [...this.memoryFeatures.values()];
    }

    freshCellKeys(now = Date.now(), ttlMs = TRANSIT_CACHE_TTL_MS) {
        return new Set([...this.memoryCells.entries()].filter(([, t]) => isFresh(t, now, ttlMs)).map(([k]) => k));
    }
}

// ---------------------------------------------------------------------------
// Cache coordinator: fetch only uncovered cells, render from store.
// ---------------------------------------------------------------------------

export class TransitRouteCache {
    constructor({ fetchBounds, store = new TransitCacheStore(), cellSize = TRANSIT_CACHE_CELL_SIZE, ttlMs = TRANSIT_CACHE_TTL_MS, now = () => Date.now() } = {}) {
        if (typeof fetchBounds !== 'function') throw new TypeError('TransitRouteCache requires a fetchBounds(bounds) function');
        this.fetchBounds = fetchBounds;
        this.store = store;
        this.cellSize = cellSize;
        this.ttlMs = ttlMs;
        this._now = now;
        this._loaded = false;
        this._inflight = null;
    }

    async _ensureLoaded() {
        if (this._loaded) return;
        await this.store.load();
        this._loaded = true;
    }

    async getFeatures() {
        await this._ensureLoaded();
        const features = this.store.getFeatures();
        return {
            routes: features.filter(f => f.geometry?.type === 'LineString' || f.geometry?.type === 'MultiLineString'),
            stops: features.filter(f => f.geometry?.type === 'Point')
        };
    }

    async refresh(bounds) {
        if (!isValidBounds(bounds)) return { fetched: 0, missing: 0 };
        if (this._inflight) return this._inflight;
        this._inflight = (async () => {
            await this._ensureLoaded();
            const missing = missingCells(bounds, this.store.freshCellKeys(this._now(), this.ttlMs), this.cellSize);
            if (missing.length === 0) return { fetched: 0, missing: 0 };
            const fetchBounds = boundsForCells(missing, this.cellSize);
            let parsed;
            try {
                parsed = parseOverpassTransit(await this.fetchBounds(fetchBounds));
            } catch (e) {
                // Do not mark cells fetched on failure: retry next moveend.
                console.warn('Transit cache fetch failed:', e);
                return { fetched: 0, missing: missing.length, error: e };
            }
            const all = [...parsed.routes, ...parsed.stops];
            if (all.length) await this.store.putFeatures(all);
            await this.store.markCells(missing, this._now());
            return { fetched: all.length, missing: missing.length };
        })();
        try { return await this._inflight; } finally { this._inflight = null; }
    }

    async clear() {
        await this.store.clear();
        this._loaded = false;
    }
}

export default TransitRouteCache;
