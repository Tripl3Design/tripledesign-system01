const { onRequest } = require("firebase-functions/v2/https");
const crypto = require("crypto");

// ====== Config ======
const WP_ENDPOINT = "https://www.system01.nl/wp-json/system01/v2/session";
const PRODUCT_ID = 713;

exports.createCheckoutSession = onRequest(
    {
        // Specificeer de domeinen die de functie mogen aanroepen.
        cors: [
            "https://tripledesign-system01.web.app",
            "https://tripledesign-system01.firebaseapp.com",
            "https://system01.nl",
            "https://www.system01.nl"
        ],
        secrets: ["SYSTEM01_SECRET_KEY"]
    },
    async (req, res) => {
        // Zet secret in environment (Firebase secret/config)
        // Gebruik commando: firebase functions:secrets:set SYSTEM01_SECRET_KEY
        const SECRET_KEY = process.env.SYSTEM01_SECRET_KEY;

        try {
            if (req.method !== "POST") {
                return res.status(405).json({ error: "Method not allowed" });
            }
            if (!SECRET_KEY) {
                console.error("Server misconfigured: missing secret");
                return res.status(500).json({ error: "Server misconfigured: missing secret" });
            }

            // 1) Neem config + prijs aan van configurator (browser -> cloud function)
            const { config, price, line_items, image, configuration_url, pdf } = req.body || {};
            console.log("Request ontvangen:", { config, price, line_items });

            if (!config || typeof config !== "object" || price === undefined || price === null || isNaN(Number(price))) {
                return res.status(400).json({ error: "config and a valid price are required" });
            }

            // 2) Bouw payload voor WP plugin
            const bodyObj = {
                product_id: PRODUCT_ID,
                price: Number(price),
                config,
                line_items: Array.isArray(line_items) ? line_items : undefined,
                image,
                configuration_url,
                pdf,
            };

            // Verwijder undefined keys
            Object.keys(bodyObj).forEach(k => bodyObj[k] === undefined && delete bodyObj[k]);

            const rawBody = JSON.stringify(bodyObj);

            // 3) Signing headers
            const ts = Math.floor(Date.now() / 1000).toString();
            const nonce = crypto.randomBytes(16).toString("hex");

            const canonical = `${ts}\n${nonce}\n${rawBody}`;
            const signature = crypto
                .createHmac("sha256", SECRET_KEY)
                .update(canonical, "utf8")
                .digest("hex");

            // 4) Call WP endpoint server-to-server
            // Node 18+ heeft global fetch
            const wpResp = await fetch(WP_ENDPOINT, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-SYSTEM01-Timestamp": ts,
                    "X-SYSTEM01-Nonce": nonce,
                    "X-SYSTEM01-Signature": signature,
                },
                body: rawBody,
            });

            const data = await wpResp.json().catch(() => ({}));
            if (!wpResp.ok) {
                return res.status(wpResp.status).json({ error: "WP error", details: data });
            }

            // 5) Geef checkout_url terug aan browser
            return res.status(200).json({ checkout_url: data.checkout_url });
        } catch (e) {
            return res.status(500).json({ error: "Unexpected error", details: String(e) });
        }
    });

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