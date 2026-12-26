"use strict";
var ALLMODELS;
var ALLCOLORS;
var FEATUREDMODEL;

const urlParams = new URLSearchParams(window.location.search);
let mainModule = null;

// Currently selected module: { layerIndex, moduleIndex }
let SELECTED_MODULE = { layerIndex: 0, moduleIndex: 0 };
let ACTIVE_FRONT_TAB = null;
let LAST_SELECTED_KEY = '';
let VAKVULLING_MODE = 'colors'; // 'colors' ('paneelkleuren') | 'photo' ('fotoprint')

const LAYER_HEIGHTS = [180, 270, 360];
const MIN_CABINET_WIDTH = 800;   // 80 cm
const MAX_CABINET_WIDTH = 2400;  // 240 cm
const CABINET_WIDTH_STEP = 10;   // 1 cm = 10 mm
const MAX_BAY_SPAN = 600;        // Constructieve max. vakbreedte voor 19mm planken

// Vaste standaard schuifpaneel-breedtes (fysieke zaagmaat in mm incl. +20mm overlap-toeslag)
// Hierdoor passen exact 2 / 3 / 4 panelen van 620 mm op 120 / 180 / 240 cm (60 cm vakken).
const STANDARD_PANEL_WIDTHS = [320, 470, 620];
const PANEL_STEP = 150;
const MIN_PANEL_WIDTH = 320;
const MAX_PANEL_WIDTH = 620;
const MIN_SEAM_OVERLAP = 15;     // Min. overlap per naad (altijd lichtdicht)
const MAX_SEAM_OVERLAP = 160;    // Max. overlap per naad (vingergat midden blijft altijd vrij)

function getBayCount(totalWidthMm) {
    const w = Number(totalWidthMm) || 1620;
    return Math.max(2, Math.ceil(w / MAX_BAY_SPAN));
}

function getBayWidthMm(totalWidthMm) {
    const w = Number(totalWidthMm) || 1620;
    return Math.round(w / getBayCount(w));
}

function normalizeToStandardPanelWidth(w) {
    const n = Number(w) || 470;
    if (n <= 395) return 320;
    if (n <= 545) return 470;
    return 620;
}

function isStandardLayerValid(widths, totalWidthMm) {
    const n = widths.length;
    if (n < 2) return false;
    const sum = widths.reduce((a, b) => a + b, 0);
    const overlap = (sum - totalWidthMm) / (n - 1);
    if (overlap < MIN_SEAM_OVERLAP - 0.1 || overlap > MAX_SEAM_OVERLAP + 0.1) return false;
    // Panelen op hetzelfde spoor (i en i+2) mogen elkaar in gesloten stand nooit raken
    for (let i = 1; i < n - 1; i++) {
        if (widths[i] - 2 * overlap < 10) return false;
    }
    // Als er >= 2 panelen op hetzelfde spoor staan, moet er minstens 280mm vrije schuifruimte overblijven
    // (voorkomt o.a. 3 panelen op 80-87 cm breedte waar ze niet meer ruim kunnen openschuiven)
    for (const r of [0, 1]) {
        let countOnRail = 0;
        let railSum = 0;
        for (let i = r; i < n; i += 2) {
            countOnRail += 1;
            railSum += widths[i];
        }
        if (countOnRail >= 2 && totalWidthMm - railSum < 280) return false;
    }
    return true;
}

function getCandidateSymStandardPatterns(totalWidthMm) {
    const results = [];
    for (let n = 2; n <= 7; n++) {
        const halfLen = Math.ceil(n / 2);
        const half = [];
        const recurse = (idx) => {
            if (idx === halfLen) {
                const full = [];
                for (let i = 0; i < n; i++) full.push(half[Math.min(i, n - 1 - i)]);
                if (isStandardLayerValid(full, totalWidthMm)) {
                    const sum = full.reduce((a, b) => a + b, 0);
                    const overlap = (sum - totalWidthMm) / (n - 1);
                    const unique = new Set(full).size;
                    results.push({ full, overlap, unique, n });
                }
                return;
            }
            for (const w of STANDARD_PANEL_WIDTHS) {
                half.push(w);
                recurse(idx + 1);
                half.pop();
            }
        };
        recurse(0);
    }
    return results;
}

function getBaseHeightMm(model) {
    if (model?.floating) return 0;
    return model?.baseType === 'low' ? 60 : 180;
}

function getTotalCabinetHeightMm(model) {
    const baseH = getBaseHeightMm(model);
    const shelfT = Number(model.shelfThickness ?? 19);
    const layers = Array.isArray(model.layers) ? model.layers : [];
    const layersHeight = layers.reduce((sum, l) => sum + (Number(l.height) || 270), 0);
    const shelfCount = layers.length + 1;
    const topOverlayH = model?.topPanel?.enabled ? 8 : 0;
    return baseH + shelfCount * shelfT + layersHeight + topOverlayH;
}

function getLayerUsedWidth(layer) {
    return (layer.modules || []).reduce((sum, m) => sum + (Number(m.width) || 0), 0);
}

function ensureValidSelection(model) {
    if (!model.layers || model.layers.length === 0) {
        SELECTED_MODULE = null;
        return;
    }
    if (!SELECTED_MODULE) {
        SELECTED_MODULE = { layerIndex: 0, moduleIndex: 0 };
    }
    if (SELECTED_MODULE.layerIndex >= model.layers.length) {
        SELECTED_MODULE.layerIndex = model.layers.length - 1;
    }
    const layer = model.layers[SELECTED_MODULE.layerIndex];
    if (!layer.modules || layer.modules.length === 0) {
        // Try finding any layer that has a module
        const foundIdx = model.layers.findIndex((l) => l.modules && l.modules.length > 0);
        if (foundIdx >= 0) {
            SELECTED_MODULE = { layerIndex: foundIdx, moduleIndex: 0 };
        } else {
            SELECTED_MODULE = null;
        }
    } else if (SELECTED_MODULE.moduleIndex >= layer.modules.length) {
        SELECTED_MODULE.moduleIndex = layer.modules.length - 1;
    }
}

const REMNANT_DISCOUNT_PER_PANEL = 15;

function isFrontColorInRemnantStock(frontColor) {
    if (!frontColor?.hex || !ALLCOLORS) return false;
    const hex = frontColor.hex.toUpperCase();
    const mat = frontColor.material || 'fenix';
    const fin = frontColor.finish || '';
    const pools = [
        ...(ALLCOLORS.fenix || []),
        ...(ALLCOLORS.arpa || []),
        ...(ALLCOLORS.pfleiderer || []),
        ...(ALLCOLORS.gloss || []),
        ...(ALLCOLORS.specials || [])
    ];
    return pools.some(
        (c) =>
            c.remnant === true &&
            c.colorHex.toUpperCase() === hex &&
            c.material === mat &&
            (c.finish || '') === fin
    );
}
window.isFrontColorInRemnantStock = isFrontColorInRemnantStock;

window.getCabinetRemnantStats = function (model) {
    let totalPanels = 0;
    let remnantPanels = 0;
    (model?.layers || []).forEach((layer) => {
        (layer.modules || []).forEach((mod) => {
            totalPanels++;
            if (isFrontColorInRemnantStock(mod.frontColor)) {
                remnantPanels++;
            }
        });
    });
    return {
        totalPanels,
        remnantPanels,
        isFullCircular: totalPanels > 0 && remnantPanels === totalPanels,
        discount: remnantPanels * REMNANT_DISCOUNT_PER_PANEL
    };
};

function updateSustainabilityBadge(model) {
    let badge = document.getElementById('sustainabilityBadge');
    const viewerCol = document.getElementById('modelviewerCol');
    if (!viewerCol) return;

    if (!badge) {
        badge = document.createElement('div');
        badge.id = 'sustainabilityBadge';
        badge.style.cssText =
            'position: absolute; top: 20px; right: 20px; z-index: 15; display: none; align-items: center; gap: 8px; padding: 8px 14px; background: rgba(255, 255, 255, 0.94); border: 1px solid #2e6b47; color: #1d4a30; font-size: 12px; box-shadow: 0 4px 14px rgba(0,0,0,0.08); backdrop-filter: blur(6px);';
        viewerCol.appendChild(badge);
    }

    const stats = window.getCabinetRemnantStats(model);
    if (stats.remnantPanels === 0) {
        badge.style.display = 'none';
        return;
    }

    const headline = stats.isFullCircular
        ? '100% Circulair · Geen nieuwe plaat'
        : `${stats.remnantPanels}/${stats.totalPanels} restpartij-frontjes`;

    badge.innerHTML = /*html*/ `
        <span class="material-symbols-outlined" style="font-size: 20px; color: #2e6b47;">eco</span>
        <div style="line-height: 1.2;">
            <div style="font-weight: 600;">${headline}</div>
            <div style="font-size: 11px; color: #2e6b47;">Duurzaamheidskorting: <strong>-€ ${stats.discount},-</strong></div>
        </div>
    `;
    badge.style.display = 'flex';
}

const FRONT_MATERIAL_META = {
    fenix: { label: 'ultra-mat', full: 'FENIX NTM', desc: 'fluweelzacht hpl, anti-fingerprint (fenix) · 8 mm' },
    arpa: { label: 'zijdemat', full: 'Arpa HPL', desc: 'subtiele satijnglans hpl, sterk & krasvast (arpa) · 8 mm' },
    pfleiderer: { label: 'diepmat', full: 'Pfleiderer XTreme Matt', desc: 'diepmat hpl, anti-fingerprint & slijtvast (pfleiderer) · 8 mm' },
    gloss: { label: 'hoogglans', full: 'Hoogglans HPL', desc: 'spiegelglad hpl met diepe lakglans, makkelijk schoon te maken · 8 mm' }
};

let lastColorRecipeIdx = -1;

function hexToHsl(hex) {
    const clean = (hex || 'CCCCCC').replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let s = 0;
    if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    }
    return { s, l };
}

function pickRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}

function toFrontColorObj(c, fallbackMat) {
    const name = (c.colorNameNL || c.colorName || '').toLowerCase();
    const obj = { name, hex: c.colorHex, material: c.material || fallbackMat };
    if (c.finish) obj.finish = c.finish;
    return obj;
}

function generateHarmoniousColorScheme(model) {
    const activeMat = getActiveFrontMaterial(model);
    const baseList = getBasePaletteList(activeMat);
    const specials = ALLCOLORS?.specials || [];
    const shelves = ALLCOLORS?.shelfColors || [];
    if (!baseList.length) return;

    // Classify active base palette into light neutrals, dark neutrals, and chromatic accents
    const lightNeutrals = baseList.filter((c) => {
        const { s, l } = hexToHsl(c.colorHex);
        return s < 0.24 && l >= 0.55;
    });
    const darkNeutrals = baseList.filter((c) => {
        const { s, l } = hexToHsl(c.colorHex);
        return s < 0.26 && l < 0.55;
    });
    const accents = baseList.filter((c) => {
        const { s } = hexToHsl(c.colorHex);
        return s >= 0.20;
    });

    const safeLight = lightNeutrals.length ? lightNeutrals : baseList;
    const safeDark = darkNeutrals.length ? darkNeutrals : baseList;
    const safeAccents = accents.length ? accents : baseList;

    // Cycle through 4 curated Dutch-design recipes so every click feels fresh & balanced
    lastColorRecipeIdx = (lastColorRecipeIdx + 1) % 4;

    const allMods = [];
    (model.layers || []).forEach((l) => {
        (l.modules || []).forEach((m) => allMods.push(m));
    });
    if (!allMods.length) return;

    let mainA, mainB, accentA, accentB = null;
    let preferredShelfIds = ['bianco-kos', 'beige-luxor', 'grigio-efeso'];

    if (lastColorRecipeIdx === 0) {
        // Recipe 1: Calm light ton-sur-ton (75%) + 1 bold accent (25%)
        mainA = toFrontColorObj(pickRandom(safeLight), activeMat);
        const otherLight = safeLight.filter((c) => c.colorHex !== mainA.hex);
        mainB = toFrontColorObj(pickRandom(otherLight.length ? otherLight : safeLight), activeMat);
        accentA = toFrontColorObj(pickRandom(safeAccents), activeMat);
        preferredShelfIds = ['bianco-kos', 'beige-luxor', 'grigio-efeso', 'castoro-ottawa'];
    } else if (lastColorRecipeIdx === 1) {
        // Recipe 2: Warm neutral + tactile Special (Kvadrat / fluted wood) + subtle accent
        mainA = toFrontColorObj(pickRandom(safeLight), activeMat);
        mainB = toFrontColorObj(pickRandom(baseList), activeMat);
        accentA = specials.length ? toFrontColorObj(pickRandom(specials), 'special') : toFrontColorObj(pickRandom(safeAccents), activeMat);
        accentB = toFrontColorObj(pickRandom(safeAccents), activeMat);
        preferredShelfIds = ['beige-luxor', 'castoro-ottawa', 'bianco-kos', 'grigio-efeso'];
    } else if (lastColorRecipeIdx === 2) {
        // Recipe 3: Architectural dark moody base + warm accent or brushed metal
        mainA = toFrontColorObj(pickRandom(safeDark), activeMat);
        const otherDark = safeDark.filter((c) => c.colorHex !== mainA.hex);
        mainB = toFrontColorObj(pickRandom(otherDark.length ? otherDark : safeLight), activeMat);
        const warmPool = [...safeAccents, ...specials.filter((s) => s.finish === 'brushed' || s.finish === 'fluted')];
        accentA = toFrontColorObj(pickRandom(warmPool.length ? warmPool : baseList), activeMat);
        preferredShelfIds = ['grigio-bromo', 'nero-ingo', 'castoro-ottawa', 'chocolade'];
    } else {
        // Recipe 4: Editorial color-block (2 calm anchors + 2 harmonious accents)
        mainA = toFrontColorObj(pickRandom(safeLight), activeMat);
        mainB = toFrontColorObj(pickRandom(safeDark), activeMat);
        accentA = toFrontColorObj(pickRandom(safeAccents), activeMat);
        const otherAccents = safeAccents.filter((c) => c.colorHex !== accentA.hex);
        accentB = toFrontColorObj(pickRandom(otherAccents.length ? otherAccents : safeAccents), activeMat);
        preferredShelfIds = ['bianco-kos', 'grigio-efeso', 'beige-luxor', 'grigio-bromo'];
    }

    // Pick a matching frame color
    const matchingShelves = shelves.filter((s) => preferredShelfIds.includes(s.id));
    if (matchingShelves.length) {
        model.shelfColor = { ...pickRandom(matchingShelves) };
    }

    // Assign colors across modules with balanced visual rhythm (1–2 accent spots, calm base everywhere else)
    const accentIdx1 = Math.floor(Math.random() * allMods.length);
    const accentIdx2 = allMods.length >= 4 ? (accentIdx1 + Math.floor(allMods.length / 2)) % allMods.length : -1;

    allMods.forEach((mod, i) => {
        if (i === accentIdx1) {
            mod.frontColor = { ...accentA };
        } else if (i === accentIdx2 && accentB) {
            mod.frontColor = { ...accentB };
        } else if (i === accentIdx2 && lastColorRecipeIdx === 0) {
            mod.frontColor = { ...accentA };
        } else {
            mod.frontColor = (i % 2 === 0 ? { ...mainA } : { ...mainB });
        }
    });
}

function getActiveFrontMaterial(model) {
    const key = model?.frontMaterial;
    return FRONT_MATERIAL_META[key] ? key : 'fenix';
}

function getBasePaletteList(materialKey) {
    if (materialKey === 'arpa') return ALLCOLORS?.arpa || [];
    if (materialKey === 'pfleiderer') return ALLCOLORS?.pfleiderer || [];
    if (materialKey === 'gloss') return ALLCOLORS?.gloss || [];
    return ALLCOLORS?.fenix || [];
}

function getDefaultFrontColor(model) {
    const matKey = getActiveFrontMaterial(model);
    const list = getBasePaletteList(matKey);
    if (list.length) {
        const c = list[1] || list[0];
        return { name: c.colorNameNL || c.colorName, hex: c.colorHex, material: matKey };
    }
    return { name: 'Beige Luxor', hex: 'CFC5B6', material: 'fenix' };
}

function switchCabinetFrontMaterial(model, newMatKey) {
    model.frontMaterial = newMatKey;
    const newList = getBasePaletteList(newMatKey);
    if (!newList.length) return;

    // Map every non-special front in the cabinet to a matching color in the new base material
    // (Specials like Kvadrat / fluted / brushed metal remain untouched because they can combine with either!)
    const colorMap = new Map();
    let nextIdx = 0;

    (model.layers || []).forEach((layer) => {
        (layer.modules || []).forEach((mod) => {
            if (mod.frontColor?.material === 'special') return;
            const oldKey = (mod.frontColor?.hex || '').toUpperCase();
            if (!colorMap.has(oldKey)) {
                const picked = newList[nextIdx % newList.length];
                nextIdx++;
                colorMap.set(oldKey, {
                    name: picked.colorNameNL || picked.colorName,
                    hex: picked.colorHex,
                    material: newMatKey
                });
            }
            mod.frontColor = { ...colorMap.get(oldKey) };
        });
    });
}

function getSalesReadyWidths(totalWidthMm, layerIndex) {
    const w = Number(totalWidthMm) || 1620;
    const cands = getCandidateSymStandardPatterns(w);
    if (!cands.length) {
        return Array(getBayCount(w)).fill(620);
    }
    const idealN = getBayCount(w);
    // Rustigste compositie (dicht bij vakkenaantal, liefst gelijke brede standaardpanelen, overlap ~60mm)
    const calmSorted = [...cands].sort((a, b) => {
        const scoreA = Math.abs(a.n - idealN) * 42 + (a.unique - 1) * 16 + Math.abs(a.overlap - 65) * 0.5;
        const scoreB = Math.abs(b.n - idealN) * 42 + (b.unique - 1) * 16 + Math.abs(b.overlap - 65) * 0.5;
        return scoreA - scoreB;
    });
    const best1 = calmSorted[0].full;
    if (layerIndex % 2 === 0) return best1;

    // Tweede laag: subtiele afwisseling (bijv. 4×450 of 300+600+300) voor architectonische ritmiek
    const altSorted = [...cands].sort((a, b) => {
        const scoreA = Math.abs(a.n - (idealN + 1)) * 32 + Math.abs(a.overlap - 60) * 0.5 + (a.unique === 2 ? -6 : 0);
        const scoreB = Math.abs(b.n - (idealN + 1)) * 32 + Math.abs(b.overlap - 60) * 0.5 + (b.unique === 2 ? -6 : 0);
        return scoreA - scoreB;
    });
    const best2 = (altSorted.find((c) => c.full.join(',') !== best1.join(',')) || calmSorted[0]).full;
    return best2;
}

function collectLayerColorPalette(layer, model) {
    const palette = [];
    const seen = new Set();
    const pushColor = (c) => {
        if (!c?.hex) return;
        const mat = c.material || getActiveFrontMaterial(model);
        const key = `${mat}:${c.finish || ''}:${c.hex.toUpperCase()}`;
        if (!seen.has(key)) {
            seen.add(key);
            palette.push(c.finish ? { name: c.name, hex: c.hex, material: mat, finish: c.finish } : { name: c.name, hex: c.hex, material: mat });
        }
    };

    // First prefer colors already used in this layer (on non-open fronts, then any)
    (layer?.modules || []).forEach((m) => { if (m.type !== 'open') pushColor(m.frontColor); });
    (layer?.modules || []).forEach((m) => pushColor(m.frontColor));

    // Fallback to colors used anywhere in the cabinet
    if (palette.length === 0) {
        (model?.layers || []).forEach((l) => {
            (l.modules || []).forEach((m) => pushColor(m.frontColor));
        });
    }

    if (palette.length === 0) {
        palette.push(getDefaultFrontColor(model));
    }
    return palette;
}

function getCabinetSystem() {
    return 'sliding';
}

function defaultDoorDrawerModuleProps(layerHeightMm, idx, count) {
    const h = Number(layerHeightMm) || 270;
    if (h <= 180) {
        return { type: 'drawer', drawerLayout: '1' };
    }
    if (h === 270) {
        // Middle modules as 2-equal drawers, outer modules as doors
        const isMiddle = count >= 3 && idx > 0 && idx < count - 1;
        return isMiddle ? { type: 'drawer', drawerLayout: '2-equal' } : { type: 'door' };
    }
    // 360mm tall layer: outer modules as doors (double door on 600mm), center module as 2-asym drawers
    const isCenter = count >= 3 && idx === Math.floor(count / 2);
    return isCenter ? { type: 'drawer', drawerLayout: '2-asym' } : { type: 'door' };
}

const CABINET_HEIGHT_PRESETS = [
    { id: 'lowboard', label: 'lowboard', heights: [270, 180], allowFloating: true },
    { id: 'dressoir', label: 'dressoir', heights: [360, 270, 180], allowFloating: true },
    { id: 'highboard', label: 'highboard', heights: [360, 360, 270, 180], allowFloating: false },
    { id: 'wandkast', label: 'wandkast', heights: [360, 360, 270, 270, 270, 180], allowFloating: false }
];

function getActiveHeightPresetId(model) {
    const bodyH = getTotalCabinetHeightMm({ ...model, floating: false });
    if (bodyH <= 640) return 'lowboard';
    if (bodyH <= 1050) return 'dressoir';
    if (bodyH <= 1500) return 'highboard';
    return 'wandkast';
}

function applyCabinetHeightPreset(model, presetId) {
    const preset = CABINET_HEIGHT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    if (model.floating && !preset.allowFloating) {
        model.floating = false;
    }

    const targetHeights = preset.heights;
    const sys = getCabinetSystem(model);
    const basePalette = collectLayerColorPalette(model.layers[model.layers.length - 1], model);

    const newLayers = targetHeights.map((h, idx) => {
        if (model.layers[idx]) {
            return {
                ...model.layers[idx],
                height: h
            };
        }
        return {
            height: h,
            modules: generateSalesReadyLayerModules(model.width, h, idx, basePalette, sys)
        };
    });

    model.layers = newLayers;
    enforceCabinetRules(model);
    ensureValidSelection(model);
}

function renderHeightPresetSvg(id) {
    // Minimalist architectural line silhouettes aligned to the same bottom baseline (y=34)
    if (id === 'lowboard') {
        return `<svg width="34" height="36" viewBox="0 0 34 36" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
            <rect x="3" y="23" width="28" height="10" />
            <line x1="3" y1="28" x2="31" y2="28" />
            <line x1="12" y1="23" x2="12" y2="33" />
            <line x1="22" y1="23" x2="22" y2="33" />
        </svg>`;
    }
    if (id === 'dressoir') {
        return `<svg width="34" height="36" viewBox="0 0 34 36" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
            <rect x="4" y="17" width="26" height="16" />
            <line x1="4" y1="22.5" x2="30" y2="22.5" />
            <line x1="4" y1="28" x2="30" y2="28" />
            <line x1="13" y1="17" x2="13" y2="33" />
            <line x1="21" y1="17" x2="21" y2="33" />
        </svg>`;
    }
    if (id === 'highboard') {
        return `<svg width="34" height="36" viewBox="0 0 34 36" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
            <rect x="6" y="10" width="22" height="23" />
            <line x1="6" y1="15.5" x2="28" y2="15.5" />
            <line x1="6" y1="21.5" x2="28" y2="21.5" />
            <line x1="6" y1="27.5" x2="28" y2="27.5" />
            <line x1="17" y1="10" x2="17" y2="33" />
        </svg>`;
    }
    return `<svg width="34" height="36" viewBox="0 0 34 36" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
        <rect x="8" y="3" width="18" height="30" />
        <line x1="8" y1="8" x2="26" y2="8" />
        <line x1="8" y1="13" x2="26" y2="13" />
        <line x1="8" y1="18" x2="26" y2="18" />
        <line x1="8" y1="23" x2="26" y2="23" />
        <line x1="8" y1="28" x2="26" y2="28" />
        <line x1="17" y1="3" x2="17" y2="33" />
    </svg>`;
}

function switchCabinetSystem(model, newSystem) {
    const sys = newSystem === 'door_drawer' ? 'door_drawer' : 'sliding';
    model.cabinetSystem = sys;
    const totalW = Number(model.width) || 1500;

    (model.layers || []).forEach((layer, layerIndex) => {
        const mods = layer.modules || [];
        if (sys === 'sliding') {
            mods.forEach((mod, i) => {
                mod.type = 'sliding';
                delete mod.drawerLayout;
                mod.rail = i % 2;
            });
            if (!isLayerFullyReachable(layer, totalW)) {
                const palette = collectLayerColorPalette(layer, model);
                layer.modules = generateSalesReadyLayerModules(totalW, Number(layer.height) || 270, layerIndex, palette, 'sliding');
            }
        } else {
            mods.forEach((mod, i) => {
                delete mod.rail;
                const props = defaultDoorDrawerModuleProps(layer.height, i, mods.length);
                mod.type = props.type;
                if (props.drawerLayout) {
                    mod.drawerLayout = props.drawerLayout;
                } else {
                    delete mod.drawerLayout;
                }
            });
        }
    });
}

function generateSalesReadyLayerModules(totalWidthMm, layerHeightMm, layerIndex, palette, system = 'sliding') {
    const widths = getSalesReadyWidths(totalWidthMm, layerIndex);
    const count = widths.length;

    return widths.map((w, i) => {
        const symIdx = Math.min(i, count - 1 - i);
        const color = palette[symIdx % palette.length];
        if (system === 'door_drawer') {
            const props = defaultDoorDrawerModuleProps(layerHeightMm, i, count);
            return {
                width: w,
                ...props,
                frontColor: { ...color }
            };
        }
        return {
            width: w,
            type: 'sliding',
            rail: i % 2,
            frontColor: { ...color }
        };
    });
}

function isLayerFullyReachable(layer, totalWidthMm) {
    const mods = layer?.modules || [];
    const widths = mods.map((m) => Number(m.width) || 0);
    return isStandardLayerValid(widths, totalWidthMm);
}

function canResizeModuleReachably(layer, targetIndex, newWidth, model) {
    if (getCabinetSystem(model) === 'door_drawer') return true;
    const cloneLayer = JSON.parse(JSON.stringify(layer));
    const idx = resizeModuleInLayer(cloneLayer, targetIndex, newWidth, model);
    if (idx < 0 || !cloneLayer.modules[idx] || Number(cloneLayer.modules[idx].width) !== Number(newWidth)) return false;
    return isLayerFullyReachable(cloneLayer, Number(model.width) || 1620);
}

function assignOptimalSlidingRails(layer) {
    const mods = layer?.modules || [];
    mods.forEach((mod, i) => {
        mod.type = 'sliding';
        delete mod.drawerLayout;
        mod.rail = i % 2;
    });
}

function normalizeDoorDrawerLayer(layer) {
    const mods = layer?.modules || [];
    const h = Number(layer.height) || 270;
    mods.forEach((mod, i) => {
        delete mod.rail;
        if (mod.type !== 'door' && mod.type !== 'drawer') {
            const props = defaultDoorDrawerModuleProps(h, i, mods.length);
            mod.type = props.type;
            if (props.drawerLayout) mod.drawerLayout = props.drawerLayout;
        }
        if (mod.type === 'drawer') {
            if (h <= 180) {
                mod.drawerLayout = '1';
            } else if (h === 270 && mod.drawerLayout !== '1' && mod.drawerLayout !== '2-equal') {
                mod.drawerLayout = '2-equal';
            } else if (h >= 360 && !['1', '2-equal', '2-asym', '3-equal'].includes(mod.drawerLayout)) {
                mod.drawerLayout = '2-equal';
            }
        } else {
            delete mod.drawerLayout;
        }
    });
}

function enforceCabinetRules(model) {
    const sys = getCabinetSystem(model);
    model.cabinetSystem = sys;
    const layers = model?.layers || [];
    layers.forEach((layer) => {
        if (sys === 'door_drawer') {
            normalizeDoorDrawerLayer(layer);
        } else {
            assignOptimalSlidingRails(layer);
        }
    });
}

function autoLayoutCabinetForWidth(model) {
    const targetW = Number(model.width) || 1620;
    const sys = getCabinetSystem(model);
    model.layers.forEach((layer, layerIndex) => {
        const palette = collectLayerColorPalette(layer, model);
        const layerH = Number(layer.height) || 270;
        layer.modules = generateSalesReadyLayerModules(targetW, layerH, layerIndex, palette, sys);
    });
    enforceCabinetRules(model);
    ensureValidSelection(model);
}

function getWidestFewestPanelWidths(totalWidthMm) {
    const candidates = getCandidateSymStandardPatterns(totalWidthMm);
    if (!candidates.length) {
        return getSalesReadyWidths(totalWidthMm, 0);
    }
    candidates.sort((a, b) => {
        // 1. Zo min mogelijk panelen
        if (a.n !== b.n) return a.n - b.n;
        // 2. Zo breed mogelijke panelen (voorkeur voor 620 boven 470/320)
        const sumA = a.full.reduce((s, w) => s + w, 0);
        const sumB = b.full.reduce((s, w) => s + w, 0);
        if (sumA !== sumB) return sumB - sumA;
        // 3. Zo uniform mogelijk + nette overlap
        if (a.unique !== b.unique) return a.unique - b.unique;
        return Math.abs(a.overlap - 45) - Math.abs(b.overlap - 45);
    });
    return candidates[0].full;
}

function applyPhotoPanelLayout(model) {
    const targetW = Number(model.width) || 1600;
    const widestWidths = getWidestFewestPanelWidths(targetW);
    (model.layers || []).forEach((layer) => {
        const palette = collectLayerColorPalette(layer, model);
        const fallbackColor = palette[0] || { name: 'bianco kos', hex: 'EFEFED', material: getActiveFrontMaterial(model) };
        layer.modules = widestWidths.map((w, idx) => ({
            width: w,
            type: 'sliding',
            rail: idx % 2,
            frontColor: { ...(palette[idx % Math.max(1, palette.length)] || fallbackColor) }
        }));
    });
    enforceCabinetRules(model);
    ensureValidSelection(model);
}

// Past de kastbreedte per cm aan met behoud van vaste standaardpanelen (320 / 470 / 620 mm).
// Zolang de huidige standaardpanelen via overlap nog netjes passen, blijven ze 100% gelijk!
// Bij een actieve eigen foto kiezen we altijd zo min mogelijk / zo breed mogelijke panelen.
function resizeCabinetWidth(model, newWidthMm) {
    const clamped = Math.max(MIN_CABINET_WIDTH, Math.min(MAX_CABINET_WIDTH, Math.round(newWidthMm / CABINET_WIDTH_STEP) * CABINET_WIDTH_STEP));
    const oldWidth = Number(model.width) || 1620;
    if (clamped === oldWidth) return false;
    model.width = clamped;

    if (model.photoOverlay?.enabled) {
        applyPhotoPanelLayout(model);
        return true;
    }

    const sys = getCabinetSystem(model);
    (model.layers || []).forEach((layer, layerIndex) => {
        const mods = layer.modules || [];
        // Normaliseer eventuele oudere paneelmaten naar 300 / 450 / 600
        mods.forEach((m) => { m.width = normalizeToStandardPanelWidth(m.width); });
        const widths = mods.map((m) => m.width);
        if (isStandardLayerValid(widths, clamped)) {
            return; // Bestaande standaardpanelen passen al perfect door iets meer/minder overlap!
        }

        // Probeer minimaal aan te passen met behoud van kleuren
        const palette = collectLayerColorPalette(layer, model);
        const layerH = Number(layer.height) || 270;
        layer.modules = generateSalesReadyLayerModules(clamped, layerH, layerIndex, palette, sys);
    });
    enforceCabinetRules(model);
    ensureValidSelection(model);
    return true;
}

function getNeighborIndices(length, centerIdx) {
    const order = [];
    for (let dist = 1; dist < length; dist++) {
        if (centerIdx + dist < length) order.push(centerIdx + dist);
        if (centerIdx - dist >= 0) order.push(centerIdx - dist);
    }
    return order;
}

function createAutoModule(width, layer, model) {
    const palette = collectLayerColorPalette(layer, model);
    return {
        width,
        type: 'sliding',
        rail: 0,
        frontColor: { ...palette[0] }
    };
}

function resizeModuleInLayer(layer, targetIndex, newWidth, model) {
    const mods = layer.modules;
    if (!mods || !mods[targetIndex]) return targetIndex;
    const totalW = Number(model.width) || 1620;
    const targetW = normalizeToStandardPanelWidth(newWidth);
    mods.forEach((m) => { m.width = normalizeToStandardPanelWidth(m.width); });

    mods[targetIndex].width = targetW;
    const getWidths = () => mods.map((m) => m.width);
    if (isStandardLayerValid(getWidths(), totalW)) {
        return targetIndex;
    }

    // Check of we te kort of te lang zijn op basis van overlap
    const getOverlap = () => {
        const sum = mods.reduce((s, m) => s + m.width, 0);
        return mods.length > 1 ? (sum - totalW) / (mods.length - 1) : -999;
    };

    // Stap 1: pas buurpanelen aan in stappen van 150 mm (300 <-> 450 <-> 600)
    let guard = 0;
    while (!isStandardLayerValid(getWidths(), totalW) && guard++ < 16) {
        const ov = getOverlap();
        const neighbors = getNeighborIndices(mods.length, targetIndex);
        let changed = false;

        if (ov < MIN_SEAM_OVERLAP) {
            // Te kort -> vergroot dichtstbijzijnde buurpaneel
            for (const ni of neighbors) {
                if (mods[ni].width < MAX_PANEL_WIDTH) {
                    mods[ni].width += PANEL_STEP;
                    changed = true;
                    break;
                }
            }
            if (!changed) {
                // Voeg een standaardpaneel van 300 mm toe
                mods.splice(targetIndex + 1, 0, createAutoModule(MIN_PANEL_WIDTH, layer, model));
                changed = true;
            }
        } else {
            // Te veel overlap -> verklein dichtstbijzijnde buurpaneel
            for (const ni of neighbors) {
                if (mods[ni].width > MIN_PANEL_WIDTH) {
                    mods[ni].width -= PANEL_STEP;
                    changed = true;
                    break;
                }
            }
            if (!changed && mods.length > 2) {
                const removeIdx = neighbors[0];
                mods.splice(removeIdx, 1);
                if (removeIdx < targetIndex) targetIndex -= 1;
                changed = true;
            }
        }
        if (!changed) break;
    }

    return targetIndex;
}

function canDeleteModuleInLayer(layer, deleteIndex, model) {
    const mods = layer?.modules || [];
    if (mods.length <= 2 || !mods[deleteIndex]) return false;
    const totalW = Number(model?.width) || 1620;
    const clone = JSON.parse(JSON.stringify(layer));
    return deleteModuleInLayer(clone, deleteIndex, { width: totalW });
}

function deleteModuleInLayer(layer, deleteIndex, model) {
    const mods = layer?.modules || [];
    if (mods.length <= 2 || !mods[deleteIndex]) return false;
    const totalW = Number(model?.width) || 1620;
    mods.forEach((m) => { m.width = normalizeToStandardPanelWidth(m.width); });
    mods.splice(deleteIndex, 1);

    const anchor = Math.min(deleteIndex, mods.length - 1);
    const getWidths = () => mods.map((m) => m.width);
    let guard = 0;
    while (!isStandardLayerValid(getWidths(), totalW) && guard++ < 16) {
        const sum = mods.reduce((s, m) => s + m.width, 0);
        const ov = (sum - totalW) / (mods.length - 1);
        const order = [anchor, ...getNeighborIndices(mods.length, anchor)];
        let changed = false;
        if (ov < MIN_SEAM_OVERLAP) {
            for (const ni of order) {
                if (mods[ni].width < MAX_PANEL_WIDTH) {
                    mods[ni].width += PANEL_STEP;
                    changed = true;
                    break;
                }
            }
        } else {
            for (const ni of order) {
                if (mods[ni].width > MIN_PANEL_WIDTH) {
                    mods[ni].width -= PANEL_STEP;
                    changed = true;
                    break;
                }
            }
        }
        if (!changed) break;
    }
    return isStandardLayerValid(getWidths(), totalW);
}

function canAddModuleInLayer(layer, model) {
    const mods = layer?.modules || [];
    if (mods.length >= 7) return false;
    const clone = JSON.parse(JSON.stringify(layer));
    return addModuleInLayer(clone, model, 0) >= 0;
}

function addModuleInLayer(layer, model, preferredIndex = -1) {
    const mods = layer?.modules || [];
    if (mods.length >= 7) return -1;
    const totalW = Number(model?.width) || 1620;
    mods.forEach((m) => { m.width = normalizeToStandardPanelWidth(m.width); });

    const anchor = (preferredIndex >= 0 && preferredIndex < mods.length) ? preferredIndex : 0;
    const insertIdx = anchor + 1;

    // Probeer een nieuw 320mm of 470mm standaardpaneel in te voegen en pas zonodig buren 1 stap aan
    for (const candidateW of [320, 470]) {
        const testMods = mods.map((m) => ({ ...m }));
        testMods.splice(insertIdx, 0, createAutoModule(candidateW, layer, model));
        const getWidths = () => testMods.map((m) => m.width);
        let guard = 0;
        while (!isStandardLayerValid(getWidths(), totalW) && guard++ < 16) {
            const sum = testMods.reduce((s, m) => s + m.width, 0);
            const ov = (sum - totalW) / (testMods.length - 1);
            const order = [anchor, ...getNeighborIndices(testMods.length, anchor)].filter((i) => i !== insertIdx);
            let changed = false;
            if (ov > MAX_SEAM_OVERLAP || testMods.some((m, i) => i > 0 && i < testMods.length - 1 && m.width - 2 * ov < 10)) {
                for (const ni of order) {
                    if (testMods[ni].width > MIN_PANEL_WIDTH) {
                        testMods[ni].width -= PANEL_STEP;
                        changed = true;
                        break;
                    }
                }
            } else if (ov < MIN_SEAM_OVERLAP) {
                for (const ni of order) {
                    if (testMods[ni].width < MAX_PANEL_WIDTH) {
                        testMods[ni].width += PANEL_STEP;
                        changed = true;
                        break;
                    }
                }
            }
            if (!changed) break;
        }
        if (isStandardLayerValid(getWidths(), totalW)) {
            layer.modules = testMods;
            return insertIdx;
        }
    }
    return -1;
}

// Callback from 3D viewer when clicking a module (only active when 'vakvulling' accordion is already open)
window.onModuleSelectedFrom3D = function (layerIndex, moduleIndex) {
    if (!FEATUREDMODEL) return;
    const rompCollapse = document.getElementById('body-romp');
    if (!rompCollapse || !rompCollapse.classList.contains('show')) return;
    SELECTED_MODULE = { layerIndex, moduleIndex };
    updateControlPanel(FEATUREDMODEL, undefined, 'romp');
};

let activeRenderTab = 'studio';
let lastAiRenderDataUrl = null;
let lastStudioHasFrame = false;

function buildAiInteriorPrompt(model, styleKey, hasCustomRoom) {
    const widthMm = Number(model?.width) || 1800;
    const depthMm = Number(model?.depth) || 385;
    const totalHMm = getTotalCabinetHeightMm(model);
    const widthCm = Math.round(widthMm / 10);
    const heightCm = Math.round(totalHMm / 10);
    const depthCm = Math.round(depthMm / 10);
    const widthM = (widthMm / 1000).toFixed(2);
    const isFloating = Boolean(model?.floating);
    const topHeightFromFloorCm = isFloating ? heightCm + 26 : heightCm;

    // Human-scale & architectural height reference so Gemini nails the exact physical scale
    let heightScaleCue = '';
    if (topHeightFromFloorCm <= 65) {
        heightScaleCue = `It is a LOW lowboard reaching only ${topHeightFromFloorCm} cm above the floor (knee-to-mid-thigh height, clearly lower than a 75 cm table) — leave a large expanse of open wall (~${Math.max(150, 265 - topHeightFromFloorCm)} cm) above it up to a standard 265 cm ceiling.`;
    } else if (topHeightFromFloorCm <= 100) {
        heightScaleCue = `It is a waist-high sideboard/credenza reaching ${topHeightFromFloorCm} cm above the floor (roughly standard table/hip height, about one-third of a standard 265 cm ceiling height) — leave generous open wall space (~${Math.max(130, 265 - topHeightFromFloorCm)} cm) above it.`;
    } else if (topHeightFromFloorCm <= 145) {
        heightScaleCue = `It is a chest-height cabinet reaching ${topHeightFromFloorCm} cm above the floor (roughly half the height of a standard 265 cm ceiling).`;
    } else {
        const pct = Math.min(92, Math.round((topHeightFromFloorCm / 265) * 100));
        heightScaleCue = `It is a tall architectural cabinet reaching ${topHeightFromFloorCm} cm above the floor (roughly ${pct}% of a standard 265 cm ceiling height).`;
    }

    let widthScaleCue = '';
    if (widthCm <= 120) {
        widthScaleCue = `Compact width of ${widthCm} cm (${widthM} m) — leave plenty of empty wall on both the left and right sides so it does not look oversized.`;
    } else if (widthCm <= 180) {
        widthScaleCue = `Medium width of ${widthCm} cm (${widthM} m, comparable to a 2.5-seater sofa) — leave comfortable breathing room on the wall to the left and right.`;
    } else {
        widthScaleCue = `Generous statement width of ${widthCm} cm (${widthM} m, comparable to a 3-seater sofa) — scale surrounding decor, floor planks, and wall proportions accordingly.`;
    }

    const baseType = model?.baseType === 'high' ? 'high' : 'low';
    const mountDesc = isFloating
        ? `wall-mounted floating 26 cm above the floor (cabinet body is ${heightCm} cm tall; top edge sits at ${topHeightFromFloorCm} cm from the floor) with a realistic soft shadow on the wall and floor beneath it`
        : `standing on a minimalist architectural 19 mm cutout slab-leg base matching the cabinet frame material (${baseType === 'high' ? 20 : 12} cm tall legs, total height ${heightCm} cm from the floor) with realistic shadows beneath it`;

    const stylingCue = [
        'Editorial Dutch interior styling on & inside the cabinet (all strictly to real-world scale):',
        'On top of the cabinet, arrange tasteful minimalist styling — a neat small stack of 2–3 hardcover architecture/art books, a matte sculptural ceramic vase (approx. 24–28 cm tall) holding a single delicate organic branch (such as olive, magnolia, or eucalyptus), and plenty of calm empty top surface so the cabinet design remains the hero.',
        'If any sliding panel is partially slid open in the reference image revealing the white interior compartment, subtly place a few neatly arranged books or small ceramic pieces inside that visible open compartment — do NOT remove or slide open panels that are closed in the reference image.'
    ].join(' ');

    const cabinetGuard = [
        `EXACT REAL-WORLD DIMENSIONS: ${widthCm} cm wide (${widthM} m) × ${heightCm} cm tall × ${depthCm} cm deep, ${mountDesc}.`,
        heightScaleCue,
        widthScaleCue,
        'Scale reference details: each horizontal shelf is slim (1.9 cm thick), each circular finger hole is small and fingertip-sized (2.6 cm diameter), and any nearby vase, book, plant, or wall baseboard (7–8 cm high) must match this exact real-world centimeter scale.',
        stylingCue,
        'CRITICAL: Preserve the exact cabinet from the first reference image — keep its exact silhouette, proportions, layer heights, horizontal shelves, sliding front panels, circular finger holes, and exact colors/materials completely faithful and unchanged.',
        'Shoot with a professional 35mm architectural interior lens, crisp focus, natural shadows, realistic material reflections, zero grain.'
    ].join(' ');

    if (hasCustomRoom) {
        return `Place the exact modular cabinet from the first image naturally into the room shown in the second photo. Match the room's exact perspective, real-world physical scale (${widthCm} cm wide × ${heightCm} cm tall × ${depthCm} cm deep relative to ceiling, doors, baseboards, and floor planks), natural light direction, and cast realistic soft contact shadows on the floor and wall. ${cabinetGuard}`;
    }

    const styles = {
        gallery: 'Place this exact cabinet in a serene, minimalist Dutch architectural gallery living room (265 cm ceiling height): warm off-white lime plaster wall, seamless pale warm-grey microcement cast floor, soft diffused natural daylight coming from a tall window on the left, subtle scale-accurate ceramic object (approx. 22 cm tall) nearby, calm high-end European interior magazine photography.',
        japandi: 'Place this exact cabinet in a warm, refined Japandi Dutch living room (265 cm ceiling height): light natural oak herringbone parquet floor (standard ~12 cm wide planks), soft warm sand-beige matte plastered wall, gentle morning daylight casting soft organic shadows, a scale-accurate stoneware vase (~24 cm tall) and subtle indoor greenery in the distance, editorial architectural photography.',
        loft: 'Place this exact cabinet in a contemporary European architectural loft (285 cm ceiling height): smooth satin-matte poured concrete floor, warm textured architectural wall with a partial view of tall slim black steel-framed windows, soft natural afternoon sidelight, restrained minimalist styling, Architectural Digest quality.'
    };

    return `${styles[styleKey] || styles.gallery} ${cabinetGuard}`;
}

function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const result = String(reader.result || '');
            const match = result.match(/^data:([^;]+);base64,(.+)$/);
            if (!match) return reject(new Error('Ongeldig afbeeldingsbestand'));
            resolve({ mimeType: match[1], base64: match[2] });
        };
        reader.onerror = () => reject(new Error('Kon bestand niet lezen'));
        reader.readAsDataURL(file);
    });
}

window.openPhotorealisticRender = function () {
    const modalEl = document.getElementById('photoRenderModal');
    const canvasWrap = document.getElementById('photoRenderCanvasWrap');
    const statusEl = document.getElementById('photoRenderStatus');
    const percentEl = document.getElementById('photoRenderPercent');
    const progressBar = document.getElementById('photoRenderProgressBar');
    const downloadBtn = document.getElementById('downloadPhotoRenderBtn');

    const tabStudioBtn = document.getElementById('renderTabStudioBtn');
    const tabAiBtn = document.getElementById('renderTabAiBtn');
    const studioPane = document.getElementById('photoRenderStudioPane');
    const aiPane = document.getElementById('photoRenderAiPane');

    const styleSelect = document.getElementById('aiRoomStyleSelect');
    const customRoomWrap = document.getElementById('aiCustomRoomUploadWrap');
    const customRoomInput = document.getElementById('aiCustomRoomInput');
    const apiKeyWrap = document.getElementById('aiApiKeyWrap');
    const apiKeyInput = document.getElementById('aiGeminiApiKeyInput');
    const generateAiBtn = document.getElementById('generateAiRoomBtn');
    const aiPreviewWrap = document.getElementById('aiRenderPreviewWrap');
    const aiStatusEl = document.getElementById('aiRenderStatus');
    const aiSourceInfoEl = document.getElementById('aiRenderSourceInfo');

    if (!modalEl || !canvasWrap || !mainModule?.startPhotorealisticRender) return;

    const isLocalHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
    if (apiKeyWrap) {
        apiKeyWrap.classList.toggle('d-none', !isLocalHost);
    }
    if (apiKeyInput && isLocalHost) {
        apiKeyInput.value = localStorage.getItem('system01_gemini_api_key') || '';
    }

    activeRenderTab = 'studio';
    lastAiRenderDataUrl = null;
    lastStudioHasFrame = false;

    const syncDownloadState = () => {
        if (!downloadBtn) return;
        if (activeRenderTab === 'ai') {
            downloadBtn.disabled = !lastAiRenderDataUrl;
        } else {
            downloadBtn.disabled = !lastStudioHasFrame;
        }
    };

    const setRenderTab = (tab) => {
        activeRenderTab = tab;
        const isAi = tab === 'ai';
        studioPane?.classList.toggle('d-none', isAi);
        aiPane?.classList.toggle('d-none', !isAi);
        if (tabStudioBtn) {
            tabStudioBtn.classList.toggle('btn-dark', !isAi);
            tabStudioBtn.classList.toggle('btn-outline-dark', isAi);
        }
        if (tabAiBtn) {
            tabAiBtn.classList.toggle('btn-dark', isAi);
            tabAiBtn.classList.toggle('btn-outline-dark', !isAi);
        }
        syncDownloadState();
    };

    if (tabStudioBtn) tabStudioBtn.onclick = () => setRenderTab('studio');
    if (tabAiBtn) tabAiBtn.onclick = () => setRenderTab('ai');

    if (styleSelect) {
        styleSelect.onchange = () => {
            customRoomWrap?.classList.toggle('d-none', styleSelect.value !== 'custom_room');
        };
        customRoomWrap?.classList.toggle('d-none', styleSelect.value !== 'custom_room');
    }

    if (aiPreviewWrap) {
        aiPreviewWrap.innerHTML = '<span class="text-muted small text-center px-3">Kies een interieurstijl en klik op <strong>Genereer AI Interieur</strong>.<br>De configurator stuurt jouw exacte 3D-kast (of de path-traced studio render) als maatvast referentiebeeld naar Gemini.</span>';
    }
    if (aiStatusEl) aiStatusEl.textContent = 'Klaar om te genereren';
    if (aiSourceInfoEl) aiSourceInfoEl.textContent = '';

    if (generateAiBtn) {
        generateAiBtn.disabled = false;
        generateAiBtn.onclick = async () => {
            const styleKey = styleSelect?.value || 'gallery';
            const useCustomRoom = styleKey === 'custom_room';
            const roomFile = customRoomInput?.files?.[0];
            if (useCustomRoom && !roomFile) {
                if (aiStatusEl) aiStatusEl.textContent = 'Upload eerst een foto van jouw kamer.';
                return;
            }

            const localApiKey = (apiKeyInput?.value || '').trim();
            if (isLocalHost && localApiKey) {
                localStorage.setItem('system01_gemini_api_key', localApiKey);
            }

            generateAiBtn.disabled = true;
            if (aiStatusEl) aiStatusEl.textContent = '3D-referentiebeeld vastleggen...';
            if (aiPreviewWrap) {
                aiPreviewWrap.innerHTML = '<div class="d-flex flex-column align-items-center gap-2 py-5"><div class="spinner-border spinner-border-sm text-dark" role="status"></div><span class="text-muted small">Gemini genereert jouw fotorealistische interieur (ca. 5–12 sec)...</span></div>';
            }

            try {
                const snap = mainModule.getCleanCabinetRenderDataUrl?.(true);
                if (!snap?.dataUrl) throw new Error('Kon geen 3D-referentiebeeld maken.');
                const cabinetBase64 = snap.dataUrl.split(',')[1];
                if (aiSourceInfoEl) {
                    aiSourceInfoEl.textContent = snap.source === 'pathtracer'
                        ? 'Bron: GPU Path Tracer render'
                        : 'Bron: Three.js 3D-model';
                }

                let roomData = null;
                if (useCustomRoom && roomFile) {
                    roomData = await readFileAsBase64(roomFile);
                }

                const prompt = buildAiInteriorPrompt(FEATUREDMODEL, styleKey, Boolean(roomData));
                if (aiStatusEl) aiStatusEl.textContent = 'Gemini AI interieur renderen...';

                let resultMime = 'image/png';
                let resultBase64 = null;

                if (localApiKey) {
                    const parts = [
                        { inlineData: { mimeType: 'image/png', data: cabinetBase64 } }
                    ];
                    if (roomData) {
                        parts.push({ inlineData: { mimeType: roomData.mimeType, data: roomData.base64 } });
                    }
                    parts.push({ text: prompt });

                    const resp = await fetch(
                        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent',
                        {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                'x-goog-api-key': localApiKey
                            },
                            body: JSON.stringify({
                                contents: [{ role: 'user', parts }],
                                generationConfig: {
                                    responseModalities: ['TEXT', 'IMAGE'],
                                    imageConfig: { aspectRatio: '4:3' }
                                }
                            })
                        }
                    );
                    const json = await resp.json().catch(() => ({}));
                    if (!resp.ok) {
                        throw new Error(json?.error?.message || `Gemini API fout (${resp.status})`);
                    }
                    const respParts = json?.candidates?.[0]?.content?.parts || [];
                    const imgPart = respParts.find((p) => p.inlineData?.data);
                    if (!imgPart) throw new Error('Gemini gaf geen afbeelding terug.');
                    resultMime = imgPart.inlineData.mimeType || 'image/png';
                    resultBase64 = imgPart.inlineData.data;
                } else {
                    const fnUrl = 'https://us-central1-tripledesign-system01.cloudfunctions.net/generateAiRoomRender';
                    const resp = await fetch(fnUrl, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            cabinetImageBase64: cabinetBase64,
                            cabinetMimeType: 'image/png',
                            roomImageBase64: roomData?.base64 || undefined,
                            roomMimeType: roomData?.mimeType || undefined,
                            prompt
                        })
                    });
                    const json = await resp.json().catch(() => ({}));
                    if (!resp.ok) {
                        throw new Error(json?.error || (isLocalHost ? 'Vul eerst een Gemini API-key in om lokaal te testen.' : `Render server fout (${resp.status})`));
                    }
                    resultMime = json.mimeType || 'image/png';
                    resultBase64 = json.imageBase64;
                }

                lastAiRenderDataUrl = `data:${resultMime};base64,${resultBase64}`;
                if (aiPreviewWrap) {
                    aiPreviewWrap.innerHTML = `<img src="${lastAiRenderDataUrl}" alt="AI Interieur Render" style="max-width:100%; max-height:540px; height:auto; display:block;">`;
                }
                if (aiStatusEl) aiStatusEl.textContent = 'AI Interieur render gereed!';
                syncDownloadState();
            } catch (err) {
                console.error('AI room render error:', err);
                if (aiStatusEl) aiStatusEl.textContent = `Mislukt: ${err?.message || err}`;
                if (aiPreviewWrap) {
                    aiPreviewWrap.innerHTML = `<div class="p-4 text-danger small text-center">${err?.message || err}</div>`;
                }
            } finally {
                generateAiBtn.disabled = false;
            }
        };
    }

    setRenderTab('studio');
    canvasWrap.innerHTML = '<span class="text-muted small">Path tracer wordt gestart...</span>';
    if (statusEl) statusEl.textContent = 'Initialiseren...';
    if (percentEl) percentEl.textContent = '0%';
    if (progressBar) progressBar.style.width = '0%';
    if (downloadBtn) {
        downloadBtn.disabled = true;
        downloadBtn.onclick = () => {
            if (activeRenderTab === 'ai' && lastAiRenderDataUrl) {
                const a = document.createElement('a');
                a.href = lastAiRenderDataUrl;
                a.download = `System01_AI_Interieur_${Date.now()}.png`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
            } else {
                mainModule.downloadPhotorealisticRender?.();
            }
        };
    }

    const bsModal = bootstrap.Modal.getOrCreateInstance(modalEl);
    bsModal.show();

    const onHidden = () => {
        mainModule.stopPhotorealisticRender?.();
        modalEl.removeEventListener('hidden.bs.modal', onHidden);
    };
    modalEl.addEventListener('hidden.bs.modal', onHidden);

    mainModule.startPhotorealisticRender(
        canvasWrap,
        (samples, total, statusText) => {
            const pct = Math.min(100, Math.round((samples / total) * 100));
            if (statusEl) statusEl.textContent = statusText;
            if (percentEl) percentEl.textContent = `${pct}%`;
            if (progressBar) progressBar.style.width = `${pct}%`;
            if (samples >= 1) {
                lastStudioHasFrame = true;
                syncDownloadState();
            }
        },
        (err) => {
            if (statusEl) statusEl.textContent = `Render mislukt: ${err?.message || err}`;
            canvasWrap.innerHTML = '<div class="p-4 text-danger small">Kon de GPU path tracer niet starten. Controleer de browserconsole.</div>';
        }
    );
};

async function downloadPdf() {
    try {
        if (!FEATUREDMODEL || !mainModule?.captureScreenshot) {
            alert('De 3D-kast is nog aan het laden. Probeer het over een moment nog eens.');
            return;
        }
        const { dataURL } = mainModule.captureScreenshot();
        let fsid = 'preview';
        try {
            if (window.addDoc && window.collection && window.db && window.serverTimestamp) {
                const cleanModel = JSON.parse(JSON.stringify(FEATUREDMODEL));
                const savePromise = window.addDoc(window.collection(window.db, 'clientModels'), {
                    brand: brand,
                    product: product,
                    from: document.referrer || '',
                    model: cleanModel,
                    timestamp: window.serverTimestamp()
                });
                const timeoutPromise = new Promise((_, rej) => setTimeout(() => rej(new Error('Firestore timeout')), 6000));
                const docRef = await Promise.race([savePromise, timeoutPromise]);
                fsid = docRef.id;
            }
        } catch (dbErr) {
            console.warn('Firestore save skipped during PDF:', dbErr);
        }
        createPdf(FEATUREDMODEL, dataURL, title, fsid);
    } catch (e) {
        console.error('Error creating PDF:', e);
        alert('PDF aanmaken mislukt: ' + (e?.message || e));
    }
}
window.downloadPdf = downloadPdf;

async function captureCompactShareThumb() {
    try {
        if (!mainModule?.captureScreenshot) return null;
        const { dataURL } = mainModule.captureScreenshot();
        if (!dataURL) return null;
        return await new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
                const size = 600;
                const c = document.createElement('canvas');
                c.width = size;
                c.height = size;
                const ctx = c.getContext('2d');
                ctx.fillStyle = '#e2dfd8';
                ctx.fillRect(0, 0, size, size);
                ctx.drawImage(img, 0, 0, size, size);
                resolve(c.toDataURL('image/jpeg', 0.82));
            };
            img.onerror = () => resolve(null);
            img.src = dataURL;
        });
    } catch {
        return null;
    }
}

function getConfiguratorHostUrl() {
    const cleanBase = (raw) => {
        try {
            const u = new URL(raw);
            if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
            return u.origin + u.pathname;
        } catch {
            return null;
        }
    };

    // 1. Explicit host/return URL parameter (for embeds with strict referrer policy)
    try {
        const params = new URLSearchParams(window.location.search);
        const explicit = params.get('hostUrl') || params.get('returnUrl');
        if (explicit) {
            const cleaned = cleanBase(explicit);
            if (cleaned) return cleaned;
        }
    } catch { /* ignore */ }

    // 2. Parent page URL via document.referrer when embedded in an iframe
    const inIframe = (() => {
        try { return window.self !== window.top; } catch { return true; }
    })();
    if (inIframe && document.referrer) {
        const refBase = cleanBase(document.referrer);
        if (refBase && !refBase.startsWith(window.location.origin)) {
            return refBase;
        }
    }

    // 3. Fallback to ancestorOrigins[0] when Referrer-Policy strips document.referrer
    if (inIframe && window.location.ancestorOrigins && window.location.ancestorOrigins.length > 0) {
        const ancBase = cleanBase(window.location.ancestorOrigins[0] + '/');
        if (ancBase && !ancBase.startsWith(window.location.origin)) {
            return ancBase;
        }
    }

    // 4. Standalone fallback: current configurator URL
    return window.location.origin + window.location.pathname;
}
window.getConfiguratorHostUrl = getConfiguratorHostUrl;

async function buildShareableUrl(model, includeThumb = false) {
    const hostUrl = getConfiguratorHostUrl();
    const cleanModel = JSON.parse(JSON.stringify(model));
    try {
        if (window.addDoc && window.collection && window.db && window.serverTimestamp) {
            const payload = {
                brand: brand,
                product: product,
                from: hostUrl,
                model: cleanModel,
                timestamp: window.serverTimestamp()
            };
            if (includeThumb) {
                const thumb = await captureCompactShareThumb();
                if (thumb && thumb.length < 280000) payload.thumb = thumb;
            }
            const savePromise = window.addDoc(window.collection(window.db, 'clientModels'), payload);
            const timeoutPromise = new Promise((_, rej) => setTimeout(() => rej(new Error('Firestore timeout')), 6000));
            const docRef = await Promise.race([savePromise, timeoutPromise]);
            const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
            if (includeThumb && !isLocal) {
                // Social/WhatsApp share: serve dynamic OG/schema.org preview image & auto-redirect to hostUrl
                return `${window.location.origin}/s/${encodeURIComponent(docRef.id)}`;
            }
            return `${hostUrl}?brand=${encodeURIComponent(brand)}&product=${encodeURIComponent(product)}&fsid=${encodeURIComponent(docRef.id)}`;
        }
    } catch (dbErr) {
        console.warn('Firestore save skipped during share, using inline link:', dbErr);
    }
    return `${hostUrl}?brand=${encodeURIComponent(brand)}&product=${encodeURIComponent(product)}&data=${encodeURIComponent(JSON.stringify(cleanModel))}`;
}

async function shareWithWhatsApp() {
    try {
        if (!FEATUREDMODEL) return;
        const url = await buildShareableUrl(FEATUREDMODEL, true);
        const shareText = `Bekijk mijn System01 kastontwerp: ${url}`;

        // Use native share sheet on mobile/tablet when supported
        const isTouch = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
        if (isTouch && typeof navigator.share === 'function') {
            try {
                await navigator.share({ title: 'System01 kastontwerp', text: 'Bekijk mijn System01 kastontwerp!', url });
                return;
            } catch (shareErr) {
                if (shareErr?.name === 'AbortError') return;
            }
        }

        const modalEl = document.getElementById('shareModal');
        const inputEl = document.getElementById('shareLinkInput');
        const copyBtn = document.getElementById('shareCopyBtn');
        const waLink = document.getElementById('shareWhatsappLink');
        const mailLink = document.getElementById('shareEmailLink');

        if (modalEl && inputEl && copyBtn && waLink && mailLink) {
            inputEl.value = url;
            copyBtn.textContent = 'kopieer link';
            copyBtn.onclick = async () => {
                try {
                    await navigator.clipboard.writeText(url);
                } catch {
                    inputEl.select();
                    document.execCommand('copy');
                }
                copyBtn.textContent = 'gekopieerd!';
                setTimeout(() => { copyBtn.textContent = 'kopieer link'; }, 2000);
            };
            waLink.href = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
            mailLink.href = `mailto:?subject=${encodeURIComponent('Mijn System01 kastontwerp')}&body=${encodeURIComponent(shareText)}`;
            new bootstrap.Modal(modalEl).show();
        } else {
            await navigator.clipboard?.writeText(url);
            alert('Deellink gekopieerd: ' + url);
        }
    } catch (e) {
        console.error('Error sharing design:', e);
        alert('Delen mislukt: ' + (e?.message || e));
    }
}
window.shareWithWhatsApp = shareWithWhatsApp;

async function shareTroughQr() {
    try {
        if (!FEATUREDMODEL) return;
        const configuratorUrl = await buildShareableUrl(FEATUREDMODEL);

        const qrCanvas = document.getElementById('qrCanvas');
        if (!qrCanvas) return;
        qrCanvas.innerHTML = '';
        if (configuratorUrl.length > 2200) {
            qrCanvas.innerHTML = '<div class="text-muted small">Ontwerp is te groot voor een QR-code zonder cloud-opslag.</div>';
        } else {
            new QRCode(qrCanvas, {
                text: configuratorUrl,
                width: 200,
                height: 200,
                correctLevel: QRCode.CorrectLevel.L
            });
        }

        const qrModal = new bootstrap.Modal(document.getElementById('qrModal'));
        qrModal.show();
    } catch (e) {
        console.error('Error generating QR:', e);
        alert('QR-code aanmaken mislukt: ' + (e?.message || e));
    }
}
window.shareTroughQr = shareTroughQr;

function syncRadioButtonsVisibility() {
    if (!mainModule || typeof mainModule.setRadioButtonsVisible !== 'function') return;
    const rompCollapse = document.getElementById('body-romp');
    const isOpen = rompCollapse ? rompCollapse.classList.contains('show') : false;
    mainModule.setRadioButtonsVisible(isOpen);
}

function updateFeaturedModel(model) {
    import('/projects/tripledesign-system01/threeModel.js?v=20261226b')
        .then((main) => {
            const viewer = document.getElementById('modelviewer');
            if (!mainModule) {
                main.initThree(viewer);
                mainModule = main;
                window.mainModule = main;
            }
            if (mainModule && typeof mainModule.loadModelData === 'function') {
                mainModule.loadModelData(model);
                if (typeof mainModule.setSelectedModule === 'function') {
                    if (SELECTED_MODULE) {
                        mainModule.setSelectedModule(SELECTED_MODULE.layerIndex, SELECTED_MODULE.moduleIndex, false);
                    } else {
                        mainModule.setSelectedModule(null, null, false);
                    }
                }
                syncRadioButtonsVisibility();
            }
            if (viewer) viewer.focus();
        })
        .catch((error) => {
            console.error('Error loading module:', error);
        });
}

window.saveConfiguration = async function (model) {
    try {
        const hostUrl = getConfiguratorHostUrl();
        const docRef = await addDoc(collection(db, 'clientModels'), {
            brand: brand,
            product: product,
            from: hostUrl,
            model: model,
            timestamp: serverTimestamp()
        });
        return `${hostUrl}?brand=${brand}&product=${product}&fsid=${docRef.id}`;
    } catch (e) {
        console.error('Error saving configuration for checkout:', e);
        return null;
    }
};

function getModuleTypeLabel(mod) {
    if (!mod || mod.type === 'sliding') return 'Schuifpaneel';
    if (mod.type === 'door') return Number(mod.width) >= 600 ? 'Dubbele deur' : 'Deur';
    if (mod.type === 'drawer') {
        if (mod.drawerLayout === '3-equal') return '3 lades';
        if (mod.drawerLayout === '2-asym') return '2 lades (hoog/laag)';
        if (mod.drawerLayout === '2-equal') return '2 lades';
        return 'Lade';
    }
    return 'Schuifpaneel';
}

function refreshAll(model, expandedLayer) {
    enforceCabinetRules(model);
    ensureValidSelection(model);
    FEATUREDMODEL = model;
    window.FEATUREDMODEL = model;
    updateControlPanel(model, undefined, expandedLayer);
    if (mainModule && typeof mainModule.setSelectedModule === 'function') {
        if (SELECTED_MODULE) {
            mainModule.setSelectedModule(SELECTED_MODULE.layerIndex, SELECTED_MODULE.moduleIndex);
        } else {
            mainModule.setSelectedModule(null, null);
        }
    } else {
        updateFeaturedModel(model);
    }
}

function updateControlPanel(model, selectedLayer, expandedLayer) {
    ensureValidSelection(model);
    const settings = initSettings(model);
    const elem = document.getElementById('controlpanelContainer');

    if (selectedLayer !== undefined) {
        controlPanel_updateLayer(selectedLayer, settings);
    } else {
        controlPanel(settings, ALLMODELS, elem, expandedLayer === undefined ? 'lagen' : expandedLayer);
    }

    // Update summary texts in accordion headers
    const mountText = document.getElementById('cabinetMountText');
    if (mountText) {
        if (model.floating) {
            mountText.innerHTML = 'hangend';
        } else {
            mountText.innerHTML = model.baseType === 'low' ? 'staand | plint' : 'staand | poten';
        }
    }
    const totalH = getTotalCabinetHeightMm(model);
    const sizeText = document.getElementById('cabinetSizeText');
    if (sizeText) {
        sizeText.innerHTML = `${model.width} × ${totalH} × ${model.depth} mm`;
    }
    const shelfText = document.getElementById('shelfColorText');
    if (shelfText) {
        const baseName = (model.shelfColor?.name || 'crèmewit').toLowerCase();
        const topSuffix = model.topPanel?.enabled ? ` | hpl bovenblad` : '';
        shelfText.innerHTML = `${baseName}${topSuffix}`;
    }
    const layersText = document.getElementById('layersSummaryText');
    if (layersText) {
        const bayCount = getBayCount(model.width);
        layersText.innerHTML = `${model.layers.length} ${model.layers.length === 1 ? 'laag' : 'lagen'} | ${bayCount} vakken`;
    }
    const modText = document.getElementById('selectedModuleText');
    if (modText) {
        if (SELECTED_MODULE) {
            const l = model.layers[SELECTED_MODULE.layerIndex];
            const m = l?.modules?.[SELECTED_MODULE.moduleIndex];
            if (m) {
                const colorPart = m.type !== 'open' && m.frontColor ? ` | ${m.frontColor.name.toLowerCase()}` : '';
                modText.innerHTML = `laag ${SELECTED_MODULE.layerIndex + 1} | ${getModuleTypeLabel(m).toLowerCase()} ${m.width} mm${colorPart}`;
            } else {
                modText.innerHTML = 'kies een romp';
            }
        } else {
            modText.innerHTML = 'geen romp geselecteerd';
        }
    }

    bindControlEvents(model);
    syncRadioButtonsVisibility();
    updateSustainabilityBadge(model);
    pricing(model);

    FEATUREDMODEL = model;
    window.FEATUREDMODEL = model;
}

function bindControlEvents(model) {
    // 0. Sync 3D radio buttons visibility with the 'geselecteerde romp' accordion state
    const rompCollapse = document.getElementById('body-romp');
    if (rompCollapse) {
        rompCollapse.addEventListener('show.bs.collapse', () => {
            mainModule?.setRadioButtonsVisible?.(true);
        });
        rompCollapse.addEventListener('hide.bs.collapse', () => {
            mainModule?.setRadioButtonsVisible?.(false);
        });
    }

    // 1. Cabinet width slider (per cm = 10mm) + numeric cm input + minus/plus fine controls
    const widthSlider = document.getElementById('cabinetWidthSlider');
    const widthInput = document.getElementById('cabinetWidthInput');
    const widthBaysLabel = document.getElementById('cabinetWidthBaysLabel');
    const applyLiveWidth = (cmVal, finalize = false, skipInputSync = false) => {
        if (isNaN(cmVal)) return;
        const newW = Math.max(MIN_CABINET_WIDTH, Math.min(MAX_CABINET_WIDTH, Math.round(cmVal) * 10));
        const newCm = Math.round(newW / 10);
        if (widthSlider) widthSlider.value = String(newCm);
        if (widthInput && !skipInputSync) widthInput.value = String(newCm);
        const changed = resizeCabinetWidth(model, newW);
        const bays = getBayCount(model.width);
        const bayW = getBayWidthMm(model.width);
        if (widthBaysLabel) {
            widthBaysLabel.textContent = `${bays} vakken à ${bayW} mm`;
        }
        const sizeTextEl = document.getElementById('cabinetSizeText');
        if (sizeTextEl) {
            sizeTextEl.innerHTML = `${model.width} × ${getTotalCabinetHeightMm(model)} × ${model.depth} mm`;
        }
        const layersTextEl = document.getElementById('layersSummaryText');
        if (layersTextEl) {
            layersTextEl.innerHTML = `${model.layers.length} ${model.layers.length === 1 ? 'laag' : 'lagen'} | ${bays} vakken`;
        }
        if (finalize) {
            refreshAll(model, 'type');
        } else if (changed) {
            mainModule?.updateModel?.(model);
            pricing(model);
            updateSustainabilityBadge(model);
        }
    };
    if (widthSlider) {
        widthSlider.addEventListener('input', () => {
            applyLiveWidth(parseInt(widthSlider.value, 10), false);
        });
        widthSlider.addEventListener('change', () => {
            applyLiveWidth(parseInt(widthSlider.value, 10), true);
        });
    }
    if (widthInput) {
        widthInput.addEventListener('input', () => {
            const parsed = parseInt(widthInput.value, 10);
            if (!isNaN(parsed) && parsed >= MIN_CABINET_WIDTH / 10 && parsed <= MAX_CABINET_WIDTH / 10) {
                applyLiveWidth(parsed, false, true);
            }
        });
        widthInput.addEventListener('change', () => {
            const parsed = parseInt(widthInput.value, 10);
            const fallback = Math.round(Number(model.width) / 10);
            applyLiveWidth(isNaN(parsed) ? fallback : parsed, true);
        });
        widthInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                widthInput.blur();
            }
        });
    }
    const widthMinusBtn = document.getElementById('cabinetWidthMinusBtn');
    if (widthMinusBtn) {
        widthMinusBtn.addEventListener('click', () => {
            applyLiveWidth(Math.round(Number(model.width) / 10) - 1, true);
        });
    }
    const widthPlusBtn = document.getElementById('cabinetWidthPlusBtn');
    if (widthPlusBtn) {
        widthPlusBtn.addEventListener('click', () => {
            applyLiveWidth(Math.round(Number(model.width) / 10) + 1, true);
        });
    }
    document.querySelectorAll('.cabinet-width-quick-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const cm = parseInt(btn.dataset.cm, 10);
            if (!isNaN(cm)) applyLiveWidth(cm, true);
        });
    });

    // 2. Shelf color swatches & optional HPL top panel
    document.querySelectorAll('.shelf-color-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = btn.dataset.shelfId;
            const found = (ALLCOLORS?.shelfColors || []).find((c) => c.id === id);
            if (found) {
                model.shelfColor = { ...found };
                refreshAll(model, 'kast');
            }
        });
    });

    document.querySelectorAll('.top-panel-toggle-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const enable = btn.dataset.topPanel === 'hpl';
            if (enable) {
                const fenixList = ALLCOLORS?.fenix || [];
                const frameHex = (model.shelfColor?.hex || '').toUpperCase();
                const matching = fenixList.find((c) => c.colorHex.toUpperCase() === frameHex) || fenixList[0];
                model.topPanel = {
                    enabled: true,
                    hex: model.topPanel?.hex || matching?.colorHex || 'EFEFED',
                    name: model.topPanel?.name || matching?.colorNameNL || matching?.colorName || 'bianco kos'
                };
            } else {
                model.topPanel = { enabled: false };
            }
            refreshAll(model, 'kast');
        });
    });

    document.querySelectorAll('.top-panel-color-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            model.topPanel = {
                enabled: true,
                hex: btn.dataset.hex,
                name: btn.dataset.name
            };
            refreshAll(model, 'kast');
        });
    });

    document.querySelectorAll('.cabinet-mount-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const isFloating = btn.dataset.mount === 'hangend';
            if (isFloating && (model.layers?.length || 0) > 3) return;
            if (Boolean(model.floating) !== isFloating) {
                model.floating = isFloating;
                refreshAll(model, 'type');
            }
        });
    });

    document.querySelectorAll('.cabinet-base-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const bt = btn.dataset.base;
            if (bt && (model.baseType || 'plinth') !== bt) {
                model.baseType = bt;
                model.floating = false;
                refreshAll(model, 'type');
            }
        });
    });

    // 3. Add layer button
    const addLayerBtn = document.getElementById('addLayerBtn');
    if (addLayerBtn) {
        addLayerBtn.addEventListener('click', () => {
            const maxLayers = model.floating ? 3 : 6;
            if (model.layers.length >= maxLayers) return;
            const newLayerIndex = model.layers.length;
            const newHeight = 270;
            const palette = collectLayerColorPalette(model.layers[newLayerIndex - 1], model);
            model.layers.push({
                height: newHeight,
                modules: generateSalesReadyLayerModules(model.width, newHeight, newLayerIndex, palette, getCabinetSystem(model))
            });
            if (model.photoOverlay?.enabled) {
                applyPhotoPanelLayout(model);
            }
            SELECTED_MODULE = { layerIndex: newLayerIndex, moduleIndex: 0 };
            refreshAll(model, 'lagen');
        });
    }

    // 4. Layer height buttons
    document.querySelectorAll('.layer-height-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const li = parseInt(btn.dataset.layerIndex, 10);
            const h = parseInt(btn.dataset.height, 10);
            if (model.layers[li]) {
                model.layers[li].height = h;
                refreshAll(model, 'lagen');
            }
        });
    });

    // 5. Move layer up/down & delete layer
    document.querySelectorAll('.layer-move-up-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const li = parseInt(btn.dataset.layerIndex, 10);
            if (li < model.layers.length - 1) {
                const tmp = model.layers[li];
                model.layers[li] = model.layers[li + 1];
                model.layers[li + 1] = tmp;
                if (SELECTED_MODULE?.layerIndex === li) SELECTED_MODULE.layerIndex = li + 1;
                else if (SELECTED_MODULE?.layerIndex === li + 1) SELECTED_MODULE.layerIndex = li;
                refreshAll(model, 'lagen');
            }
        });
    });

    document.querySelectorAll('.layer-move-down-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const li = parseInt(btn.dataset.layerIndex, 10);
            if (li > 0) {
                const tmp = model.layers[li];
                model.layers[li] = model.layers[li - 1];
                model.layers[li - 1] = tmp;
                if (SELECTED_MODULE?.layerIndex === li) SELECTED_MODULE.layerIndex = li - 1;
                else if (SELECTED_MODULE?.layerIndex === li - 1) SELECTED_MODULE.layerIndex = li;
                refreshAll(model, 'lagen');
            }
        });
    });

    document.querySelectorAll('.layer-delete-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const li = parseInt(btn.dataset.layerIndex, 10);
            if (model.layers.length > 1) {
                model.layers.splice(li, 1);
                ensureValidSelection(model);
                refreshAll(model, 'lagen');
            }
        });
    });

    // 6. Add extra module to layer (automatically rebalances existing modules to keep layer 100% filled)
    document.querySelectorAll('.add-module-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const li = parseInt(btn.dataset.layerIndex, 10);
            const layer = model.layers[li];
            if (!layer) return;
            const newModIdx = addModuleInLayer(layer, model);
            if (newModIdx >= 0) {
                SELECTED_MODULE = { layerIndex: li, moduleIndex: newModIdx };
                refreshAll(model, 'romp');
            }
        });
    });

    // 7. Select module chip in layer diagram
    document.querySelectorAll('.module-chip-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const li = parseInt(btn.dataset.layerIndex, 10);
            const mi = parseInt(btn.dataset.moduleIndex, 10);
            SELECTED_MODULE = { layerIndex: li, moduleIndex: mi };
            updateControlPanel(model, undefined, 'romp');
            if (mainModule && typeof mainModule.setSelectedModule === 'function') {
                mainModule.setSelectedModule(li, mi, false);
            }
        });
    });

    // 8. Selected module controls (type, width, reorder, delete, front color)
    if (SELECTED_MODULE) {
        const layer = model.layers[SELECTED_MODULE.layerIndex];
        const mod = layer?.modules?.[SELECTED_MODULE.moduleIndex];

        if (mod) {
            document.querySelectorAll('.mod-type-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const newType = btn.dataset.type;
                    if (newType === 'door' || newType === 'drawer') {
                        mod.type = newType;
                        if (newType === 'drawer') {
                            const h = Number(layer.height) || 270;
                            mod.drawerLayout = h <= 180 ? '1' : (mod.drawerLayout || '2-equal');
                        } else {
                            delete mod.drawerLayout;
                        }
                        refreshAll(model, 'romp');
                    }
                });
            });

            document.querySelectorAll('.mod-drawer-layout-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const layout = btn.dataset.layout;
                    if (layout) {
                        mod.type = 'drawer';
                        mod.drawerLayout = layout;
                        refreshAll(model, 'romp');
                    }
                });
            });

            document.querySelectorAll('.mod-width-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const newW = parseInt(btn.dataset.width, 10);
                    if (!newW || !canResizeModuleReachably(layer, SELECTED_MODULE.moduleIndex, newW, model)) return;
                    SELECTED_MODULE.moduleIndex = resizeModuleInLayer(
                        layer,
                        SELECTED_MODULE.moduleIndex,
                        newW,
                        model
                    );
                    refreshAll(model, 'romp');
                });
            });

            const moveLeftBtn = document.getElementById('modMoveLeftBtn');
            if (moveLeftBtn) {
                moveLeftBtn.addEventListener('click', () => {
                    const mi = SELECTED_MODULE.moduleIndex;
                    if (mi > 0) {
                        const tmp = layer.modules[mi];
                        layer.modules[mi] = layer.modules[mi - 1];
                        layer.modules[mi - 1] = tmp;
                        SELECTED_MODULE.moduleIndex = mi - 1;
                        refreshAll(model, 'romp');
                    }
                });
            }

            const moveRightBtn = document.getElementById('modMoveRightBtn');
            if (moveRightBtn) {
                moveRightBtn.addEventListener('click', () => {
                    const mi = SELECTED_MODULE.moduleIndex;
                    if (mi < layer.modules.length - 1) {
                        const tmp = layer.modules[mi];
                        layer.modules[mi] = layer.modules[mi + 1];
                        layer.modules[mi + 1] = tmp;
                        SELECTED_MODULE.moduleIndex = mi + 1;
                        refreshAll(model, 'romp');
                    }
                });
            }

            const addModBtn = document.getElementById('modAddBtn');
            if (addModBtn) {
                addModBtn.addEventListener('click', () => {
                    const newModIdx = addModuleInLayer(layer, model, SELECTED_MODULE.moduleIndex);
                    if (newModIdx >= 0) {
                        SELECTED_MODULE.moduleIndex = newModIdx;
                        refreshAll(model, 'romp');
                    }
                });
            }

            const deleteModBtn = document.getElementById('modDeleteBtn');
            if (deleteModBtn) {
                deleteModBtn.addEventListener('click', () => {
                    if (deleteModuleInLayer(layer, SELECTED_MODULE.moduleIndex, model)) {
                        ensureValidSelection(model);
                        refreshAll(model, 'romp');
                    }
                });
            }

            document.querySelectorAll('.front-material-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const newMat = btn.dataset.material;
                    if (newMat && FRONT_MATERIAL_META[newMat]) {
                        ACTIVE_FRONT_TAB = newMat;
                        model.frontMaterial = newMat;
                        refreshAll(model, 'romp');
                    }
                });
            });

            document.querySelectorAll('.front-color-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const hex = btn.dataset.hex;
                    const name = btn.dataset.name;
                    const material = btn.dataset.material || getActiveFrontMaterial(model);
                    const finish = btn.dataset.finish || undefined;
                    mod.frontColor = finish ? { name, hex, material, finish } : { name, hex, material };
                    refreshAll(model, 'romp');
                });
            });

            const applyAllBtn = document.getElementById('applyFrontColorAllBtn');
            if (applyAllBtn) {
                applyAllBtn.addEventListener('click', () => {
                    if (!mod.frontColor) return;
                    model.layers.forEach((l) => {
                        (l.modules || []).forEach((m) => {
                            m.frontColor = { ...mod.frontColor };
                        });
                    });
                    refreshAll(model, 'romp');
                });
            }

            const generateSchemeBtn = document.getElementById('generateColorSchemeBtn');
            if (generateSchemeBtn) {
                generateSchemeBtn.addEventListener('click', () => {
                    generateHarmoniousColorScheme(model);
                    refreshAll(model, 'romp');
                });
            }

            const fillRemnantBtn = document.getElementById('fillRemnantMixBtn');
            if (fillRemnantBtn) {
                fillRemnantBtn.addEventListener('click', () => {
                    const activeMat = getActiveFrontMaterial(model);
                    const baseRemnants = getBasePaletteList(activeMat).filter((c) => c.remnant);
                    const specialRemnants = (ALLCOLORS?.specials || []).filter((c) => c.remnant);
                    const pool = [...baseRemnants, ...specialRemnants];
                    if (!pool.length) return;

                    let idx = 0;
                    model.layers.forEach((l) => {
                        (l.modules || []).forEach((m) => {
                            const c = pool[idx % pool.length];
                            idx++;
                            m.frontColor = c.finish
                                ? { name: c.colorNameNL || c.colorName, hex: c.colorHex, material: c.material, finish: c.finish }
                                : { name: c.colorNameNL || c.colorName, hex: c.colorHex, material: c.material };
                        });
                    });
                    refreshAll(model, 'romp');
                });
            }

            // Switch tussen 'paneelkleuren' en 'fotoprint'
            document.querySelectorAll('.vakvulling-mode-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const nextMode = btn.dataset.mode === 'photo' ? 'photo' : 'colors';
                    if (nextMode === VAKVULLING_MODE) return;
                    VAKVULLING_MODE = nextMode;
                    if (nextMode === 'colors') {
                        if (model.photoOverlay) model.photoOverlay.enabled = false;
                    } else if (model.photoOverlay && model.photoOverlay.dataUrl) {
                        model.photoOverlay.enabled = true;
                        applyPhotoPanelLayout(model);
                    }
                    refreshAll(model, 'romp');
                });
            });

            // Eigen foto op panelen (upload, automatische maatkeuze, zoom & positie zonder vervorming)
            const photoFileInput = document.getElementById('panelPhotoFileInput');
            const photoUploadBtn = document.getElementById('panelPhotoUploadBtn');
            const photoRemoveBtn = document.getElementById('panelPhotoRemoveBtn');
            const photoZoomSlider = document.getElementById('panelPhotoZoomSlider');
            const photoZoomVal = document.getElementById('panelPhotoZoomVal');
            const photoOffsetXSlider = document.getElementById('panelPhotoOffsetXSlider');
            const photoOffsetYSlider = document.getElementById('panelPhotoOffsetYSlider');

            if (photoUploadBtn && photoFileInput) {
                photoUploadBtn.addEventListener('click', () => photoFileInput.click());
                photoFileInput.addEventListener('change', (ev) => {
                    const file = ev.target?.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                        const img = new Image();
                        img.onload = () => {
                            const maxDim = 1280;
                            const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
                            const tw = Math.max(16, Math.round((img.naturalWidth || 1000) * scale));
                            const th = Math.max(16, Math.round((img.naturalHeight || 1000) * scale));
                            const canvas = document.createElement('canvas');
                            canvas.width = tw;
                            canvas.height = th;
                            const ctx = canvas.getContext('2d');
                            ctx.drawImage(img, 0, 0, tw, th);
                            const dataUrl = canvas.toDataURL('image/jpeg', 0.86);

                            VAKVULLING_MODE = 'photo';
                            model.photoOverlay = {
                                enabled: true,
                                dataUrl,
                                naturalWidth: tw,
                                naturalHeight: th,
                                fileName: file.name || 'eigen-foto.jpg',
                                zoom: 1.0,
                                offsetX: 0,
                                offsetY: 0
                            };
                            // Kies automatisch een passende kastbreedte bij de beeldverhouding van de foto (nooit stretchen)
                            const shelfT = Number(model.shelfThickness ?? 19);
                            const frontH = (model.layers || []).reduce((s, l) => s + (Number(l.height) || 270), 0)
                                + Math.max(0, (model.layers?.length || 1) - 1) * shelfT;
                            const imgAspect = tw / Math.max(1, th);
                            const idealWidthMm = Math.round((frontH * imgAspect) / 10) * 10;
                            const bestWidthMm = Math.max(MIN_CABINET_WIDTH, Math.min(MAX_CABINET_WIDTH, idealWidthMm));
                            if (Math.abs(bestWidthMm - (Number(model.width) || 1600)) >= 10) {
                                resizeCabinetWidth(model, bestWidthMm);
                            }
                            // Altijd zo min mogelijk / zo breed mogelijke panelen bij eigen foto
                            applyPhotoPanelLayout(model);
                            refreshAll(model, 'romp');
                        };
                        img.src = String(reader.result || '');
                    };
                    reader.readAsDataURL(file);
                });
            }

            if (photoRemoveBtn) {
                photoRemoveBtn.addEventListener('click', () => {
                    delete model.photoOverlay;
                    VAKVULLING_MODE = 'colors';
                    refreshAll(model, 'romp');
                });
            }

            const bindPhotoSlider = (el, prop, transformFn, onLabel) => {
                if (!el) return;
                const applyVal = () => {
                    if (!model.photoOverlay?.enabled) return;
                    const v = transformFn(parseFloat(el.value));
                    model.photoOverlay[prop] = v;
                    if (onLabel) onLabel(v);
                    updateFeaturedModel(model);
                };
                el.addEventListener('input', applyVal);
                el.addEventListener('change', applyVal);
            };
            bindPhotoSlider(photoZoomSlider, 'zoom', (v) => Math.max(1, Math.min(2.2, v / 100)), (v) => {
                if (photoZoomVal) photoZoomVal.textContent = `${Math.round(v * 100)}%`;
            });
            bindPhotoSlider(photoOffsetXSlider, 'offsetX', (v) => Math.max(-0.5, Math.min(0.5, v / 100)));
            bindPhotoSlider(photoOffsetYSlider, 'offsetY', (v) => Math.max(-0.5, Math.min(0.5, v / 100)));
        }
    }
}

function showFeaturedModel(model, initialExpanded = null) {
    enforceCabinetRules(model);
    SELECTED_MODULE = { layerIndex: 0, moduleIndex: 0 };
    ACTIVE_FRONT_TAB = null;
    LAST_SELECTED_KEY = '';
    VAKVULLING_MODE = model?.photoOverlay?.enabled ? 'photo' : 'colors';
    ensureValidSelection(model);
    FEATUREDMODEL = model;
    window.FEATUREDMODEL = model;
    updateControlPanel(model, undefined, initialExpanded);
    updateFeaturedModel(model);
}

function showFeaturedModelByIndex(index) {
    showFeaturedModel(JSON.parse(JSON.stringify(ALLMODELS[index])), null);
}

function getRandomPresetModel() {
    const randIdx = ALLMODELS.length > 1 ? Math.floor(Math.random() * ALLMODELS.length) : 0;
    return JSON.parse(JSON.stringify(ALLMODELS[randIdx]));
}

async function handleModelSelection() {
    const colorsPromise = fetch(`projects/${brand}-${product}/colors.json`, { cache: 'no-store' }).then((r) => r.json());
    const modelsPromise = fetch(`projects/${brand}-${product}/models.json`, { cache: 'no-store' }).then((r) => r.json());
    [ALLCOLORS, ALLMODELS] = await Promise.all([colorsPromise, modelsPromise]);

    // Herstel actief kastontwerp na telefoon kantelen (portrait <-> landscape)
    let savedDraft = null;
    try {
        const rawDraft = sessionStorage.getItem('system01_orientation_draft');
        if (rawDraft) {
            sessionStorage.removeItem('system01_orientation_draft');
            savedDraft = JSON.parse(rawDraft);
        }
    } catch (_) { /* ignore */ }

    if (savedDraft && typeof savedDraft === 'object') {
        showFeaturedModel(savedDraft, null);
    } else if (urlParams.has('id')) {
        const modelId = urlParams.get('id');
        const idx = ALLMODELS.findIndex((item) => item.id == modelId);
        showFeaturedModel(idx >= 0 ? JSON.parse(JSON.stringify(ALLMODELS[idx])) : getRandomPresetModel(), null);
    } else if (urlParams.has('data')) {
        const model = JSON.parse(decodeURIComponent(urlParams.get('data')));
        showFeaturedModel(model, null);
    } else if (urlParams.has('fsid')) {
        const modelFsid = urlParams.get('fsid');
        const docRef = doc(db, 'clientModels', modelFsid);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
            showFeaturedModel(docSnap.data().model, null);
        } else {
            showFeaturedModel(getRandomPresetModel(), null);
        }
    } else {
        showFeaturedModel(getRandomPresetModel(), null);
    }
}

function initSettings(model) {
    const accordions = {};
    const totalH = getTotalCabinetHeightMm(model);
    const activeSystem = getCabinetSystem(model);

    // 0. Type & afmeting — helemaal bovenaan
    const widthCm = Math.round((Number(model.width) || 1620) / 10);
    const bayCount = getBayCount(model.width);
    const bayWidthMm = getBayWidthMm(model.width);

    const activeBase = model.baseType === 'low' ? 'low' : 'high';
    const baseSelectorHtml = !model.floating ? /*html*/ `
                <div class="mb-3">
                    <div class="text-muted mb-1" style="font-size: 12px;">onderstel</div>
                    <div class="btn-group btn-group-sm" role="group" aria-label="Onderstel">
                        <button type="button"
                            class="btn rounded-0 cabinet-base-btn ${activeBase === 'low' ? 'btn-dark' : 'btn-outline-dark'}"
                            data-base="low" title="Lage dichte plint in framemateriaal (60 mm)">plint</button>
                        <button type="button"
                            class="btn rounded-0 cabinet-base-btn ${activeBase === 'high' ? 'btn-dark' : 'btn-outline-dark'}"
                            data-base="high" title="Open onderstel met boogpoten (180 mm)">poten</button>
                    </div>
                </div>
    ` : '';

    const canFloat = (model.layers?.length || 0) <= 3;
    const floatBtnClass = !canFloat
        ? 'btn-light text-muted'
        : model.floating
            ? 'btn-dark'
            : 'btn-outline-dark';
    const floatDisStyle = !canFloat ? ' style="background-color: #e9ecef; color: #8c939a; border-color: #ced4da; opacity: 1;"' : '';

    accordions.type = {
        title: 'type & afmeting',
        options: ['cabinetMount', 'cabinetSize'],
        display: 'd-block',
        displayTitle: false,
        code: /*html*/ `
            <div class="pb-3">
                <div class="mb-3">
                    <div class="text-muted mb-1" style="font-size: 12px;">plaatsing</div>
                    <div class="d-flex align-items-center gap-2 flex-wrap">
                        <div class="btn-group btn-group-sm" role="group" aria-label="Plaatsing">
                            <button type="button"
                                class="btn rounded-0 cabinet-mount-btn ${!model.floating ? 'btn-dark' : 'btn-outline-dark'}"
                                data-mount="staand">staand</button>
                            <button type="button"
                                class="btn rounded-0 cabinet-mount-btn ${floatBtnClass}"
                                data-mount="hangend"${floatDisStyle} ${canFloat ? '' : 'disabled'} title="${canFloat ? 'Wandmontage' : 'Hangend is mogelijk t/m 3 lagen'}">hangend</button>
                        </div>
                        ${!canFloat ? '<span class="text-muted" style="font-size: 11px;">hangend t/m 3 lagen</span>' : ''}
                    </div>
                </div>
                ${baseSelectorHtml}
                <div class="mb-3" style="max-width: 340px;">
                    <style>
                        #cabinetWidthSlider {
                            -webkit-appearance: none;
                            appearance: none;
                            width: 100%;
                            height: 22px;
                            background: transparent;
                            cursor: pointer;
                            outline: none;
                        }
                        #cabinetWidthSlider::-webkit-slider-runnable-track {
                            height: 2px;
                            background: #222;
                            border-radius: 0;
                        }
                        #cabinetWidthSlider::-webkit-slider-thumb {
                            -webkit-appearance: none;
                            appearance: none;
                            width: 14px;
                            height: 14px;
                            margin-top: -6px;
                            background: #111;
                            border: 2px solid #fff;
                            box-shadow: 0 0 0 1px #111;
                            border-radius: 0;
                            cursor: ew-resize;
                        }
                        #cabinetWidthSlider::-moz-range-track {
                            height: 2px;
                            background: #222;
                            border-radius: 0;
                        }
                        #cabinetWidthSlider::-moz-range-thumb {
                            width: 14px;
                            height: 14px;
                            background: #111;
                            border: 2px solid #fff;
                            box-shadow: 0 0 0 1px #111;
                            border-radius: 0;
                            cursor: ew-resize;
                        }
                        #cabinetWidthInput::-webkit-outer-spin-button,
                        #cabinetWidthInput::-webkit-inner-spin-button {
                            -webkit-appearance: none;
                            margin: 0;
                        }
                        #cabinetWidthInput {
                            -moz-appearance: textfield;
                        }
                    </style>
                    <div class="d-flex justify-content-between align-items-baseline mb-1" style="font-size: 12px;">
                        <span class="text-muted">breedte</span>
                        <span id="cabinetWidthBaysLabel" class="text-muted" style="font-size: 11px;">${bayCount} vakken à ${bayWidthMm} mm</span>
                    </div>
                    <div class="d-flex align-items-center gap-2">
                        <button type="button" id="cabinetWidthMinusBtn" class="btn btn-sm btn-outline-dark rounded-0 px-2 py-0" style="height: 28px; line-height: 1;" title="-1 cm" ${widthCm <= MIN_CABINET_WIDTH / 10 ? 'disabled' : ''}>−</button>
                        <div class="flex-grow-1 position-relative d-flex align-items-center">
                            <input type="range" id="cabinetWidthSlider" min="${MIN_CABINET_WIDTH / 10}" max="${MAX_CABINET_WIDTH / 10}" step="1" value="${widthCm}" aria-label="Breedte in cm">
                        </div>
                        <button type="button" id="cabinetWidthPlusBtn" class="btn btn-sm btn-outline-dark rounded-0 px-2 py-0" style="height: 28px; line-height: 1;" title="+1 cm" ${widthCm >= MAX_CABINET_WIDTH / 10 ? 'disabled' : ''}>+</button>
                        <div class="input-group input-group-sm" style="width: 80px; flex-shrink: 0;">
                            <input type="number" id="cabinetWidthInput" class="form-control rounded-0 text-center px-1 fw-medium" min="${MIN_CABINET_WIDTH / 10}" max="${MAX_CABINET_WIDTH / 10}" step="1" value="${widthCm}" style="height: 28px; font-size: 12px; border-color: #222;" aria-label="Breedte invoeren in cm">
                            <span class="input-group-text rounded-0 px-1 bg-white text-muted" style="height: 28px; font-size: 11px; border-color: #222; border-left: 0;">cm</span>
                        </div>
                    </div>
                    <div class="d-flex justify-content-between text-muted" style="font-size: 10px; padding: 0 112px 0 32px; margin-top: -2px;">
                        <span>80</span>
                        <span>120</span>
                        <span>180</span>
                        <span>240</span>
                    </div>
                    <div class="d-flex align-items-center gap-2 mt-2">
                        <span class="text-muted" style="font-size: 11px;">60 cm vakken:</span>
                        <div class="btn-group btn-group-sm" role="group" aria-label="Standaardmaten met 60 cm vakken">
                            ${[120, 180, 240].map((cm) => `<button type="button" class="btn rounded-0 px-2 py-0 cabinet-width-quick-btn ${widthCm === cm ? 'btn-dark' : 'btn-outline-dark'}" data-cm="${cm}" style="font-size: 11px; height: 24px;" title="${cm / 60} vakken à 600 mm">${cm} cm</button>`).join('')}
                        </div>
                    </div>
                </div>
                <div class="d-flex gap-3">
                    <div>
                        <div class="text-muted mb-1" style="font-size: 12px;">hoogte</div>
                        <button type="button" class="btn btn-sm rounded-0 px-3" disabled style="background-color: #e9ecef; color: #495057; border: 1px solid #ced4da; opacity: 1; cursor: default;">${totalH} mm</button>
                    </div>
                    <div>
                        <div class="text-muted mb-1" style="font-size: 12px;">diepte</div>
                        <button type="button" class="btn btn-sm rounded-0 px-3" disabled style="background-color: #e9ecef; color: #495057; border: 1px solid #ced4da; opacity: 1; cursor: default;">${model.depth} mm</button>
                    </div>
                </div>
            </div>
        `
    };

    // 1. Laagindeling (rendered top-to-bottom to match 3D stack)
    const layersHtml = [...model.layers]
        .map((layer, index) => ({ layer, index }))
        .reverse()
        .map(({ layer, index }) => {
            const heightBtns = LAYER_HEIGHTS.map((h) => {
                const active = Number(layer.height) === h;
                return `<button type="button" class="btn rounded-0 px-3 layer-height-btn ${active ? 'btn-dark' : 'btn-outline-dark'}" data-layer-index="${index}" data-height="${h}">${h}</button>`;
            }).join('');

            return /*html*/ `
                <div class="mb-3">
                    <div class="d-flex align-items-end gap-2 flex-wrap">
                        <div>
                            <div class="text-muted mb-1" style="font-size: 12px;">hoogte laag ${index + 1}</div>
                            <div class="btn-group btn-group-sm" role="group" aria-label="Hoogte laag ${index + 1}">
                                ${heightBtns}
                            </div>
                        </div>
                        <div>
                            <div class="text-muted mb-1" style="font-size: 12px;">wissel laag</div>
                            <div class="btn-group btn-group-sm" role="group" aria-label="Verplaats laag ${index + 1}">
                                <button type="button" class="btn btn-outline-dark rounded-0 px-2 layer-move-up-btn" data-layer-index="${index}" ${index === model.layers.length - 1 ? 'disabled' : ''} title="Naar boven">↑</button>
                                <button type="button" class="btn btn-outline-dark rounded-0 px-2 layer-move-down-btn" data-layer-index="${index}" ${index === 0 ? 'disabled' : ''} title="Naar beneden">↓</button>
                            </div>
                        </div>
                        <div>
                            <button type="button" class="btn btn-sm btn-outline-danger rounded-0 layer-delete-btn" data-layer-index="${index}" ${model.layers.length <= 1 ? 'disabled' : ''} title="Verwijder laag">verwijder</button>
                        </div>
                    </div>
                </div>
            `;
        })
        .join('');

    accordions.lagen = {
        title: 'laagindeling',
        options: ['layersSummary'],
        display: 'd-block',
        displayTitle: false,
        code: /*html*/ `
            <div class="pb-3">
                <div class="mb-3">
                    <button type="button" id="addLayerBtn" class="btn btn-sm btn-dark rounded-0 px-3" ${model.layers.length >= (model.floating ? 3 : 6) ? 'disabled' : ''}>+ laag toevoegen</button>
                </div>
                ${layersHtml}
            </div>
        `
    };

    // 3. Selected module inspector (vakvulling)
    let modCode = '<div class="pb-3 text-muted" style="font-size: 12px;">selecteer een front door in de 3d op een rondje te klikken</div>';
    if (SELECTED_MODULE) {
        const layer = model.layers[SELECTED_MODULE.layerIndex];
        const mod = layer?.modules?.[SELECTED_MODULE.moduleIndex];
        if (mod) {
            const canDeleteMod = canDeleteModuleInLayer(layer, SELECTED_MODULE.moduleIndex, model);
            const canAddMod = canAddModuleInLayer(layer, model);
            const activeW = normalizeToStandardPanelWidth(mod.width);

            const widthBtns = STANDARD_PANEL_WIDTHS.map((w) => {
                const active = activeW === w;
                const reachable = active || canResizeModuleReachably(layer, SELECTED_MODULE.moduleIndex, w, model);
                const titleAttr = reachable ? '' : ' title="Past niet met de huidige kastbreedte"';
                const btnClass = !reachable
                    ? 'btn-light text-muted'
                    : active
                        ? 'btn-dark'
                        : 'btn-outline-dark';
                const disStyle = !reachable ? ' style="background-color: #e9ecef; color: #8c939a; border-color: #ced4da; opacity: 1;"' : '';
                return `<button type="button" class="btn rounded-0 px-3 mod-width-btn ${btnClass}" data-width="${w}"${disStyle} ${reachable ? '' : 'disabled'}${titleAttr}>${w}</button>`;
            }).join('');

            const selKey = `${SELECTED_MODULE.layerIndex}:${SELECTED_MODULE.moduleIndex}`;
            if (selKey !== LAST_SELECTED_KEY) {
                LAST_SELECTED_KEY = selKey;
                const modMat = mod.frontColor?.material;
                ACTIVE_FRONT_TAB = FRONT_MATERIAL_META[modMat] ? modMat : null;
            }
            const activeMat = ACTIVE_FRONT_TAB || (FRONT_MATERIAL_META[mod.frontColor?.material] ? mod.frontColor.material : getActiveFrontMaterial(model));
            const baseList = getBasePaletteList(activeMat);
            const specialsList = ALLCOLORS?.specials || [];

            const renderColorSwatch = (c) => {
                const isSpecial = c.material === 'special';
                const active =
                    mod.frontColor?.hex?.toUpperCase() === c.colorHex.toUpperCase() &&
                    (mod.frontColor?.material || activeMat) === c.material &&
                    (mod.frontColor?.finish || '') === (c.finish || '');

                let bgStyle = `background-color: #${c.colorHex};`;
                if (c.finish === 'fluted') {
                    bgStyle = `background: repeating-linear-gradient(90deg, #${c.colorHex} 0px, #${c.colorHex} 3px, rgba(0,0,0,0.22) 4px, #${c.colorHex} 5px);`;
                } else if (c.finish === 'kvadrat') {
                    bgStyle = `background-color: #${c.colorHex}; background-image: radial-gradient(rgba(0,0,0,0.18) 1px, transparent 1px); background-size: 4px 4px;`;
                } else if (c.finish === 'brushed') {
                    bgStyle = `background: linear-gradient(135deg, #${c.colorHex} 0%, #ffffff 48%, #${c.colorHex} 100%);`;
                } else if (c.material === 'gloss') {
                    bgStyle = `background: linear-gradient(135deg, rgba(255,255,255,0.68) 0%, rgba(255,255,255,0.18) 28%, rgba(255,255,255,0) 46%, rgba(0,0,0,0.14) 100%), #${c.colorHex};`;
                }

                const remnantDot = c.remnant
                    ? `<span title="Restpartij beschikbaar (-€${REMNANT_DISCOUNT_PER_PANEL})" style="position: absolute; top: -3px; right: -3px; width: 13px; height: 13px; border-radius: 50%; background: #2e6b47; border: 1.5px solid #fff; display: flex; align-items: center; justify-content: center; color: #fff; font-size: 8px; font-weight: 700;">♻</span>`
                    : '';

                return /*html*/ `
                    <button type="button"
                        class="btn p-0 border-0 front-color-btn position-relative"
                        data-hex="${c.colorHex}"
                        data-name="${c.colorNameNL || c.colorName}"
                        data-material="${c.material}"
                        ${c.finish ? `data-finish="${c.finish}"` : ''}
                        title="${c.colorCode} - ${c.colorNameNL || c.colorName}${isSpecial ? ' (Special)' : ''}${c.remnant ? ` · Restpartij (-€${REMNANT_DISCOUNT_PER_PANEL})` : ''}"
                        style="width: 34px; height: 34px; border-radius: 50%; ${bgStyle} border: ${active ? '3px solid #111' : '1px solid #bbb'} !important; box-shadow: ${active ? '0 0 0 2px #fff inset' : 'none'};">
                        ${remnantDot}
                    </button>
                `;
            };

            const baseSwatches = baseList.map(renderColorSwatch).join('');
            const specialSwatches = specialsList.map(renderColorSwatch).join('');
            const hasActiveRemnants = [...baseList, ...specialsList].some((c) => Boolean(c.remnant));

            const chosenMatKey = mod.frontColor?.material || activeMat;
            const chosenMatLabel = chosenMatKey === 'special' ? 'special' : (FRONT_MATERIAL_META[chosenMatKey]?.label || chosenMatKey);
            const colorSection = /*html*/ `
                        <div class="mt-3">
                            <div class="mb-2">
                                <div class="text-muted mb-1" style="font-size: 12px;">materiaal (vrij te mixen per front)</div>
                                <div class="d-flex flex-wrap align-items-center gap-2">
                                    <div class="btn-group btn-group-sm" role="group" aria-label="Materiaal frontjes">
                                        <button type="button" class="btn rounded-0 front-material-btn ${activeMat === 'fenix' ? 'btn-dark' : 'btn-outline-dark'}" data-material="fenix">ultra-mat</button>
                                        <button type="button" class="btn rounded-0 front-material-btn ${activeMat === 'arpa' ? 'btn-dark' : 'btn-outline-dark'}" data-material="arpa">zijdemat</button>
                                        <button type="button" class="btn rounded-0 front-material-btn ${activeMat === 'pfleiderer' ? 'btn-dark' : 'btn-outline-dark'}" data-material="pfleiderer">diepmat</button>
                                        <button type="button" class="btn rounded-0 front-material-btn ${activeMat === 'gloss' ? 'btn-dark' : 'btn-outline-dark'}" data-material="gloss">hoogglans</button>
                                    </div>
                                    <button type="button" id="generateColorSchemeBtn" class="btn btn-sm btn-dark rounded-0">
                                        genereer kleurstelling
                                    </button>
                                </div>
                                <div class="text-muted mt-1" style="font-size: 11px;">${FRONT_MATERIAL_META[activeMat]?.desc || ''}</div>
                            </div>

                            <div class="d-flex flex-wrap gap-2 mb-3">
                                ${baseSwatches}
                            </div>

                            <div class="mt-2">
                                <div class="text-muted mb-2" style="font-size: 12px;">specials · textiel, hout &amp; metaal</div>
                                <div class="d-flex flex-wrap gap-2 mb-3">
                                    ${specialSwatches}
                                </div>
                            </div>

                            <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
                                <span class="text-muted" style="font-size: 12px;">gekozen: <strong class="text-dark">${chosenMatLabel} · ${(mod.frontColor?.name || '').toLowerCase()}</strong>${isFrontColorInRemnantStock(mod.frontColor) ? ` <span class="badge rounded-0" style="background:#2e6b47;font-weight:500;">restpartij -€${REMNANT_DISCOUNT_PER_PANEL}</span>` : ''}</span>
                                <div class="d-flex gap-1 flex-wrap">
                                    <button type="button" id="applyFrontColorAllBtn" class="btn btn-sm btn-outline-dark rounded-0">
                                        pas toe op alle frontjes
                                    </button>
                                    ${hasActiveRemnants ? `
                                    <button type="button" id="fillRemnantMixBtn" class="btn btn-sm rounded-0" style="border: 1px solid #2e6b47; color: #2e6b47; background: #f2f8f4;" title="Vul alle schuifpanelen met beschikbare reststukken voor maximale korting">
                                        ♻ circulaire restpartij-mix
                                    </button>
                                    ` : ''}
                                </div>
                            </div>
                        </div>
                    `;

            const isPhotoMode = VAKVULLING_MODE === 'photo' || Boolean(model.photoOverlay?.enabled);
            const photo = model.photoOverlay?.dataUrl ? model.photoOverlay : null;
            let photoCropHint = '';
            if (photo) {
                const shelfT = Number(model.shelfThickness ?? 19);
                const frontH = (model.layers || []).reduce((s, l) => s + (Number(l.height) || 270), 0)
                    + Math.max(0, (model.layers?.length || 1) - 1) * shelfT;
                const cabAspect = (Number(model.width) || 1600) / Math.max(1, frontH);
                const imgAspect = (Number(photo.naturalWidth) || 1600) / Math.max(1, Number(photo.naturalHeight) || 1000);
                const ratioDiff = imgAspect / cabAspect;
                if (Math.abs(ratioDiff - 1) < 0.06 && (photo.zoom || 1) <= 1.02) {
                    photoCropHint = 'exact passend (geen uitsnede)';
                } else if (ratioDiff > 1.06) {
                    photoCropHint = 'zijkanten worden bijgesneden (nooit vervormd)';
                } else if (ratioDiff < 0.94) {
                    photoCropHint = 'boven- en onderkant worden bijgesneden (nooit vervormd)';
                } else {
                    photoCropHint = 'ingezoomde uitsnede (nooit vervormd)';
                }
            }

            const modeSwitchHtml = /*html*/ `
                <div class="mb-3">
                    <div class="btn-group btn-group-sm w-100" role="group" aria-label="Vakvulling type">
                        <button type="button" class="btn rounded-0 vakvulling-mode-btn ${!isPhotoMode ? 'btn-dark' : 'btn-outline-dark'}" data-mode="colors">paneelkleuren</button>
                        <button type="button" class="btn rounded-0 vakvulling-mode-btn ${isPhotoMode ? 'btn-dark' : 'btn-outline-dark'}" data-mode="photo">fotoprint</button>
                    </div>
                </div>
            `;

            const photoSection = /*html*/ `
                        <div>
                            <input type="file" id="panelPhotoFileInput" accept="image/*" style="display: none;">
                            ${photo ? /*html*/ `
                                <div class="d-flex align-items-center gap-2 mb-3">
                                    <img src="${photo.dataUrl}" alt="Eigen foto" style="width: 56px; height: 40px; object-fit: cover; border: 1px solid #ccc;">
                                    <div style="min-width: 0; flex: 1;">
                                        <div class="text-truncate fw-medium" style="font-size: 12px;">${photo.fileName || 'eigen foto'}</div>
                                        <div class="text-muted" style="font-size: 11px;">${photoCropHint}</div>
                                    </div>
                                    <div class="d-flex gap-1">
                                        <button type="button" id="panelPhotoUploadBtn" class="btn btn-sm btn-outline-dark rounded-0" style="font-size: 11px;">andere foto</button>
                                        <button type="button" id="panelPhotoRemoveBtn" class="btn btn-sm btn-outline-danger rounded-0" style="font-size: 11px;">verwijder</button>
                                    </div>
                                </div>
                                <div class="mb-2">
                                    <div class="d-flex justify-content-between" style="font-size: 11px;">
                                        <span class="text-muted">uitsnede / zoom</span>
                                        <span id="panelPhotoZoomVal" class="fw-medium">${Math.round((photo.zoom || 1) * 100)}%</span>
                                    </div>
                                    <input type="range" id="panelPhotoZoomSlider" min="100" max="220" step="2" value="${Math.round((photo.zoom || 1) * 100)}" class="form-range m-0">
                                </div>
                                <div class="row g-2">
                                    <div class="col-6">
                                        <div class="text-muted" style="font-size: 11px;">links / rechts</div>
                                        <input type="range" id="panelPhotoOffsetXSlider" min="-50" max="50" step="1" value="${Math.round((photo.offsetX || 0) * 100)}" class="form-range m-0">
                                    </div>
                                    <div class="col-6">
                                        <div class="text-muted" style="font-size: 11px;">omhoog / omlaag</div>
                                        <input type="range" id="panelPhotoOffsetYSlider" min="-50" max="50" step="1" value="${Math.round((photo.offsetY || 0) * 100)}" class="form-range m-0">
                                    </div>
                                </div>
                            ` : /*html*/ `
                                <div class="p-3 border text-center" style="background: #fafafa;">
                                    <div class="text-muted mb-2" style="font-size: 12px;">Upload je eigen foto als doorlopende fotoprint over alle schuifpanelen. De kast kiest automatisch een passende breedte en zo min mogelijk naden, zonder de foto te vervormen.</div>
                                    <button type="button" id="panelPhotoUploadBtn" class="btn btn-sm btn-dark rounded-0 px-3">upload eigen foto</button>
                                </div>
                            `}
                        </div>
                    `;

            modCode = isPhotoMode
                ? /*html*/ `
                <div class="pb-3">
                    ${modeSwitchHtml}
                    ${photoSection}
                </div>
                `
                : /*html*/ `
                <div class="pb-3">
                    ${modeSwitchHtml}
                    <div class="text-muted mb-3" style="font-size: 12px;">selecteer een front door in de 3d op een rondje te klikken</div>

                    <div>
                        <div class="text-muted mb-1" style="font-size: 12px;">breedte</div>
                        <div class="d-flex align-items-center gap-2 flex-wrap">
                            <div class="btn-group btn-group-sm" role="group" aria-label="Breedte front">
                                ${widthBtns}
                            </div>
                            ${canAddMod ? '<button type="button" id="modAddBtn" class="btn btn-sm btn-outline-dark rounded-0">voeg paneel toe</button>' : ''}
                            ${canDeleteMod ? '<button type="button" id="modDeleteBtn" class="btn btn-sm btn-outline-danger rounded-0">verwijder</button>' : ''}
                        </div>
                    </div>

                    ${colorSection}
                </div>
            `;
        }
    }

    accordions.romp = {
        title: 'vakvulling',
        options: ['selectedModule'],
        display: 'd-block',
        displayTitle: false,
        code: modCode
    };

    // 4. Framekleur & optioneel HPL bovenblad — helemaal onderaan
    const renderShelfSwatch = (c) => {
        const active = model.shelfColor?.id === c.id;
        const bgStyle = c.finish === '3ply'
            ? `background: linear-gradient(180deg, #${c.hex} 0%, #${c.hex} 26%, #9b7e58 28%, #${c.hex} 31%, rgba(165,130,85,0.88) 50%, #${c.hex} 69%, #9b7e58 72%, #${c.hex} 74%, #${c.hex} 100%);`
            : `background-color: #${c.hex};`;
        return /*html*/ `
            <button type="button"
                class="btn p-0 border-0 shelf-color-btn"
                data-shelf-id="${c.id}"
                title="${c.name}"
                style="width: 34px; height: 34px; border-radius: 50%; ${bgStyle} border: ${active ? '3px solid #111' : '1px solid #bbb'} !important; box-shadow: ${active ? '0 0 0 2px #fff inset' : 'none'};">
            </button>
        `;
    };
    const mdfSwatchesHtml = (ALLCOLORS?.shelfColors || []).filter((c) => c.finish !== '3ply').map(renderShelfSwatch).join('');
    const plySwatchesHtml = (ALLCOLORS?.shelfColors || []).filter((c) => c.finish === '3ply').map(renderShelfSwatch).join('');

    const topPanelEnabled = Boolean(model.topPanel?.enabled);
    const topPanelSwatchesHtml = topPanelEnabled
        ? (ALLCOLORS?.fenix || []).map((c) => {
            const active = (model.topPanel?.hex || '').toUpperCase() === c.colorHex.toUpperCase();
            return /*html*/ `
                <button type="button"
                    class="btn p-0 border-0 top-panel-color-btn"
                    data-hex="${c.colorHex}"
                    data-name="${c.colorNameNL || c.colorName}"
                    title="${c.colorNameNL || c.colorName} (HPL bovenblad)"
                    style="width: 30px; height: 30px; border-radius: 50%; background-color: #${c.colorHex}; border: ${active ? '3px solid #111' : '1px solid #bbb'} !important; box-shadow: ${active ? '0 0 0 2px #fff inset' : 'none'};">
                </button>
            `;
        }).join('')
        : '';

    accordions.kast = {
        title: 'framekleur',
        options: ['shelfColor'],
        display: 'd-block',
        displayTitle: false,
        code: /*html*/ `
            <div class="pb-3">
                <div class="mb-3">
                    <div class="text-muted mb-2" style="font-size: 12px;">gekleurd mdf · valchromat (19 mm)</div>
                    <div class="d-flex flex-wrap gap-2">
                        ${mdfSwatchesHtml}
                    </div>
                </div>
                <div class="mb-3">
                    <div class="text-muted mb-2" style="font-size: 12px;">3-laags vuren (19 mm)</div>
                    <div class="d-flex flex-wrap gap-2">
                        ${plySwatchesHtml}
                    </div>
                </div>
                <div class="pt-2 mt-2 border-top">
                    <div class="text-muted mb-1" style="font-size: 12px;">bovenblad (8 mm los oplegblad · uitwisselbaar)</div>
                    <div class="btn-group btn-group-sm mb-2" role="group" aria-label="Bovenblad HPL">
                        <button type="button" class="btn rounded-0 top-panel-toggle-btn ${!topPanelEnabled ? 'btn-dark' : 'btn-outline-dark'}" data-top-panel="none">standaard (frame)</button>
                        <button type="button" class="btn rounded-0 top-panel-toggle-btn ${topPanelEnabled ? 'btn-dark' : 'btn-outline-dark'}" data-top-panel="hpl">8 mm hpl oplegblad (+€95)</button>
                    </div>
                    ${topPanelEnabled ? `
                    <div class="d-flex flex-wrap gap-2 mb-2">
                        ${topPanelSwatchesHtml}
                    </div>
                    <div class="text-muted" style="font-size: 11px;">oplegblad: <strong class="text-dark">8 mm hpl ultra-mat · ${(model.topPanel?.name || '').toLowerCase()}</strong></div>
                    ` : ''}
                </div>
                <div class="text-muted mt-2" style="font-size: 12px;">frame: <strong class="text-dark">${(model.shelfColor?.name || 'crèmewit').toLowerCase()}</strong></div>
            </div>
        `
    };

    return { accordions };
}
