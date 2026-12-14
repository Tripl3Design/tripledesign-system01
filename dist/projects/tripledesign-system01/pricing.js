// Global variables to store current state
let currentModel = {};
let currentTotalPrice = "0";

function getSystem01HeightMm(model) {
    const plinth = model.floating ? 0 : Number(model.plinthHeight ?? 40);
    const shelfT = Number(model.shelfThickness ?? 18);
    const layers = Array.isArray(model.layers) ? model.layers : [];
    const layersH = layers.reduce((sum, l) => sum + (Number(l.height) || 270), 0);
    const shelfCount = layers.length + 1;
    return plinth + shelfCount * shelfT + layersH;
}

function pricing(model) {
    let totalPrice = 0;

    const widthMm = Number(model.width) || 1500;
    const layers = Array.isArray(model.layers) ? model.layers : [];

    // Onderstel / pootjes basisprijs
    totalPrice += 60;

    // Horizontale 12mm schijven (met of zonder tussenschijven): €45 per strekkende meter
    const shelfCount = layers.length + 1;
    totalPrice += shelfCount * (widthMm / 1000) * 45 + (model.shelfOverhang ? shelfCount * 10 : 0);

    // Rompen per laag (180 / 270 / 360 mm hoog × 300 / 450 / 600 mm breed)
    const heightFactorMap = { 180: 0.8, 270: 1.0, 360: 1.25 };
    const widthBaseMap = { 300: 95, 450: 120, 600: 145 };
    const typeSurchargeMap = { open: 0, sliding: 25, door: 45, drawer: 75 };

    for (const layer of layers) {
        const hFactor = heightFactorMap[Number(layer.height)] ?? 1.0;
        for (const mod of layer.modules || []) {
            const wBase = widthBaseMap[Number(mod.width)] ?? 120;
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

    sendConfigurationToWooCommerce(currentModel, currentTotalPrice, screenshot, configUrl, pdfDataUrl);
}

function flattenConfigForWooCommerce(model) {
    const flatConfig = {};
    const totalH = getSystem01HeightMm(model);

    flatConfig['Breedte'] = `${model.width} mm`;
    flatConfig['Hoogte'] = `${totalH} mm`;
    flatConfig['Diepte'] = `${model.depth} mm`;
    const shelfCount = (model.layers?.length || 0) + 1;
    flatConfig['Schijven (18 mm)'] = `${shelfCount} stuks (${model.shelfOverhang ? '2 cm uitstekend' : 'gelijk met de kast'}${model.verticalShelves ? ', incl. verticale zijschijven' : ''}) · ${model.shelfColor?.name || 'Bianco Kos'}`;
    flatConfig['Onderstel'] = model.floating ? 'Zwevend (wandmontage)' : 'Terugliggende plint (40 mm)';
    flatConfig['Basismateriaal frontjes'] = model.frontMaterial === 'forbo' ? 'Forbo Linoleum' : 'FENIX NTM';
    const rStats = typeof window.getCabinetRemnantStats === 'function' ? window.getCabinetRemnantStats(model) : null;
    if (rStats && rStats.remnantPanels > 0) {
        flatConfig['Circulair (restpartij)'] = `${rStats.remnantPanels}/${rStats.totalPanels} frontjes uit restpartij (-€ ${rStats.discount},-)`;
    }
    flatConfig['Aantal lagen'] = `${model.layers?.length || 0}`;

    (model.layers || []).forEach((layer, idx) => {
        const modsText = (layer.modules || [])
            .map((m) => {
                const colorNl = m.frontColor?.name ? ` (${m.frontColor.name})` : '';
                return `Schuifpaneel ${m.width}mm${colorNl}`;
            })
            .join(', ');
        flatConfig[`Laag ${idx + 1} (${layer.height} mm)`] = modsText || 'Leeg';
    });

    return flatConfig;
}

async function sendConfigurationToWooCommerce(config, price, image, configUrl, pdf) {
    const endpoint = "https://createcheckoutsession-5x73s65jta-uc.a.run.app";
    const loader = document.getElementById("loader");

    try {
        const displayConfig = flattenConfigForWooCommerce(config);
        console.log("Versturen naar WooCommerce (platte data):", { price, config: displayConfig });

        const body = {
            price: parseFloat(price),
            config: displayConfig,
            image: image,
            configuration_url: configUrl,
            pdf: pdf
        };

        const response = await fetch(endpoint, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body)
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Server gaf status ${response.status}: ${errorText}`);
        }

        const data = await response.json();

        if (data.checkout_url) {
            window.parent.location.href = data.checkout_url;
            if (loader) loader.style.display = "none";
        } else {
            console.error("Fout: checkout_url niet gevonden in response:", data);
            alert("Er ging iets mis bij het verwerken van je configuratie.");
            if (loader) loader.style.display = "none";
        }
    } catch (err) {
        console.error("Verbinding mislukt:", err);
        alert("Er is een netwerkfout opgetreden. Controleer de console voor details.");
        if (loader) loader.style.display = "none";
    }
}
