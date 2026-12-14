const { onRequest } = require("firebase-functions/v2/https");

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