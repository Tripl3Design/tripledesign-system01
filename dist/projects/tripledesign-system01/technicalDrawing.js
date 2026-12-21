/**
 * TripleDesign System 01 — A3 Technische Werktekening (PDF via pdfmake vector canvas)
 * Blad 1 (A3 liggend): Vooraanzicht (met snijlijnen A-A & B-B), Doorsnede A-A (met detail-rondjes 1 & 2),
 * Zijaanzicht, Horizontale Doorsnede B-B, uitvergrote Detail-rondjes 1 & 2 (1:2), en onderhoek met SVG-logo.
 * Blad 2 (A4 staand): Complete zaaglijst & stuklijst (BOM) met CNC-productieaantekeningen.
 */
(function () {
    const MM = 72 / 25.4; // 1 mm in PDF points (2.83464567 pt)
    const PAGE_W_MM = 420;
    const PAGE_H_MM = 297;

    let cachedLogoDataUrl = null;

    async function loadBrandLogoDataUrl() {
        if (cachedLogoDataUrl) return cachedLogoDataUrl;
        try {
            const resp = await fetch('img/logo_tripledesign.svg');
            if (!resp.ok) return null;
            let svgText = await resp.text();
            // Zet witte letters (#FFFFFF) om naar diepzwart (#111111) voor haarscherpe weergave op wit A3-papier
            svgText = svgText.replace(/#FFFFFF/gi, '#111111').replace(/#fff\b/gi, '#111111');
            const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const dataUrl = await new Promise((resolve) => {
                const img = new Image();
                img.onload = () => {
                    const scale = 4;
                    const c = document.createElement('canvas');
                    c.width = Math.round(341 * scale);
                    c.height = Math.round(90 * scale);
                    const ctx = c.getContext('2d');
                    ctx.drawImage(img, 0, 0, c.width, c.height);
                    URL.revokeObjectURL(url);
                    resolve(c.toDataURL('image/png'));
                };
                img.onerror = () => {
                    URL.revokeObjectURL(url);
                    resolve(null);
                };
                img.src = url;
            });
            cachedLogoDataUrl = dataUrl;
            return dataUrl;
        } catch (e) {
            console.warn('Kon SVG-logo niet laden voor A3-tekening:', e);
            return null;
        }
    }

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

        const circle = (cx, cy, r, lw = 0.5, color = '#111111', fill = null, dash = null) => {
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
            if (dash) obj.dash = dash;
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

        const dimH = (x1, x2, yDim, yRef, label, textAbove = true) => {
            const extColor = '#666666';
            const dimColor = '#222222';
            const dir = yDim < yRef ? -1 : 1;
            line(x1, yRef + dir * 1.2, x1, yDim + dir * 2.2, 0.35, extColor);
            line(x2, yRef + dir * 1.2, x2, yDim + dir * 2.2, 0.35, extColor);
            line(x1, yDim, x2, yDim, 0.45, dimColor);
            line(x1 - 1.2, yDim + 1.2, x1 + 1.2, yDim - 1.2, 0.7, dimColor);
            line(x2 - 1.2, yDim + 1.2, x2 + 1.2, yDim - 1.2, 0.7, dimColor);
            const midX = (x1 + x2) / 2;
            const labelW = String(label).length * 1.45;
            const ty = textAbove ? yDim - 3.0 : yDim + 0.8;
            text(label, midX - labelW / 2, ty, { size: 6.4, color: '#111111' });
        };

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
            text(label, tx, midY - 1.3, { size: 6.4, color: '#111111' });
        };

        const hatchRect = (x, y, w, h, step = 1.8) => {
            const maxD = w + h;
            for (let dd = step; dd < maxD; dd += step) {
                const x1 = x + Math.max(0, dd - h);
                const y1 = y + Math.min(h, dd);
                const x2 = x + Math.min(w, dd);
                const y2 = y + Math.max(0, dd - w);
                line(x1, y1, x2, y2, 0.25, '#777777');
            }
        };

        // Snijlijn-pijltje voor A-A of B-B
        const sectionCutV = (x, yTop, yBot, label) => {
            line(x, yTop - 4, x, yBot + 4, 0.55, '#c4161c', { length: 5, space: 2 });
            // Eindstrepen + pijltjes naar rechts
            line(x, yTop - 4, x + 5, yTop - 4, 0.9, '#c4161c');
            line(x, yBot + 4, x + 5, yBot + 4, 0.9, '#c4161c');
            polygon([[x + 5, yTop - 4], [x + 2.8, yTop - 5.1], [x + 2.8, yTop - 2.9]], 0.4, '#c4161c', '#c4161c');
            polygon([[x + 5, yBot + 4], [x + 2.8, yBot + 2.9], [x + 2.8, yBot + 5.1]], 0.4, '#c4161c', '#c4161c');
            text(label, x + 6, yTop - 5.6, { size: 7, bold: true, color: '#c4161c' });
            text(label, x + 6, yBot + 2.5, { size: 7, bold: true, color: '#c4161c' });
        };

        const sectionCutH = (y, xLeft, xRight, label) => {
            line(xLeft - 4, y, xRight + 4, y, 0.55, '#c4161c', { length: 5, space: 2 });
            line(xLeft - 4, y, xLeft - 4, y + 5, 0.9, '#c4161c');
            line(xRight + 4, y, xRight + 4, y + 5, 0.9, '#c4161c');
            polygon([[xLeft - 4, y + 5], [xLeft - 5.1, y + 2.8], [xLeft - 2.9, y + 2.8]], 0.4, '#c4161c', '#c4161c');
            polygon([[xRight + 4, y + 5], [xRight + 2.9, y + 2.8], [xRight + 5.1, y + 2.8]], 0.4, '#c4161c', '#c4161c');
            text(label, xLeft - 6.8, y + 5.5, { size: 7, bold: true, color: '#c4161c' });
            text(label, xRight + 2.2, y + 5.5, { size: 7, bold: true, color: '#c4161c' });
        };

        // Detail-rondje met aanhaallijn + nummer op een doorsnede
        const detailCallout = (cx, cy, r, labelX, labelY, num) => {
            circle(cx, cy, r, 0.75, '#c4161c', null, { length: 2.5, space: 1.5 });
            const dx = labelX - cx;
            const dy = labelY - cy;
            const dist = Math.hypot(dx, dy) || 1;
            const sx = cx + (dx / dist) * r;
            const sy = cy + (dy / dist) * r;
            line(sx, sy, labelX, labelY, 0.6, '#c4161c');
            circle(labelX, labelY, 3.0, 0.7, '#c4161c', '#ffffff');
            text(String(num), labelX - 0.95, labelY - 1.35, { size: 6.5, bold: true, color: '#c4161c' });
        };

        return { canvas, texts, line, rect, circle, polygon, text, dimH, dimV, hatchRect, sectionCutV, sectionCutH, detailCallout };
    }

    function computeLayerPanelPositions(modules, cabinetWidthMm) {
        const n = modules.length;
        if (!n) return [];
        const widths = modules.map((m) => Number(m.width) || 470);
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

        // 4. Onderstel (Optie 2: 2 poten t/m 140cm, 3 poten >140cm + doorlopende 19×48mm langsregels voor & achter)
        if (!model.floating) {
            const isLow = model.baseType === 'low';
            const baseH = isLow ? 56 : 176;
            const legD = depthMm - 44;
            const legCount = widthMm > 1400 ? 3 : 2;
            const legSpans = legCount - 1;
            const railSpanW = Math.round((widthMm - (legCount - 2) * shelfT) / legSpans);
            rows.push([
                `${legCount}x`,
                isLow ? 'Plint drager (22mm terugliggend)' : 'CNC boogpoot (22mm terugliggend)',
                `${legD} × ${baseH} × ${shelfT}`,
                frameMatName
            ]);
            const railH = isLow ? baseH : 48;
            rows.push([
                `${legSpans * 2}x`,
                isLow ? 'Plint voor-/achterregel' : 'Onderstel langsregel (V+A, draagrib)',
                `${railSpanW} × ${railH} × ${shelfT}`,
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
                const w = Number(m.width) || 470;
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

    function generateTechnicalDrawingPdf(model, logoDataUrl) {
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
        // 1. STRAK KADER: 1 DIKKE ZWARTE LIJN 1 CM (10 MM) VANAF DE RAND
        // ============================================================
        const M = 10;
        d.rect(M, M, PAGE_W_MM - M * 2, PAGE_H_MM - M * 2, 1.8, '#111111');

        // ============================================================
        // 2. SCHAAL ALTIJD 1:10 (alleen bij extreem hoge 5-6 laags wandkasten > 175cm naar 1:15)
        // ============================================================
        const scaleDenom = totalH > 1750 ? 15 : 10;
        const S = 1 / scaleDenom;

        const drawW = outerW * S;
        const drawH = totalH * S;
        const drawD = depthMm * S;

        // ============================================================
        // 3. VOORAANZICHT (linksboven, schaal 1:10)
        // ============================================================
        const fx = 32;
        const fyTop = 34;
        const fyBot = fyTop + drawH;

        d.text('VOORAANZICHT', fx, 14, { size: 8, bold: true });

        let curYmm = 0;
        const legCount = widthMm > 1400 ? 3 : 2;
        if (!isFloating && baseH > 0) {
            const legT = shelfT;
            const railH = isLowPlinth ? (baseH - 4) : 48;
            const legLefts = legCount === 3
                ? [0, (outerW - legT) / 2, outerW - legT]
                : [0, outerW - legT];

            const railYTop = fyBot - baseH * S;
            d.rect(fx + legT * S, railYTop, (outerW - legT * 2) * S, railH * S, 0.5, '#333333', '#f4f4f4');
            for (const lx of legLefts) {
                d.rect(fx + lx * S, railYTop, legT * S, (baseH - 4) * S, 0.6, '#111111', '#eaeaea');
                d.rect(fx + (lx + 2) * S, fyBot - 4 * S, (legT - 4) * S, 4 * S, 0.4, '#111111', '#222222');
            }
            d.dimV(fyBot - baseH * S, fyBot, fx - 6, fx, String(baseH), true);
            curYmm += baseH;
        } else {
            d.line(fx - 4, fyBot + 4, fx + drawW + 4, fyBot + 4, 0.35, '#888888', { length: 3, space: 2 });
            d.text('wandmontage (hangend)', fx + drawW / 2 - 14, fyBot + 5.2, { size: 5.5, color: '#666666' });
        }

        // Onderste doorlopende 19mm schijf
        d.rect(fx, fyBot - (curYmm + shelfT) * S, drawW, shelfT * S, 0.7, '#111111', '#e8e8e8');
        curYmm += shelfT;
        const frontSideStartMm = curYmm;
        let firstLayerMidY = fyBot - (curYmm + 120) * S;

        layers.forEach((layer, li) => {
            const lh = Number(layer.height) || 270;
            const yLayerTop = fyBot - (curYmm + lh) * S;
            const yLayerBot = fyBot - curYmm * S;
            if (li === 0) firstLayerMidY = (yLayerTop + yLayerBot) / 2;

            // Gestippelde verticale tussenschotten
            for (let b = 1; b < bays; b++) {
                const divX = fx + (shelfT + b * bayW - shelfT / 2) * S;
                d.line(divX, yLayerTop, divX, yLayerBot, 0.4, '#777777', { length: 2, space: 1.5 });
                d.line(divX + shelfT * S, yLayerTop, divX + shelfT * S, yLayerBot, 0.4, '#777777', { length: 2, space: 1.5 });
            }

            // Symmetrische 4mm aluminium rails boven én onder
            d.rect(fx + shelfT * S, yLayerBot - 4 * S, widthMm * S, 4 * S, 0.35, '#555555', '#d5d9dd');
            d.rect(fx + shelfT * S, yLayerTop, widthMm * S, 4 * S, 0.35, '#555555', '#d5d9dd');

            // Schuifpanelen (spoor 0 achter, spoor 1 voor)
            const positioned = computeLayerPanelPositions(layer.modules || [], widthMm);
            for (const passRail of [0, 1]) {
                positioned.filter((p) => p.rail === passRail).forEach((p) => {
                    const px = fx + (shelfT + p.x) * S;
                    const pw = p.w * S;
                    const fillCol = passRail === 1 ? '#ffffff' : '#f5f5f5';
                    d.rect(px, yLayerTop, pw, (lh - 2) * S, passRail === 1 ? 0.75 : 0.55, '#111111', fillCol);
                    const holeCx = px + pw / 2;
                    const holeCy = yLayerTop + (lh * S) / 2;
                    d.circle(holeCx, holeCy, Math.max(0.8, 12.5 * S), 0.5, '#111111', '#dcdcdc');
                    const lbl = `${p.w} (S${p.rail + 1})`;
                    d.text(lbl, holeCx - lbl.length * 0.62, yLayerTop + 1.8, { size: 5.2, color: '#333333' });
                });
            }

            d.dimV(yLayerTop, yLayerBot, fx - 6, fx, String(lh), true);
            curYmm += lh;

            const isTopBoard = li === layers.length - 1;
            if (isTopBoard) {
                const sideH = curYmm - frontSideStartMm;
                d.rect(fx, fyBot - curYmm * S, shelfT * S, sideH * S, 0.75, '#111111', '#e8e8e8');
                d.rect(fx + (outerW - shelfT) * S, fyBot - curYmm * S, shelfT * S, sideH * S, 0.75, '#111111', '#e8e8e8');
                d.rect(fx, fyBot - (curYmm + shelfT) * S, drawW, shelfT * S, 0.75, '#111111', '#e8e8e8');
            } else {
                d.rect(fx + shelfT * S, fyBot - (curYmm + shelfT) * S, widthMm * S, shelfT * S, 0.7, '#111111', '#e8e8e8');
            }
            curYmm += shelfT;
        });

        if (hasTopOverlay) {
            d.rect(fx, fyBot - (curYmm + 8) * S, drawW, 8 * S, 0.65, '#111111', '#d9d9d9');
            curYmm += 8;
        }

        // Snijlijnen A-A (verticaal door vak 1) en B-B (horizontaal door laag 1) op het Vooraanzicht
        d.sectionCutV(fx + (shelfT + bayW * 0.5) * S, fyTop, fyBot, 'A');
        d.sectionCutH(firstLayerMidY, fx, fx + drawW, 'B');

        // Hoofdmaatlijnen Vooraanzicht
        d.dimH(fx + shelfT * S, fx + (outerW - shelfT) * S, fyTop - 6, fyTop, `${widthMm} (binnenmaat)`, true);
        d.dimH(fx, fx + drawW, fyTop - 13, fyTop, `${outerW} (buitenmaat)`, true);
        d.dimV(fyTop, fyBot, fx - 16, fx, String(totalH), true);

        // Helper voor exacte boogpoot / plint
        const drawSideBase = (originX, baseBotY, showSectionRails) => {
            if (isFloating || baseH <= 0) return;
            const inset = 22;
            const legD = depthMm - inset * 2;
            const legH = baseH - 4;
            const xLeft = originX + inset * S;
            const xRight = originX + (depthMm - inset) * S;
            const yTop = baseBotY - baseH * S;
            const yBot = baseBotY - 4 * S;

            if (isLowPlinth) {
                d.rect(xLeft, yTop, legD * S, legH * S, 0.65, '#111111', '#efefef');
            } else {
                const bridgeH = 48;
                const footW = 40;
                const innerTopX = 72;
                const r = 22;
                const pts = [];
                const px = (mm) => xLeft + mm * S;
                const py = (mm) => yTop + mm * S;

                pts.push([px(0), py(0)]);
                pts.push([px(legD), py(0)]);
                pts.push([px(legD), py(legH)]);
                pts.push([px(legD - footW), py(legH)]);
                const rCx = legD - innerTopX - r;
                const rCy = bridgeH + r;
                for (let k = 0; k <= 6; k++) {
                    const ang = (k / 6) * (Math.PI / 2);
                    pts.push([px(rCx + Math.cos(ang) * r), py(rCy - Math.sin(ang) * r)]);
                }
                const lCx = innerTopX + r;
                const lCy = bridgeH + r;
                for (let k = 0; k <= 6; k++) {
                    const ang = (Math.PI / 2) + (k / 6) * (Math.PI / 2);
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

            d.rect(originX + (inset + 12) * S, yBot, 16 * S, 4 * S, 0.4, '#111111', '#222222');
            d.rect(originX + (depthMm - inset - 28) * S, yBot, 16 * S, 4 * S, 0.4, '#111111', '#222222');
        };

        // ============================================================
        // 4. DOORSNEDE A-A (met detail-rondjes 1 & 2)
        // ============================================================
        const sx = fx + drawW + 18;
        const syTop = fyTop;
        const syBot = fyBot;

        d.text('DOORSNEDE A-A', sx, 14, { size: 8, bold: true });

        let sCurY = 0;
        if (!isFloating && baseH > 0) {
            drawSideBase(sx, syBot, true);
            d.dimH(sx, sx + 22 * S, syBot + 5, syBot, '22', false);
            d.dimH(sx + (depthMm - 22) * S, sx + drawD, syBot + 5, syBot, '22', false);
            sCurY += baseH;
        }

        const drawSectionShelf = (yBottomMm) => {
            const ry = syBot - (yBottomMm + shelfT) * S;
            d.rect(sx, ry, drawD, shelfT * S, 0.7, '#111111', '#f2f2f2');
            d.hatchRect(sx, ry, drawD, shelfT * S, 2.0);
        };
        drawSectionShelf(sCurY);
        sCurY += shelfT;

        let detail1Y = syTop + 10;
        let detail2Y = syTop + 10;

        layers.forEach((layer, li) => {
            const lh = Number(layer.height) || 270;
            const yTop = syBot - (sCurY + lh) * S;
            const yBot = syBot - sCurY * S;

            // Tussenschot (warmwit) achter 40mm railzone
            d.rect(sx + 40 * S, yTop, (depthMm - 40) * S, lh * S, 0.45, '#555555', '#fafafa');
            // 8mm achterwand in 5mm groef (12mm vanaf achterzijde)
            d.rect(sx + (depthMm - 20) * S, yTop - 5 * S, 8 * S, (lh + 10) * S, 0.55, '#111111', '#dddddd');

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
            // Kies de eerste tussenschijf (of bovenblad bij 1 laag) voor Detail 1 (rails) en Detail 2 (achterwand)
            if (li === 0) {
                detail1Y = syBot - (sCurY + shelfT / 2) * S;
                detail2Y = syBot - (sCurY + shelfT / 2) * S;
            }
            sCurY += shelfT;
        });

        if (hasTopOverlay) {
            const ry = syBot - (sCurY + 8) * S;
            d.rect(sx, ry, drawD, 8 * S, 0.65, '#111111', '#dcdcdc');
        }

        // Detail-rondjes (1) voor rails en (2) voor achterwand-groef op Doorsnede A-A
        d.detailCallout(sx + 24 * S, detail1Y, 4.5, sx - 5.5, detail1Y - 6, 1);
        d.detailCallout(sx + (depthMm - 14) * S, detail2Y, 4.0, sx + drawD + 5.5, detail2Y - 5, 2);

        d.dimH(sx, sx + 40 * S, syTop - 6, syTop, '40', true);
        d.dimH(sx, sx + drawD, syTop - 13, syTop, String(depthMm), true);

        // ============================================================
        // 4B. ZIJAANZICHT (rechts naast doorsnede A-A)
        // ============================================================
        const zx = sx + drawD + 14;
        const zyTop = fyTop;
        const zyBot = fyBot;

        d.text('ZIJAANZICHT', zx, 14, { size: 8, bold: true });

        let zCurY = 0;
        if (!isFloating && baseH > 0) {
            drawSideBase(zx, zyBot, false);
            zCurY += baseH;
        }
        d.rect(zx, zyBot - (zCurY + shelfT) * S, drawD, shelfT * S, 0.7, '#111111', '#e8e8e8');
        zCurY += shelfT;
        const zSideH = layers.reduce((s, l) => s + (Number(l.height) || 270), 0) + Math.max(0, layers.length - 1) * shelfT;
        d.rect(zx, zyBot - (zCurY + zSideH) * S, drawD, zSideH * S, 0.7, '#111111', '#f7f7f7');
        zCurY += zSideH;
        d.rect(zx, zyBot - (zCurY + shelfT) * S, drawD, shelfT * S, 0.7, '#111111', '#e8e8e8');
        zCurY += shelfT;
        if (hasTopOverlay) {
            d.rect(zx, zyBot - (zCurY + 8) * S, drawD, 8 * S, 0.65, '#111111', '#dcdcdc');
        }
        d.dimH(zx, zx + drawD, zyTop - 13, zyTop, String(depthMm), true);

        // ============================================================
        // 5. HORIZONTALE DOORSNEDE B-B (dicht onder het vooraanzicht)
        // ============================================================
        const bx = fx;
        const by = fyBot + 18;

        d.text('HORIZONTALE DOORSNEDE B-B', bx, by - 6.5, { size: 8, bold: true });

        // Buitencontour (boven = achterwand, onder = voorzijde met 2 sporen)
        d.rect(bx, by, drawW, drawD, 0.7, '#111111', '#ffffff');
        // Doorgesneden 19mm zijwanden (gearceerd!)
        d.rect(bx, by, shelfT * S, drawD, 0.7, '#111111', '#eeeeee');
        d.hatchRect(bx, by, shelfT * S, drawD, 2.0);
        d.rect(bx + (outerW - shelfT) * S, by, shelfT * S, drawD, 0.7, '#111111', '#eeeeee');
        d.hatchRect(bx + (outerW - shelfT) * S, by, shelfT * S, drawD, 2.0);

        // Doorgesneden 8mm achterwand (12mm vanaf achterrand)
        d.rect(bx + (shelfT - 5) * S, by + 12 * S, (widthMm + 10) * S, 8 * S, 0.5, '#111111', '#dddddd');

        // Doorgesneden 19mm tussenschotten (gearceerd!)
        for (let b = 1; b < bays; b++) {
            const divX = bx + (shelfT + b * bayW - shelfT / 2) * S;
            d.rect(divX, by, shelfT * S, (depthMm - 40) * S, 0.65, '#111111', '#f0f0f0');
            d.hatchRect(divX, by, shelfT * S, (depthMm - 40) * S, 2.0);
        }

        // Vakbreedtes onder Doorsnede B-B
        for (let b = 0; b < bays; b++) {
            const vx1 = bx + (shelfT + b * bayW) * S;
            const vx2 = bx + (shelfT + (b + 1) * bayW) * S;
            d.dimH(vx1, vx2, by + drawD + 6, by + drawD, String(Math.round(bayW)), false);
        }

        // 2 schuifsporen (onderste laag) aan voorzijde
        const baseLayerMods = layers[0]?.modules || [];
        const planPanels = computeLayerPanelPositions(baseLayerMods, widthMm);
        planPanels.forEach((p) => {
            const px = bx + (shelfT + p.x) * S;
            const py = by + (depthMm - (p.rail === 1 ? 20 : 37)) * S;
            d.rect(px, py, p.w * S, 8 * S, 0.65, '#111111', p.rail === 1 ? '#ffffff' : '#dddddd');
        });
        d.dimV(by, by + drawD, bx - 6, bx, String(depthMm), true);
        d.text('voorzijde (2 sporen)', bx + drawW + 2, by + drawD - 3, { size: 5.4, color: '#555555' });

        // ============================================================
        // 6. UITVERGROTE DETAIL-RONDJES 1 & 2 (schaal 1:2, onderin naast de onderhoek/logo)
        // ============================================================
        const DS = 0.5; // Schaal 1:2 (1mm echt = 0.5mm op A3)
        const isSingleLayer = layers.length === 1;
        const d1R = 29;
        const d2R = 29;
        // Als Doorsnede B-B hoog genoeg eindigt (< 214mm), zet beide detail-rondjes strak onderin naast de onderhoek;
        // bij een 4-laags kast waar B-B lager komt, schuif ze netjes rechts naast Doorsnede B-B boven de onderhoek.
        const placeDetailsBottom = (by + drawD + 10) < 216;
        const d1Cx = placeDetailsBottom ? 132 : 308;
        const d1Cy = placeDetailsBottom ? 254 : 196;
        const d2Cx = placeDetailsBottom ? 204 : 374;
        const d2Cy = placeDetailsBottom ? 254 : 196;

        // --- DETAIL 1 (1:2): Aluminium U-rails (tussenschijf bij >=2 lagen, of bovenblad bij 1 laag) ---
        d.circle(d1Cx, d1Cy, d1R, 0.85, '#c4161c', '#ffffff');
        d.circle(d1Cx - d1R + 5, d1Cy - d1R + 5, 3.5, 0.8, '#c4161c', '#c4161c');
        d.text('1', d1Cx - d1R + 4.0, d1Cy - d1R + 3.5, { size: 7, bold: true, color: '#ffffff' });
        d.text(isSingleLayer ? 'DETAIL 1 — BOVENBLAD RAILS (1:2)' : 'DETAIL 1 — RAILS (1:2)', d1Cx - (isSingleLayer ? 25 : 18), d1Cy - d1R - 4.8, { size: 6.8, bold: true, color: '#111111' });

        const d1X = d1Cx - 16;
        const d1Y = d1Cy - (shelfT * DS) / 2 - (isSingleLayer ? 4 : 0);
        const d1W = 46 * DS;
        const d1H = shelfT * DS;

        // 19mm schijf (gearceerd)
        d.rect(d1X, d1Y, d1W, d1H, 0.8, '#111111', '#f3f3f3');
        d.hatchRect(d1X, d1Y, d1W, d1H, 2.0);

        if (isSingleLayer) {
            // Bij 1 laag: bovenkant is het vlakke bovenblad (+ evt. 8mm HPL oplegblad)
            if (hasTopOverlay) {
                d.rect(d1X, d1Y - 8 * DS, d1W, 8 * DS, 0.7, '#111111', '#dcdcdc');
                d.dimV(d1Y - 8 * DS, d1Y, d1X - 3.5, d1X, '8', true);
            }
        } else {
            // Bij >=2 lagen: bovenste laag op tussenschijf -> 2× 12×6×1.5 alu U-profiel (2mm verzonken -> 4mm uitsteek)
            for (const ux of [10, 27]) {
                d.rect(d1X + ux * DS, d1Y - 4 * DS, 12 * DS, 6 * DS, 0.55, '#111111', '#cfd4d8');
                d.rect(d1X + (ux + 1.5) * DS, d1Y - 4 * DS, 9 * DS, 4.5 * DS, 0.4, '#111111', '#ffffff');
                d.rect(d1X + (ux + 2) * DS, d1Y - 22 * DS, 8 * DS, 22.5 * DS, 0.7, '#111111', ux === 10 ? '#eaeaea' : '#dcdcdc');
            }
            d.dimV(d1Y - 4 * DS, d1Y, d1X - 3.5, d1X, '4', true);
        }

        // Onderkant schijf (altijd aanwezig): 2× 12×10×1.5 alu U-profiel (6mm verzonken -> 4mm uitsteek) + 8mm panelen
        for (const ux of [10, 27]) {
            d.rect(d1X + ux * DS, d1Y + (shelfT - 6) * DS, 12 * DS, 10 * DS, 0.55, '#111111', '#cfd4d8');
            d.rect(d1X + (ux + 1.5) * DS, d1Y + (shelfT - 4.5) * DS, 9 * DS, 8.5 * DS, 0.4, '#111111', '#ffffff');
            d.rect(d1X + (ux + 2) * DS, d1Y + (shelfT - 2) * DS, 8 * DS, 22 * DS, 0.7, '#111111', ux === 10 ? '#eaeaea' : '#dcdcdc');
        }

        // Compacte CNC-maten in Detail 1
        d.dimH(d1X, d1X + 10 * DS, d1Y + d1H + 14, d1Y + d1H, '10', false);
        d.dimH(d1X + 22 * DS, d1X + 27 * DS, d1Y + d1H + 14, d1Y + d1H, '5', false);
        d.dimV(d1Y, d1Y + d1H, d1X + d1W + 3.5, d1X + d1W, String(shelfT), false);
        d.dimV(d1Y + d1H, d1Y + d1H + 4 * DS, d1X - 3.5, d1X, '4', true);

        // --- DETAIL 2 (1:2): 8mm Achterwand in 5mm CNC-groef op 12mm vanaf achterzijde ---
        d.circle(d2Cx, d2Cy, d2R, 0.85, '#c4161c', '#ffffff');
        d.circle(d2Cx - d2R + 5, d2Cy - d2R + 5, 3.5, 0.8, '#c4161c', '#c4161c');
        d.text('2', d2Cx - d2R + 4.0, d2Cy - d2R + 3.5, { size: 7, bold: true, color: '#ffffff' });
        d.text('DETAIL 2 — ACHTERWAND (1:2)', d2Cx - 22, d2Cy - d2R - 4.8, { size: 6.8, bold: true, color: '#111111' });

        const d2X = d2Cx - 12;
        const d2Y = d2Cy - (shelfT * DS) / 2 - (isSingleLayer ? 4 : 0);
        const d2W = 38 * DS;
        const d2H = shelfT * DS;

        // 19mm schijf (gearceerd)
        d.rect(d2X, d2Y, d2W, d2H, 0.8, '#111111', '#f3f3f3');
        d.hatchRect(d2X, d2Y, d2W, d2H, 2.0);

        const gStart = 17.5;
        if (isSingleLayer) {
            // Bij 1 laag: geen achterwand bovenop het bovenblad (+ evt. 8mm HPL oplegblad)
            if (hasTopOverlay) {
                d.rect(d2X, d2Y - 8 * DS, d2W, 8 * DS, 0.7, '#111111', '#dcdcdc');
            }
        } else {
            // Bij >=2 lagen: ook bovenop de tussenschijf de 8.5×5mm groef + 8mm achterwand
            d.rect(d2X + gStart * DS, d2Y, 8.5 * DS, 5 * DS, 0.55, '#111111', '#ffffff');
            d.rect(d2X + (gStart + 0.25) * DS, d2Y - 19 * DS, 8 * DS, 23.5 * DS, 0.7, '#111111', '#e6e4de');
        }
        // Onderkant schijf (altijd aanwezig): 8.5×5mm groef + 8mm warmwitte achterwand
        d.rect(d2X + gStart * DS, d2Y + (shelfT - 5) * DS, 8.5 * DS, 5 * DS, 0.55, '#111111', '#ffffff');
        d.rect(d2X + (gStart + 0.25) * DS, d2Y + (shelfT - 4.5) * DS, 8 * DS, 23.5 * DS, 0.7, '#111111', '#e6e4de');

        d.dimH(d2X + 26 * DS, d2X + d2W, d2Y + d2H + 12, d2Y + d2H, '12', false);
        d.dimH(d2X + gStart * DS, d2X + 26 * DS, d2Y + d2H + 12, d2Y + d2H, '8.5', false);
        d.dimV(d2Y + (shelfT - 5) * DS, d2Y + d2H, d2X + d2W + 3.5, d2X + d2W, '5', false);
        d.dimV(d2Y, d2Y + d2H, d2X - 3.5, d2X, String(shelfT), true);

        // ============================================================
        // 7. ONDERHOEK / TITLE BLOCK (rechtsonder, met SVG-logo)
        // ============================================================
        const cutRows = buildCutListRows(model);
        const tbW = 162;
        const tbH = 52;
        const tbX = PAGE_W_MM - M - tbW;
        const tbY = PAGE_H_MM - M - tbH;

        d.rect(tbX, tbY, tbW, tbH, 1.2, '#111111', '#ffffff');
        d.line(tbX, tbY + 15, tbX + tbW, tbY + 15, 0.75, '#111111');
        d.line(tbX, tbY + 28, tbX + tbW, tbY + 28, 0.5, '#111111');
        d.line(tbX, tbY + 40, tbX + tbW, tbY + 40, 0.5, '#111111');
        d.line(tbX + 98, tbY, tbX + 98, tbY + tbH, 0.6, '#111111');
        d.line(tbX + 130, tbY + 15, tbX + 130, tbY + tbH, 0.5, '#111111');

        const today = new Date().toISOString().slice(0, 10);
        const drawingNo = `TD-S01-${widthMm}x${totalH}`;
        const frameDesc = model.shelfColor?.finish === '3ply'
            ? `3-laags vuren ${shelfT}mm`
            : `Valchromat ${shelfT}mm · ${model.shelfColor?.name || 'crèmewit'}`;
        const baseDesc = isFloating
            ? 'Hangend (wandmontage)'
            : isLowPlinth
                ? `Plint 60mm (${legCount} dragers, 22mm terug)`
                : `Boogpoten 180mm (${legCount} dragers + langsregels)`;
        const topDesc = hasTopOverlay
            ? `8mm HPL oplegblad (${model.topPanel.name || ''})`
            : 'Standaard (gelijk aan frame)';

        const extraImages = [];
        if (logoDataUrl) {
            extraImages.push({
                image: logoDataUrl,
                width: 36 * MM,
                absolutePosition: { x: (tbX + 3) * MM, y: (tbY + 2.6) * MM }
            });
            d.text('SYSTEM 01 · WERKTEKENING', tbX + 43, tbY + 5.8, { size: 7.2, bold: true, color: '#222222' });
        } else {
            d.text('TRIPLE DESIGN  ·  SYSTEM 01', tbX + 3, tbY + 2.8, { size: 9.5, bold: true });
            d.text('TECHNISCHE WERKTEKENING / PRODUCTIE', tbX + 3, tbY + 9.0, { size: 6.2, color: '#555555' });
        }

        d.text('TEK. NR.', tbX + 100, tbY + 2.2, { size: 5.2, color: '#666666' });
        d.text(drawingNo, tbX + 100, tbY + 7.0, { size: 7.5, bold: true });

        d.text('ROMPMATERIAAL', tbX + 3, tbY + 16.5, { size: 5.2, color: '#666666' });
        d.text(frameDesc, tbX + 3, tbY + 21.0, { size: 7.2, bold: true });

        d.text('SCHAAL', tbX + 100, tbY + 16.5, { size: 5.2, color: '#666666' });
        d.text(`1:${scaleDenom} / 1:2`, tbX + 100, tbY + 21.0, { size: 7.2, bold: true });

        d.text('FORMAAT', tbX + 132, tbY + 16.5, { size: 5.2, color: '#666666' });
        d.text('A3 (mm)', tbX + 132, tbY + 21.0, { size: 7.2, bold: true });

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
        d.text('1 / 3', tbX + 132, tbY + 46.0, { size: 6.8 });

        // ============================================================
        // 8. BLAD 2 (APARTE A4 STAAND): ZAAGLIJST / STUKLIJST
        // ============================================================
        const page2Header = logoDataUrl
            ? {
                pageBreak: 'before',
                pageSize: 'A4',
                pageOrientation: 'portrait',
                margin: [34, 30, 34, 10],
                columns: [
                    { image: logoDataUrl, width: 115 },
                    {
                        stack: [
                            { text: 'SYSTEM 01 — ZAAGLIJST & STUKLIJST', fontSize: 11, bold: true, alignment: 'right' },
                            { text: `${drawingNo}  (${today})  ·  Blad 2 / 3`, fontSize: 8.5, color: '#555555', alignment: 'right', margin: [0, 2, 0, 0] }
                        ]
                    }
                ]
            }
            : {
                text: `TRIPLE DESIGN · SYSTEM 01 — ZAAGLIJST & STUKLIJST (${drawingNo})  ·  Blad 2 / 3`,
                fontSize: 12,
                bold: true,
                pageBreak: 'before',
                pageSize: 'A4',
                pageOrientation: 'portrait',
                margin: [34, 34, 34, 12]
            };

        const page2Content = [
            page2Header,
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
                text: 'Productie-aantekeningen:\n• Constructie romp: boven- en onderblad lopen door over de volle breedte; de 2 zijwanden lopen uit één stuk daartussen, en alle tussenschijven vallen tussen de zijwanden.\n• Railgroeven boven (onderkant schijf): 2× CNC-groef 12 × 6 mm (op 10 mm en 27 mm vanaf voorzijde, 5 mm zichtbare plaat ertussen) t.b.v. alu U-profiel 12×10×1,5 mm -> steekt 4 mm uit. Op tussenschijven doorlopend frezen; in het bovenblad blind stoppen 19 mm voor de zijkanten.\n• Railgroeven onder (bovenkant schijf): 2× CNC-groef 12 × 2 mm t.b.v. alu U-profiel 12×6×1,5 mm -> steekt 4 mm uit. Massieve kern tussenschijf = 11 mm.\n• Achterwand-groef (Detail 2): 8,5 × 5 mm op 12 mm vanaf achterzijde t.b.v. 8 mm warmwitte achterwand.\n• Schuifpanelen: 8 mm tweezijdig HPL op MDF (binnenmaat U-profiel = 9 mm) met 1 centraal CNC-vingergat Ø 25 mm.',
                fontSize: 7.5,
                color: '#444444',
                lineHeight: 1.35,
                margin: [34, 4, 34, 20]
            }
        ];

        // ============================================================
        // 9. BLAD 3 (A3 LIGGEND): CNC ONDERDELENTEKENING (ELKE PLAAT MET GLEUVEN & GATEN)
        // ============================================================
        const p3 = makeDrawingCtx();
        // Strak kader 1 cm vanaf rand
        p3.rect(M, M, PAGE_W_MM - M * 2, PAGE_H_MM - M * 2, 1.8, '#111111');
        p3.text('CNC ONDERDELENBLAD — PLAATBEWERKINGEN, GLEUVEN & BORINGEN (maten in mm)', 18, 14, { size: 9, bold: true });

        // Uniforme schaal voor de grote horizontale schijven (zodat 2438mm altijd ruim binnen ~195mm past -> 1:14 of 1:10)
        const cncShelfScale = outerW > 1800 ? (1 / 14) : (1 / 10);
        const cncShelfDenom = outerW > 1800 ? 14 : 10;

        // Helper om 1 horizontale schijf (bovenblad / onderblad / tussenschijf) met alle CNC-groeven & boringen te tekenen
        const drawCncHorizontalBoard = (x0, y0, boardW, titleStr, subtitleStr, blindEnds, grooveDepthLabel) => {
            const bw = boardW * cncShelfScale;
            const bd = depthMm * cncShelfScale;
            p3.text(titleStr, x0, y0 - 7.5, { size: 7.2, bold: true });
            p3.text(subtitleStr, x0, y0 - 3.6, { size: 5.5, color: '#555555' });

            // Plaatcontour (boven = achterzijde, onder = voorzijde)
            p3.rect(x0, y0, bw, bd, 0.9, '#111111', '#ffffff');

            const insetX = blindEnds ? shelfT : 0;
            const grooveLen = boardW - insetX * 2;
            const gx = x0 + insetX * cncShelfScale;
            const gw = grooveLen * cncShelfScale;

            // Achterwand-groef (8.5 × 5 mm op 12 mm vanaf achterrand = bovenkant)
            const backGy = y0 + 12 * cncShelfScale;
            p3.rect(gx, backGy, gw, 8.5 * cncShelfScale, 0.5, '#1a5fb4', '#dbe8f9');

            // 2× Railgroeven (12 mm breed op 10 mm en 27 mm vanaf voorrand = onderkant)
            const r1y = y0 + (depthMm - 22) * cncShelfScale; // 10..22mm vanaf voorrand
            const r0y = y0 + (depthMm - 39) * cncShelfScale; // 27..39mm vanaf voorrand
            p3.rect(gx, r1y, gw, 12 * cncShelfScale, 0.55, '#c4161c', '#fde2e2');
            p3.rect(gx, r0y, gw, 12 * cncShelfScale, 0.55, '#c4161c', '#fde2e2');

            // Verbindingsboringen Ø8×12mm (zijwanden als blindEnds, plus elk tussenschot)
            const drillXsMm = [];
            if (blindEnds) {
                drillXsMm.push(shelfT / 2, boardW - shelfT / 2);
            }
            for (let b = 1; b < bays; b++) {
                drillXsMm.push((blindEnds ? shelfT : 0) + b * bayW);
            }
            const drillYsMm = [65, Math.round(depthMm * 0.52), depthMm - 55];
            for (const dxMm of drillXsMm) {
                for (const dyMm of drillYsMm) {
                    const cx = x0 + dxMm * cncShelfScale;
                    const cy = y0 + dyMm * cncShelfScale;
                    p3.circle(cx, cy, 1.0, 0.55, '#1e7e34', '#d8f3dc');
                    p3.line(cx - 1.5, cy, cx + 1.5, cy, 0.3, '#1e7e34');
                    p3.line(cx, cy - 1.5, cx, cy + 1.5, 0.3, '#1e7e34');
                }
            }

            // Maatvoering
            p3.dimH(x0, x0 + bw, y0 + bd + 5.5, y0 + bd, `${boardW} mm`, false);
            p3.dimV(y0, y0 + bd, x0 - 5.5, x0, String(depthMm), true);
            p3.text(`voorzijde · 2× groef ${grooveDepthLabel} (op 10 & 27mm)`, x0 + bw + 2.5, y0 + bd - 4, { size: 5.2, color: '#c4161c' });
            p3.text('achterzijde · groef 8,5×5mm (op 12mm)', x0 + bw + 2.5, y0 + 1.5, { size: 5.2, color: '#1a5fb4' });
            if (blindEnds) {
                p3.text(`blind stoppen: ${shelfT}mm vrij van rand`, x0 + bw + 2.5, y0 + bd / 2 - 1, { size: 5.0, color: '#555555' });
            } else {
                p3.text('doorlopend frezen (rand tot rand)', x0 + bw + 2.5, y0 + bd / 2 - 1, { size: 5.0, color: '#555555' });
            }
        };

        // Linkerkolom Blad 3: Bovenblad, Onderblad en (indien >1 laag) Tussenschijf
        const col1X = 24;
        drawCncHorizontalBoard(
            col1X, 34, outerW,
            `1. BOVENBLAD (1×)  —  ${outerW} × ${depthMm} × ${shelfT} mm  (1:${cncShelfDenom})`,
            'Onderzijde gezien · 2× railgroef 12×6mm + achtergroef 8,5×5mm (blind gestopt op 19mm)',
            true, '12×6mm'
        );
        drawCncHorizontalBoard(
            col1X, 94, outerW,
            `2. ONDERBLAD (1×)  —  ${outerW} × ${depthMm} × ${shelfT} mm  (1:${cncShelfDenom})`,
            'Bovenzijde gezien · 2× railgroef 12×2mm + achtergroef 8,5×5mm (blind gestopt op 19mm)',
            true, '12×2mm'
        );
        if (layers.length > 1) {
            drawCncHorizontalBoard(
                col1X, 154, widthMm,
                `3. TUSSENSCHIJF (${layers.length - 1}×)  —  ${widthMm} × ${depthMm} × ${shelfT} mm  (1:${cncShelfDenom})`,
                'Tweezijdig · onder: 2× 12×6mm | boven: 2× 12×2mm | kern 11mm (doorlopend frezen)',
                false, '12×6 / 12×2'
            );
        }

        // Linksonder Blad 3: SCHUIFPANELEN 8mm (alle unieke standaardmaten met centraal Ø25mm CNC-vingergat)
        const uniquePanels = [];
        const seenPanel = new Set();
        layers.forEach((l) => {
            const ph = (Number(l.height) || 270) + 2;
            (l.modules || []).forEach((m) => {
                const pw = Number(m.width) || 470;
                const k = `${pw}x${ph}`;
                if (!seenPanel.has(k)) {
                    seenPanel.add(k);
                    uniquePanels.push({ w: pw, h: ph, count: 0 });
                }
            });
        });
        layers.forEach((l) => {
            const ph = (Number(l.height) || 270) + 2;
            (l.modules || []).forEach((m) => {
                const pw = Number(m.width) || 470;
                const item = uniquePanels.find((u) => u.w === pw && u.h === ph);
                if (item) item.count += 1;
            });
        });

        const panY0 = 222;
        const panGapMm = 8;
        const sumPanelW = uniquePanels.reduce((s, u) => s + u.w, 0);
        const maxPanSpanMm = 212 - Math.max(0, uniquePanels.length - 1) * panGapMm;
        const panScale = sumPanelW > 0 ? Math.min(1 / 12, maxPanSpanMm / sumPanelW) : (1 / 12);
        const panDenom = Math.round(1 / panScale);
        p3.text(`4. SCHUIFPANELEN 8 mm (HPL op MDF) — CENTRAAL VINGERGAT Ø 25 mm (schaal 1:${panDenom})`, col1X, panY0 - 8, { size: 7.2, bold: true });
        let panCursorX = col1X;
        uniquePanels.forEach((up) => {
            const pw = up.w * panScale;
            const ph = up.h * panScale;
            p3.rect(panCursorX, panY0, pw, ph, 0.85, '#111111', '#fafafa');
            // Hartlijnen + Ø 25mm doorlopend CNC-vingergat
            const hcx = panCursorX + pw / 2;
            const hcy = panY0 + ph / 2;
            p3.line(panCursorX - 1.8, hcy, panCursorX + pw + 1.8, hcy, 0.3, '#888888', { length: 2.5, space: 1.5 });
            p3.line(hcx, panY0 - 1.8, hcx, panY0 + ph + 1.8, 0.3, '#888888', { length: 2.5, space: 1.5 });
            p3.circle(hcx, hcy, 12.5 * panScale, 0.7, '#1e7e34', '#d8f3dc');
            p3.text(`${up.count}× ${up.w}×${up.h}`, panCursorX, panY0 + ph + 2.5, { size: 5.5, bold: true });
            p3.text('Ø25 (hart)', panCursorX, panY0 + ph + 6.5, { size: 4.8, color: '#1e7e34' });
            panCursorX += pw + panGapMm;
        });

        // Rechterkolom Blad 3: DOORLOPENDE ZIJWAND, TUSSENSCHOT & CNC BOOGPOOT
        const col2X = 268;
        const sidePanelTotalH = layers.reduce((s, l) => s + (Number(l.height) || 270), 0) + Math.max(0, layers.length - 1) * shelfT;
        const sideS = sidePanelTotalH > 1200 ? (1 / 15) : (1 / 10);
        const sideDenom = sidePanelTotalH > 1200 ? 15 : 10;

        // 5. Doorlopende zijwand (binnenzijde gezien)
        const swW = depthMm * sideS;
        const swH = sidePanelTotalH * sideS;
        const swY = 34;
        p3.text(`5. ZIJWAND (2×)  1:${sideDenom}`, col2X, swY - 7.5, { size: 7.2, bold: true });
        p3.text(`${depthMm} × ${sidePanelTotalH} × ${shelfT} mm`, col2X, swY - 3.6, { size: 5.5, color: '#555555' });
        p3.rect(col2X, swY, swW, swH, 0.9, '#111111', '#ffffff');
        // Verticale achterwand-groef 8.5×5mm op 12mm vanaf achterzijde (rechts)
        p3.rect(col2X + (depthMm - 20.5) * sideS, swY, 8.5 * sideS, swH, 0.5, '#1a5fb4', '#dbe8f9');
        // Boorrijen voor tussenschijven
        let accH = 0;
        for (let li = 0; li < layers.length - 1; li++) {
            accH += (Number(layers[li].height) || 270) + shelfT / 2;
            const byPos = swY + swH - accH * sideS;
            for (const dxMm of [65, Math.round(depthMm * 0.52), depthMm - 55]) {
                const cx = col2X + dxMm * sideS;
                p3.circle(cx, byPos, 0.9, 0.5, '#1e7e34', '#d8f3dc');
            }
            accH += shelfT / 2;
        }
        p3.dimH(col2X, col2X + swW, swY + swH + 5, swY + swH, String(depthMm), false);
        p3.dimV(swY, swY + swH, col2X - 5, col2X, String(sidePanelTotalH), true);

        // 6. Tussenschot (rechts naast zijwand)
        const divX0 = col2X + swW + 16;
        const divD = depthMm - 40;
        const uniqueLayerHeights = [...new Set(layers.map((l) => Number(l.height) || 270))];
        const firstH = uniqueLayerHeights[0];
        const divS = 1 / 10;
        const dvW = divD * divS;
        const dvH = firstH * divS;
        const divHeightLabel = uniqueLayerHeights.join(' / ');
        p3.text('6. TUSSENSCHOT (1:10)', divX0, swY - 7.5, { size: 7.2, bold: true });
        p3.text(`${divD} × ${divHeightLabel} × ${shelfT} mm (warmwit)`, divX0, swY - 3.6, { size: 5.5, color: '#555555' });
        p3.rect(divX0, swY, dvW, dvH, 0.9, '#111111', '#ffffff');
        // Tweezijdige achterwand-groef 8.5×5mm op 12mm vanaf achterzijde
        p3.rect(divX0 + (divD - 20.5) * divS, swY, 8.5 * divS, dvH, 0.5, '#1a5fb4', '#dbe8f9');
        p3.dimH(divX0, divX0 + dvW, swY + dvH + 5, swY + dvH, String(divD), false);
        p3.dimV(swY, swY + dvH, divX0 + dvW + 4.5, divX0 + dvW, String(firstH), false);

        // 7. CNC Boogpoot / Plintdrager (onder het tussenschot, schaal 1:6 -> ruim binnen rechterkader)
        if (!isFloating && baseH > 0) {
            const legY0 = swY + Math.max(dvH, 36) + 22;
            const legS = 1 / 6; // Schaal 1:6 -> 341mm = 56.8mm breed, 176mm = 29.3mm hoog
            const legD = depthMm - 44;
            const legH = baseH - 4;
            const lW = legD * legS;
            const lH = legH * legS;
            p3.text(`7. ${isLowPlinth ? 'PLINTDRAGER' : 'CNC BOOGPOOT'} (${legCount}×)  1:6`, divX0, legY0 - 7.5, { size: 7.2, bold: true });
            p3.text(`${legD} × ${legH} × ${shelfT} mm · ${isLowPlinth ? 'rechthoekig' : 'brug 48, voet 40, R22'}`, divX0, legY0 - 3.6, { size: 5.5, color: '#555555' });

            if (isLowPlinth) {
                p3.rect(divX0, legY0, lW, lH, 0.9, '#111111', '#f7f7f7');
            } else {
                const bridgeH = 48, footW = 40, innerTopX = 72, r = 22;
                const pts = [];
                const lx = (mm) => divX0 + mm * legS;
                const ly = (mm) => legY0 + mm * legS;
                pts.push([lx(0), ly(0)], [lx(legD), ly(0)], [lx(legD), ly(legH)], [lx(legD - footW), ly(legH)]);
                const rCx = legD - innerTopX - r, rCy = bridgeH + r;
                for (let k = 0; k <= 8; k++) {
                    const ang = (k / 8) * (Math.PI / 2);
                    pts.push([lx(rCx + Math.cos(ang) * r), ly(rCy - Math.sin(ang) * r)]);
                }
                const lCx = innerTopX + r, lCy = bridgeH + r;
                for (let k = 0; k <= 8; k++) {
                    const ang = (Math.PI / 2) + (k / 8) * (Math.PI / 2);
                    pts.push([lx(lCx + Math.cos(ang) * r), ly(lCy - Math.sin(ang) * r)]);
                }
                pts.push([lx(footW), ly(legH)], [lx(0), ly(legH)]);
                p3.polygon(pts, 0.9, '#111111', '#f7f7f7');
                p3.dimV(legY0, legY0 + bridgeH * legS, divX0 - 4.5, divX0, '48', true);
                p3.dimH(divX0, divX0 + footW * legS, legY0 + lH + 5, legY0 + lH, '40', false);
            }
            p3.dimH(divX0, divX0 + lW, legY0 + lH + 12, legY0 + lH, String(legD), false);
            p3.dimV(legY0, legY0 + lH, divX0 + lW + 4.5, divX0 + lW, String(legH), false);
        }

        // CNC Legenda + compacte onderhoek rechtsonder op Blad 3
        const legBoxX = 248;
        const legBoxY = 235;
        p3.rect(legBoxX, legBoxY, 162, 52, 1.1, '#111111', '#ffffff');
        p3.line(legBoxX, legBoxY + 26, legBoxX + 162, legBoxY + 26, 0.6, '#111111');
        p3.text('LEGENDA CNC-BEWERKINGEN', legBoxX + 3, legBoxY + 2.5, { size: 6.5, bold: true });
        p3.rect(legBoxX + 3, legBoxY + 8.5, 6, 3.2, 0.5, '#c4161c', '#fde2e2');
        p3.text('Railgroef 12×6mm (onder) / 12×2mm (boven)', legBoxX + 11, legBoxY + 8.4, { size: 5.8 });
        p3.rect(legBoxX + 3, legBoxY + 14.0, 6, 3.2, 0.5, '#1a5fb4', '#dbe8f9');
        p3.text('Achterwand-groef 8,5×5mm (op 12mm van achterrand)', legBoxX + 11, legBoxY + 13.9, { size: 5.8 });
        p3.circle(legBoxX + 6, legBoxY + 21.0, 1.6, 0.6, '#1e7e34', '#d8f3dc');
        p3.text('Boring Ø8×12mm (deuvel/Cabineo) & Ø25mm vingergat (door)', legBoxX + 11, legBoxY + 19.6, { size: 5.8 });

        p3.text(`TRIPLE DESIGN · SYSTEM 01 — CNC ONDERDELENBLAD`, legBoxX + 3, legBoxY + 29, { size: 7.5, bold: true });
        p3.text(`${drawingNo}  |  Buitenmaat: ${outerW}×${totalH}×${depthMm} mm  |  ${frameDesc}`, legBoxX + 3, legBoxY + 36, { size: 6.2, color: '#333333' });
        p3.text(`Datum: ${today}   ·   Alle maten in mm   ·   BLAD 3 / 3`, legBoxX + 3, legBoxY + 43.5, { size: 6.2, bold: true });

        const page3Content = [
            {
                pageBreak: 'before',
                pageSize: 'A3',
                pageOrientation: 'landscape',
                canvas: p3.canvas
            },
            ...p3.texts
        ];

        const docDefinition = {
            pageSize: 'A3',
            pageOrientation: 'landscape',
            pageMargins: [0, 0, 0, 0],
            content: [
                { canvas: d.canvas },
                ...d.texts,
                ...extraImages,
                ...page2Content,
                ...page3Content
            ],
            defaultStyle: {
                font: 'Roboto',
                fontSize: 7
            }
        };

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

    window.downloadTechnicalDrawing = async function () {
        const model = window.FEATUREDMODEL || (typeof FEATUREDMODEL !== 'undefined' ? FEATUREDMODEL : null);
        if (!model) {
            alert('Geen kastconfiguratie gevonden.');
            return;
        }
        try {
            const logoDataUrl = await loadBrandLogoDataUrl();
            generateTechnicalDrawingPdf(model, logoDataUrl);
        } catch (err) {
            console.error('Fout bij genereren A3 werktekening:', err);
            alert('Kon de A3 technische tekening niet genereren. Bekijk de console voor details.');
        }
    };
})();
