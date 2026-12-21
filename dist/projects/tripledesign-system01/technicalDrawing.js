/**
 * TripleDesign System 01 — A3 Technische Werktekening (PDF via pdfmake vector canvas)
 * Genereert een schaalvaste A3-liggende productietekening met ISO-kader, onderhoek,
 * vooraanzicht, doorsnede, bovenaanzicht, detail 1:2 (2-sporen rail) en zaaglijst/stuklijst.
 */
(function () {
    const MM = 72 / 25.4; // 1 mm in PDF points (2.83464567 pt)
    const PAGE_W_MM = 420;
    const PAGE_H_MM = 297;

    function getBayCount(widthMm) {
        return Math.max(2, Math.ceil((Number(widthMm) || 1620) / 600));
    }

    function getBaseHeightMm(model) {
        if (model?.floating) return 0;
        return model?.baseType === 'low' ? 60 : 180;
    }

    function getTotalHeightMm(model) {
        const baseH = getBaseHeightMm(model);
        const shelfT = Number(model?.shelfThickness ?? 19);
        const layers = Array.isArray(model?.layers) ? model.layers : [];
        const layersH = layers.reduce((s, l) => s + (Number(l.height) || 270), 0);
        const topOverlay = model?.topPanel?.enabled ? 8 : 0;
        return baseH + (layers.length + 1) * shelfT + layersH + topOverlay;
    }

    // Vector helpers (coordinates in mm from top-left of A3 sheet)
    function makeDrawingCtx() {
        const canvas = [];
        const texts = [];

        const line = (x1, y1, x2, y2, lw = 0.5, color = '#111111', dash = null) => {
            const obj = {
                type: 'line',
                x1: x1 * MM,
                y1: y1 * MM,
                x2: x2 * MM,
                y2: y2 * MM,
                lineWidth: lw,
                lineColor: color
            };
            if (dash) obj.dash = dash;
            canvas.push(obj);
        };

        const rect = (x, y, w, h, lw = 0.6, color = '#111111', fill = null) => {
            const obj = {
                type: 'rect',
                x: x * MM,
                y: y * MM,
                w: w * MM,
                h: h * MM,
                lineWidth: lw,
                lineColor: color
            };
            if (fill) obj.color = fill;
            canvas.push(obj);
        };

        const circle = (cx, cy, r, lw = 0.5, color = '#111111', fill = null) => {
            const obj = {
                type: 'ellipse',
                x: cx * MM,
                y: cy * MM,
                r1: r * MM,
                r2: r * MM,
                lineWidth: lw,
                lineColor: color
            };
            if (fill) obj.color = fill;
            canvas.push(obj);
        };

        const polygon = (ptsMm, lw = 0.6, color = '#111111', fill = null) => {
            const obj = {
                type: 'polyline',
                closePath: true,
                points: ptsMm.map(([x, y]) => ({ x: x * MM, y: y * MM })),
                lineWidth: lw,
                lineColor: color
            };
            if (fill) obj.color = fill;
            canvas.push(obj);
        };

        const text = (str, x, y, opts = {}) => {
            texts.push({
                text: String(str),
                absolutePosition: { x: x * MM, y: y * MM },
                fontSize: opts.size || 7,
                bold: Boolean(opts.bold),
                color: opts.color || '#111111',
                alignment: opts.align || 'left'
            });
        };

        // Horizontale maatlijn (yDim = positie van de maatlijn, yRef = start van hulplijnen)
        const dimH = (x1, x2, yDim, yRef, label, textAbove = true) => {
            const extColor = '#666666';
            const dimColor = '#222222';
            const dir = yDim < yRef ? -1 : 1;
            line(x1, yRef + dir * 1.2, x1, yDim + dir * 2.2, 0.35, extColor);
            line(x2, yRef + dir * 1.2, x2, yDim + dir * 2.2, 0.35, extColor);
            line(x1, yDim, x2, yDim, 0.45, dimColor);
            // Architectonische 45° maatstreepjes (ticks)
            line(x1 - 1.2, yDim + 1.2, x1 + 1.2, yDim - 1.2, 0.7, dimColor);
            line(x2 - 1.2, yDim + 1.2, x2 + 1.2, yDim - 1.2, 0.7, dimColor);
            const midX = (x1 + x2) / 2;
            const labelW = String(label).length * 1.45;
            const ty = textAbove ? yDim - 3.0 : yDim + 0.8;
            text(label, midX - labelW / 2, ty, { size: 6.5, color: '#111111' });
        };

        // Verticale maatlijn (xDim = positie van de maatlijn, xRef = start van hulplijnen)
        const dimV = (y1, y2, xDim, xRef, label, textLeft = true) => {
            const extColor = '#666666';
            const dimColor = '#222222';
            const dir = xDim < xRef ? -1 : 1;
            line(xRef + dir * 1.2, y1, xDim + dir * 2.2, y1, 0.35, extColor);
            line(xRef + dir * 1.2, y2, xDim + dir * 2.2, y2, 0.35, extColor);
            line(xDim, y1, xDim, y2, 0.45, dimColor);
            line(xDim - 1.2, y1 + 1.2, xDim + 1.2, y1 - 1.2, 0.7, dimColor);
            line(xDim - 1.2, y2 + 1.2, xDim + 1.2, y2 - 1.2, 0.7, dimColor);
            const midY = (y1 + y2) / 2;
            const labelW = String(label).length * 1.5;
            const tx = textLeft ? xDim - labelW - 1.8 : xDim + 1.8;
            text(label, tx, midY - 1.3, { size: 6.5, color: '#111111' });
        };

        // Hatching lines inside a rectangle (for sectioned 19mm boards)
        const hatchRect = (x, y, w, h, step = 1.8) => {
            const maxD = w + h;
            for (let d = step; d < maxD; d += step) {
                const x1 = x + Math.max(0, d - h);
                const y1 = y + Math.min(h, d);
                const x2 = x + Math.min(w, d);
                const y2 = y + Math.max(0, d - w);
                line(x1, y1, x2, y2, 0.25, '#777777');
            }
        };

        return { canvas, texts, line, rect, circle, polygon, text, dimH, dimV, hatchRect };
    }

    function computeLayerPanelPositions(modules, cabinetWidthMm) {
        const n = modules.length;
        if (!n) return [];
        const widths = modules.map((m) => Number(m.width) || 450);
        const sumW = widths.reduce((a, b) => a + b, 0);
        const isOverlap = n > 1 && sumW > cabinetWidthMm + 2;
        const overlap = isOverlap ? (sumW - cabinetWidthMm) / (n - 1) : 0;
        let x = 0;
        return modules.map((m, i) => {
            const w = widths[i];
            const rail = m.rail !== undefined ? (Number(m.rail) % 2) : (i % 2);
            const item = { x, w, rail, mod: m };
            x += isOverlap ? (w - overlap) : w;
            return item;
        });
    }

    function buildCutListRows(model) {
        const widthMm = Number(model.width) || 1620;
        const depthMm = Number(model.depth) || 385;
        const shelfT = Number(model.shelfThickness ?? 19);
        const outerW = widthMm + shelfT * 2;
        const layers = Array.isArray(model.layers) ? model.layers : [];
        const bays = getBayCount(widthMm);
        const bayW = Math.round(widthMm / bays);
        const railZone = 40;
        const dividerD = depthMm - railZone;
        const is3Ply = model.shelfColor?.finish === '3ply';
        const frameMatName = is3Ply
            ? `3-laags vuren ${shelfT}mm`
            : `Valchromat ${shelfT}mm (${model.shelfColor?.name || 'crèmewit'})`;

        const rows = [];
        const layersTotalH = layers.reduce((s, l) => s + (Number(l.height) || 270), 0);
        const sidePanelH = layersTotalH + Math.max(0, layers.length - 1) * shelfT;

        // 1. Doorlopend boven- en onderblad + tussenschijven ertussen + 2 doorlopende zijwanden uit 1 stuk
        rows.push([
            '2x',
            'Boven- en onderblad (doorlopend)',
            `${outerW} × ${depthMm} × ${shelfT}`,
            frameMatName
        ]);
        if (layers.length > 1) {
            rows.push([
                `${layers.length - 1}x`,
                'Tussenschijf (tussen zijwanden)',
                `${widthMm} × ${depthMm} × ${shelfT}`,
                frameMatName
            ]);
        }
        rows.push([
            '2x',
            'Zijwand (doorlopend uit 1 stuk)',
            `${depthMm} × ${sidePanelH} × ${shelfT}`,
            frameMatName
        ]);

        // 2. Tussenschotten & achterwanden per laaghoogte
        const heightCounts = new Map();
        layers.forEach((l) => {
            const h = Number(l.height) || 270;
            heightCounts.set(h, (heightCounts.get(h) || 0) + 1);
        });
        for (const [h, cnt] of heightCounts.entries()) {
            if (bays > 1) {
                rows.push([
                    `${cnt * (bays - 1)}x`,
                    `Tussenschot laag H${h}`,
                    `${dividerD} × ${h} × ${shelfT}`,
                    'Melamine warmwit 19mm'
                ]);
            }
            rows.push([
                `${cnt * bays}x`,
                `Achterwand H${h} (in groef)`,
                `${bayW - shelfT + 10} × ${h + 10} × 8`,
                'MDF warmwit 8mm'
            ]);
        }

        // 3. Optionele tussenlegplanken in 360mm lagen
        const tallLayers = layers.filter((l) => Number(l.height) >= 360).length;
        if (tallLayers > 0) {
            rows.push([
                `${tallLayers * bays}x`,
                'Tussenlegplank (in 360mm laag)',
                `${bayW - shelfT} × ${dividerD - 32} × 14`,
                'Melamine warmwit 14mm'
            ]);
        }

        // 4. Onderstel
        if (!model.floating) {
            const isLow = model.baseType === 'low';
            const baseH = isLow ? 56 : 176;
            const legD = depthMm - 44; // 22mm terugliggend voor & achter
            rows.push([
                `${bays + 1}x`,
                isLow ? 'Plint drager (22mm terugliggend)' : 'CNC boogpoot (22mm terugliggend)',
                `${legD} × ${baseH} × ${shelfT}`,
                frameMatName
            ]);
            const railH = isLow ? baseH : 48;
            rows.push([
                `${bays * 2}x`,
                isLow ? 'Plint voor-/achterregel' : 'Onderstel stabiliteitsregel (V+A)',
                `${bayW - shelfT} × ${railH} × ${shelfT}`,
                frameMatName
            ]);
        }

        // 5. Losse geanodiseerde aluminium U-profielen (symmetrisch 4mm uitsteek boven & onder, 5mm plaat ertussen)
        rows.push([
            `${layers.length * 2}x`,
            'Alu U-profiel boven (6mm ingefreesd -> 4mm zichtbaar)',
            `${widthMm} × 12 × 10 (1,5)`,
            'Geanodiseerd alu'
        ]);
        rows.push([
            `${layers.length * 2}x`,
            'Alu U-profiel onder (2mm ingefreesd -> 4mm zichtbaar)',
            `${widthMm} × 12 × 6 (1,5)`,
            'Geanodiseerd alu'
        ]);

        // 6. Optioneel 8mm HPL oplegblad
        if (model.topPanel?.enabled) {
            rows.push([
                '1x',
                'Los opleg-topblad (uitwisselbaar)',
                `${outerW} × ${depthMm} × 8`,
                `HPL 8mm (${model.topPanel.name || ''})`
            ]);
        }

        // 7. Schuifpanelen gegroepeerd op maat + kleur
        const panelMap = new Map();
        const matShort = { fenix: 'FENIX', arpa: 'Arpa', pfleiderer: 'XTreme', gloss: 'Hoogglans', special: 'Special' };
        layers.forEach((l) => {
            const h = Number(l.height) || 270;
            (l.modules || []).forEach((m) => {
                const w = Number(m.width) || 450;
                const matLabel = matShort[m.frontColor?.material] || 'HPL';
                const colName = m.frontColor?.name || 'standaard';
                const key = `${w}×${h + 2}|${matLabel} ${colName}`;
                const prev = panelMap.get(key) || { count: 0, w, h: h + 2, desc: `${matLabel} ${colName}` };
                prev.count += 1;
                panelMap.set(key, prev);
            });
        });
        for (const p of panelMap.values()) {
            rows.push([
                `${p.count}x`,
                'Schuifpaneel (incl. Ø25 gat midden)',
                `${p.w} × ${p.h} × 8`,
                p.desc
            ]);
        }

        return rows;
    }

    function generateTechnicalDrawingPdf(model) {
        if (typeof pdfMake === 'undefined') {
            alert('PDF-generator is nog niet geladen. Probeer het over een paar seconden opnieuw.');
            return;
        }

        const widthMm = Number(model.width) || 1620;
        const depthMm = Number(model.depth) || 385;
        const shelfT = Number(model.shelfThickness ?? 19);
        const outerW = widthMm + shelfT * 2;
        const baseH = getBaseHeightMm(model);
        const totalH = getTotalHeightMm(model);
        const layers = Array.isArray(model.layers) ? model.layers : [];
        const bays = getBayCount(widthMm);
        const bayW = widthMm / bays;
        const isFloating = Boolean(model.floating);
        const isLowPlinth = !isFloating && model.baseType === 'low';
        const hasTopOverlay = Boolean(model.topPanel?.enabled);

        const d = makeDrawingCtx();

        // ============================================================
        // 1. ISO A3 KADER (420 × 297 mm) + ZONES
        // ============================================================
        const M = 10; // 10mm marge rondom
        d.rect(M - 3, M - 3, PAGE_W_MM - (M - 3) * 2, PAGE_H_MM - (M - 3) * 2, 0.4, '#888888');
        d.rect(M, M, PAGE_W_MM - M * 2, PAGE_H_MM - M * 2, 1.2, '#111111');

        // Zone-aanduidingen langs de rand (1..6 horizontaal, A..D verticaal)
        const cols = 6;
        const rowsZ = 4;
        const innerW = PAGE_W_MM - M * 2;
        const innerH = PAGE_H_MM - M * 2;
        for (let i = 1; i < cols; i++) {
            const zx = M + (innerW / cols) * i;
            d.line(zx, M - 3, zx, M, 0.4, '#888888');
            d.line(zx, PAGE_H_MM - M, zx, PAGE_H_MM - M + 3, 0.4, '#888888');
        }
        for (let i = 0; i < cols; i++) {
            const cx = M + (innerW / cols) * (i + 0.5);
            d.text(String(i + 1), cx - 0.8, M - 2.6, { size: 5.5, color: '#666666' });
            d.text(String(i + 1), cx - 0.8, PAGE_H_MM - M + 0.5, { size: 5.5, color: '#666666' });
        }
        const letters = ['A', 'B', 'C', 'D'];
        for (let j = 1; j < rowsZ; j++) {
            const zy = M + (innerH / rowsZ) * j;
            d.line(M - 3, zy, M, zy, 0.4, '#888888');
            d.line(PAGE_W_MM - M, zy, PAGE_W_MM - M + 3, zy, 0.4, '#888888');
        }
        for (let j = 0; j < rowsZ; j++) {
            const cy = M + (innerH / rowsZ) * (j + 0.5);
            d.text(letters[j], M - 2.4, cy - 1.2, { size: 5.5, color: '#666666' });
            d.text(letters[j], PAGE_W_MM - M + 0.8, cy - 1.2, { size: 5.5, color: '#666666' });
        }

        // ============================================================
        // 2. SCHAAL 1:10 (automatisch 1:15 bij extreem hoge 5-6 laags kasten > 178cm)
        // ============================================================
        const scaleDenom = totalH > 1780 ? 15 : 10;
        const S = 1 / scaleDenom; // 1:10 -> 1cm echt = 1mm op A3

        const drawW = outerW * S;
        const drawH = totalH * S;
        const drawD = depthMm * S;

        // ============================================================
        // 3. VOORAANZICHT (linksboven, schaal 1:10)
        // ============================================================
        const fx = 36;
        const fyTop = 36;
        const fyBot = fyTop + drawH;

        d.text('VOORAANZICHT', fx, 13.5, { size: 8, bold: true });

        // Loop van onder naar boven:
        let curYmm = 0;

        // Onderstel
        if (!isFloating && baseH > 0) {
            const legT = shelfT;
            const railH = isLowPlinth ? (baseH - 4) : 48;
            // Posities van dragers (onder buitenwanden + tussenschotten)
            const legLefts = [0];
            for (let b = 1; b < bays; b++) {
                legLefts.push(shelfT + b * bayW - legT / 2);
            }
            legLefts.push(outerW - legT);

            // Horizontale voorregel
            const railYTop = fyBot - baseH * S;
            d.rect(fx + legT * S, railYTop, (outerW - legT * 2) * S, railH * S, 0.5, '#333333', '#f4f4f4');

            // Poten / plintdragers
            for (const lx of legLefts) {
                d.rect(fx + lx * S, railYTop, legT * S, (baseH - 4) * S, 0.6, '#111111', '#eaeaea');
                // Steldopje 4mm
                d.rect(fx + (lx + 2) * S, fyBot - 4 * S, (legT - 4) * S, 4 * S, 0.4, '#111111', '#222222');
            }
            // Maat onderstel
            d.dimV(fyBot - baseH * S, fyBot, fx - 6, fx, String(baseH), true);
            curYmm += baseH;
        } else {
            // Hangend: vloerlijn / referentie onderaan
            d.line(fx - 4, fyBot + 4, fx + drawW + 4, fyBot + 4, 0.35, '#888888', { length: 3, space: 2 });
            d.text('wandmontage (hangend)', fx + drawW / 2 - 14, fyBot + 5.2, { size: 5.5, color: '#666666' });
        }

        // Onderste doorlopende 19mm schijf (volle buitenbreedte)
        d.rect(fx, fyBot - (curYmm + shelfT) * S, drawW, shelfT * S, 0.7, '#111111', '#e8e8e8');
        curYmm += shelfT;
        const frontSideStartMm = curYmm;

        // Lagen van onder naar boven (tussenschijven vallen tussen de 2 doorlopende zijwanden)
        layers.forEach((layer, li) => {
            const lh = Number(layer.height) || 270;
            const yLayerTop = fyBot - (curYmm + lh) * S;
            const yLayerBot = fyBot - curYmm * S;

            // Gestippelde verticale tussenschotten (19mm op vakstramien)
            for (let b = 1; b < bays; b++) {
                const divX = fx + (shelfT + b * bayW - shelfT / 2) * S;
                d.line(divX, yLayerTop, divX, yLayerBot, 0.4, '#777777', { length: 2, space: 1.5 });
                d.line(divX + shelfT * S, yLayerTop, divX + shelfT * S, yLayerBot, 0.4, '#777777', { length: 2, space: 1.5 });
            }

            // Symmetrische 4mm aluminium rails boven én onder (onder 2mm verzonken, boven 6mm verzonken)
            d.rect(fx + shelfT * S, yLayerBot - 4 * S, widthMm * S, 4 * S, 0.35, '#555555', '#d5d9dd');
            d.rect(fx + shelfT * S, yLayerTop, widthMm * S, 4 * S, 0.35, '#555555', '#d5d9dd');

            // Schuifpanelen (eerst spoor 0 achter, dan spoor 1 voor!)
            const positioned = computeLayerPanelPositions(layer.modules || [], widthMm);
            for (const passRail of [0, 1]) {
                positioned.filter((p) => p.rail === passRail).forEach((p) => {
                    const px = fx + (shelfT + p.x) * S;
                    const pw = p.w * S;
                    const fillCol = passRail === 1 ? '#ffffff' : '#f5f5f5';
                    d.rect(px, yLayerTop, pw, (lh - 2) * S, passRail === 1 ? 0.75 : 0.55, '#111111', fillCol);
                    // Centraal Ø 25mm vingergat
                    const holeCx = px + pw / 2;
                    const holeCy = yLayerTop + (lh * S) / 2;
                    d.circle(holeCx, holeCy, Math.max(0.8, 12.5 * S), 0.5, '#111111', '#dcdcdc');
                    // Maatlabel + spoornummer
                    const lbl = `${p.w} (S${p.rail + 1})`;
                    d.text(lbl, holeCx - lbl.length * 0.62, yLayerTop + 1.8, { size: 5.2, color: '#333333' });
                });
            }

            // Maatvoering laaghoogte (links)
            d.dimV(yLayerTop, yLayerBot, fx - 6, fx, String(lh), true);

            curYmm += lh;

            // Bovenliggende 19mm schijf: bovenblad doorlopend (drawW), tussenschijven tussen zijwanden (widthMm * S)
            const isTopBoard = li === layers.length - 1;
            if (isTopBoard) {
                // Teken eerst de 2 doorlopende zijwanden uit 1 stuk van onderblad tot bovenblad
                const sideH = curYmm - frontSideStartMm;
                d.rect(fx, fyBot - curYmm * S, shelfT * S, sideH * S, 0.75, '#111111', '#e8e8e8');
                d.rect(fx + (outerW - shelfT) * S, fyBot - curYmm * S, shelfT * S, sideH * S, 0.75, '#111111', '#e8e8e8');
                d.rect(fx, fyBot - (curYmm + shelfT) * S, drawW, shelfT * S, 0.75, '#111111', '#e8e8e8');
            } else {
                d.rect(fx + shelfT * S, fyBot - (curYmm + shelfT) * S, widthMm * S, shelfT * S, 0.7, '#111111', '#e8e8e8');
            }
            curYmm += shelfT;
        });

        // Optioneel 8mm HPL oplegblad
        if (hasTopOverlay) {
            d.rect(fx, fyBot - (curYmm + 8) * S, drawW, 8 * S, 0.65, '#111111', '#d9d9d9');
            curYmm += 8;
        }

        // Hoofdmaatlijnen Vooraanzicht (boven & links)
        d.dimH(fx + shelfT * S, fx + (outerW - shelfT) * S, fyTop - 6, fyTop, `${widthMm} (binnenmaat)`, true);
        d.dimH(fx, fx + drawW, fyTop - 13, fyTop, `${outerW} (buitenmaat)`, true);
        d.dimV(fyTop, fyBot, fx - 16, fx, `${totalH}`, true);

        // Helper om de exacte taps toelopende CNC-boogpoot (180mm) of dichte 60mm plint te tekenen in zijaanzicht / doorsnede
        const drawSideBase = (originX, baseBotY, showSectionRails) => {
            if (isFloating || baseH <= 0) return;
            const inset = 22;
            const legD = depthMm - inset * 2;
            const legH = baseH - 4; // 4mm steldopjes eronder
            const xLeft = originX + inset * S;
            const xRight = originX + (depthMm - inset) * S;
            const yTop = baseBotY - baseH * S;
            const yBot = baseBotY - 4 * S;

            if (isLowPlinth) {
                d.rect(xLeft, yTop, legD * S, legH * S, 0.65, '#111111', '#efefef');
            } else {
                // Exacte boogpoot-geometrie (gelijk aan threeModel.js createCutoutSlabLegGeometry):
                // bovenbrug 48mm, voetbreedte 40mm, taps toelopende binnenbenen, binnenronding R=22mm
                const bridgeH = 48;
                const footW = 40;
                const innerTopX = 72; // Start van taps toelopend been op hoogte yTop + bridgeH
                const r = 22;
                const pts = [];
                const px = (mm) => xLeft + mm * S;
                const py = (mm) => yTop + mm * S;

                // Buitencontour (linksboven -> rechtsboven -> rechtsonder -> rechtervoet -> boog -> linkervoet -> linksonder)
                pts.push([px(0), py(0)]);
                pts.push([px(legD), py(0)]);
                pts.push([px(legD), py(legH)]);
                pts.push([px(legD - footW), py(legH)]);
                // Rechter binnenhoek met ronding (kwartcirkel van onder-rechts naar boven-links onder de brug)
                const rCx = legD - innerTopX - r;
                const rCy = bridgeH + r;
                for (let k = 0; k <= 6; k++) {
                    const ang = (k / 6) * (Math.PI / 2); // 0 -> pi/2
                    pts.push([px(rCx + Math.cos(ang) * r), py(rCy - Math.sin(ang) * r)]);
                }
                // Linker binnenhoek met ronding (kwartcirkel van boven-rechts naar onder-links)
                const lCx = innerTopX + r;
                const lCy = bridgeH + r;
                for (let k = 0; k <= 6; k++) {
                    const ang = (Math.PI / 2) + (k / 6) * (Math.PI / 2); // pi/2 -> pi
                    pts.push([px(lCx + Math.cos(ang) * r), py(lCy - Math.sin(ang) * r)]);
                }
                pts.push([px(footW), py(legH)]);
                pts.push([px(0), py(legH)]);

                d.polygon(pts, 0.65, '#111111', '#efefef');
            }

            if (showSectionRails) {
                const railH = isLowPlinth ? legH : 48;
                d.rect(xLeft, yTop, shelfT * S, railH * S, 0.55, '#111111', '#d8d8d8');
                d.hatchRect(xLeft, yTop, shelfT * S, railH * S, 2.0);
                d.rect(xRight - shelfT * S, yTop, shelfT * S, railH * S, 0.55, '#111111', '#d8d8d8');
                d.hatchRect(xRight - shelfT * S, yTop, shelfT * S, railH * S, 2.0);
            }

            // Steldopjes 4mm (voor & achter)
            d.rect(originX + (inset + 12) * S, yBot, 16 * S, 4 * S, 0.4, '#111111', '#222222');
            d.rect(originX + (depthMm - inset - 28) * S, yBot, 16 * S, 4 * S, 0.4, '#111111', '#222222');
        };

        // ============================================================
        // 4. DOORSNEDE A-A (rechts naast vooraanzicht)
        // ============================================================
        const sx = fx + drawW + 22;
        const syTop = fyTop;
        const syBot = fyBot;

        d.text('DOORSNEDE A-A', sx, 13.5, { size: 8, bold: true });

        let sCurY = 0;
        if (!isFloating && baseH > 0) {
            drawSideBase(sx, syBot, true);
            d.dimH(sx, sx + 22 * S, syBot + 5, syBot, '22', false);
            d.dimH(sx + (depthMm - 22) * S, sx + drawD, syBot + 5, syBot, '22', false);
            sCurY += baseH;
        }

        // Onderste 19mm schijf (gearceerd)
        const drawSectionShelf = (yBottomMm) => {
            const ry = syBot - (yBottomMm + shelfT) * S;
            d.rect(sx, ry, drawD, shelfT * S, 0.7, '#111111', '#f2f2f2');
            d.hatchRect(sx, ry, drawD, shelfT * S, 2.2);
        };
        drawSectionShelf(sCurY);
        sCurY += shelfT;

        layers.forEach((layer) => {
            const lh = Number(layer.height) || 270;
            const yTop = syBot - (sCurY + lh) * S;
            const yBot = syBot - sCurY * S;

            // Tussenschot achter 40mm railzone
            d.rect(sx + 40 * S, yTop, (depthMm - 40) * S, lh * S, 0.45, '#555555', '#fafafa');
            // 8mm achterwand (12mm vanaf achterzijde)
            d.rect(sx + (depthMm - 20) * S, yTop - 4 * S, 8 * S, (lh + 8) * S, 0.5, '#111111', '#dddddd');

            // Optionele tussenlegplank bij 360mm laag
            if (lh >= 360) {
                const midY = (yTop + yBot) / 2 - 7 * S;
                d.rect(sx + 50 * S, midY, (depthMm - 74) * S, 14 * S, 0.5, '#111111', '#eeeeee');
            }

            // Symmetrische 4mm uitstekende alu U-profielen boven (6mm verzonken) & onder (2mm verzonken) + 8mm panelen
            d.rect(sx + 10 * S, yBot - 4 * S, 12 * S, 6 * S, 0.4, '#333333', '#cfd4d8');
            d.rect(sx + 27 * S, yBot - 4 * S, 12 * S, 6 * S, 0.4, '#333333', '#cfd4d8');
            d.rect(sx + 10 * S, yTop - 6 * S, 12 * S, 10 * S, 0.4, '#333333', '#cfd4d8');
            d.rect(sx + 27 * S, yTop - 6 * S, 12 * S, 10 * S, 0.4, '#333333', '#cfd4d8');
            d.rect(sx + 12 * S, yTop - 4 * S, 8 * S, (lh + 4) * S, 0.65, '#111111', '#ffffff');
            d.rect(sx + 29 * S, yTop - 4 * S, 8 * S, (lh + 4) * S, 0.65, '#111111', '#efefef');

            sCurY += lh;
            drawSectionShelf(sCurY);
            sCurY += shelfT;
        });

        if (hasTopOverlay) {
            const ry = syBot - (sCurY + 8) * S;
            d.rect(sx, ry, drawD, 8 * S, 0.65, '#111111', '#dcdcdc');
        }

        // Maatvoering doorsnede (boven)
        d.dimH(sx, sx + 40 * S, syTop - 6, syTop, '40', true);
        d.dimH(sx, sx + drawD, syTop - 13, syTop, String(depthMm), true);

        // ============================================================
        // 4B. ZIJAANZICHT (rechts naast doorsnede A-A)
        // ============================================================
        const zx = sx + drawD + 16;
        const zyTop = fyTop;
        const zyBot = fyBot;

        d.text('ZIJAANZICHT', zx, 13.5, { size: 8, bold: true });

        let zCurY = 0;
        if (!isFloating && baseH > 0) {
            drawSideBase(zx, zyBot, false);
            zCurY += baseH;
        }
        // Onderste 19mm schijf (doorlopend)
        d.rect(zx, zyBot - (zCurY + shelfT) * S, drawD, shelfT * S, 0.7, '#111111', '#e8e8e8');
        zCurY += shelfT;

        // Één doorlopende naadloze 19mm zijwand tussen onder- en bovenblad
        const zSideH = layers.reduce((s, l) => s + (Number(l.height) || 270), 0) + Math.max(0, layers.length - 1) * shelfT;
        d.rect(zx, zyBot - (zCurY + zSideH) * S, drawD, zSideH * S, 0.7, '#111111', '#f7f7f7');
        zCurY += zSideH;

        // Bovenste 19mm schijf (doorlopend)
        d.rect(zx, zyBot - (zCurY + shelfT) * S, drawD, shelfT * S, 0.7, '#111111', '#e8e8e8');
        zCurY += shelfT;

        if (hasTopOverlay) {
            d.rect(zx, zyBot - (zCurY + 8) * S, drawD, 8 * S, 0.65, '#111111', '#dcdcdc');
        }
        d.dimH(zx, zx + drawD, zyTop - 13, zyTop, String(depthMm), true);

        // ============================================================
        // 5. BOVENAANZICHT (dicht onder het vooraanzicht)
        // ============================================================
        const bx = fx;
        const by = fyBot + 20;

        d.text('BOVENAANZICHT', bx, by - 6.5, { size: 8, bold: true });

        // Buitenkader kast (boven = achterwand, onder = voorzijde met schuifsporen)
        d.rect(bx, by, drawW, drawD, 0.75, '#111111', '#ffffff');
        // 19mm zijwanden
        d.rect(bx, by, shelfT * S, drawD, 0.6, '#111111', '#e8e8e8');
        d.rect(bx + (outerW - shelfT) * S, by, shelfT * S, drawD, 0.6, '#111111', '#e8e8e8');
        // 8mm achterwand (12mm vanaf achterrand)
        d.rect(bx + shelfT * S, by + 12 * S, widthMm * S, 8 * S, 0.45, '#555555', '#e4e4e4');

        // Verticale tussenschotten (19mm) + vakmaatvoering
        for (let b = 1; b < bays; b++) {
            const divX = bx + (shelfT + b * bayW - shelfT / 2) * S;
            d.rect(divX, by, shelfT * S, (depthMm - 40) * S, 0.6, '#111111', '#e8e8e8');
        }
        // Vakbreedtes onder het bovenaanzicht
        for (let b = 0; b < bays; b++) {
            const vx1 = bx + (shelfT + b * bayW) * S;
            const vx2 = bx + (shelfT + (b + 1) * bayW) * S;
            d.dimH(vx1, vx2, by + drawD + 6, by + drawD, `${Math.round(bayW)}`, false);
        }

        // 2 schuifsporen van onderste laag zichtbaar aan voorzijde (onderkant van bovenaanzicht)
        const baseLayerMods = layers[0]?.modules || [];
        const planPanels = computeLayerPanelPositions(baseLayerMods, widthMm);
        planPanels.forEach((p) => {
            const px = bx + (shelfT + p.x) * S;
            const py = by + (depthMm - (p.rail === 1 ? 20 : 37)) * S;
            d.rect(px, py, p.w * S, 8 * S, 0.6, '#111111', p.rail === 1 ? '#ffffff' : '#dddddd');
        });
        d.dimV(by, by + drawD, bx - 6, bx, String(depthMm), true);
        d.text('voorzijde (2 sporen)', bx + drawW + 2, by + drawD - 3, { size: 5.2, color: '#666666' });

        // ============================================================
        // 6. ZAAGLIJST VOORBEREIDEN VOOR BLAD 2 (A4)
        // ============================================================
        const cutRows = buildCutListRows(model);

        // ============================================================
        // 8. ONDERHOEK / TITLE BLOCK (rechtsonder, 162 × 52 mm)
        // ============================================================
        const tbW = 162;
        const tbH = 52;
        const tbX = PAGE_W_MM - M - tbW;
        const tbY = PAGE_H_MM - M - tbH;

        d.rect(tbX, tbY, tbW, tbH, 1.1, '#111111', '#ffffff');
        // Horizontale lijnen in onderhoek
        d.line(tbX, tbY + 14, tbX + tbW, tbY + 14, 0.7, '#111111');
        d.line(tbX, tbY + 28, tbX + tbW, tbY + 28, 0.5, '#111111');
        d.line(tbX, tbY + 40, tbX + tbW, tbY + 40, 0.5, '#111111');
        // Verticale scheidingen in onderhoek
        d.line(tbX + 98, tbY, tbX + 98, tbY + tbH, 0.6, '#111111');
        d.line(tbX + 130, tbY + 14, tbX + 130, tbY + tbH, 0.5, '#111111');

        const today = new Date().toISOString().slice(0, 10);
        const drawingNo = `TD-S01-${widthMm}x${totalH}`;
        const frameDesc = model.shelfColor?.finish === '3ply'
            ? `3-laags vuren ${shelfT}mm`
            : `Valchromat ${shelfT}mm · ${model.shelfColor?.name || 'crèmewit'}`;
        const baseDesc = isFloating
            ? 'Hangend (wandmontage)'
            : isLowPlinth
                ? 'Plint 60mm (22mm terug)'
                : `Boogpoten 180mm (${bays + 1} dragers)`;
        const topDesc = hasTopOverlay
            ? `8mm HPL oplegblad (${model.topPanel.name || ''})`
            : 'Standaard (gelijk aan frame)';

        d.text('TRIPLE DESIGN  ·  SYSTEM 01', tbX + 3, tbY + 2.5, { size: 9.5, bold: true });
        d.text('TECHNISCHE WERKTEKENING / PRODUCTIE', tbX + 3, tbY + 8.5, { size: 6.2, color: '#555555' });

        d.text('TEK. NR.', tbX + 100, tbY + 2, { size: 5.2, color: '#666666' });
        d.text(drawingNo, tbX + 100, tbY + 6.5, { size: 7.5, bold: true });

        d.text('ROMPMATERIAAL', tbX + 3, tbY + 15.5, { size: 5.2, color: '#666666' });
        d.text(frameDesc, tbX + 3, tbY + 20.2, { size: 7.2, bold: true });

        d.text('SCHAAL', tbX + 100, tbY + 15.5, { size: 5.2, color: '#666666' });
        d.text(`1:${scaleDenom}`, tbX + 100, tbY + 20.2, { size: 7.5, bold: true });

        d.text('FORMAAT', tbX + 132, tbY + 15.5, { size: 5.2, color: '#666666' });
        d.text('A3 (mm)', tbX + 132, tbY + 20.2, { size: 7.2, bold: true });

        d.text('ONDERSTEL / BOVENBLAD', tbX + 3, tbY + 29.5, { size: 5.2, color: '#666666' });
        d.text(`${baseDesc}  |  ${topDesc}`, tbX + 3, tbY + 34.0, { size: 6.3 });

        d.text('BUITENMAAT', tbX + 100, tbY + 29.5, { size: 5.2, color: '#666666' });
        d.text(`${outerW}×${totalH}×${depthMm}`, tbX + 100, tbY + 34.0, { size: 6.8, bold: true });

        d.text('DATUM', tbX + 132, tbY + 29.5, { size: 5.2, color: '#666666' });
        d.text(today, tbX + 132, tbY + 34.0, { size: 6.8 });

        d.text('OPMERKING PRODUCTIE', tbX + 3, tbY + 41.5, { size: 5.2, color: '#666666' });
        d.text('Panelen: 8mm HPL, Ø25 gat midden. Alu U-rails: 4mm uitsteek boven & onder (11mm kern).', tbX + 3, tbY + 46.0, { size: 5.5, color: '#333333' });

        d.text('VAKKEN', tbX + 100, tbY + 41.5, { size: 5.2, color: '#666666' });
        d.text(`${bays} × ${Math.round(bayW)}mm`, tbX + 100, tbY + 46.0, { size: 6.8, bold: true });

        d.text('BLAD', tbX + 132, tbY + 41.5, { size: 5.2, color: '#666666' });
        d.text('1 / 2', tbX + 132, tbY + 46.0, { size: 6.8 });

        // ============================================================
        // 9. BLAD 2 (APARTE A4 STAAND): ZAAGLIJST / STUKLIJST
        // ============================================================
        const page2Content = [
            {
                text: 'TRIPLE DESIGN  ·  SYSTEM 01',
                fontSize: 13,
                bold: true,
                pageBreak: 'before',
                pageSize: 'A4',
                pageOrientation: 'portrait',
                margin: [34, 34, 34, 2]
            },
            {
                text: `ZAAGLIJST & STUKLIJST  —  ${drawingNo}  (${today})  ·  Blad 2 / 2`,
                fontSize: 9,
                color: '#555555',
                margin: [34, 0, 34, 12]
            },
            {
                margin: [34, 0, 34, 14],
                table: {
                    widths: [110, '*', 90, '*'],
                    body: [
                        [
                            { text: 'Buitenmaat (B×H×D)', bold: true, fontSize: 8, fillColor: '#f4f4f4' },
                            { text: `${outerW} × ${totalH} × ${depthMm} mm`, fontSize: 8 },
                            { text: 'Vakindeling', bold: true, fontSize: 8, fillColor: '#f4f4f4' },
                            { text: `${bays} vakken à ${Math.round(bayW)} mm`, fontSize: 8 }
                        ],
                        [
                            { text: 'Rompmateriaal', bold: true, fontSize: 8, fillColor: '#f4f4f4' },
                            { text: frameDesc, fontSize: 8 },
                            { text: 'Onderstel', bold: true, fontSize: 8, fillColor: '#f4f4f4' },
                            { text: baseDesc, fontSize: 8 }
                        ],
                        [
                            { text: 'Bovenblad', bold: true, fontSize: 8, fillColor: '#f4f4f4' },
                            { text: topDesc, fontSize: 8 },
                            { text: 'Railsysteem', bold: true, fontSize: 8, fillColor: '#f4f4f4' },
                            { text: '2× alu U-profiel (4mm uitsteek boven & onder, 11mm kern)', fontSize: 8 }
                        ]
                    ]
                },
                layout: {
                    hLineWidth: () => 0.4,
                    vLineWidth: () => 0.4,
                    hLineColor: () => '#cccccc',
                    vLineColor: () => '#cccccc',
                    paddingLeft: () => 5,
                    paddingRight: () => 5,
                    paddingTop: () => 3,
                    paddingBottom: () => 3
                }
            },
            {
                margin: [34, 0, 34, 12],
                table: {
                    headerRows: 1,
                    widths: [36, '*', 115, 145],
                    body: [
                        [
                            { text: 'Aant.', bold: true, fontSize: 8.5, fillColor: '#222222', color: '#ffffff' },
                            { text: 'Onderdeel', bold: true, fontSize: 8.5, fillColor: '#222222', color: '#ffffff' },
                            { text: 'Afmeting (mm)', bold: true, fontSize: 8.5, fillColor: '#222222', color: '#ffffff' },
                            { text: 'Materiaal / kleur', bold: true, fontSize: 8.5, fillColor: '#222222', color: '#ffffff' }
                        ],
                        ...cutRows.map((r, idx) => [
                            { text: r[0], fontSize: 8, bold: true, fillColor: idx % 2 === 1 ? '#fafafa' : null },
                            { text: r[1], fontSize: 8, fillColor: idx % 2 === 1 ? '#fafafa' : null },
                            { text: r[2], fontSize: 8, fillColor: idx % 2 === 1 ? '#fafafa' : null },
                            { text: r[3], fontSize: 8, fillColor: idx % 2 === 1 ? '#fafafa' : null }
                        ])
                    ]
                },
                layout: {
                    hLineWidth: () => 0.4,
                    vLineWidth: () => 0.4,
                    hLineColor: () => '#bbbbbb',
                    vLineColor: () => '#dddddd',
                    paddingLeft: () => 5,
                    paddingRight: () => 5,
                    paddingTop: () => 4,
                    paddingBottom: () => 4
                }
            },
            {
                text: 'Productie-aantekeningen:\n• Constructie romp: boven- en onderblad lopen door over de volle breedte; de 2 zijwanden lopen uit één stuk daartussen, en alle tussenschijven vallen tussen de zijwanden.\n• Railgroeven boven (onderkant schijf): 2× CNC-groef 12 × 6 mm (op 10 mm en 27 mm vanaf voorzijde, 5 mm zichtbare plaat ertussen) t.b.v. alu U-profiel 12×10×1,5 mm -> steekt 4 mm uit. Op tussenschijven doorlopend frezen; in het bovenblad blind stoppen 19 mm voor de zijkanten.\n• Railgroeven onder (bovenkant schijf): 2× CNC-groef 12 × 2 mm t.b.v. alu U-profiel 12×6×1,5 mm -> steekt 4 mm uit. Massieve kern tussenschijf = 11 mm.\n• Schuifpanelen: 8 mm tweezijdig HPL op MDF (binnenmaat U-profiel = 9 mm) met 1 centraal CNC-vingergat Ø 25 mm.',
                fontSize: 7.5,
                color: '#444444',
                lineHeight: 1.35,
                margin: [34, 4, 34, 20]
            }
        ];

        const docDefinition = {
            pageSize: 'A3',
            pageOrientation: 'landscape',
            pageMargins: [0, 0, 0, 0],
            content: [
                { canvas: d.canvas },
                ...d.texts,
                ...page2Content
            ],
            defaultStyle: {
                font: 'Roboto',
                fontSize: 7
            }
        };

        // Zorg dat Roboto fonts beschikbaar zijn (fallback als vfs_fonts niet geladen is)
        if (!pdfMake.vfs) {
            const origin = window.location.origin;
            pdfMake.fonts = {
                Roboto: {
                    normal: `${origin}/fonts/Roboto-Regular.ttf`,
                    bold: `${origin}/fonts/Roboto-Bold.ttf`,
                    italics: `${origin}/fonts/Roboto-Regular.ttf`,
                    bolditalics: `${origin}/fonts/Roboto-Bold.ttf`
                }
            };
        }

        const fileName = `System01_Werktekening_A3_${outerW}x${totalH}mm.pdf`;
        pdfMake.createPdf(docDefinition).download(fileName);
    }

    window.downloadTechnicalDrawing = function () {
        const model = window.FEATUREDMODEL || (typeof FEATUREDMODEL !== 'undefined' ? FEATUREDMODEL : null);
        if (!model) {
            alert('Geen kastconfiguratie gevonden.');
            return;
        }
        try {
            generateTechnicalDrawingPdf(model);
        } catch (err) {
            console.error('Fout bij genereren A3 werktekening:', err);
            alert('Kon de A3 technische tekening niet genereren. Bekijk de console voor details.');
        }
    };
})();
