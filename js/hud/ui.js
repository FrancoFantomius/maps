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

/**
 * Directions and measurement are side sheets on desktop but bottom
 * sheets on mobile. The tag cannot be changed with CSS, so swap the
 * element (moving all child nodes, which preserves their listeners)
 * when the viewport crosses the 767px breakpoint. Only swaps while
 * closed, so an open sheet is never torn down mid-interaction.
 */
export function syncResponsiveSheet(sheetId) {
    const sheet = document.getElementById(sheetId);
    if (!sheet) return;
    const isMobile = window.matchMedia('(max-width: 767px)').matches;
    const desiredTag = isMobile ? 'md-bottom-sheet' : 'md-side-sheet';
    if (sheet.tagName.toLowerCase() === desiredTag) return;
    if (sheet.hasAttribute('open') || sheet.open) {
        // Defer until the current sheet closes.
        sheet.addEventListener('close', () => syncResponsiveSheet(sheetId), { once: true });
        return;
    }
    const next = document.createElement(desiredTag);
    next.setAttribute('id', sheetId);
    next.setAttribute('hide-close-button', '');
    if (isMobile) {
        next.setAttribute('type', 'modal');
    } else {
        next.setAttribute('type', 'standard');
        next.setAttribute('side', 'start');
    }
    while (sheet.firstChild) next.appendChild(sheet.firstChild);
    sheet.replaceWith(next);
    // The replacement element has no listeners of its own.
    bindSheetCloseHandlers();
}

// Bottom sheets whose drag handle must resize (expand/collapse) the
// sheet instead of dismissing it, and the class marking the peek state.
const RESIZABLE_SHEETS = {
    'nav-sheet': 'nav-collapsed',
    'measure-sheet': 'measure-collapsed',
};

function syncAllResponsiveSheets() {
    syncResponsiveSheet('nav-sheet');
    syncResponsiveSheet('measure-sheet');
}

// Set by setupHUDUI so bindSheetCloseHandlers() can also re-bind a
// sheet element recreated by syncResponsiveSheet().
let hudControllerRef = null;

function bindSheetCloseHandlers() {
    const bindings = [
        ['saved-places-sheet', 'saved-places'],
        ['measure-sheet', 'measure'],
        ['nav-sheet', 'route'],
    ];
    bindings.forEach(([sheetId, state]) => {
        const sheet = document.getElementById(sheetId);
        if (!sheet || sheet._bound) return;
        sheet._bound = true;
        const onClose = (e) => {
            if (e.target && e.target !== sheet) return;
            if (hudControllerRef && hudControllerRef.currentState === state) {
                hudControllerRef.setState('places');
            }
        };
        sheet.addEventListener('close', onClose);
        sheet.addEventListener('close-click', onClose);
    });
}

export function setupHUDUI(HUDController, SearchController, MarkerController, MeasurementController, RoutingController) {
    hudControllerRef = HUDController;
    syncAllResponsiveSheets();
    if (typeof window !== 'undefined' && window.matchMedia) {
        window.matchMedia('(max-width: 767px)').addEventListener('change', syncAllResponsiveSheets);
    }
    // Mobile-only back buttons in each sheet header (hidden on desktop,
    // where the search bar's menu/back button serves the same purpose).
    document.querySelectorAll('.sheet-back-btn').forEach((btn) => {
        if (btn._bound) return;
        btn._bound = true;
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            goBackFromSheet(btn.closest('md-side-sheet, md-bottom-sheet')?.id, { HUDController, MeasurementController, RoutingController });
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


    bindSheetCloseHandlers();
    // Mobile bottom sheets: dragging must contract/expand the sheet
    // (so more of the map stays visible), never dismiss it.
    // md-bottom-sheet closes past a drag threshold, so intercept
    // pointerdown on its drag handle in the capture phase (before
    // the shadow-DOM handler) and snap between expanded and
    // collapsed (peek) states instead. Bound on document so it
    // survives syncResponsiveSheet() re-creating the element.
    document.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        if (!e.composedPath().some((el) => el.classList?.contains('drag-handle-container'))) return;
        const sheet = e.composedPath().find((el) => el.id && RESIZABLE_SHEETS[el.id]);
        if (!sheet || sheet.tagName.toLowerCase() !== 'md-bottom-sheet') return;
        const collapsedClass = RESIZABLE_SHEETS[sheet.id];
        e.stopPropagation();
        e.preventDefault();
        const startY = e.clientY;
        const wasCollapsed = sheet.classList.contains(collapsedClass);
        const sheetEl = sheet.shadowRoot?.querySelector('.sheet');
        const onMove = (ev) => {
            const deltaY = ev.clientY - startY;
            if (sheetEl) sheetEl.style.transform = `translateY(${wasCollapsed ? deltaY : Math.max(0, deltaY)}px)`;
        };
        const onUp = (ev) => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            if (sheetEl) sheetEl.style.transform = '';
            const deltaY = ev.clientY - startY;
            if (!wasCollapsed && deltaY > 48) sheet.classList.add(collapsedClass);
            else if (wasCollapsed && deltaY < -48) sheet.classList.remove(collapsedClass);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    }, true);
}
