function getPdfDocDefinition(model, mainImage, title, fsid) {
    const hostUrl = typeof window.getConfiguratorHostUrl === 'function'
        ? window.getConfiguratorHostUrl()
        : (window.location.origin + window.location.pathname);
    const configuratorUrl = fsid && fsid !== 'preview'
        ? `${hostUrl}?brand=${brand}&product=${product}&fsid=${encodeURIComponent(fsid)}`
        : hostUrl;
    const price = document.querySelector('.productInfoPrice')?.textContent || '';

    const plinth = model.floating ? 0 : (model.baseType === 'low' ? 60 : 180);
    const shelfT = Number(model.shelfThickness ?? 19);
    const layers = Array.isArray(model.layers) ? model.layers : [];
    const shelfCount = layers.length + 1;
    const totalH = plinth + shelfCount * shelfT + layers.reduce((s, l) => s + (Number(l.height) || 270), 0);

    const layerRows = layers.map((layer, idx) => {
        const modsDesc = (layer.modules || [])
            .map((m) => {
                const matPrefix = m.frontColor?.material ? `${m.frontColor.material} · ` : '';
                const colorNl = m.frontColor?.name ? ` (${matPrefix}${m.frontColor.name})` : '';
                return `Schuifpaneel ${m.width} mm${colorNl}`;
            })
            .join('  |  ');
        return [
            { text: `Laag ${idx + 1} (${layer.height} mm)`, fontSize: 10, bold: true },
            { text: modsDesc || 'Leeg', fontSize: 10 }
        ];
    });

    return {
        pageSize: 'A4',
        pageOrientation: 'portrait',
        pageMargins: [30, 30, 30, 30],
        defaultStyle: {
            font: 'Roboto',
        },

        content: [
            { image: mainImage, width: 210, absolutePosition: { x: 356, y: 30 } },
            { text: 'System01', font: 'Roboto', fontSize: 24, characterSpacing: 1.5, bold: true, color: '#292929', absolutePosition: { x: 28, y: 30 } },
            { text: 'Offerte', font: 'Roboto', fontSize: 26, characterSpacing: 1.5, bold: true, color: '#dfdeda', absolutePosition: { x: 28, y: 60 } },
            {
                text: [
                    { text: 'Scan QR of ' },
                    { text: 'klik hier', link: configuratorUrl, decoration: 'underline' },
                    { text: ' om te configureren.' },
                ], lineHeight: 1.4, fontSize: 10, absolutePosition: { x: 130, y: 207 }
            },
            { qr: configuratorUrl, fit: 100, absolutePosition: { x: 28, y: 135 } },
            {
                canvas: [{
                    type: 'line',
                    x1: 0, y1: 0,
                    x2: 536, y2: 0,
                    lineWidth: 0.2
                }], margin: [0, 210, 0, 0]
            },
            { text: 'Kastspecificaties', bold: true, fontSize: 12, margin: [0, 15, 0, 5] },
            {
                layout: 'noBorders',
                table: {
                    headerRows: 0,
                    widths: [130, '*'],
                    body: [
                        [{ text: 'Breedte', fontSize: 10, bold: true }, { text: `${model.width} mm`, fontSize: 10 }],
                        [{ text: 'Totale hoogte', fontSize: 10, bold: true }, { text: `${totalH} mm`, fontSize: 10 }],
                        [{ text: 'Diepte', fontSize: 10, bold: true }, { text: `${model.depth} mm`, fontSize: 10 }],
                        [{ text: 'Frame', fontSize: 10, bold: true }, { text: `${model.shelfColor?.finish === '3ply' ? `3-laags vuren (${shelfT} mm` : `Valchromat (${shelfT} mm`}, ${shelfCount} schijven + ${Math.max(2, Math.ceil((Number(model.width) || 1620) / 600))} vakken à ${Math.round((Number(model.width) || 1620) / Math.max(2, Math.ceil((Number(model.width) || 1620) / 600)))} mm) · ${model.shelfColor?.name || 'crèmewit'}`, fontSize: 10 }],
                        ...(model.topPanel?.enabled ? [[{ text: 'Bovenblad', fontSize: 10, bold: true }, { text: `8 mm los HPL oplegblad (uitwisselbaar) · ${model.topPanel.name || ''}`, fontSize: 10 }]] : []),
                        [{ text: 'Onderstel', fontSize: 10, bold: true }, { text: model.floating ? 'Hangend (wandmontage)' : model.baseType === 'low' ? `Lage dichte plint in framemateriaal (60 mm, ${(Number(model.width) || 1620) > 1400 ? 3 : 2} dragers)` : `Open 180 mm onderstel met boogpoten (${(Number(model.width) || 1620) > 1400 ? 3 : 2} dragers + langsregels)`, fontSize: 10 }],
                        [{ text: 'Achterwand', fontSize: 10, bold: true }, { text: '8 mm warmwit (in groef)', fontSize: 10 }],
                        ...(() => {
                            const rs = typeof window.getCabinetRemnantStats === 'function' ? window.getCabinetRemnantStats(model) : null;
                            return rs && rs.remnantPanels > 0
                                ? [[{ text: 'Circulair (restpartij)', fontSize: 10, bold: true }, { text: `${rs.remnantPanels} van ${rs.totalPanels} frontjes uit restpartij (-€ ${rs.discount},-)`, fontSize: 10 }]]
                                : [];
                        })(),
                    ]
                }, margin: [0, 5, 0, 0]
            },
            {
                canvas: [{
                    type: 'line',
                    x1: 0, y1: 0,
                    x2: 536, y2: 0,
                    lineWidth: 0.2
                }], margin: [0, 15, 0, 0]
            },
            { text: 'Indeling per laag (onder naar boven)', bold: true, fontSize: 12, margin: [0, 15, 0, 5] },
            {
                layout: 'noBorders',
                table: {
                    headerRows: 0,
                    widths: [130, '*'],
                    body: layerRows.length ? layerRows : [[{ text: 'Geen lagen', fontSize: 10 }, { text: '', fontSize: 10 }]]
                },
                margin: [0, 5, 0, 0]
            },
            {
                canvas: [{
                    type: 'line',
                    x1: 0, y1: 0,
                    x2: 536, y2: 0,
                    lineWidth: 0.2
                }], margin: [0, 15, 0, 0]
            },
            {
                layout: 'noBorders',
                table: {
                    headerRows: 0,
                    widths: [130, '*'],
                    body: [
                        [{ text: 'Prijs', fontSize: 12, bold: true }, { text: `${price.trim()}`, fontSize: 12, bold: true }],
                    ]
                },
                margin: [0, 15, 0, 5]
            },
        ],

        footer: function (currentPage, pageCount) {
            if (currentPage === pageCount) {
                return {
                    columns: [
                        {
                            width: '*',
                            alignment: 'left',
                            text: 'Deze offerte is gegenereerd door de TripleDesign System01 Configurator',
                            link: hostUrl,
                            fontSize: 8,
                            margin: [0, -20, 0, 0]
                        }
                    ],
                    margin: [30, 30, 30, 30]
                };
            }
        },
    };
}

function configurePdfMakeFonts() {
    if (typeof pdfMake === 'undefined') {
        throw new Error('pdfMake library is niet geladen.');
    }
    const origin = window.location.origin;
    const hasVfs = Boolean(pdfMake.vfs && Object.keys(pdfMake.vfs).length > 0);
    if (hasVfs && pdfMake.vfs['Roboto-Regular.ttf']) {
        pdfMake.fonts = {
            Roboto: {
                normal: 'Roboto-Regular.ttf',
                bold: 'Roboto-Medium.ttf',
                italics: 'Roboto-Italic.ttf',
                bolditalics: 'Roboto-MediumItalic.ttf'
            }
        };
    } else {
        pdfMake.fonts = {
            Roboto: {
                normal: `${origin}/fonts/Roboto-Light.ttf`,
                bold: `${origin}/fonts/Roboto-Medium.ttf`,
                italics: `${origin}/fonts/Roboto-LightItalic.ttf`,
                bolditalics: `${origin}/fonts/Roboto-MediumItalic.ttf`
            }
        };
    }
}

function createPdf(model, mainImage, title, fsid) {
    configurePdfMakeFonts();
    const docDefinition = getPdfDocDefinition(model, mainImage, title, fsid);

    const now = new Date();
    const padToTwoDigits = (number) => (number < 10 ? '0' + number : number);
    const dateString = `${padToTwoDigits(now.getDate())}-${padToTwoDigits(now.getMonth() + 1)}-${now.getFullYear()}_${padToTwoDigits(now.getHours())}-${padToTwoDigits(now.getMinutes())}`;

    pdfMake.createPdf(docDefinition).download(`System01_${dateString}.pdf`);
}

async function generatePdfDataUrl(model, mainImage, title, fsid) {
    configurePdfMakeFonts();
    const docDefinition = getPdfDocDefinition(model, mainImage, title, fsid);

    return new Promise((resolve) => {
        pdfMake.createPdf(docDefinition).getDataUrl((dataUrl) => {
            resolve(dataUrl);
        });
    });
}
