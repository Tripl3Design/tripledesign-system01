const { onRequest } = require("firebase-functions/v2/https");
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");

if (!getApps().length) {
    initializeApp();
}

function escapeHtml(str) {
    return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

// ====== Gemini AI Interior Render (Three.js + Gemini Image-to-Image) ======
// Secret instellen met: firebase functions:secrets:set GEMINI_API_KEY
exports.generateAiRoomRender = onRequest(
    {
        cors: [
            "https://tripledesign-system01.web.app",
            "https://tripledesign-system01.firebaseapp.com",
            "https://system01.nl",
            "https://www.system01.nl",
            "http://127.0.0.1:5000",
            "http://localhost:5000"
        ],
        secrets: ["GEMINI_API_KEY"],
        timeoutSeconds: 60,
        memory: "512MiB"
    },
    async (req, res) => {
        const apiKey = process.env.GEMINI_API_KEY;
        try {
            if (req.method !== "POST") {
                return res.status(405).json({ error: "Method not allowed" });
            }
            if (!apiKey) {
                return res.status(500).json({ error: "Server misconfigured: missing GEMINI_API_KEY" });
            }

            const { cabinetImageBase64, cabinetMimeType = "image/png", roomImageBase64, roomMimeType = "image/jpeg", prompt } = req.body || {};
            if (!cabinetImageBase64 || !prompt) {
                return res.status(400).json({ error: "cabinetImageBase64 and prompt are required" });
            }

            const parts = [
                {
                    inlineData: {
                        mimeType: cabinetMimeType,
                        data: cabinetImageBase64
                    }
                }
            ];

            if (roomImageBase64) {
                parts.push({
                    inlineData: {
                        mimeType: roomMimeType,
                        data: roomImageBase64
                    }
                });
            }

            parts.push({ text: prompt });

            const geminiUrl = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent";
            const resp = await fetch(geminiUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "x-goog-api-key": apiKey
                },
                body: JSON.stringify({
                    contents: [{ role: "user", parts }],
                    generationConfig: {
                        responseModalities: ["TEXT", "IMAGE"],
                        imageConfig: { aspectRatio: "4:3" }
                    }
                })
            });

            const json = await resp.json().catch(() => ({}));
            if (!resp.ok) {
                return res.status(resp.status).json({ error: json?.error?.message || "Gemini API error", details: json });
            }

            const respParts = json?.candidates?.[0]?.content?.parts || [];
            const imagePart = respParts.find((p) => p.inlineData?.data);
            if (!imagePart) {
                return res.status(502).json({ error: "Gemini returned no image", details: json });
            }

            return res.status(200).json({
                mimeType: imagePart.inlineData.mimeType || "image/png",
                imageBase64: imagePart.inlineData.data
            });
        } catch (e) {
            return res.status(500).json({ error: "Unexpected error", details: String(e) });
        }
    }
);

// ====== Dynamic Open Graph Share Page & Thumbnail (WhatsApp / iMessage / Social) ======
exports.shareImage = onRequest(
    { region: "us-central1", timeoutSeconds: 15, memory: "256MiB" },
    async (req, res) => {
        try {
            const match = (req.path || "").match(/\/s-img\/([A-Za-z0-9_-]{6,64})(?:\.jpe?g)?$/i);
            const fsid = match ? match[1] : "";
            if (!fsid) {
                return res.redirect(302, "/projects/tripledesign-system01/img/thumbnails/preset-1.jpg");
            }
            const snap = await getFirestore().collection("clientModels").doc(fsid).get();
            const thumb = snap.exists ? snap.data()?.thumb : null;
            if (!thumb || typeof thumb !== "string") {
                return res.redirect(302, "/projects/tripledesign-system01/img/thumbnails/preset-1.jpg");
            }
            const m = thumb.match(/^data:(image\/(?:jpeg|png));base64,(.+)$/);
            if (!m) {
                return res.redirect(302, "/projects/tripledesign-system01/img/thumbnails/preset-1.jpg");
            }
            const buf = Buffer.from(m[2], "base64");
            res.set("Content-Type", m[1]);
            res.set("Content-Length", String(buf.length));
            res.set("Cache-Control", "public, max-age=86400, s-maxage=86400");
            res.set("Cross-Origin-Resource-Policy", "cross-origin");
            return res.status(200).send(buf);
        } catch (e) {
            return res.redirect(302, "/projects/tripledesign-system01/img/thumbnails/preset-1.jpg");
        }
    }
);

exports.sharePage = onRequest(
    { region: "us-central1", timeoutSeconds: 15, memory: "256MiB" },
    async (req, res) => {
        const host = req.get("x-forwarded-host") || req.get("host") || "tripledesign-system01.web.app";
        const origin = `https://${host}`;
        const match = (req.path || "").match(/\/s\/([A-Za-z0-9_-]{6,64})\/?$/);
        const fsid = match ? match[1] : "";

        let title = "System01 kastontwerp — TripleDesign";
        let desc = "Bekijk en pas dit modulaire kastontwerp aan in de 3D-configurator.";
        let imgUrl = `${origin}/projects/tripledesign-system01/img/thumbnails/preset-1.jpg`;
        let targetUrl = fsid ? `${origin}/?fsid=${encodeURIComponent(fsid)}` : `${origin}/`;

        if (fsid) {
            try {
                const snap = await getFirestore().collection("clientModels").doc(fsid).get();
                if (snap.exists) {
                    const data = snap.data();
                    const docBrand = data?.brand || "tripledesign";
                    const docProduct = data?.product || "system01";
                    if (typeof data?.from === "string" && /^https?:\/\//i.test(data.from)) {
                        try {
                            const fromUrl = new URL(data.from);
                            targetUrl = `${fromUrl.origin}${fromUrl.pathname}?brand=${encodeURIComponent(docBrand)}&product=${encodeURIComponent(docProduct)}&fsid=${encodeURIComponent(fsid)}`;
                        } catch { /* ignore invalid from URL */ }
                    }
                    const model = data?.model || {};
                    const layers = Array.isArray(model.layers) ? model.layers : [];
                    const shelfT = Number(model.shelfThickness || 19);
                    const plinth = model.floating ? 0 : (model.baseType === "low" ? 60 : 180);
                    const totalH = plinth + (layers.length + 1) * shelfT + layers.reduce((s, l) => s + (Number(l.height) || 270), 0);
                    const w = Number(model.width) || 1620;
                    const frame = model.shelfColor?.name || "valchromat";
                    const mount = model.floating ? "hangend" : (model.baseType === "high" ? "staand (hoog)" : "staand (laag)");
                    title = `System01 kast · ${w} × ${totalH} mm`;
                    desc = `${layers.length} ${layers.length === 1 ? "laag" : "lagen"} · ${mount} · frame ${frame} — bekijk en pas aan in 3D.`;
                    if (data?.thumb) {
                        imgUrl = `${origin}/s-img/${encodeURIComponent(fsid)}.jpg`;
                    }
                }
            } catch (e) {
                // Fall back to default metadata
            }
        }

        const html = `<!doctype html>
<html lang="nl">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(desc)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="TripleDesign System01">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(desc)}">
  <meta property="og:url" content="${escapeHtml(origin + (fsid ? "/s/" + fsid : "/"))}">
  <meta property="og:image" content="${escapeHtml(imgUrl)}">
  <meta property="og:image:secure_url" content="${escapeHtml(imgUrl)}">
  <meta property="og:image:type" content="image/jpeg">
  <meta property="og:image:width" content="600">
  <meta property="og:image:height" content="600">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(desc)}">
  <meta name="twitter:image" content="${escapeHtml(imgUrl)}">
  <script type="application/ld+json">${JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Product",
            name: title,
            description: desc,
            image: imgUrl,
            url: targetUrl
        })}</script>
  <meta http-equiv="refresh" content="0;url=${escapeHtml(targetUrl)}">
</head>
<body style="font-family:sans-serif;padding:24px;color:#222;">
  <p>Ontwerp openen... <a href="${escapeHtml(targetUrl)}">Klik hier als je niet automatisch wordt doorgestuurd.</a></p>
  <script>window.location.replace(${JSON.stringify(targetUrl)});</script>
</body>
</html>`;

        res.set("Content-Type", "text/html; charset=utf-8");
        res.set("Cache-Control", "public, max-age=300, s-maxage=300");
        return res.status(200).send(html);
    }
);

// ====== Temporary AR Model Hosting (GLB for Android Scene Viewer & USDZ for iOS Quick Look) ======
const crypto = require("crypto");

exports.arModel = onRequest(
    {
        region: "us-central1",
        cors: true,
        timeoutSeconds: 30,
        memory: "512MiB"
    },
    async (req, res) => {
        try {
            const db = getFirestore();

            if (req.method === "POST") {
                const body = req.body || {};
                const format = body.format === "usdz" ? "usdz" : "glb";
                const dataBase64 = typeof body.dataBase64 === "string" ? body.dataBase64 : "";
                if (!dataBase64) {
                    return res.status(400).json({ error: "Missing dataBase64" });
                }
                const buf = Buffer.from(dataBase64, "base64");
                const MAX_BYTES = 8 * 1024 * 1024; // 8 MB
                if (!buf.length || buf.length > MAX_BYTES) {
                    return res.status(413).json({ error: `AR model too large or empty (${buf.length} bytes)`, bytes: buf.length });
                }

                const id = crypto.randomBytes(8).toString("hex");
                const contentType = format === "usdz" ? "model/vnd.usdz+zip" : "model/gltf-binary";
                const CHUNK_SIZE = 750000; // safely under Firestore 1 MiB doc limit
                const docRef = db.collection("arModels").doc(id);

                if (buf.length <= CHUNK_SIZE) {
                    await docRef.set({
                        data: buf,
                        chunkCount: 0,
                        format,
                        contentType,
                        createdAt: Date.now()
                    });
                } else {
                    const chunkCount = Math.ceil(buf.length / CHUNK_SIZE);
                    await docRef.set({
                        chunkCount,
                        totalBytes: buf.length,
                        format,
                        contentType,
                        createdAt: Date.now()
                    });
                    const writes = [];
                    for (let i = 0; i < chunkCount; i++) {
                        const slice = buf.subarray(i * CHUNK_SIZE, Math.min((i + 1) * CHUNK_SIZE, buf.length));
                        writes.push(docRef.collection("chunks").doc(String(i)).set({ data: slice }));
                    }
                    await Promise.all(writes);
                }

                // Best-effort cleanup of expired AR models (>24h old)
                const cutoff = Date.now() - 24 * 60 * 60 * 1000;
                db.collection("arModels")
                    .where("createdAt", "<", cutoff)
                    .limit(10)
                    .get()
                    .then((snap) => Promise.all(snap.docs.map(async (d) => {
                        const cc = d.data()?.chunkCount || 0;
                        if (cc > 0) {
                            const cSnap = await d.ref.collection("chunks").get();
                            await Promise.all(cSnap.docs.map((c) => c.ref.delete()));
                        }
                        await d.ref.delete();
                    })))
                    .catch(() => {});

                const host = req.get("x-forwarded-host") || req.get("host") || "tripledesign-system01.web.app";
                const origin = host.includes("cloudfunctions.net") || host.includes("run.app")
                    ? "https://tripledesign-system01.web.app"
                    : `https://${host}`;
                return res.status(200).json({
                    id,
                    url: `${origin}/ar-model/${id}.${format}`
                });
            }

            if (req.method === "GET" || req.method === "HEAD") {
                const match = (req.path || "").match(/\/ar-model\/([a-f0-9]{8,32})\.(glb|usdz)$/i);
                const id = match ? match[1] : "";
                if (!id) {
                    return res.status(404).send("Not found");
                }
                const docRef = db.collection("arModels").doc(id);
                const snap = await docRef.get();
                if (!snap.exists) {
                    return res.status(404).send("AR model expired or not found");
                }
                const docData = snap.data();
                let buf = null;
                const chunkCount = Number(docData?.chunkCount || 0);
                if (chunkCount > 0) {
                    const chunkSnaps = await Promise.all(
                        Array.from({ length: chunkCount }, (_, i) => docRef.collection("chunks").doc(String(i)).get())
                    );
                    const parts = chunkSnaps.map((cs) => {
                        const r = cs.data()?.data;
                        return Buffer.isBuffer(r) ? r : (r instanceof Uint8Array ? Buffer.from(r) : Buffer.alloc(0));
                    });
                    buf = Buffer.concat(parts);
                } else {
                    const raw = docData?.data;
                    buf = Buffer.isBuffer(raw) ? raw : (raw instanceof Uint8Array ? Buffer.from(raw) : null);
                }
                if (!buf || !buf.length) {
                    return res.status(404).send("Empty AR model");
                }
                const contentType = docData.contentType || (match[2].toLowerCase() === "usdz" ? "model/vnd.usdz+zip" : "model/gltf-binary");
                res.set("Content-Type", contentType);
                res.set("Access-Control-Allow-Origin", "*");
                res.set("Cross-Origin-Resource-Policy", "cross-origin");
                res.set("Cache-Control", "public, max-age=3600");
                if (req.method === "HEAD") {
                    res.set("Content-Length", String(buf.length));
                    return res.status(200).end();
                }
                return res.status(200).send(buf);
            }

            return res.status(405).send("Method not allowed");
        } catch (err) {
            console.error("arModel error:", err);
            return res.status(500).json({ error: "AR model server error", details: String(err) });
        }
    }
);