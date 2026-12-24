/* TripleDesign System 01 — Single Source of Truth Pricing & Dimensions Engine
 * Zero DOM dependencies. Usable both in the 3D configurator (pricing.js)
 * and on external websites / dealer pages via:
 *   <script src="https://tripledesign-system01.web.app/projects/tripledesign-system01/pricing-core.js"></script>
 *   const res = window.System01Pricing.calc(model, colors);
 */
(function (root) {
    'use strict';

    const REMNANT_DISCOUNT_PER_PANEL = 15;
    const HEIGHT_FACTOR_MAP = { 180: 0.8, 270: 1.0, 360: 1.25 };
    const WIDTH_BASE_MAP = { 320: 85, 470: 105, 620: 125 };
    const TYPE_SURCHARGE_MAP = { open: 0, sliding: 25, door: 45, drawer: 75 };

    function getHeightMm(model) {
        const baseH = model?.floating ? 0 : (model?.baseType === 'low' ? 60 : 180);
        const shelfT = Number(model?.shelfThickness ?? 19);
        const layers = Array.isArray(model?.layers) ? model.layers : [];
        const layersH = layers.reduce((sum, l) => sum + (Number(l.height) || 270), 0);
        const shelfCount = layers.length + 1;
        const topOverlayH = model?.topPanel?.enabled ? 8 : 0;
        return baseH + shelfCount * shelfT + layersH + topOverlayH;
    }

    function getOuterWidthMm(model) {
        const widthMm = Number(model?.width) || 1500;
        const shelfT = Number(model?.shelfThickness ?? 19);
        return widthMm + shelfT * 2;
    }

    function isFrontColorInRemnantStock(frontColor, colors) {
        const palette = colors || (typeof root !== 'undefined' ? root.ALLCOLORS : null);
        if (!frontColor?.hex || !palette) return false;
        const hex = String(frontColor.hex).replace(/^#/, '').toUpperCase();
        const mat = frontColor.material || 'fenix';
        const fin = frontColor.finish || '';
        const pools = [
            ...(palette.fenix || []),
            ...(palette.arpa || []),
            ...(palette.pfleiderer || []),
            ...(palette.gloss || []),
            ...(palette.specials || [])
        ];
        return pools.some(
            (c) =>
                c.remnant === true &&
                String(c.colorHex || '').replace(/^#/, '').toUpperCase() === hex &&
                c.material === mat &&
                (c.finish || '') === fin
        );
    }

    function getRemnantStats(model, colors) {
        let totalPanels = 0;
        let remnantPanels = 0;
        (model?.layers || []).forEach((layer) => {
            (layer.modules || []).forEach((mod) => {
                totalPanels++;
                if (isFrontColorInRemnantStock(mod.frontColor, colors)) {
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
    }

    function calc(model, colors) {
        let basePrice = 0;

        const widthMm = Number(model?.width) || 1500;
        const depthMm = Number(model?.depth) || 385;
        const layers = Array.isArray(model?.layers) ? model.layers : [];

        // Onderstel / wandmontage basisprijs (100% CNC uit hetzelfde 19mm framemateriaal)
        basePrice += model?.floating ? 60 : (model?.baseType === 'high' ? 95 : 85);

        // Horizontale schijven: €45 per strekkende meter
        const shelfCount = layers.length + 1;
        basePrice += shelfCount * (widthMm / 1000) * 45;

        // Optioneel slijtvast HPL bovenblad (+€95)
        if (model?.topPanel && model.topPanel.enabled) {
            basePrice += 95;
        }

        // Adaptieve vakken (max 600 mm overspanning) & standaard schuifpanelen (320 / 470 / 620 mm)
        for (const layer of layers) {
            const hFactor = HEIGHT_FACTOR_MAP[Number(layer.height)] ?? 1.0;
            for (const mod of layer.modules || []) {
                const wBase =
                    WIDTH_BASE_MAP[Number(mod.width)] ??
                    Math.round(45 + (Number(mod.width) || 470) * (80 / 620));
                const tExtra = TYPE_SURCHARGE_MAP[mod.type] ?? 0;
                const extraDrawers =
                    mod.type === 'drawer'
                        ? (mod.drawerLayout === '3-equal'
                            ? 2
                            : (mod.drawerLayout === '2-equal' || mod.drawerLayout === '2-asym' ? 1 : 0))
                        : 0;
                const specialExtra = mod.type !== 'open' && mod.frontColor?.material === 'special' ? 45 : 0;
                basePrice += Math.round(wBase * hFactor + tExtra + extraDrawers * 55 + specialExtra);
            }
        }

        const roundedBase = isNaN(basePrice) ? 0 : Math.round(basePrice);
        const remnant = getRemnantStats(model, colors);
        const price = Math.max(0, roundedBase - remnant.discount);

        return {
            basePrice: roundedBase,
            discount: remnant.discount,
            price,
            remnantPanels: remnant.remnantPanels,
            totalPanels: remnant.totalPanels,
            isFullCircular: remnant.isFullCircular,
            heightMm: getHeightMm(model),
            widthMm,
            outerWidthMm: getOuterWidthMm(model),
            depthMm
        };
    }

    const api = {
        REMNANT_DISCOUNT_PER_PANEL,
        getHeightMm,
        getOuterWidthMm,
        isFrontColorInRemnantStock,
        getRemnantStats,
        calc
    };

    if (typeof root !== 'undefined') {
        root.System01Pricing = api;
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
