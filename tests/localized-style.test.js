import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MapService, localizeStyle, getLocalizedDarkStyle, getLocalizedLibertyStyle, resetLibertyStyleCache } from '../js/map/index.js';
import { DarkMapStyle } from '../js/map/dark-style.js';

const libertyFixture = {
  version: 8,
  layers: [
    { id: 'place-city', type: 'symbol', layout: { 'text-field': ['case', ['has', 'name:nonlatin'], ['concat', ['get', 'name:latin'], '\n', ['get', 'name:nonlatin']], ['coalesce', ['get', 'name_en'], ['get', 'name']]] } },
    { id: 'road_shield_us', type: 'symbol', layout: { 'text-field': ['to-string', ['get', 'ref']] } },
    { id: 'water', type: 'fill' },
  ],
};

describe('localizeStyle', () => {
  it('prefers name:it for name-based layers', () => {
    const localized = localizeStyle(libertyFixture, 'it');
    expect(localized.layers[0].layout['text-field']).toEqual(['coalesce', ['get', 'name:it'], libertyFixture.layers[0].layout['text-field']]);
  });

  it('does not mutate the input style', () => {
    localizeStyle(libertyFixture, 'de');
    expect(libertyFixture.layers[0].layout['text-field'][0]).toBe('case');
  });

  it('leaves ref-based shield layers and non-symbol layers untouched', () => {
    const localized = localizeStyle(libertyFixture, 'it');
    expect(localized.layers[1].layout['text-field']).toEqual(['to-string', ['get', 'ref']]);
    expect(localized.layers[2]).toEqual({ id: 'water', type: 'fill' });
  });

  it('returns the style unchanged for an unsupported language', () => {
    expect(localizeStyle(libertyFixture, 'xx')).toBe(libertyFixture);
  });
});

describe('getLocalizedDarkStyle', () => {
  it('localizes every name-based text-field and keeps ref layers as-is', () => {
    const before = JSON.stringify(DarkMapStyle);
    const localized = getLocalizedDarkStyle('it');
    const nameLayers = localized.layers.filter(l => l.type === 'symbol' && JSON.stringify(l.layout?.['text-field'] ?? '').includes('name:it'));
    expect(nameLayers.length).toBeGreaterThan(10);
    expect(localized.layers.filter(l => JSON.stringify(l.layout?.['text-field'] ?? '').includes('["get","ref"]')).length).toBeGreaterThan(0);
    expect(JSON.stringify(DarkMapStyle)).toBe(before);
  });
});

describe('MapService.setStyle localization', () => {
  beforeEach(() => {
    localStorage.clear();
    MapService.currentStyleKind = null;
    MapService.appliedStyleKey = null;
    MapService.map = { setStyle: vi.fn() };
  });

  it('applies a localized dark style in Italian', () => {
    localStorage.setItem('language_preference', 'it');
    MapService.setStyle(DarkMapStyle);
    const applied = MapService.map.setStyle.mock.calls[0][0];
    expect(applied).not.toBe(DarkMapStyle);
    expect(JSON.stringify(applied.layers)).toContain('name:it');
  });

  it('re-applies when the same style is requested after a language change', () => {
    localStorage.setItem('language_preference', 'en');
    MapService.setStyle(DarkMapStyle);
    localStorage.setItem('language_preference', 'it');
    MapService.setStyle(DarkMapStyle);
    expect(MapService.map.setStyle).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(MapService.map.setStyle.mock.calls[1][0].layers)).toContain('name:it');
  });
});

describe('getLocalizedLibertyStyle', () => {
  beforeEach(() => {
    resetLibertyStyleCache();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => JSON.parse(JSON.stringify(libertyFixture)) }));
  });

  it('fetches the remote style, localizes it, and caches the base fetch', async () => {
    const itStyle = await getLocalizedLibertyStyle('it');
    const deStyle = await getLocalizedLibertyStyle('de');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('https://tiles.openfreemap.org/styles/liberty');
    expect(itStyle.layers[0].layout['text-field'][1]).toEqual(['get', 'name:it']);
    expect(deStyle.layers[0].layout['text-field'][1]).toEqual(['get', 'name:de']);
  });
});
