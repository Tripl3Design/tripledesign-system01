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

        return { canvas, texts, line, rect, circle, text, dimH, dimV, hatchRect };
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
        const railZone = 34;
        const dividerD = depthMm - railZone;
        const is3Ply = model.shelfColor?.finish === '3ply';
        const frameMatName = is3Ply
            ? `3-laags vuren ${shelfT}mm`
            : `Valchromat ${shelfT}mm (${model.shelfColor?.name || 'crèmewit'})`;

        const rows = [];
        // 1. Horizontale schijven
        rows.push([
            `${layers.length + 1}x`,
            'Horizontale schijf (boven/tussen/onder)',
            `${outerW} × ${depthMm} × ${shelfT}`,
            frameMatName
        ]);

        // 2. Zijwanden & tussenschotten per laaghoogte
        const heightCounts = new Map();
        layers.forEach((l) => {
            const h = Number(l.height) || 270;
            heightCounts.set(h, (heightCounts.get(h) || 0) + 1);
        });
        for (const [h, cnt] of heightCounts.entries()) {
            rows.push([
                `${cnt * 2}x`,
                `Zijwand laag H${h}`,
                `${depthMm} × ${h} × ${shelfT}`,
                frameMatName
            ]);
            if (bays > 1) {
                rows.push([
                    `${cnt * (bays - 1)}x`,
                    `Tussenschot laag H${h}`,
                    `${dividerD} × ${h} × ${shelfT}`,
                    frameMatName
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
                frameMatName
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

        // 5. Aluminium 2-sporen boven- en onderprofielen
        rows.push([
            `${layers.length}x`,
            'Alu 2-sporen inbouw-bovenprofiel (in sponning 25×10)',
            `${widthMm} × 25 × 10`,
            'Geanodiseerd alu'
        ]);
        rows.push([
            `${layers.length}x`,
            'Alu 2-sporen opbouw-onderprofiel (5mm)',
            `${widthMm} × 25 × 5`,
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
        // 2. VASTE SCHAAL 1:20 VOOR HOOFDAANZICHTEN (1:2 VOOR DETAIL A)
        // ============================================================
        const scaleDenom = 20;
        const S = 1 / scaleDenom; // 1:20 -> 1mm echt = 0.05mm op A3

        const drawW = outerW * S;
        const drawH = totalH * S;
        const drawD = depthMm * S;

        // ============================================================
        // 3. VOORAANZICHT (linksboven, schaal 1:20)
        // ============================================================
        const fx = 38;
        const fyTop = 36;
        const fyBot = fyTop + drawH;

        d.text(`VOORAANZICHT  (schaal 1:${scaleDenom})`, fx, 15, { size: 8, bold: true });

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

        // Onderste 19mm schijf
        d.rect(fx, fyBot - (curYmm + shelfT) * S, drawW, shelfT * S, 0.7, '#111111', '#e8e8e8');
        curYmm += shelfT;

        // Lagen van onder naar boven
        layers.forEach((layer, li) => {
            const lh = Number(layer.height) || 270;
            const yLayerTop = fyBot - (curYmm + lh) * S;
            const yLayerBot = fyBot - curYmm * S;

            // Zijwanden (19mm links & rechts)
            d.rect(fx, yLayerTop, shelfT * S, lh * S, 0.7, '#111111', '#e8e8e8');
            d.rect(fx + (outerW - shelfT) * S, yLayerTop, shelfT * S, lh * S, 0.7, '#111111', '#e8e8e8');

            // Gestippelde verticale tussenschotten (19mm op vakstramien)
            for (let b = 1; b < bays; b++) {
                const divX = fx + (shelfT + b * bayW - shelfT / 2) * S;
                d.line(divX, yLayerTop, divX, yLayerBot, 0.4, '#777777', { length: 2, space: 1.5 });
                d.line(divX + shelfT * S, yLayerTop, divX + shelfT * S, yLayerBot, 0.4, '#777777', { length: 2, space: 1.5 });
            }

            // 5mm aluminium opbouw-onderprofiel
            d.rect(fx + shelfT * S, yLayerBot - 5 * S, widthMm * S, 5 * S, 0.35, '#555555', '#d5d9dd');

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

            // Bovenliggende 19mm schijf
            d.rect(fx, fyBot - (curYmm + shelfT) * S, drawW, shelfT * S, 0.7, '#111111', '#e8e8e8');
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

        // ============================================================
        // 4. DOORSNEDE A-A / ZIJAANZICHT (rechts naast vooraanzicht, 1:20)
        // ============================================================
        const sx = fx + drawW + 28;
        const syTop = fyTop;
        const syBot = fyBot;

        d.text(`DOORSNEDE A-A  (1:${scaleDenom})`, sx, 15, { size: 8, bold: true });

        let sCurY = 0;
        if (!isFloating && baseH > 0) {
            const inset = 22;
            const legD = depthMm - inset * 2;
            const pTop = syBot - baseH * S;
            d.rect(sx + inset * S, pTop, legD * S, (baseH - 4) * S, 0.6, '#111111', '#efefef');
            // Voor- en achterregel in doorsnede (gearceerd)
            const railH = isLowPlinth ? (baseH - 4) : 48;
            d.rect(sx + inset * S, pTop, shelfT * S, railH * S, 0.5, '#111111', '#dcdcdc');
            d.rect(sx + (depthMm - inset - shelfT) * S, pTop, shelfT * S, railH * S, 0.5, '#111111', '#dcdcdc');
            // Steldopjes
            d.rect(sx + (inset + 14) * S, syBot - 4 * S, 16 * S, 4 * S, 0.4, '#111111', '#222222');
            d.rect(sx + (depthMm - inset - 30) * S, syBot - 4 * S, 16 * S, 4 * S, 0.4, '#111111', '#222222');
            // Maat terugligging voor & achter (22mm)
            d.dimH(sx, sx + inset * S, syBot + 5, syBot, '22', false);
            d.dimH(sx + (depthMm - inset) * S, sx + drawD, syBot + 5, syBot, '22', false);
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

            // Tussenschot achter 34mm railzone
            d.rect(sx + 34 * S, yTop, (depthMm - 34) * S, lh * S, 0.45, '#555555', '#fafafa');
            // 8mm achterwand (12mm vanaf achterzijde)
            d.rect(sx + (depthMm - 20) * S, yTop - 4 * S, 8 * S, (lh + 8) * S, 0.5, '#111111', '#dddddd');

            // Optionele tussenlegplank bij 360mm laag
            if (lh >= 360) {
                const midY = (yTop + yBot) / 2 - 7 * S;
                d.rect(sx + 44 * S, midY, (depthMm - 68) * S, 14 * S, 0.5, '#111111', '#eeeeee');
            }

            // 5mm alu onderprofiel + 2 schuifpanelen (8mm op 14mm & 27mm vanaf voorkant)
            d.rect(sx + 8 * S, yBot - 5 * S, 25 * S, 5 * S, 0.4, '#333333', '#cfd4d8');
            d.rect(sx + 10 * S, yTop - 6 * S, 8 * S, (lh + 5) * S, 0.65, '#111111', '#ffffff');
            d.rect(sx + 23 * S, yTop - 6 * S, 8 * S, (lh + 5) * S, 0.65, '#111111', '#efefef');

            sCurY += lh;
            drawSectionShelf(sCurY);
            sCurY += shelfT;
        });

        if (hasTopOverlay) {
            const ry = syBot - (sCurY + 8) * S;
            d.rect(sx, ry, drawD, 8 * S, 0.65, '#111111', '#dcdcdc');
        }

        // Maatvoering doorsnede (boven)
        d.dimH(sx, sx + 34 * S, syTop - 6, syTop, '34', true);
        d.dimH(sx, sx + drawD, syTop - 13, syTop, `${depthMm} (diepte)`, true);
        d.text('voorzijde', sx - 2, syTop - 2.6, { size: 5.2, color: '#666666' });

        // ============================================================
        // 5. BOVENAANZICHT / HORIZONTALE DOORSNEDE (linksonder, 1:20)
        // ============================================================
        const bx = fx;
        const by = Math.max(fyBot + 28, 198);
        const planH = Math.min(drawD, 62);
        const pScaleY = planH / depthMm; // Behoud 1:1 schaal tenzij extreem hoog

        d.text(`BOVENAANZICHT / VAKINDELING  (1:${scaleDenom})`, bx, by - 13, { size: 8, bold: true });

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
            d.rect(divX, by, shelfT * S, (depthMm - 34) * S, 0.6, '#111111', '#e8e8e8');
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
            const py = by + (depthMm - (p.rail === 1 ? 18 : 31)) * S;
            d.rect(px, py, p.w * S, 8 * S, 0.6, '#111111', p.rail === 1 ? '#ffffff' : '#dddddd');
        });
        d.dimV(by, by + drawD, bx - 6, bx, String(depthMm), true);
        d.text('voorzijde (2 sporen)', bx + drawW + 2, by + drawD - 3, { size: 5.2, color: '#666666' });

        // ============================================================
        // 6. DETAIL A — RAILDOORSNEDE 1:2 (rechtsboven, ruim opgezet)
        // ============================================================
        const dx = 278;
        const dy = 112;
        const DS = 0.8; // Extra groot detail (1:1.25 -> 19mm = 15.2mm, super leesbaar voor CNC!)
        const detDepthMm = 70; // Voorste 70mm van een 19mm tussenschijf

        d.rect(dx - 24, 24, 148, 196, 0.55, '#888888');
        d.text('DETAIL A — 2-SPOREN ALUMINIUM RAILS  (schaal 1:1.25)', dx - 18, 29, { size: 8, bold: true });
        d.text('1-zijdig CNC frezen: 1 sponning 25×10 mm aan onderkant (geen breekbare tussenrib)', dx - 18, 34, { size: 6, color: '#444444' });

        // 19mm tussenschijf (horizontaal, gearceerd, links = voorzijde)
        const shW = detDepthMm * DS;
        const shH = shelfT * DS;
        d.rect(dx, dy, shW, shH, 0.85, '#111111', '#f3f3f3');
        d.hatchRect(dx, dy, shW, shH, 2.4);

        // 1 brede CNC-sponning (25 × 10 mm) in de ONDERKANT op 10mm vanaf voorrand (kern 9mm blijft intact!)
        d.rect(dx + 10 * DS, dy + (shelfT - 10) * DS, 25 * DS, 10 * DS, 0.7, '#111111', '#ffffff');

        // Ingefreesd geanodiseerd aluminium 2-sporen BOVENPROFIEL (25 × 10 mm E-profiel vlak in sponning)
        d.rect(dx + 10 * DS, dy + (shelfT - 10) * DS, 25 * DS, 1.2 * DS, 0.6, '#111111', '#c7cdd2');
        for (const fxMm of [10, 21.9, 33.8]) {
            d.rect(dx + fxMm * DS, dy + (shelfT - 10) * DS, 1.2 * DS, 10 * DS, 0.6, '#111111', '#d2d6da');
        }

        // Onderste laag: 8mm schuifpanelen in het ingefreesde alu bovenprofiel (5mm borging + ~4mm tilruimte)
        d.rect(dx + 12 * DS, dy + (shelfT - 5) * DS, 8 * DS, 38 * DS, 0.75, '#111111', '#eaeaea');
        d.rect(dx + 24 * DS, dy + (shelfT - 5) * DS, 8 * DS, 38 * DS, 0.75, '#111111', '#dcdcdc');

        // Slank 5mm aluminium opbouw-ONDERPROFIEL bovenop de 19mm schijf (1mm bodem + 3 flenzen van 1.2×5mm)
        d.rect(dx + 10 * DS, dy - 1 * DS, 25 * DS, 1 * DS, 0.6, '#111111', '#c7cdd2');
        for (const fxMm of [10, 21.9, 33.8]) {
            d.rect(dx + fxMm * DS, dy - 5 * DS, 1.2 * DS, 5 * DS, 0.6, '#111111', '#d2d6da');
        }

        // Bovenste laag: 8mm schuifpanelen rustend op de 1mm alu-bodem
        d.rect(dx + 12 * DS, dy - 39 * DS, 8 * DS, 38 * DS, 0.75, '#111111', '#eaeaea');
        d.rect(dx + 24 * DS, dy - 39 * DS, 8 * DS, 38 * DS, 0.75, '#111111', '#dcdcdc');

        // Detail-maatvoering (haarscherp voor CNC)
        d.dimH(dx, dx + 10 * DS, dy + shH + 34, dy + shH, '10 (voorlip)', false);
        d.dimH(dx + 10 * DS, dx + 35 * DS, dy + shH + 44, dy + shH, '25 (CNC sponning + alu profiel)', false);
        d.dimV(dy, dy + shH, dx + shW + 8, dx + shW, `${shelfT} (plaat)`, false);
        d.dimV(dy + (shelfT - 10) * DS, dy + shH, dx + shW + 24, dx + shW, '10 (sponning)', false);
        d.dimV(dy, dy + (shelfT - 10) * DS, dx + shW + 24, dx + shW, `${shelfT - 10} (kern)`, false);
        d.dimV(dy - 5 * DS, dy, dx - 6, dx, '5', true);

        d.text('alu opbouw-onderprofiel (5mm)', dx + 30, dy - 20, { size: 6.2, color: '#222222' });
        d.text('8mm schuifpanelen (HPL op MDF)', dx + 30, dy - 28, { size: 6, color: '#555555' });
        d.text('alu inbouw-bovenprofiel (25×10mm)', dx + 30, dy + shH + 10, { size: 6.2, color: '#222222' });
        d.text('4mm tilruimte in bovenprofiel', dx + 30, dy + shH + 16, { size: 5.8, color: '#555555' });

        // Zaaglijst-verwijzing op blad 1
        const cutRows = buildCutListRows(model);
        d.text('Zie Blad 2 (A4) voor de complete zaaglijst / stuklijst.', dx - 18, 213, { size: 6.2, bold: true, color: '#333333' });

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
        d.text(`1:${scaleDenom} / 1:1.25`, tbX + 100, tbY + 20.2, { size: 7.0, bold: true });

        d.text('FORMAAT', tbX + 132, tbY + 15.5, { size: 5.2, color: '#666666' });
        d.text('A3 (mm)', tbX + 132, tbY + 20.2, { size: 7.2, bold: true });

        d.text('ONDERSTEL / BOVENBLAD', tbX + 3, tbY + 29.5, { size: 5.2, color: '#666666' });
        d.text(`${baseDesc}  |  ${topDesc}`, tbX + 3, tbY + 34.0, { size: 6.3 });

        d.text('BUITENMAAT', tbX + 100, tbY + 29.5, { size: 5.2, color: '#666666' });
        d.text(`${outerW}×${totalH}×${depthMm}`, tbX + 100, tbY + 34.0, { size: 6.8, bold: true });

        d.text('DATUM', tbX + 132, tbY + 29.5, { size: 5.2, color: '#666666' });
        d.text(today, tbX + 132, tbY + 34.0, { size: 6.8 });

        d.text('OPMERKING PRODUCTIE', tbX + 3, tbY + 41.5, { size: 5.2, color: '#666666' });
        d.text('Panelen: 8mm HPL op MDF, Ø25 gat midden. Bovenrail: alu in 25×10 sponning.', tbX + 3, tbY + 46.0, { size: 5.8, color: '#333333' });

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
                            { text: 'Boven: alu inbouw 25×10 | Onder: alu opbouw 5mm', fontSize: 8 }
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
                text: 'Productie-aantekeningen:\n• Horizontale schijven (tussen- en bovenschijf): 1-zijdig aan onderzijde CNC-sponning 25 × 10 mm op 10 mm vanaf voorzijde t.b.v. aluminium inbouw-bovenprofiel (9 mm kern blijft intact).\n• Onderzijde van elke schuiflaag: slank 5 mm geanodiseerd aluminium 2-sporen opbouwprofiel (10 mm vanaf voorzijde).\n• Schuifpanelen: 8 mm tweezijdig HPL op MDF met 1 centraal CNC-vingergat Ø 25 mm (volledig omkeerbaar).',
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
