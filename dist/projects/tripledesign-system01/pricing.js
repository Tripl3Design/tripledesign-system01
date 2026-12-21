// Global variables to store current state
let currentModel = {};
let currentTotalPrice = "0";

function getSystem01HeightMm(model) {
    const baseH = model.floating ? 0 : (model.baseType === 'low' ? 60 : 180);
    const shelfT = Number(model.shelfThickness ?? 19);
    const layers = Array.isArray(model.layers) ? model.layers : [];
    const layersH = layers.reduce((sum, l) => sum + (Number(l.height) || 270), 0);
    const shelfCount = layers.length + 1;
    const topOverlayH = model?.topPanel?.enabled ? 8 : 0;
    return baseH + shelfCount * shelfT + layersH + topOverlayH;
}

function pricing(model) {
    let totalPrice = 0;

    const widthMm = Number(model.width) || 1500;
    const layers = Array.isArray(model.layers) ? model.layers : [];

    // Onderstel / wandmontage basisprijs (100% CNC uit hetzelfde 19mm framemateriaal)
    totalPrice += model.floating ? 60 : (model.baseType === 'high' ? 95 : 85);

    // Horizontale schijven: €45 per strekkende meter
    const shelfCount = layers.length + 1;
    totalPrice += shelfCount * (widthMm / 1000) * 45;

    // Optioneel slijtvast HPL bovenblad (+€95)
    if (model.topPanel && model.topPanel.enabled) {
        totalPrice += 95;
    }

    // Adaptieve vakken (max 600 mm overspanning) & standaard schuifpanelen (320 / 470 / 620 mm)
    const heightFactorMap = { 180: 0.8, 270: 1.0, 360: 1.25 };
    const widthBaseMap = { 320: 85, 470: 105, 620: 125 };
    const typeSurchargeMap = { open: 0, sliding: 25, door: 45, drawer: 75 };

    for (const layer of layers) {
        const hFactor = heightFactorMap[Number(layer.height)] ?? 1.0;
        for (const mod of layer.modules || []) {
            const wBase = widthBaseMap[Number(mod.width)] ?? Math.round(45 + (Number(mod.width) || 470) * (80 / 620));
            const tExtra = typeSurchargeMap[mod.type] ?? 0;
            const extraDrawers =
                mod.type === 'drawer'
                    ? (mod.drawerLayout === '3-equal' ? 2 : (mod.drawerLayout === '2-equal' || mod.drawerLayout === '2-asym' ? 1 : 0))
                    : 0;
            const specialExtra = mod.type !== 'open' && mod.frontColor?.material === 'special' ? 45 : 0;
            totalPrice += Math.round(wBase * hFactor + tExtra + extraDrawers * 55 + specialExtra);
        }
    }

    // Circulaire restpartij-korting (€15 korting per schuifpaneel uit beschikbare reststukken)
    const remnantStats = typeof window.getCabinetRemnantStats === 'function'
        ? window.getCabinetRemnantStats(model)
        : { remnantPanels: 0, totalPanels: 0, discount: 0 };
    totalPrice = Math.max(0, totalPrice - remnantStats.discount);

    if (isNaN(totalPrice)) {
        console.error("Fout: Prijsberekening resulteerde in NaN.", model);
        totalPrice = 0;
    }

    currentModel = model;
    currentTotalPrice = totalPrice.toFixed(0);

    const addToCartButton = document.getElementById('add-to-cart-button');
    if (addToCartButton) {
        addToCartButton.onclick = handleAddToCartClickTest;
    }

    const priceElement = document.querySelector('.productInfoPrice');
    if (priceElement) {
        let priceHTML;
        if (windowHeight > windowWidth && (uap.getDevice().type === 'mobile' || uap.getDevice().type === 'tablet' || uap.getDevice().withFeatureCheck().type === 'tablet')) {
            priceHTML = `
                <div>
                    <span>bestel &nbsp;&nbsp;</span>
                    <span class="original-price-mobile">€ ${totalPrice.toFixed(0)},-&nbsp;&nbsp;</span>
                </div>
            `;
        } else {
            const discountNote = remnantStats.discount > 0
                ? `<div style="font-size: 11px; color: #2e6b47; font-weight: 500;">Incl. € ${remnantStats.discount},- restpartij-korting (${remnantStats.remnantPanels} panelen)</div>`
                : '';
            priceHTML = `
                <div class="h5 fw-bold m-0">
                    <span class="original-price" style="color: black;">€ ${totalPrice.toFixed(0)},-</span>
                    ${discountNote}
                </div>
            `;
        }
        priceElement.innerHTML = priceHTML;
    }
}

async function handleAddToCartClickTest() {
    const loader = document.getElementById("loader");
    if (loader) loader.style.display = "flex";

    let screenshot = null;
    if (window.mainModule && typeof window.mainModule.captureScreenshot === 'function') {
        const { dataURL } = window.mainModule.captureScreenshot();
        screenshot = dataURL;
    }

    let configUrl = null;
    let fsid = null;
    if (typeof window.saveConfiguration === 'function') {
        configUrl = await window.saveConfiguration(currentModel);
        if (configUrl) {
            try {
                const url = new URL(configUrl);
                fsid = url.searchParams.get("fsid");
            } catch (e) {
                console.error("Kon fsid niet uit de configuratie-URL halen:", e);
            }
        }
    }

    let pdfDataUrl = null;
    if (fsid && screenshot && typeof generatePdfDataUrl === 'function') {
        pdfDataUrl = await generatePdfDataUrl(currentModel, screenshot, title, fsid);
    }

    startOrderCheckout(currentModel, currentTotalPrice, screenshot, configUrl, pdfDataUrl);
}

function flattenConfigForOrder(model) {
    const flatConfig = {};
    const totalH = getSystem01HeightMm(model);

    flatConfig['Systeem'] = 'Schuifpanelen (2-rail)';
    flatConfig['Breedte'] = `${model.width} mm`;
    flatConfig['Hoogte'] = `${totalH} mm`;
    flatConfig['Diepte'] = `${model.depth} mm`;
    const shelfCount = (model.layers?.length || 0) + 1;
    const widthMm = Number(model.width) || 1620;
    const bayCount = Math.max(2, Math.ceil(widthMm / 600));
    const bayW = Math.round(widthMm / bayCount);
    const is3Ply = model.shelfColor?.finish === '3ply';
    flatConfig['Frame'] = `${is3Ply ? '19 mm 3-laags vuren' : '19 mm Valchromat'} · incl. ${bayCount - 1} tussenschot(ten) per laag (${bayCount} vakken à ${bayW} mm) · ${model.shelfColor?.name || 'crèmewit'}`;
    if (model.topPanel?.enabled) {
        flatConfig['Bovenblad'] = `8 mm los HPL oplegblad (uitwisselbaar) · ${model.topPanel.name || 'gekozen kleur'}`;
    }
    const legCount = widthMm > 1400 ? 3 : 2;
    flatConfig['Onderstel'] = model.floating
        ? 'Hangend (wandmontage)'
        : model.baseType === 'low'
            ? `Lage dichte plint in framemateriaal (60 mm, ${legCount} dragers)`
            : `Open 180 mm onderstel met boogpoten (${legCount} dragers + langsregels)`;
    const matLabels = { fenix: 'FENIX NTM', arpa: 'Arpa HPL', pfleiderer: 'Pfleiderer XTreme Matt', gloss: 'Hoogglans HPL', special: 'Special' };
    const usedMats = new Set();
    (model.layers || []).forEach((l) => (l.modules || []).forEach((m) => {
        if (m.type !== 'open') usedMats.add(matLabels[m.frontColor?.material] || matLabels[model.frontMaterial] || 'FENIX NTM');
    }));
    flatConfig['Materialen frontjes'] = usedMats.size ? Array.from(usedMats).join(', ') : (matLabels[model.frontMaterial] || 'FENIX NTM');
    const rStats = typeof window.getCabinetRemnantStats === 'function' ? window.getCabinetRemnantStats(model) : null;
    if (rStats && rStats.remnantPanels > 0) {
        flatConfig['Circulair (restpartij)'] = `${rStats.remnantPanels}/${rStats.totalPanels} frontjes uit restpartij (-€ ${rStats.discount},-)`;
    }
    flatConfig['Aantal lagen'] = `${model.layers?.length || 0}`;

    (model.layers || []).forEach((layer, idx) => {
        const modsText = (layer.modules || [])
            .map((m) => {
                const matPrefix = m.frontColor?.material ? `${m.frontColor.material} · ` : '';
                const colorNl = m.frontColor?.name ? ` (${matPrefix}${m.frontColor.name})` : '';
                const typeNl =
                    m.type === 'door'
                        ? (Number(m.width) >= 600 ? 'Dubbele deur' : 'Deur')
                        : m.type === 'drawer'
                            ? (m.drawerLayout === '3-equal' ? '3 lades' : m.drawerLayout === '2-asym' ? '2 lades (hoog/laag)' : m.drawerLayout === '2-equal' ? '2 lades' : 'Lade')
                            : 'Schuifpaneel';
                return `${typeNl} ${m.width}mm${colorNl}`;
            })
            .join(', ');
        flatConfig[`Laag ${idx + 1} (${layer.height} mm)`] = modsText || 'Leeg';
    });

    return flatConfig;
}

// Klaar voor toekomstige Mollie betaalintegratie via Firebase Cloud Functions
async function startOrderCheckout(config, price, image, configUrl, pdf) {
    const loader = document.getElementById("loader");
    const displayConfig = flattenConfigForOrder(config);
    console.log("System01 besteloverzicht (klaar voor Mollie):", { price, config: displayConfig, configUrl, hasImage: Boolean(image), hasPdf: Boolean(pdf) });
    if (loader) loader.style.display = "none";
    alert("Online afrekenen via Mollie wordt binnenkort toegevoegd. Je kunt je ontwerp alvast opslaan als PDF of delen via WhatsApp/QR.");
}
