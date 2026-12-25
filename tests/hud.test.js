// tests/hud.test.js
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { HUDController, goBackFromSheet, setupHUDUI } from '../js/hud/index.js';
import { MapService } from '../js/map/index.js';
import { MarkerController } from '../js/markers/index.js';

vi.mock('../js/map/index.js', () => ({
  MapService: {
    highlightedPathCoords: null,
    updateSourceData: vi.fn(),
  },
}));

vi.mock('../js/markers/index.js', () => ({
  MarkerController: {
    removeTempMarker: vi.fn(),
    openModal: vi.fn(),
    colorPalette: { poi: { main: '#6366f1' } },
  },
}));

describe('HUDController', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <div id="hud-panel" class="hud-closed"></div>
      <md-side-sheet id="saved-places-sheet"></md-side-sheet>
      <div id="panel-search" class="hidden"></div>
      <div id="panel-details" class="hidden"></div>
      <div id="measure-panel" class="hidden"></div>
      <div id="nav-panel" class="hidden"></div>
      <button id="btn-draw"></button>
      <button id="btn-route"></button>
    `;
    HUDController.isOpen = false;
    HUDController.isExpanded = false;
    HUDController.currentState = 'places';
    vi.clearAllMocks();
  });

  describe('open & close', () => {
    it('opens HUD panel', () => {
      HUDController.open();

      const panel = document.getElementById('hud-panel');
      expect(HUDController.isOpen).toBe(true);
      expect(panel.classList.contains('hud-closed')).toBe(false);
    });

    it('closes HUD panel', () => {
      HUDController.open();
      HUDController.close();

      const panel = document.getElementById('hud-panel');
      expect(HUDController.isOpen).toBe(false);
      expect(panel.classList.contains('hud-closed')).toBe(true);
    });
  });

  describe('setState', () => {
    it('closes panel when state is "places"', () => {
      HUDController.setState('places');

      expect(HUDController.isOpen).toBe(false);
      expect(HUDController.currentState).toBe('places');
    });

    it('shows panel-search when state is "search-results"', () => {
      HUDController.setState('search-results');

      expect(HUDController.isOpen).toBe(true);
      expect(document.getElementById('panel-search').classList.contains('hidden')).toBe(false);
    });

    it('opens saved-places-sheet when state is "saved-places"', () => {
      const sheet = document.getElementById('saved-places-sheet');
      sheet.show = vi.fn();
      HUDController.setState('saved-places');

      expect(HUDController.currentState).toBe('saved-places');
      expect(sheet.show).toHaveBeenCalled();
    });

    it('shows nav-panel when state is "route"', () => {
      HUDController.setState('route');

      expect(HUDController.isOpen).toBe(true);
      expect(document.getElementById('nav-panel').classList.contains('hidden')).toBe(false);
    });

    it('removes temp marker when state changes away from place-details', () => {
      HUDController.setState('measure');

      expect(MarkerController.removeTempMarker).toHaveBeenCalled();
    });

    it('morphs menu icon to arrow_back when sidebar is open and back to menu when closed', () => {
      document.body.innerHTML += `
        <md-icon-button id="btn-search-menu" icon="menu"></md-icon-button>
      `;

      HUDController.setState('saved-places');
      const btn = document.getElementById('btn-search-menu');
      expect(btn.getAttribute('icon')).toBe('arrow_back');

      HUDController.setState('places');
      expect(btn.getAttribute('icon')).toBe('menu');
    });

    it('tracks previousState during state transitions', () => {
      HUDController.setState('places');
      HUDController.setState('saved-places');
      expect(HUDController.previousState).toBe('places');

      HUDController.setState('place-details', { name: 'Test Place' });
      expect(HUDController.previousState).toBe('saved-places');
    });
  });

  describe('mobile sheet back buttons', () => {
    const hud = { currentState: 'saved-places', previousState: 'places', setState: vi.fn() };
    const measure = { exit: vi.fn() };
    const routing = { exit: vi.fn() };
    const controllers = { HUDController: hud, MeasurementController: measure, RoutingController: routing };

    beforeEach(() => { vi.clearAllMocks(); });

    it('returns saved-places to the map', () => {
      goBackFromSheet('saved-places-sheet', controllers);
      expect(hud.setState).toHaveBeenCalledWith('places');
    });

    it('exits measure and route modes instead of just closing the sheet', () => {
      goBackFromSheet('measure-sheet', controllers);
      goBackFromSheet('nav-sheet', controllers);
      expect(measure.exit).toHaveBeenCalledTimes(1);
      expect(routing.exit).toHaveBeenCalledTimes(1);
      expect(hud.setState).not.toHaveBeenCalled();
    });

    it('returns place-details to saved-places when that was the previous view', () => {
      hud.previousState = 'saved-places';
      goBackFromSheet('place-details-sheet', controllers);
      expect(hud.setState).toHaveBeenCalledWith('saved-places');
    });

    it('returns place-details to the map otherwise', () => {
      hud.previousState = 'places';
      goBackFromSheet('place-details-sheet', controllers);
      expect(hud.setState).toHaveBeenCalledWith('places');
    });

    it('binds each sheet back button to its own sheet', () => {
      document.body.innerHTML = `
        <md-side-sheet id="measure-sheet"><md-icon-button class="sheet-back-btn"></md-icon-button></md-side-sheet>`;
      setupHUDUI(hud, {}, {}, measure, routing);
      document.querySelector('.sheet-back-btn').click();
      expect(measure.exit).toHaveBeenCalledTimes(1);
    });
  });

  describe('clearHighlightedPath', () => {
    it('clears highlighted path from MapService source', () => {
      MapService.highlightedPathCoords = [[11.8, 45.4], [11.9, 45.5]];
      HUDController.clearHighlightedPath();

      expect(MapService.highlightedPathCoords).toBeNull();
      expect(MapService.updateSourceData).toHaveBeenCalledWith('highlight-path-source', {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [] },
      });
    });
  });
});
