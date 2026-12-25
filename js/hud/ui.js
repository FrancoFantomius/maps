// maps HUD UI & Sidebar Sheet Handlers - js/hud/ui.js

const SHEET_BACK_STATE = {
    'saved-places-sheet': 'saved-places',
    'place-details-sheet': 'place-details',
    'measure-sheet': 'measure',
    'nav-sheet': 'route',
};

/**
 * Go back from a sheet to the view it was opened from: place-details
 * returns to saved-places when that was the previous view, measure /
 * route exit their modes, everything else returns to the map.
 */
export function goBackFromSheet(sheetId, { HUDController, MeasurementController, RoutingController } = {}) {
    if (!HUDController) return;
    switch (SHEET_BACK_STATE[sheetId]) {
        case 'place-details':
            HUDController.setState(HUDController.previousState === 'saved-places' ? 'saved-places' : 'places');
            break;
        case 'measure':
            if (MeasurementController && typeof MeasurementController.exit === 'function') {
                MeasurementController.exit();
            } else {
                HUDController.setState('places');
            }
            break;
        case 'route':
            if (RoutingController && typeof RoutingController.exit === 'function') {
                RoutingController.exit();
            } else {
                HUDController.setState('places');
            }
            break;
        default:
            HUDController.setState('places');
    }
}

export function setupHUDUI(HUDController, SearchController, MarkerController, MeasurementController, RoutingController) {
    // Mobile-only back buttons in each sheet header (hidden on desktop,
    // where the search bar's menu/back button serves the same purpose).
    document.querySelectorAll('.sheet-back-btn').forEach((btn) => {
        if (btn._bound) return;
        btn._bound = true;
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            goBackFromSheet(btn.closest('md-side-sheet')?.id, { HUDController, MeasurementController, RoutingController });
        });
    });
    // Toggle Saved Places (My Places) list
    const btnTogglePlaces = document.getElementById('btn-toggle-places');
    if (btnTogglePlaces) {
        btnTogglePlaces.addEventListener('click', (e) => {
            e.stopPropagation();
            if (HUDController.currentState === 'saved-places') {
                HUDController.setState('places');
            } else {
                HUDController.setState('saved-places');
            }
        });
    }


    const savedPlacesSheet = document.getElementById('saved-places-sheet');
    if (savedPlacesSheet && !savedPlacesSheet._bound) {
        savedPlacesSheet._bound = true;
        savedPlacesSheet.addEventListener('close', (e) => {
            if (e.target && e.target !== savedPlacesSheet) return;
            if (HUDController && HUDController.currentState === 'saved-places') {
                HUDController.setState('places');
            }
        });
        savedPlacesSheet.addEventListener('close-click', (e) => {
            if (e.target && e.target !== savedPlacesSheet) return;
            if (HUDController && HUDController.currentState === 'saved-places') {
                HUDController.setState('places');
            }
        });
    }

    const measureSheet = document.getElementById('measure-sheet');
    if (measureSheet && !measureSheet._bound) {
        measureSheet._bound = true;
        measureSheet.addEventListener('close', (e) => {
            if (e.target && e.target !== measureSheet) return;
            if (HUDController && HUDController.currentState === 'measure') {
                HUDController.setState('places');
            }
        });
        measureSheet.addEventListener('close-click', (e) => {
            if (e.target && e.target !== measureSheet) return;
            if (HUDController && HUDController.currentState === 'measure') {
                HUDController.setState('places');
            }
        });
    }

    const navSheet = document.getElementById('nav-sheet');
    if (navSheet && !navSheet._bound) {
        navSheet._bound = true;
        navSheet.addEventListener('close', (e) => {
            if (e.target && e.target !== navSheet) return;
            if (HUDController && HUDController.currentState === 'route') {
                HUDController.setState('places');
            }
        });
        navSheet.addEventListener('close-click', (e) => {
            if (e.target && e.target !== navSheet) return;
            if (HUDController && HUDController.currentState === 'route') {
                HUDController.setState('places');
            }
        });
    }
}
