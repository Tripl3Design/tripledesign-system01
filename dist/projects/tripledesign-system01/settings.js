"use strict";
var ALLMODELS;
var ALLCOLORS;
var FEATUREDMODEL;

const urlParams = new URLSearchParams(window.location.search);
let mainModule = null;

// Currently selected module: { layerIndex, moduleIndex }
let SELECTED_MODULE = { layerIndex: 0, moduleIndex: 0 };

const LAYER_HEIGHTS = [180, 270, 360];
const MODULE_WIDTHS = [300, 450, 600];
const MODULE_STEP = 150;
const MIN_MODULE_WIDTH = 300;
const MAX_MODULE_WIDTH = 600;

function getTotalCabinetHeightMm(model) {
    const plinth = model.floating ? 0 : Number(model.plinthHeight ?? 40);
    const shelfT = Number(model.shelfThickness ?? 18);
    const layers = Array.isArray(model.layers) ? model.layers : [];
    const layersHeight = layers.reduce((sum, l) => sum + (Number(l.height) || 270), 0);
    const shelfCount = layers.length + 1;
    return plinth + shelfCount * shelfT + layersHeight;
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
        ...(ALLCOLORS.forbo || []),
        ...(ALLCOLORS.arpa || []),
        ...(ALLCOLORS.pfleiderer || []),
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
    fenix: { label: 'FENIX NTM', desc: 'ultra-mat, fluweelzacht' },
    forbo: { label: 'Forbo Linoleum', desc: 'natuurlijk mat met fijne structuur' },
    arpa: { label: 'Arpa HPL', desc: 'zijdemat HPL, sterk & goed verkrijgbaar' },
    pfleiderer: { label: 'Pfleiderer', desc: 'XTreme Matt / Duropal, anti-fingerprint' }
};

function getActiveFrontMaterial(model) {
    const key = model?.frontMaterial;
    return FRONT_MATERIAL_META[key] ? key : 'fenix';
}

function getBasePaletteList(materialKey) {
    if (materialKey === 'forbo') return ALLCOLORS?.forbo || [];
    if (materialKey === 'arpa') return ALLCOLORS?.arpa || [];
    if (materialKey === 'pfleiderer') return ALLCOLORS?.pfleiderer || [];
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

const WIDTH_PATTERNS = {
    900:  [[450, 450], [300, 300, 300]],
    1200: [[600, 600], [450, 300, 450]],
    1500: [[600, 300, 600], [300, 450, 450, 300]],
    1800: [[600, 600, 600], [450, 450, 450, 450]],
    2100: [[600, 450, 450, 600], [450, 600, 600, 450]],
    2400: [[600, 600, 600, 600], [450, 600, 300, 600, 450]]
};

function getSalesReadyWidths(totalWidthMm, layerIndex) {
    const patterns = WIDTH_PATTERNS[totalWidthMm];
    if (patterns) {
        return patterns[layerIndex % patterns.length];
    }
    // Fallback: greedy fill with 600 / 450 / 300
    const result = [];
    let rem = totalWidthMm;
    for (const w of [600, 450, 300]) {
        while (rem >= w) {
            result.push(w);
            rem -= w;
        }
    }
    return result;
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

function generateSalesReadyLayerModules(totalWidthMm, layerHeightMm, layerIndex, palette) {
    const widths = getSalesReadyWidths(totalWidthMm, layerIndex);
    const count = widths.length;

    return widths.map((w, i) => {
        const symIdx = Math.min(i, count - 1 - i);
        const color = palette[symIdx % palette.length];
        return {
            width: w,
            type: 'sliding',
            rail: i % 3,
            frontColor: { ...color }
        };
    });
}

function isLayerFullyReachable(layer, totalWidthMm) {
    const mods = layer?.modules || [];
    let xStart = 0;
    for (const mod of mods) {
        const w = Number(mod.width) || 0;
        const leftSpace = xStart;
        const rightSpace = totalWidthMm - (xStart + w);
        if (Math.max(leftSpace, rightSpace) < w) {
            return false;
        }
        xStart += w;
    }
    return true;
}

function canResizeModuleReachably(layer, targetIndex, newWidth, model) {
    const cloneLayer = JSON.parse(JSON.stringify(layer));
    resizeModuleInLayer(cloneLayer, targetIndex, newWidth, model);
    return isLayerFullyReachable(cloneLayer, Number(model.width) || 1500);
}

function assignOptimalSlidingRails(layer) {
    const mods = layer?.modules || [];
    mods.forEach((mod, i) => {
        mod.type = 'sliding';
        delete mod.drawerLayout;
        mod.rail = i % 3;
    });
}

function enforceCabinetRules(model) {
    const layers = model?.layers || [];
    layers.forEach((layer) => {
        assignOptimalSlidingRails(layer);
    });
}

function autoLayoutCabinetForWidth(model) {
    const targetW = Number(model.width) || 1500;
    model.layers.forEach((layer, layerIndex) => {
        const palette = collectLayerColorPalette(layer, model);
        const layerH = Number(layer.height) || 270;
        layer.modules = generateSalesReadyLayerModules(targetW, layerH, layerIndex, palette);
    });
    enforceCabinetRules(model);
    ensureValidSelection(model);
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
    const oldWidth = Number(mods[targetIndex].width);
    const delta = newWidth - oldWidth;
    if (delta === 0) return targetIndex;

    mods[targetIndex].width = newWidth;

    if (delta > 0) {
        // Need to free `need` mm from neighboring modules
        let need = delta;

        // Pass 1: shrink neighbors down to MIN_MODULE_WIDTH in steps of MODULE_STEP (150mm)
        let changed = true;
        while (need > 0 && changed) {
            changed = false;
            const neighbors = getNeighborIndices(mods.length, targetIndex);
            for (const ni of neighbors) {
                if (need <= 0) break;
                if (mods[ni].width > MIN_MODULE_WIDTH) {
                    mods[ni].width -= MODULE_STEP;
                    need -= MODULE_STEP;
                    changed = true;
                }
            }
        }

        // Pass 2: if still needed, remove nearest neighbor(s)
        while (need > 0 && mods.length > 1) {
            const neighbors = getNeighborIndices(mods.length, targetIndex);
            const removeIdx = neighbors[0];
            need -= mods[removeIdx].width;
            mods.splice(removeIdx, 1);
            if (removeIdx < targetIndex) {
                targetIndex -= 1;
            }
        }

        // If removing overshot (need < 0), give surplus back to nearest neighbor(s)
        let surplus = -need;
        while (surplus > 0) {
            const neighbors = getNeighborIndices(mods.length, targetIndex);
            let grown = false;
            for (const ni of neighbors) {
                if (surplus <= 0) break;
                if (mods[ni].width < MAX_MODULE_WIDTH) {
                    mods[ni].width += MODULE_STEP;
                    surplus -= MODULE_STEP;
                    grown = true;
                }
            }
            if (!grown) {
                if (surplus < MIN_MODULE_WIDTH && neighbors.length > 0 && mods[neighbors[0]].width > MIN_MODULE_WIDTH) {
                    mods[neighbors[0]].width -= MODULE_STEP;
                    surplus += MODULE_STEP;
                }
                const addW = Math.min(MAX_MODULE_WIDTH, Math.max(MIN_MODULE_WIDTH, surplus));
                mods.splice(targetIndex + 1, 0, createAutoModule(addW, layer, model));
                surplus -= addW;
            }
        }
    } else {
        // Freed space: grow nearest neighbors up to MAX_MODULE_WIDTH in steps of MODULE_STEP (150mm)
        let freed = -delta;

        let changed = true;
        while (freed > 0 && changed) {
            changed = false;
            const neighbors = getNeighborIndices(mods.length, targetIndex);
            for (const ni of neighbors) {
                if (freed <= 0) break;
                if (mods[ni].width < MAX_MODULE_WIDTH) {
                    mods[ni].width += MODULE_STEP;
                    freed -= MODULE_STEP;
                    changed = true;
                }
            }
        }

        // If freed === 150 (smaller than MIN_MODULE_WIDTH), borrow 150mm from a neighbor so we can insert a 300mm module
        if (freed > 0 && freed < MIN_MODULE_WIDTH) {
            const neighbors = getNeighborIndices(mods.length, targetIndex);
            const donor = neighbors.find((ni) => mods[ni].width > MIN_MODULE_WIDTH);
            if (donor !== undefined) {
                mods[donor].width -= MODULE_STEP;
                freed += MODULE_STEP;
            }
        }

        while (freed >= MIN_MODULE_WIDTH) {
            const insertW = freed >= 600 ? 600 : freed >= 450 ? 450 : 300;
            mods.splice(targetIndex + 1, 0, createAutoModule(insertW, layer, model));
            freed -= insertW;
        }
    }

    return targetIndex;
}

function canDeleteModuleInLayer(layer, deleteIndex) {
    const mods = layer?.modules || [];
    if (mods.length <= 1 || !mods[deleteIndex]) return false;
    const removedW = mods[deleteIndex].width;
    const growCapacity = mods.reduce((sum, m, idx) => (idx === deleteIndex ? sum : sum + (MAX_MODULE_WIDTH - m.width)), 0);
    return growCapacity >= removedW;
}

function deleteModuleInLayer(layer, deleteIndex) {
    if (!canDeleteModuleInLayer(layer, deleteIndex)) return false;
    const mods = layer.modules;
    let freed = mods[deleteIndex].width;
    mods.splice(deleteIndex, 1);

    const anchor = Math.min(deleteIndex, mods.length - 1);
    let changed = true;
    while (freed > 0 && changed) {
        changed = false;
        const order = [anchor, ...getNeighborIndices(mods.length, anchor)];
        for (const ni of order) {
            if (freed <= 0) break;
            if (mods[ni].width < MAX_MODULE_WIDTH) {
                mods[ni].width += MODULE_STEP;
                freed -= MODULE_STEP;
                changed = true;
            }
        }
    }
    return true;
}

function addModuleInLayer(layer, model) {
    const mods = layer.modules || [];
    const maxCount = Math.floor((Number(model.width) || 1500) / MIN_MODULE_WIDTH);
    if (mods.length >= maxCount) return -1;

    // Option 1: split a 600mm module into 300 + 300
    const idx600 = mods.findIndex((m) => m.width >= 600);
    if (idx600 >= 0) {
        mods[idx600].width -= MIN_MODULE_WIDTH;
        const insertIdx = idx600 + 1;
        mods.splice(insertIdx, 0, createAutoModule(MIN_MODULE_WIDTH, layer, model));
        return insertIdx;
    }

    // Option 2: shrink two 450mm modules by 150mm each to make room for a 300mm module
    const idx450s = [];
    mods.forEach((m, i) => { if (m.width >= 450) idx450s.push(i); });
    if (idx450s.length >= 2) {
        mods[idx450s[0]].width -= MODULE_STEP;
        mods[idx450s[1]].width -= MODULE_STEP;
        const insertIdx = idx450s[0] + 1;
        mods.splice(insertIdx, 0, createAutoModule(MIN_MODULE_WIDTH, layer, model));
        return insertIdx;
    }

    return -1;
}

// Callback from 3D viewer when clicking a module
window.onModuleSelectedFrom3D = function (layerIndex, moduleIndex) {
    if (!FEATUREDMODEL) return;
    SELECTED_MODULE = { layerIndex, moduleIndex };
    updateControlPanel(FEATUREDMODEL, undefined, 'romp');
};

let activeRenderTab = 'studio';
let lastAiRenderDataUrl = null;
let lastStudioHasFrame = false;

function buildAiInteriorPrompt(model, styleKey, hasCustomRoom) {
    const widthMm = Number(model?.width) || 1800;
    const depthMm = Number(model?.depth) || 400;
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

    const mountDesc = isFloating
        ? `wall-mounted floating 26 cm above the floor (cabinet body is ${heightCm} cm tall; top edge sits at ${topHeightFromFloorCm} cm from the floor) with a realistic soft shadow on the wall and floor beneath it`
        : `standing on the floor on its recessed 4 cm plinth (total height ${heightCm} cm from the floor)`;

    const stylingCue = [
        'Editorial Dutch interior styling on & inside the cabinet (all strictly to real-world scale):',
        'On top of the cabinet, arrange tasteful minimalist styling — a neat small stack of 2–3 hardcover architecture/art books, a matte sculptural ceramic vase (approx. 24–28 cm tall) holding a single delicate organic branch (such as olive, magnolia, or eucalyptus), and plenty of calm empty top surface so the cabinet design remains the hero.',
        'If any sliding panel is partially slid open in the reference image revealing the white interior compartment, subtly place a few neatly arranged books or small ceramic pieces inside that visible open compartment — do NOT remove or slide open panels that are closed in the reference image.'
    ].join(' ');

    const cabinetGuard = [
        `EXACT REAL-WORLD DIMENSIONS: ${widthCm} cm wide (${widthM} m) × ${heightCm} cm tall × ${depthCm} cm deep, ${mountDesc}.`,
        heightScaleCue,
        widthScaleCue,
        'Scale reference details: each horizontal shelf is slim (1.8 cm thick), each circular finger hole is small and fingertip-sized (2.6 cm diameter), and any nearby vase, book, plant, or wall baseboard (7–8 cm high) must match this exact real-world centimeter scale.',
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
        const { dataURL } = mainModule.captureScreenshot();
        let fsid = 'preview';
        try {
            const docRef = await addDoc(collection(db, 'clientModels'), {
                brand: brand,
                product: product,
                from: document.referrer,
                model: FEATUREDMODEL,
                timestamp: serverTimestamp()
            });
            fsid = docRef.id;
        } catch (dbErr) {
            console.warn('Firestore save skipped during PDF:', dbErr);
        }
        createPdf(FEATUREDMODEL, dataURL, title, fsid);
    } catch (e) {
        console.error('Error creating PDF:', e);
    }
}

async function shareWithWhatsApp() {
    try {
        const { blob } = mainModule.captureScreenshot();
        const storageRef = ref(storage, `screenshots/${Date.now()}_screenshot.png`);
        await uploadBytes(storageRef, blob);
        const imageUrl = await getDownloadURL(storageRef);

        const docRef = await addDoc(collection(db, 'clientModels'), {
            brand: brand,
            product: product,
            from: document.referrer,
            model: FEATUREDMODEL,
            imageUrl: imageUrl,
            timestamp: serverTimestamp()
        });

        const baseUrl = document.referrer || window.location.origin + window.location.pathname;
        const configuratorUrl = `${baseUrl}?brand=${brand}&product=${product}&fsid=${docRef.id}`;
        const message = `Bekijk mijn System01 kastontwerp!\nKlik hier: ${configuratorUrl}`;
        window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank');
    } catch (e) {
        console.error('Error sharing via WhatsApp:', e);
    }
}

async function shareTroughQr() {
    try {
        const docRef = await addDoc(collection(db, 'clientModels'), {
            brand: brand,
            product: product,
            from: document.referrer,
            model: FEATUREDMODEL,
            timestamp: serverTimestamp()
        });

        const baseUrl = document.referrer || window.location.origin + window.location.pathname;
        const configuratorUrl = `${baseUrl}?brand=${brand}&product=${product}&fsid=${docRef.id}`;

        const qrCanvas = document.getElementById('qrCanvas');
        qrCanvas.innerHTML = '';
        new QRCode(qrCanvas, {
            text: configuratorUrl,
            width: 200,
            height: 200
        });

        const qrModal = new bootstrap.Modal(document.getElementById('qrModal'));
        qrModal.show();
    } catch (e) {
        console.error('Error generating QR:', e);
    }
}

function syncRadioButtonsVisibility() {
    if (!mainModule || typeof mainModule.setRadioButtonsVisible !== 'function') return;
    const rompCollapse = document.getElementById('body-romp');
    const isOpen = rompCollapse ? rompCollapse.classList.contains('show') : false;
    mainModule.setRadioButtonsVisible(isOpen);
}

function updateFeaturedModel(model) {
    import('/projects/tripledesign-system01/threeModel.js?v=20261214')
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
        const docRef = await addDoc(collection(db, 'clientModels'), {
            brand: brand,
            product: product,
            from: document.referrer,
            model: model,
            timestamp: serverTimestamp()
        });
        const baseUrl = document.referrer || window.location.origin + window.location.pathname;
        return `${baseUrl}?brand=${brand}&product=${product}&fsid=${docRef.id}`;
    } catch (e) {
        console.error('Error saving configuration for checkout:', e);
        return null;
    }
};

function getModuleTypeLabel() {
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
        controlPanel(settings, ALLMODELS, elem, expandedLayer || 'lagen');
    }

    // Update summary texts in accordion headers
    const totalH = getTotalCabinetHeightMm(model);
    const sizeText = document.getElementById('cabinetSizeText');
    if (sizeText) {
        sizeText.innerHTML = `${model.width} × ${totalH} × ${model.depth} mm`;
    }
    const shelfText = document.getElementById('shelfColorText');
    if (shelfText) {
        shelfText.innerHTML = model.shelfColor?.name || 'Eiken naturel';
    }
    const layersText = document.getElementById('layersSummaryText');
    if (layersText) {
        const totalMods = (model.layers || []).reduce((s, l) => s + (l.modules?.length || 0), 0);
        layersText.innerHTML = `${model.layers.length} ${model.layers.length === 1 ? 'laag' : 'lagen'}, ${totalMods} rompen`;
    }
    const modText = document.getElementById('selectedModuleText');
    if (modText) {
        if (SELECTED_MODULE) {
            const l = model.layers[SELECTED_MODULE.layerIndex];
            const m = l?.modules?.[SELECTED_MODULE.moduleIndex];
            if (m) {
                const colorPart = m.type !== 'open' && m.frontColor ? ` · ${m.frontColor.name}` : '';
                modText.innerHTML = `Laag ${SELECTED_MODULE.layerIndex + 1} · ${getModuleTypeLabel(m)} ${m.width} mm${colorPart}`;
            } else {
                modText.innerHTML = 'Kies een romp';
            }
        } else {
            modText.innerHTML = 'Geen romp geselecteerd';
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

    // 1. Cabinet width slider
    const widthSlider = document.getElementById('cabinetWidth');
    const widthValueLabel = document.getElementById('cabinetWidthValue');
    if (widthSlider) {
        widthSlider.addEventListener('input', (e) => {
            if (widthValueLabel) widthValueLabel.textContent = `${e.target.value} mm`;
        });
        widthSlider.addEventListener('change', (e) => {
            model.width = parseInt(e.target.value, 10);
            autoLayoutCabinetForWidth(model);
            refreshAll(model, 'kast');
        });
    }

    // 2. Shelf color swatches & divider shelves toggle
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

    const shelfOverhangToggle = document.getElementById('shelfOverhangToggle');
    if (shelfOverhangToggle) {
        shelfOverhangToggle.addEventListener('change', (e) => {
            model.shelfOverhang = e.target.checked;
            refreshAll(model, 'kast');
        });
    }

    const verticalShelvesToggle = document.getElementById('verticalShelvesToggle');
    if (verticalShelvesToggle) {
        verticalShelvesToggle.addEventListener('change', (e) => {
            model.verticalShelves = e.target.checked;
            refreshAll(model, 'kast');
        });
    }

    const floatingToggle = document.getElementById('floatingToggle');
    if (floatingToggle) {
        floatingToggle.addEventListener('change', (e) => {
            model.floating = e.target.checked;
            refreshAll(model, 'kast');
        });
    }

    const stylingToggle = document.getElementById('stylingToggle');
    if (stylingToggle) {
        stylingToggle.addEventListener('change', (e) => {
            model.showStyling = e.target.checked;
            refreshAll(model, 'kast');
        });
    }

    // 3. Add layer button
    const addLayerBtn = document.getElementById('addLayerBtn');
    if (addLayerBtn) {
        addLayerBtn.addEventListener('click', () => {
            if (model.layers.length >= 8) return;
            const newLayerIndex = model.layers.length;
            const newHeight = 270;
            const palette = collectLayerColorPalette(model.layers[newLayerIndex - 1], model);
            model.layers.push({
                height: newHeight,
                modules: generateSalesReadyLayerModules(model.width, newHeight, newLayerIndex, palette)
            });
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
            document.querySelectorAll('.mod-width-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const newW = parseInt(btn.dataset.width, 10);
                    if (!canResizeModuleReachably(layer, SELECTED_MODULE.moduleIndex, newW, model)) return;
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

            const deleteModBtn = document.getElementById('modDeleteBtn');
            if (deleteModBtn) {
                deleteModBtn.addEventListener('click', () => {
                    if (deleteModuleInLayer(layer, SELECTED_MODULE.moduleIndex)) {
                        ensureValidSelection(model);
                        refreshAll(model, 'lagen');
                    }
                });
            }

            document.querySelectorAll('.front-material-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const newMat = btn.dataset.material;
                    if (newMat && newMat !== getActiveFrontMaterial(model)) {
                        switchCabinetFrontMaterial(model, newMat);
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
        }
    }
}

function showFeaturedModel(model) {
    enforceCabinetRules(model);
    SELECTED_MODULE = { layerIndex: 0, moduleIndex: 0 };
    ensureValidSelection(model);
    FEATUREDMODEL = model;
    window.FEATUREDMODEL = model;
    updateControlPanel(model, undefined, 'lagen');
    updateFeaturedModel(model);
}

function showFeaturedModelByIndex(index) {
    showFeaturedModel(JSON.parse(JSON.stringify(ALLMODELS[index])));
}

async function handleModelSelection() {
    const colorsPromise = fetch(`projects/${brand}-${product}/colors.json`, { cache: 'no-store' }).then((r) => r.json());
    const modelsPromise = fetch(`projects/${brand}-${product}/models.json`, { cache: 'no-store' }).then((r) => r.json());
    [ALLCOLORS, ALLMODELS] = await Promise.all([colorsPromise, modelsPromise]);

    if (urlParams.has('id')) {
        const modelId = urlParams.get('id');
        const idx = ALLMODELS.findIndex((item) => item.id == modelId);
        showFeaturedModel(JSON.parse(JSON.stringify(ALLMODELS[idx >= 0 ? idx : 0])));
    } else if (urlParams.has('data')) {
        const model = JSON.parse(decodeURIComponent(urlParams.get('data')));
        showFeaturedModel(model);
    } else if (urlParams.has('fsid')) {
        const modelFsid = urlParams.get('fsid');
        const docRef = doc(db, 'clientModels', modelFsid);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
            showFeaturedModel(docSnap.data().model);
        } else {
            showFeaturedModel(JSON.parse(JSON.stringify(ALLMODELS[0])));
        }
    } else {
        showFeaturedModel(JSON.parse(JSON.stringify(ALLMODELS[0])));
    }
}

function initSettings(model) {
    const accordions = {};
    const totalH = getTotalCabinetHeightMm(model);

    // 1. Kast & schijven
    const shelfSwatchesHtml = (ALLCOLORS?.shelfColors || [])
        .map((c) => {
            const active = model.shelfColor?.id === c.id;
            return /*html*/ `
                <button type="button"
                    class="btn p-0 border-0 d-flex flex-column align-items-center shelf-color-btn"
                    data-shelf-id="${c.id}"
                    title="${c.name}"
                    style="width: 72px;">
                    <span class="rounded-circle d-inline-block"
                        style="width: 36px; height: 36px; background-color: #${c.hex}; border: ${active ? '3px solid #111' : '1px solid #bbb'}; box-shadow: ${active ? '0 0 0 2px #fff inset' : 'none'};">
                    </span>
                    <span class="mt-1 text-center" style="font-size: 11px; line-height: 1.15; font-weight: ${active ? '600' : '400'};">${c.name}</span>
                </button>
            `;
        })
        .join('');

    accordions.kast = {
        title: 'kast & schijven',
        options: ['cabinetSize', 'shelfColor'],
        display: 'd-block',
        displayTitle: false,
        code: /*html*/ `
            <div class="pb-3">
                <div class="d-flex justify-content-between align-items-center mb-1">
                    <span class="fw-medium">Breedte schijven</span>
                    <span id="cabinetWidthValue" class="badge bg-dark rounded-0">${model.width} mm</span>
                </div>
                <input type="range" class="form-range" id="cabinetWidth" min="900" max="2400" step="300" value="${model.width}">
                <div class="d-flex justify-content-between text-muted" style="font-size: 10px; margin-top: -6px;">
                    <span>900</span>
                    <span>1200</span>
                    <span>1500</span>
                    <span>1800</span>
                    <span>2100</span>
                    <span>2400</span>
                </div>

                <div class="d-flex gap-3 mt-3 text-muted" style="font-size: 12px;">
                    <span>Totale hoogte: <strong class="text-dark">${totalH} mm</strong></span>
                    <span>Diepte: <strong class="text-dark">${model.depth} mm</strong></span>
                    <span>Schijven: <strong class="text-dark">${model.shelfThickness} mm</strong></span>
                </div>

                <div class="mt-3 pt-3 border-top">
                    <div class="form-check form-switch mb-2">
                        <input class="form-check-input" type="checkbox" role="switch" id="shelfOverhangToggle" ${model.shelfOverhang ? 'checked' : ''}>
                        <label class="form-check-label fw-medium" for="shelfOverhangToggle">
                            Schijven 2 cm laten uitsteken <span class="text-muted fw-normal" style="font-size: 11px;">(${model.shelfOverhang ? (model.verticalShelves ? 'voorzijde kader +20 mm' : 'voor- & zijkanten +20 mm') : 'gelijk met de kast'})</span>
                        </label>
                    </div>
                    <div class="form-check form-switch mb-2">
                        <input class="form-check-input" type="checkbox" role="switch" id="verticalShelvesToggle" ${model.verticalShelves ? 'checked' : ''}>
                        <label class="form-check-label fw-medium" for="verticalShelvesToggle">
                            Schijven ook verticaal toepassen <span class="text-muted fw-normal" style="font-size: 11px;">(${model.verticalShelves ? 'omlopend kader aan buitenzijde' : 'meegekleurde 18 mm zijpaneeltjes'})</span>
                        </label>
                    </div>
                    <div class="form-check form-switch mb-3">
                        <input class="form-check-input" type="checkbox" role="switch" id="floatingToggle" ${model.floating ? 'checked' : ''}>
                        <label class="form-check-label fw-medium" for="floatingToggle">
                            Zwevend aan de wand <span class="text-muted fw-normal" style="font-size: 11px;">(${model.floating ? 'wandmontage zonder plint' : 'staand op terugliggende plint'})</span>
                        </label>
                    </div>
                    <div class="form-check form-switch mb-3">
                        <input class="form-check-input" type="checkbox" role="switch" id="stylingToggle" ${model.showStyling !== false ? 'checked' : ''}>
                        <label class="form-check-label fw-medium" for="stylingToggle">
                            Styling tonen <span class="text-muted fw-normal" style="font-size: 11px;">(boeken &amp; vaas op/in de kast)</span>
                        </label>
                    </div>
                    <div class="mt-3 pt-3 border-top">
                        <div class="fw-medium mb-2">Kleur horizontale schijven <span class="text-muted fw-normal" style="font-size: 11px;">(geldt voor alle schijven)</span></div>
                    <div class="d-flex flex-wrap gap-2">
                        ${shelfSwatchesHtml}
                    </div>
                </div>
            </div>
        `
    };

    // 2. Lagen & rompen (rendered top-to-bottom to match 3D stack)
    const layersHtml = [...model.layers]
        .map((layer, index) => ({ layer, index }))
        .reverse()
        .map(({ layer, index }) => {
            const usedW = getLayerUsedWidth(layer);
            const freeW = model.width - usedW;

            const heightBtns = LAYER_HEIGHTS.map((h) => {
                const active = Number(layer.height) === h;
                return `<button type="button" class="btn btn-sm rounded-0 py-0 px-2 layer-height-btn ${active ? 'btn-dark' : 'btn-outline-secondary'}" data-layer-index="${index}" data-height="${h}" style="font-size: 11px;">${h}</button>`;
            }).join('');

            const moduleChips = (layer.modules || [])
                .map((mod, mi) => {
                    const isSelected =
                        SELECTED_MODULE &&
                        SELECTED_MODULE.layerIndex === index &&
                        SELECTED_MODULE.moduleIndex === mi;
                    const pct = Math.max(12, Math.round((mod.width / model.width) * 100));
                    const swatchBg = mod.type === 'open' ? '#F7F7F5' : `#${mod.frontColor?.hex || 'D6C7B2'}`;
                    const swatchBorder = mod.type === 'open' ? '1px dashed #888' : '1px solid rgba(0,0,0,0.2)';
                    return /*html*/ `
                        <button type="button"
                            class="btn btn-sm rounded-0 text-start p-1 module-chip-btn"
                            data-layer-index="${index}"
                            data-module-index="${mi}"
                            style="flex: ${pct} 1 0; min-width: 54px; border: ${isSelected ? '2px solid #111' : '1px solid #ccc'}; background: ${isSelected ? '#f0f0ee' : '#fff'}; font-size: 11px; line-height: 1.2;">
                            <div class="d-flex align-items-center gap-1">
                                <span style="width: 10px; height: 10px; border-radius: 2px; flex-shrink: 0; background: ${swatchBg}; border: ${swatchBorder};"></span>
                                <span class="fw-medium text-truncate">${getModuleTypeLabel(mod)}</span>
                            </div>
                            <div class="text-muted" style="font-size: 10px;">${mod.width} mm</div>
                        </button>
                    `;
                })
                .join('');

            const canAddModule = (layer.modules || []).length < Math.floor(model.width / MIN_MODULE_WIDTH);

            return /*html*/ `
                <div class="border p-2 mb-2 bg-white">
                    <div class="d-flex justify-content-between align-items-center flex-wrap gap-1 mb-2">
                        <div class="fw-medium" style="font-size: 13px;">
                            Laag ${index + 1}
                            <span class="text-muted fw-normal" style="font-size: 11px;">(${(layer.modules || []).length} rompen · ${usedW} mm)</span>
                        </div>
                        <div class="d-flex align-items-center gap-1">
                            <span class="text-muted me-1" style="font-size: 11px;">Hoogte:</span>
                            <div class="btn-group btn-group-sm" role="group">${heightBtns}</div>
                            <button type="button" class="btn btn-sm btn-outline-secondary rounded-0 py-0 px-1 layer-move-up-btn" data-layer-index="${index}" ${index === model.layers.length - 1 ? 'disabled' : ''} title="Naar boven" style="font-size: 11px;">↑</button>
                            <button type="button" class="btn btn-sm btn-outline-secondary rounded-0 py-0 px-1 layer-move-down-btn" data-layer-index="${index}" ${index === 0 ? 'disabled' : ''} title="Naar beneden" style="font-size: 11px;">↓</button>
                            <button type="button" class="btn btn-sm btn-outline-danger rounded-0 py-0 px-1 layer-delete-btn" data-layer-index="${index}" ${model.layers.length <= 1 ? 'disabled' : ''} title="Verwijder laag" style="font-size: 11px;">×</button>
                        </div>
                    </div>

                    <div class="d-flex gap-1 mb-2">
                        ${moduleChips}
                    </div>

                    <div class="d-flex justify-content-end">
                        <button type="button" class="btn btn-sm btn-outline-dark rounded-0 py-0 px-2 add-module-btn" data-layer-index="${index}" ${canAddModule ? '' : 'disabled'} style="font-size: 11px;">+ Extra romp</button>
                    </div>
                </div>
            `;
        })
        .join('');

    accordions.lagen = {
        title: 'lagen & rompen',
        options: ['layersSummary'],
        display: 'd-block',
        displayTitle: false,
        code: /*html*/ `
            <div class="pb-3">
                <div class="d-flex justify-content-between align-items-center mb-2">
                    <span class="text-muted" style="font-size: 12px;">Klik op een romp (hier of in 3D) om te bewerken.</span>
                    <button type="button" id="addLayerBtn" class="btn btn-sm btn-dark rounded-0" ${model.layers.length >= 8 ? 'disabled' : ''}>+ Laag toevoegen</button>
                </div>
                ${layersHtml}
            </div>
        `
    };

    // 3. Selected module inspector
    let modCode = '<div class="pb-3 text-muted small">Selecteer eerst een romp in het 3D-model of onder "lagen & rompen".</div>';
    if (SELECTED_MODULE) {
        const layer = model.layers[SELECTED_MODULE.layerIndex];
        const mod = layer?.modules?.[SELECTED_MODULE.moduleIndex];
        if (mod) {
            const canDeleteMod = canDeleteModuleInLayer(layer, SELECTED_MODULE.moduleIndex);

            const widthBtns = MODULE_WIDTHS.map((w) => {
                const active = Number(mod.width) === w;
                const reachable = active || canResizeModuleReachably(layer, SELECTED_MODULE.moduleIndex, w, model);
                const titleAttr = reachable ? '' : ' title="Dit paneel kan op deze plek niet volledig openschuiven"';
                return `<button type="button" class="btn btn-sm rounded-0 mod-width-btn ${active ? 'btn-dark' : 'btn-outline-dark'}" data-width="${w}" ${reachable ? '' : 'disabled'}${titleAttr}>${w} mm</button>`;
            }).join('');

            const activeMat = getActiveFrontMaterial(model);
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

            const colorSection = /*html*/ `
                        <div class="mt-3 pt-3 border-top">
                            <div class="mb-2">
                                <div class="text-muted mb-1" style="font-size: 12px;">Basismateriaal frontjes (hele kast — basismaterialen worden niet gemixt):</div>
                                <div class="d-flex flex-wrap gap-1" role="group">
                                    <button type="button" class="btn btn-sm rounded-0 front-material-btn ${activeMat === 'fenix' ? 'btn-dark' : 'btn-outline-dark'}" data-material="fenix">FENIX NTM</button>
                                    <button type="button" class="btn btn-sm rounded-0 front-material-btn ${activeMat === 'forbo' ? 'btn-dark' : 'btn-outline-dark'}" data-material="forbo">Forbo Linoleum</button>
                                    <button type="button" class="btn btn-sm rounded-0 front-material-btn ${activeMat === 'arpa' ? 'btn-dark' : 'btn-outline-dark'}" data-material="arpa">Arpa HPL</button>
                                    <button type="button" class="btn btn-sm rounded-0 front-material-btn ${activeMat === 'pfleiderer' ? 'btn-dark' : 'btn-outline-dark'}" data-material="pfleiderer">Pfleiderer</button>
                                </div>
                            </div>

                            <div class="mt-3">
                                <div class="fw-medium mb-2" style="font-size: 13px;">
                                    ${FRONT_MATERIAL_META[activeMat]?.label || 'FENIX NTM'}
                                    <span class="fw-normal text-muted" style="font-size: 11px;">(${FRONT_MATERIAL_META[activeMat]?.desc || ''})</span>
                                </div>
                                <div class="d-flex flex-wrap gap-2 mb-3">
                                    ${baseSwatches}
                                </div>
                            </div>

                            <div class="mt-2 pt-2 border-top">
                                <div class="fw-medium mb-1" style="font-size: 13px;">
                                    Specials
                                    <span class="fw-normal text-muted" style="font-size: 11px;">(Kvadrat stof, geribbeld hout &amp; metaal — vrij te combineren)</span>
                                </div>
                                <div class="d-flex flex-wrap gap-2 mb-3">
                                    ${specialSwatches}
                                </div>
                            </div>

                            <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
                                <span class="text-muted" style="font-size: 12px;">Gekozen: <strong class="text-dark">${mod.frontColor?.name || ''}</strong>${isFrontColorInRemnantStock(mod.frontColor) ? ` <span class="badge rounded-0" style="background:#2e6b47;font-weight:500;">Restpartij -€${REMNANT_DISCOUNT_PER_PANEL}</span>` : ''}</span>
                                <div class="d-flex gap-1 flex-wrap">
                                    <button type="button" id="applyFrontColorAllBtn" class="btn btn-sm btn-outline-dark rounded-0">
                                        Pas toe op alle frontjes
                                    </button>
                                    ${hasActiveRemnants ? `
                                    <button type="button" id="fillRemnantMixBtn" class="btn btn-sm rounded-0" style="border: 1px solid #2e6b47; color: #2e6b47; background: #f2f8f4;" title="Vul alle schuifpanelen met beschikbare reststukken voor maximale korting">
                                        ♻ Circulaire restpartij-mix
                                    </button>
                                    ` : ''}
                                </div>
                            </div>
                        </div>
                    `;

            modCode = /*html*/ `
                <div class="pb-3">
                    <div class="d-flex justify-content-between align-items-center mb-2">
                        <span class="fw-medium">Laag ${SELECTED_MODULE.layerIndex + 1} · Romp ${SELECTED_MODULE.moduleIndex + 1} <span class="text-muted fw-normal">(${layer.height} mm hoog)</span></span>
                        <div class="d-flex gap-1">
                            <button type="button" id="modMoveLeftBtn" class="btn btn-sm btn-outline-secondary rounded-0 py-0 px-2" ${SELECTED_MODULE.moduleIndex === 0 ? 'disabled' : ''} title="Naar links">←</button>
                            <button type="button" id="modMoveRightBtn" class="btn btn-sm btn-outline-secondary rounded-0 py-0 px-2" ${SELECTED_MODULE.moduleIndex >= layer.modules.length - 1 ? 'disabled' : ''} title="Naar rechts">→</button>
                            <button type="button" id="modDeleteBtn" class="btn btn-sm btn-outline-danger rounded-0 py-0 px-2" ${canDeleteMod ? '' : 'disabled'} title="${canDeleteMod ? 'Verwijder romp (buren vullen de ruimte op)' : 'Minimaal aantal rompen voor deze kastbreedte'}">Verwijder</button>
                        </div>
                    </div>

                    <div class="mt-2">
                        <div class="text-muted mb-1" style="font-size: 12px;">Breedte schuifpaneel &amp; romp (3-rails systeem):</div>
                        <div class="d-flex gap-2">${widthBtns}</div>
                    </div>

                    ${colorSection}
                </div>
            `;
        }
    }

    accordions.romp = {
        title: 'geselecteerde romp',
        options: ['selectedModule'],
        display: 'd-block',
        displayTitle: false,
        code: modCode
    };

    return { accordions };
}
