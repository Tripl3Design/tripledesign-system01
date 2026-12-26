import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { USDZExporter } from 'three/addons/exporters/USDZExporter.js';

let scene, camera, renderer, hdrloader, controls;
let ground;
let cabinetGroup = null;
let raycaster, mouse;
let interactables = [];
let animations = [];
let moduleGroupsMap = new Map();
let radioButtonsMap = new Map();
let playButtonsMap = new Map();
let ecoBadges = [];
let overlayMeshes = [];
let hoveredModuleKey = null;
let showRadioButtons = false;
let selectedModuleRef = null; // { layerIndex, moduleIndex }
let pointerDownPos = { x: 0, y: 0 };
let lastFrameTime = performance.now();
const ANIM_DURATION_SEC = 0.95; // Rustige, vloeiende open/sluit-animatie met ease-in-out
const PLAY_FADE_SPEED = 4.5;    // Vloeiende fade-in / fade-out voor play-button

function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

const projectmap = 'projects/tripledesign-system01/';
const woodTextureCache = new Map();
let radioOpenTextureCache = null;
let radioClosedTextureCache = null;
const playButtonTextureCache = new Map();
let ecoBadgeTextureCache = null;
let studioBgTextureCache = null;
let contactShadowTextureCache = null;
let loadedHdriTexture = null;
let activePathTracerSession = null;

function getStudioBackgroundTexture() {
    if (studioBgTextureCache) return studioBgTextureCache;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createRadialGradient(256, 210, 40, 256, 256, 360);
    grad.addColorStop(0, '#ecebe7');
    grad.addColorStop(0.55, '#dfdfdb');
    grad.addColorStop(1, '#cecdc8');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    studioBgTextureCache = tex;
    return tex;
}

function getContactShadowTexture() {
    if (contactShadowTextureCache) return contactShadowTextureCache;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.clearRect(0, 0, 256, 256);
    const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 124);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.30)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.14)');
    grad.addColorStop(0.82, 'rgba(0, 0, 0, 0.04)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    const tex = new THREE.CanvasTexture(canvas);
    contactShadowTextureCache = tex;
    return tex;
}

export function initThree(containerElem) {
    scene = new THREE.Scene();
    scene.background = getStudioBackgroundTexture();

    camera = new THREE.PerspectiveCamera(
        45,
        containerElem.offsetWidth / containerElem.offsetHeight,
        0.05,
        100
    );
    camera.position.set(1.8, 1.3, 2.8);
    camera.updateProjectionMatrix();

    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(containerElem.offsetWidth, containerElem.offsetHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.76;

    containerElem.appendChild(renderer.domElement);

    const resizeObserver = new ResizeObserver(() => {
        onWindowResize(containerElem, camera, renderer);
    });
    resizeObserver.observe(containerElem);

    // Environment HDRI
    hdrloader = new HDRLoader();
    hdrloader.load(projectmap + 'img/hdri/yoga_room_2k.hdr', function (texture) {
        texture.mapping = THREE.EquirectangularReflectionMapping;
        loadedHdriTexture = texture;
        scene.environment = texture;
        scene.environmentIntensity = 0.42;
    });

    // OrbitControls
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 1.2;
    controls.maxDistance = 8;
    controls.minPolarAngle = Math.PI / 6;
    controls.maxPolarAngle = Math.PI / 2 + 0.05;
    controls.minAzimuthAngle = -Math.PI / 1.8;
    controls.maxAzimuthAngle = Math.PI / 1.8;
    controls.target.set(0, 0.55, 0);
    controls.update();

    raycaster = new THREE.Raycaster();
    mouse = new THREE.Vector2();

    containerElem.addEventListener('pointerdown', (e) => {
        pointerDownPos = { x: e.clientX, y: e.clientY };
    });
    containerElem.addEventListener('pointerup', onPointerUp);
    containerElem.addEventListener('pointermove', onPointerMove);
    containerElem.addEventListener('pointerleave', () => {
        hoveredModuleKey = null;
        updatePlayButtonsVisibility();
    });

    // Desktop fullscreen toggle
    if (typeof windowHeight !== 'undefined' && typeof windowWidth !== 'undefined' && windowHeight < windowWidth) {
        const fsBtn = document.getElementById('fullscreen');
        if (fsBtn) fsBtn.addEventListener('click', fullscreenToggle);
    }

    setupLightsAndGround();
    render();
}

function setupLightsAndGround() {
    // Controlled studio ambient so shadows & open compartments stay deep and rich
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0xc8c5be, 0.38);
    hemiLight.position.set(0, 5, 0);
    scene.add(hemiLight);

    // Warm studio key light for crisp contrast between front, top, and side faces
    const dirLight = new THREE.DirectionalLight(0xfff9f0, 1.45);
    dirLight.position.set(2.8, 4.6, 3.4);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 2048;
    dirLight.shadow.mapSize.height = 2048;
    dirLight.shadow.camera.near = 0.5;
    dirLight.shadow.camera.far = 15;
    dirLight.shadow.camera.left = -3;
    dirLight.shadow.camera.right = 3;
    dirLight.shadow.camera.top = 3;
    dirLight.shadow.camera.bottom = -1;
    dirLight.shadow.bias = -0.0004;
    dirLight.shadow.normalBias = 0.008;
    dirLight.shadow.radius = 3.5;
    scene.add(dirLight);

    // Subtle cool fill light from front-left (low intensity to preserve shadow depth)
    const fillLight = new THREE.DirectionalLight(0xeef3ff, 0.22);
    fillLight.position.set(-3.2, 2.2, 2.4);
    scene.add(fillLight);

    // Whisper-soft back rim light to define beveled edges
    const rimLight = new THREE.DirectionalLight(0xffffff, 0.18);
    rimLight.position.set(-1.2, 3.2, -3.5);
    scene.add(rimLight);

    // Shadow-catching studio floor
    const groundGeometry = new THREE.PlaneGeometry(20, 20);
    const groundMaterial = new THREE.ShadowMaterial({ opacity: 0.24 });
    ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0;
    ground.receiveShadow = true;
    scene.add(ground);
}

// Desktop download button
if (typeof windowHeight !== 'undefined' && typeof windowWidth !== 'undefined' && windowHeight < windowWidth) {
    const dlBtn = document.getElementById('downloadModel');
    if (dlBtn) {
        dlBtn.addEventListener('click', () => {
            exportModel();
        });
    }
}

function getWoodTexture(hex) {
    if (woodTextureCache.has(hex)) {
        return woodTextureCache.get(hex);
    }
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#' + hex;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle horizontal wood grain streaks
    for (let i = 0; i < 160; i++) {
        const y = Math.random() * canvas.height;
        const h = 0.5 + Math.random() * 2.2;
        const alpha = 0.03 + Math.random() * 0.06;
        ctx.fillStyle = Math.random() > 0.45
            ? `rgba(60, 35, 15, ${alpha})`
            : `rgba(255, 245, 230, ${alpha * 0.6})`;
        ctx.fillRect(0, y, canvas.width, h);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(2, 1);
    woodTextureCache.set(hex, texture);
    return texture;
}

let multiplexEdgeTextureCache = null;

function getMultiplexEdgeTexture() {
    if (multiplexEdgeTextureCache) return multiplexEdgeTextureCache;

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    // 9-ply birch multiplex cross-section (12mm thick)
    const plyColors = [
        '#DFC8A2', '#C5A070', '#E4CFA9', '#BF9A6B',
        '#E2CCA6', '#C29D6D', '#E5D1AC', '#C09B6B',
        '#DFC8A2'
    ];
    const plyH = canvas.height / plyColors.length;

    plyColors.forEach((col, i) => {
        const y = i * plyH;
        ctx.fillStyle = col;
        ctx.fillRect(0, y, canvas.width, plyH + 0.5);

        // Subtle dark glue line between plies
        if (i > 0) {
            ctx.fillStyle = 'rgba(95, 65, 35, 0.35)';
            ctx.fillRect(0, y, canvas.width, 1.2);
        }

        // Subtle horizontal wood fiber variation
        for (let s = 0; s < 6; s++) {
            const sy = y + Math.random() * plyH;
            ctx.fillStyle = Math.random() > 0.5
                ? 'rgba(110, 75, 40, 0.08)'
                : 'rgba(255, 248, 235, 0.08)';
            ctx.fillRect(0, sy, canvas.width, 1);
        }
    });

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.repeat.set(3, 1);
    multiplexEdgeTextureCache = texture;
    return texture;
}

const plyTextureCache = new Map();

function get3PlyFaceTexture(hex) {
    const key = `face:${hex}`;
    if (plyTextureCache.has(key)) return plyTextureCache.get(key);

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const base = new THREE.Color('#' + hex);
    const r = Math.round(base.r * 255);
    const g = Math.round(base.g * 255);
    const b = Math.round(base.b * 255);

    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, 0, 512, 256);

    // Subtle laminated spruce stave bands (6 planks across height)
    const staves = 6;
    const staveH = 256 / staves;
    for (let s = 0; s < staves; s++) {
        const shade = ((s * 37) % 11) - 5;
        ctx.fillStyle = `rgba(${shade > 0 ? 255 : 90}, ${shade > 0 ? 245 : 65}, ${shade > 0 ? 225 : 35}, ${Math.abs(shade) * 0.012})`;
        ctx.fillRect(0, s * staveH, 512, staveH);
        ctx.fillStyle = 'rgba(110, 82, 48, 0.08)';
        ctx.fillRect(0, s * staveH, 512, 1);
    }

    // Soft fine spruce wood grain lines
    for (let i = 0; i < 180; i++) {
        const y = (i / 180) * 256 + Math.sin(i * 1.7) * 1.5;
        const alpha = 0.025 + ((i * 29) % 10) * 0.006;
        ctx.strokeStyle = i % 3 === 0 ? `rgba(115, 82, 44, ${alpha})` : `rgba(255, 248, 232, ${alpha * 0.7})`;
        ctx.lineWidth = 0.8 + ((i * 13) % 3) * 0.4;
        ctx.beginPath();
        ctx.moveTo(0, y);
        const wave = Math.sin(i * 0.55) * 2.2;
        ctx.bezierCurveTo(170, y + wave, 340, y - wave, 512, y);
        ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 1);
    plyTextureCache.set(key, tex);
    return tex;
}

function get3PlyEdgeTexture(hex, vertical = false) {
    const key = `edge:${hex}:${vertical ? 'v' : 'h'}`;
    if (plyTextureCache.has(key)) return plyTextureCache.get(key);

    const canvas = document.createElement('canvas');
    canvas.width = vertical ? 64 : 256;
    canvas.height = vertical ? 256 : 64;
    const ctx = canvas.getContext('2d');
    const base = new THREE.Color('#' + hex);
    const r = Math.round(base.r * 255);
    const g = Math.round(base.g * 255);
    const b = Math.round(base.b * 255);

    const drawPlyBand = (startFrac, endFrac, tintR, tintG, tintB, endGrain) => {
        if (vertical) {
            const x = startFrac * 64;
            const w = (endFrac - startFrac) * 64;
            ctx.fillStyle = `rgb(${Math.min(255, Math.max(0, r + tintR))},${Math.min(255, Math.max(0, g + tintG))},${Math.min(255, Math.max(0, b + tintB))})`;
            ctx.fillRect(x, 0, w, 256);
            if (endGrain) {
                for (let y = 0; y < 256; y += 3) {
                    ctx.fillStyle = `rgba(95, 68, 36, ${0.06 + ((y * 17) % 7) * 0.015})`;
                    ctx.fillRect(x, y, w, 1.4);
                }
            }
        } else {
            const y = startFrac * 64;
            const h = (endFrac - startFrac) * 64;
            ctx.fillStyle = `rgb(${Math.min(255, Math.max(0, r + tintR))},${Math.min(255, Math.max(0, g + tintG))},${Math.min(255, Math.max(0, b + tintB))})`;
            ctx.fillRect(0, y, 256, h);
            if (endGrain) {
                for (let x = 0; x < 256; x += 3) {
                    ctx.fillStyle = `rgba(95, 68, 36, ${0.06 + ((x * 17) % 7) * 0.015})`;
                    ctx.fillRect(x, y, 1.4, h);
                }
            }
        }
    };

    // Iconic 3-ply cross-laminated spruce profile: 28% outer / 44% darker end-grain core / 28% outer
    drawPlyBand(0.0, 0.28, 4, 2, 0, false);
    drawPlyBand(0.28, 0.305, -55, -50, -42, false); // Crisp thin glue line
    drawPlyBand(0.305, 0.695, -20, -22, -22, true); // Cross-grain middle ply
    drawPlyBand(0.695, 0.72, -55, -50, -42, false); // Crisp thin glue line
    drawPlyBand(0.72, 1.0, 2, 0, -2, false);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    plyTextureCache.set(key, tex);
    return tex;
}

let cached3PlyTextures = null;

function get3PlyPbrMaterialSet() {
    if (!cached3PlyTextures) {
        const loader = new THREE.TextureLoader();
        const baseUrl = '/projects/tripledesign-system01/img/textures/3ply-vuren/';
        const maxAniso = renderer?.capabilities?.getMaxAnisotropy ? Math.min(16, renderer.capabilities.getMaxAnisotropy()) : 8;

        const loadMap = (file, isSrgb = false) => {
            let resolveLoad;
            const loadPromise = new Promise((res) => { resolveLoad = res; });
            const tex = loader.load(
                baseUrl + file,
                () => resolveLoad(tex),
                undefined,
                () => resolveLoad(tex)
            );
            tex.userData = { ...(tex.userData || {}), loadPromise };
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
            tex.repeat.set(1, 1); // Exact real-world scale is applied directly in board UVs
            tex.anisotropy = maxAniso;
            if (isSrgb) tex.colorSpace = THREE.SRGBColorSpace;
            return tex;
        };

        const edgeHMap = loadMap('edge-h.jpg?v=3', true);
        edgeHMap.wrapT = THREE.ClampToEdgeWrapping;
        const edgeVMap = loadMap('edge-v.jpg?v=3', true);
        edgeVMap.wrapS = THREE.ClampToEdgeWrapping;

        cached3PlyTextures = {
            colorMap: loadMap('color.jpg', true),
            normalMap: loadMap('normal.jpg', false),
            roughnessMap: loadMap('roughness.jpg', false),
            edgeHMap,
            edgeVMap
        };
    }

    const { colorMap, normalMap, roughnessMap, edgeHMap, edgeVMap } = cached3PlyTextures;
    const faceMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: colorMap,
        normalMap: normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: roughnessMap,
        roughness: 1.0, // Multiplies roughnessMap (~0.75 matte natural spruce)
        metalness: 0.0,
        envMapIntensity: 0.42
    });

    // Real seamless 3-ply cross-laminated spruce end-grain edge textures (extracted from user's photo)
    const edgeHMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: edgeHMap,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.35
    });
    const edgeVMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: edgeVMap,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.35
    });

    return {
        is3Ply: true,
        faceMat,
        edgeHMat,
        edgeVMat,
        // BoxGeometry face order: [+x, -x, +y, -y, +z, -z]
        horizontal: [edgeHMat, edgeHMat, faceMat, faceMat, edgeHMat, edgeHMat],
        vertical: [faceMat, faceMat, edgeVMat, edgeVMat, edgeVMat, edgeVMat],
        front: [edgeVMat, edgeVMat, edgeHMat, edgeHMat, faceMat, faceMat]
    };
}

let cachedValchromatTextures = null;

function getValchromatPbrTextures() {
    if (!cachedValchromatTextures) {
        const loader = new THREE.TextureLoader();
        const baseUrl = '/projects/tripledesign-system01/img/textures/valchromat/';
        const maxAniso = renderer?.capabilities?.getMaxAnisotropy ? Math.min(16, renderer.capabilities.getMaxAnisotropy()) : 8;
        const loadMap = (file, isSrgb = false) => {
            let resolveLoad;
            const loadPromise = new Promise((res) => { resolveLoad = res; });
            const tex = loader.load(
                baseUrl + file,
                () => resolveLoad(tex),
                undefined,
                () => resolveLoad(tex)
            );
            tex.userData = { ...(tex.userData || {}), loadPromise };
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
            tex.repeat.set(1, 1); // World-scale tiling is applied directly in geometry UVs
            tex.anisotropy = maxAniso;
            if (isSrgb) tex.colorSpace = THREE.SRGBColorSpace;
            return tex;
        };
        cachedValchromatTextures = {
            albedoMap: loadMap('albedo.jpg?v=1', true),
            bumpMap: loadMap('bump.jpg?v=1', false),
            roughnessMap: loadMap('roughness.jpg?v=1', false)
        };
    }
    return cachedValchromatTextures;
}

function applyWorldScaleBoxUVs(geo, tileSize = 0.13) {
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    let uv = geo.attributes.uv;
    if (!uv) {
        uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
        geo.setAttribute('uv', uv);
    }
    for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i);
        const py = pos.getY(i);
        const pz = pos.getZ(i);
        const nx = Math.abs(norm.getX(i));
        const ny = Math.abs(norm.getY(i));
        const nz = Math.abs(norm.getZ(i));
        if (ny >= nx && ny >= nz) {
            uv.setXY(i, px / tileSize, pz / tileSize);
        } else if (nx >= ny && nx >= nz) {
            uv.setXY(i, pz / tileSize, py / tileSize);
        } else {
            uv.setXY(i, px / tileSize, py / tileSize);
        }
    }
    uv.needsUpdate = true;
}

const birchPlyCache = new Map();

function createBirchNaturalFaceTexture() {
    const w = 512, h = 512;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#e7d5b9';
    ctx.fillRect(0, 0, w, h);

    // Subtiele, fijne Scandinavische berkennerf (rustig en gelijkmatig)
    for (let y = 0; y < h; y += 2) {
        const wave = Math.sin(y * 0.045) * 6 + Math.sin(y * 0.13) * 3;
        const alpha = 0.03 + 0.03 * Math.sin(y * 0.09 + 0.7);
        ctx.fillStyle = (y % 4 === 0) ? `rgba(176, 138, 92, ${alpha.toFixed(3)})` : `rgba(255, 246, 230, ${(alpha * 0.7).toFixed(3)})`;
        ctx.fillRect(0, y, w, 2);
        if (y % 14 === 0) {
            ctx.strokeStyle = 'rgba(164, 124, 78, 0.09)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            for (let x = 0; x <= w; x += 16) {
                const dy = Math.sin((x / w) * Math.PI * 2 + y * 0.03) * 2.2 + wave * 0.15;
                if (x === 0) ctx.moveTo(x, y + dy);
                else ctx.lineTo(x, y + dy);
            }
            ctx.stroke();
        }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer?.capabilities?.getMaxAnisotropy ? Math.min(16, renderer.capabilities.getMaxAnisotropy()) : 8;
    return tex;
}

function createBirchPlyEdgeTexture(vertical = false, topCoatHex = null) {
    // 24mm berken multiplex = 17 dunne kruislings verlijmde berkenfineerlagen (+ optioneel 0.8mm gekleurde HPL toplaag)
    const lengthPx = 512;
    const thickPx = 136;
    const w = vertical ? thickPx : lengthPx;
    const h = vertical ? lengthPx : thickPx;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    const numPlies = 17;
    const hplPx = topCoatHex ? 5 : 0; // ~0.8mm HPL toplaag aan beide buitenzijden
    const coreThick = thickPx - hplPx * 2;
    const plyPx = coreThick / numPlies;

    const lightPlies = ['#ebd9bc', '#e5d1b1', '#ecdcc2', '#e2cca9'];
    const darkPlies = ['#cfa978', '#c8a06e', '#d5b284', '#c59c69'];

    for (let i = 0; i < numPlies; i++) {
        const isCross = i % 2 === 1;
        const palette = isCross ? darkPlies : lightPlies;
        const baseColor = palette[i % palette.length];
        const pos = hplPx + i * plyPx;

        ctx.fillStyle = baseColor;
        if (vertical) {
            ctx.fillRect(pos, 0, Math.ceil(plyPx) + 1, lengthPx);
        } else {
            ctx.fillRect(0, pos, lengthPx, Math.ceil(plyPx) + 1);
        }

        // Fijne houtnerf/poriën binnen elke fineerlaag
        ctx.fillStyle = isCross ? 'rgba(115, 76, 38, 0.14)' : 'rgba(145, 106, 62, 0.08)';
        for (let s = 0; s < lengthPx; s += 6) {
            const jitter = ((s * 37 + i * 19) % 10) / 10;
            if (jitter > 0.45) {
                const segLen = 4 + ((s + i * 7) % 10);
                if (vertical) {
                    ctx.fillRect(pos + plyPx * 0.25, s, Math.max(1, plyPx * 0.5), segLen);
                } else {
                    ctx.fillRect(s, pos + plyPx * 0.25, segLen, Math.max(1, plyPx * 0.5));
                }
            }
        }

        // Subtiele donkere lijmlijn tussen de fineerlagen
        if (i > 0) {
            ctx.fillStyle = 'rgba(98, 66, 34, 0.36)';
            if (vertical) {
                ctx.fillRect(pos - 0.5, 0, 1.1, lengthPx);
            } else {
                ctx.fillRect(0, pos - 0.5, lengthPx, 1.1);
            }
        }
    }

    // Optionele gekleurde HPL/melamine toplaag (0.8mm) aan boven- en onderzijde van de 24mm plaat
    if (topCoatHex) {
        ctx.fillStyle = '#' + topCoatHex.replace('#', '');
        if (vertical) {
            ctx.fillRect(0, 0, hplPx, lengthPx);
            ctx.fillRect(thickPx - hplPx, 0, hplPx, lengthPx);
        } else {
            ctx.fillRect(0, 0, lengthPx, hplPx);
            ctx.fillRect(0, thickPx - hplPx, lengthPx, hplPx);
        }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = vertical ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = vertical ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer?.capabilities?.getMaxAnisotropy ? Math.min(16, renderer.capabilities.getMaxAnisotropy()) : 8;
    return tex;
}

function getBirchPlyMaterialSet(shelfColor) {
    const isNatural = shelfColor?.finish === 'birch-natural' || shelfColor?.finish === '3ply';
    const hex = (shelfColor?.hex || (isNatural ? 'E6D4B8' : 'EFEFED')).replace('#', '').toUpperCase();
    const cacheKey = `${isNatural ? 'natural' : 'hpl'}:${hex}`;
    if (birchPlyCache.has(cacheKey)) return birchPlyCache.get(cacheKey);

    let faceMat;
    if (isNatural) {
        const faceTex = createBirchNaturalFaceTexture();
        faceMat = new THREE.MeshStandardMaterial({
            color: new THREE.Color('#ffffff'),
            map: faceTex,
            roughness: 0.62,
            metalness: 0.02,
            envMapIntensity: 0.55
        });
    } else {
        // Matte HPL/melamine toplaag op 24mm berken multiplex (strak & egaal, geen MDF-vezels)
        faceMat = new THREE.MeshStandardMaterial({
            color: new THREE.Color('#' + hex),
            roughness: shelfColor?.roughness ?? 0.76,
            metalness: 0.02,
            envMapIntensity: 0.45
        });
    }

    const edgeHMap = createBirchPlyEdgeTexture(false, isNatural ? null : hex);
    const edgeVMap = createBirchPlyEdgeTexture(true, isNatural ? null : hex);

    const edgeHMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#ffffff'),
        map: edgeHMap,
        roughness: 0.68,
        metalness: 0.02,
        envMapIntensity: 0.45
    });
    const edgeVMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#ffffff'),
        map: edgeVMap,
        roughness: 0.68,
        metalness: 0.02,
        envMapIntensity: 0.45
    });

    const matSet = {
        is3Ply: true,
        faceMat,
        edgeHMat,
        edgeVMat,
        horizontal: [edgeHMat, edgeHMat, faceMat, faceMat, edgeHMat, edgeHMat],
        vertical: [faceMat, faceMat, edgeVMat, edgeVMat, edgeVMat, edgeVMat],
        front: [edgeVMat, edgeVMat, edgeHMat, edgeHMat, faceMat, faceMat]
    };
    birchPlyCache.set(cacheKey, matSet);
    return matSet;
}

function createShelfMaterial(shelfColor) {
    const hex = (shelfColor?.hex || 'EFEFED').replace('#', '');
    if (shelfColor?.finish === '3ply') {
        return get3PlyPbrMaterialSet(hex);
    }

    const valTex = getValchromatPbrTextures();
    return new THREE.MeshStandardMaterial({
        color: new THREE.Color('#' + hex),
        map: valTex.albedoMap,
        bumpMap: valTex.bumpMap,
        bumpScale: 0.0012,
        roughnessMap: valTex.roughnessMap,
        roughness: 0.98,
        metalness: 0.02,
        envMapIntensity: 0.45
    });
}

function createCarcassMaterial(carcassHex) {
    return new THREE.MeshStandardMaterial({
        color: new THREE.Color('#' + (carcassHex || 'F7F7F5').replace('#', '')),
        roughness: 0.55,
        metalness: 0.02
    });
}

const frontTextureCache = new Map();

function getProceduralFrontTexture(kind, hex) {
    const cacheKey = `${kind}:${hex}`;
    if (frontTextureCache.has(cacheKey)) return frontTextureCache.get(cacheKey);

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#' + hex;
    ctx.fillRect(0, 0, 256, 256);

    if (kind === 'forbo') {
        // Subtle organic matte linoleum micro-grain
        for (let i = 0; i < 2400; i++) {
            const x = Math.random() * 256;
            const y = Math.random() * 256;
            const a = 0.02 + Math.random() * 0.035;
            ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(20,18,15,${a})`;
            ctx.fillRect(x, y, 2, 2);
        }
    } else if (kind === 'kvadrat') {
        // Fine Kvadrat wool textile cross-weave
        for (let y = 0; y < 256; y += 4) {
            ctx.fillStyle = y % 8 === 0 ? 'rgba(0,0,0,0.09)' : 'rgba(255,255,255,0.07)';
            ctx.fillRect(0, y, 256, 2);
        }
        for (let x = 0; x < 256; x += 4) {
            ctx.fillStyle = x % 8 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.06)';
            ctx.fillRect(x, 0, 2, 256);
        }
        for (let i = 0; i < 900; i++) {
            ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
            ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
        }
    } else if (kind === 'fluted') {
        // Vertical fluted wood slats
        const slatW = 16;
        for (let x = 0; x < 256; x += slatW) {
            const grad = ctx.createLinearGradient(x, 0, x + slatW, 0);
            grad.addColorStop(0, 'rgba(0,0,0,0.28)');
            grad.addColorStop(0.18, 'rgba(255,248,235,0.12)');
            grad.addColorStop(0.55, 'rgba(255,255,255,0.02)');
            grad.addColorStop(0.88, 'rgba(0,0,0,0.18)');
            grad.addColorStop(1, 'rgba(0,0,0,0.34)');
            ctx.fillStyle = grad;
            ctx.fillRect(x, 0, slatW, 256);
        }
    } else if (kind === 'brushed') {
        // Fine horizontal brushed metal streaks
        for (let y = 0; y < 256; y += 2) {
            const a = 0.03 + Math.random() * 0.07;
            ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 0.8})`;
            ctx.fillRect(0, y, 256, 1.5);
        }
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    if (kind === 'kvadrat') texture.repeat.set(3, 3);
    else if (kind === 'fluted') texture.repeat.set(2, 1);
    else if (kind === 'forbo') texture.repeat.set(2, 2);

    frontTextureCache.set(cacheKey, texture);
    return texture;
}

function createFrontMaterial(frontColor) {
    const fc = typeof frontColor === 'string' ? { hex: frontColor } : (frontColor || {});
    const hex = (fc.hex || 'CFC5B6').replace('#', '');
    const finish = fc.finish || fc.material || 'fenix';

    if (finish === 'kvadrat') {
        const tex = getProceduralFrontTexture('kvadrat', hex);
        const sheenCol = new THREE.Color('#' + hex).lerp(new THREE.Color(0xffffff), 0.35);
        return new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            map: tex,
            bumpMap: tex,
            bumpScale: 0.0028,
            roughness: 0.94,
            metalness: 0.0,
            sheen: 0.65,
            sheenRoughness: 0.82,
            sheenColor: sheenCol,
            envMapIntensity: 0.35
        });
    }
    if (finish === 'fluted') {
        const tex = getProceduralFrontTexture('fluted', hex);
        return new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: tex,
            bumpMap: tex,
            bumpScale: 0.0065,
            roughness: 0.58,
            metalness: 0.03,
            envMapIntensity: 0.7
        });
    }
    if (finish === 'brushed') {
        const tex = getProceduralFrontTexture('brushed', hex);
        return new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: tex,
            roughness: 0.28,
            metalness: 0.78,
            envMapIntensity: 1.2
        });
    }
    if (finish === 'forbo') {
        const tex = getProceduralFrontTexture('forbo', hex);
        return new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: tex,
            roughness: 0.88,
            metalness: 0.01,
            envMapIntensity: 0.32
        });
    }

    if (finish === 'gloss') {
        // Hoogglans HPL: spiegelgladde laklaag met hoge clearcoat-reflectie
        return new THREE.MeshPhysicalMaterial({
            color: new THREE.Color('#' + hex),
            roughness: 0.07,
            metalness: 0.04,
            clearcoat: 1.0,
            clearcoatRoughness: 0.035,
            reflectivity: 0.96,
            envMapIntensity: 1.55
        });
    }
    if (finish === 'arpa') {
        // Arpa HPL: strak zijdemat HPL met subtiele satijnglans
        return new THREE.MeshStandardMaterial({
            color: new THREE.Color('#' + hex),
            roughness: 0.62,
            metalness: 0.02,
            envMapIntensity: 0.45
        });
    }
    if (finish === 'pfleiderer') {
        // Pfleiderer XTreme Matt / Duropal: vol anti-fingerprint mat
        return new THREE.MeshStandardMaterial({
            color: new THREE.Color('#' + hex),
            roughness: 0.76,
            metalness: 0.01,
            envMapIntensity: 0.36
        });
    }

    // FENIX NTM: diep, verzadigd ultra-mat zonder melkachtige waas
    return new THREE.MeshStandardMaterial({
        color: new THREE.Color('#' + hex),
        roughness: 0.82,
        metalness: 0.01,
        envMapIntensity: 0.32
    });
}

function createFootMaterial() {
    return new THREE.MeshStandardMaterial({
        color: 0x26282a,
        roughness: 0.4,
        metalness: 0.6
    });
}

function getRadioTexture(isSelected) {
    if (isSelected && radioClosedTextureCache) return radioClosedTextureCache;
    if (!isSelected && radioOpenTextureCache) return radioOpenTextureCache;

    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;

    // Crisp soft shadow so pure white stays clearly visible on both light & dark fronts
    ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
    ctx.shadowBlur = 5;

    if (isSelected) {
        // Bold solid filled white circle
        ctx.beginPath();
        ctx.arc(c, c, 48, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
    } else {
        // Bold hollow white ring
        ctx.beginPath();
        ctx.arc(c, c, 42, 0, Math.PI * 2);
        ctx.lineWidth = 14;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    if (isSelected) radioClosedTextureCache = texture;
    else radioOpenTextureCache = texture;
    return texture;
}

function getPlayTexture(mode = 'both') {
    if (playButtonTextureCache.has(mode)) return playButtonTextureCache.get(mode);

    // 2:1 transparante schuifpijlen links en/of rechts naast het centrale Ø 25mm vingergat (zonder rondje)
    const w = 256;
    const h = 128;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const cx = w / 2;
    const cy = h / 2;

    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 7;
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 9;

    // Grote linker schuifpijl ‹
    if (mode === 'left' || mode === 'both') {
        ctx.beginPath();
        ctx.moveTo(cx - 46, cy - 32);
        ctx.lineTo(cx - 78, cy);
        ctx.lineTo(cx - 46, cy + 32);
        ctx.stroke();
    }

    // Grote rechter schuifpijl ›
    if (mode === 'right' || mode === 'both') {
        ctx.beginPath();
        ctx.moveTo(cx + 46, cy - 32);
        ctx.lineTo(cx + 78, cy);
        ctx.lineTo(cx + 46, cy + 32);
        ctx.stroke();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    playButtonTextureCache.set(mode, texture);
    return texture;
}

function getEcoBadgeTexture() {
    if (ecoBadgeTextureCache) return ecoBadgeTextureCache;

    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    // Exact Material Symbols Outlined "eco" leaf path (viewBox 0 -960 960 960)
    const ecoPath = new Path2D(
        'M216-176q-45-45-70.5-104T120-402q0-63 24-124.5T222-642q35-35 86.5-60t122-39.5Q501-756 591.5-759t202.5 7q8 106 5 195t-16.5 160.5q-13.5 71.5-38 125T684-182q-53 53-112.5 77.5T450-80q-65 0-127-25.5T216-176Zm112-16q29 17 59.5 24.5T450-160q46 0 91-18.5t86-59.5q18-18 36.5-50.5t32-85Q709-426 716-500.5t2-177.5q-49-2-110.5-1.5T485-670q-61 9-116 29t-90 55q-45 45-62 89t-17 85q0 59 22.5 103.5T262-246q42-80 111-153.5T534-520q-72 63-125.5 142.5T328-192Z'
    );

    ctx.save();
    // Subtle soft shadow so the green outline stays crisp on both light & dark fronts
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = 4;

    const scale = (size * 0.86) / 960;
    const pad = size * 0.07;
    ctx.translate(pad, pad + 960 * scale);
    ctx.scale(scale, scale);

    ctx.fillStyle = '#38965d';
    ctx.fill(ecoPath);
    ctx.restore();

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    ecoBadgeTextureCache = texture;
    return texture;
}

function addBoxMesh(parent, w, h, d, x, y, z, material) {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
}

function createSlidingPanelWithHoleGeometry(w, h, depth) {
    const hw = w / 2;
    const hh = h / 2;
    const r = 0.0015; // Subtle outer corner radius

    const shape = new THREE.Shape();
    shape.moveTo(-hw + r, -hh);
    shape.lineTo(hw - r, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
    shape.lineTo(hw, hh - r);
    shape.quadraticCurveTo(hw, hh, hw - r, hh);
    shape.lineTo(-hw + r, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
    shape.lineTo(-hw, -hh + r);
    shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

    // Single centered round CNC finger hole (Ø 25mm) — always stays clear of variable 2-rail panel overlap & fully reversible
    const holeR = 0.0125; // 25mm diameter
    const holePath = new THREE.Path();
    holePath.absarc(0, 0, holeR, 0, Math.PI * 2, true);
    shape.holes.push(holePath);

    const bevel = 0.0006; // Strakke micro-velling zodat de dunne HPL-toplaag scherp overgaat in de naturel MDF-kern
    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.002, depth - bevel * 2),
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 3,
        curveSegments: 48
    });

    // Center along Z so front/back faces match BoxGeometry positioning
    geo.translate(0, 0, -(depth - bevel * 2) / 2);

    // Normalize planar UVs to [0..1] across panelW x panelH so textures (Kvadrat, Fluted, Brushed, Forbo) scale cleanly
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
        const u = (pos.getX(i) + hw) / w;
        const v = (pos.getY(i) + hh) / h;
        uv.setXY(i, u, v);
    }
    uv.needsUpdate = true;
    return geo;
}

function addRoundedBoxMesh(parent, w, h, d, x, y, z, material, radius = 0.0016, segments = 2) {
    const safeR = Math.min(radius, w * 0.25, h * 0.25, d * 0.25);
    const geo = new RoundedBoxGeometry(w, h, d, segments, safeR);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
}

const photoOverlayImageCache = new Map();

function getPhotoOverlayImage(dataUrl) {
    if (!dataUrl) return null;
    const cached = photoOverlayImageCache.get(dataUrl);
    if (cached) return cached;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
        if (window.FEATUREDMODEL && window.FEATUREDMODEL.photoOverlay?.dataUrl === dataUrl) {
            loadModelData(window.FEATUREDMODEL);
        }
    };
    img.src = dataUrl;
    photoOverlayImageCache.set(dataUrl, img);
    return img;
}

function buildModule(mod, layerHeightMm, depthMm, xStartM, yBottomM, layerIndex, moduleIndex, carcassMat, hasShelfBelow = true, hasShelfAbove = true, includeOverlays = true, leftNeighborColor = null, rightNeighborColor = null, cabinetWidthM = 1.5, isOverlapMode = false, photoOverlayCtx = null) {
    const gap = 0.0015; // 1.5mm crisp seam between adjacent modules
    const w = mod.width / 1000 - gap * 2;
    const h = layerHeightMm / 1000;
    const d = depthMm / 1000;
    const panelT = 0.018; // 18mm carcass wall thickness
    const backT = 0.008;  // 8mm back panel
    const frontT = 0.018; // 18mm hinged door / drawer front thickness
    const railZoneD = 0.040; // 40mm front zone (10mm voorlip + U-profiel 12mm + 5mm zichtbare plaat + U-profiel 12mm)
    const isSliding = mod.type === 'sliding';
    const hasFront = mod.type === 'door' || mod.type === 'drawer' || isSliding;

    // Sliding modules sit 30mm recessed behind the 3-rail zone; doors/drawers sit 18mm behind their front
    const carcassD = isSliding ? d - railZoneD : (hasFront ? d - frontT : d);
    const carcassZ = isSliding ? -railZoneD / 2 : (hasFront ? -frontT / 2 : 0);

    const moduleGroup = new THREE.Group();
    const xCenter = xStartM + (mod.width / 1000) / 2;
    const yCenter = yBottomM + h / 2;
    moduleGroup.position.set(xCenter, yCenter, 0);
    moduleGroup.userData = { layerIndex, moduleIndex, type: mod.type };

    // Only build individual white carcass boxes for legacy door/drawer/open modules.
    // Sliding cabinets use continuous frame-colored back panels & 18mm vertical dividers (tussenschotten) on the 540mm bay grid.
    const innerW = Math.max(0.01, w - panelT * 2);
    if (!isSliding) {
        const needBottomPanel = hasFront || !hasShelfBelow;
        const needTopPanel = hasFront || !hasShelfAbove;
        const innerH = Math.max(0.01, h - (needBottomPanel ? panelT : 0) - (needTopPanel ? panelT : 0));
        const backY = ((needBottomPanel ? panelT : 0) - (needTopPanel ? panelT : 0)) / 2;

        const leftWallMat = !hasFront && leftNeighborColor ? createFrontMaterial(leftNeighborColor) : carcassMat;
        const rightWallMat = !hasFront && rightNeighborColor ? createFrontMaterial(rightNeighborColor) : carcassMat;

        addBoxMesh(moduleGroup, panelT, h, carcassD, -w / 2 + panelT / 2, 0, carcassZ, leftWallMat);
        addBoxMesh(moduleGroup, panelT, h, carcassD, w / 2 - panelT / 2, 0, carcassZ, rightWallMat);
        if (needBottomPanel) {
            addBoxMesh(moduleGroup, innerW, panelT, carcassD, 0, -h / 2 + panelT / 2, carcassZ, carcassMat);
        }
        if (needTopPanel) {
            addBoxMesh(moduleGroup, innerW, panelT, carcassD, 0, h / 2 - panelT / 2, carcassZ, carcassMat);
        }
        addBoxMesh(moduleGroup, innerW, innerH, backT, 0, backY, carcassZ - carcassD / 2 + backT / 2, carcassMat);
    }

    // Invisible click target for open modules so clicking them selects them in UI
    if (mod.type === 'open') {
        const hitMesh = new THREE.Mesh(
            new THREE.BoxGeometry(w, h, d),
            new THREE.MeshBasicMaterial({ visible: false })
        );
        hitMesh.userData = {
            layerIndex,
            moduleIndex,
            action: 'select'
        };
        moduleGroup.add(hitMesh);
        interactables.push(hitMesh);
    }

    const frontMat = createFrontMaterial(mod.frontColor);
    const reveal = 0.002; // 2mm front reveal gap
    const frontZ = d / 2 - frontT / 2;
    let moduleAnimState = null;
    const playTargets = [];

    if (mod.type === 'door') {
        const isDouble = mod.width >= 600;
        const doorH = h - reveal * 2;

        if (isDouble) {
            const singleDoorW = (w - reveal * 3) / 2;

            // Left door pivot (hinge on far left)
            const leftPivot = new THREE.Group();
            leftPivot.position.set(-w / 2 + reveal, 0, frontZ);
            const leftDoor = addRoundedBoxMesh(leftPivot, singleDoorW, doorH, frontT, singleDoorW / 2, 0, 0, frontMat);
            moduleGroup.add(leftPivot);

            // Right door pivot (hinge on far right)
            const rightPivot = new THREE.Group();
            rightPivot.position.set(w / 2 - reveal, 0, frontZ);
            const rightDoor = addRoundedBoxMesh(rightPivot, singleDoorW, doorH, frontT, -singleDoorW / 2, 0, 0, frontMat);
            moduleGroup.add(rightPivot);

            moduleAnimState = {
                kind: 'doubleDoor',
                leftPivot,
                rightPivot,
                isOpen: false,
                progress: 0,
                autoCloseTimer: null
            };
            animations.push(moduleAnimState);

            leftDoor.userData = { layerIndex, moduleIndex, action: 'select' };
            rightDoor.userData = { layerIndex, moduleIndex, action: 'select' };
            interactables.push(leftDoor, rightDoor);
        } else {
            const doorW = w - reveal * 2;

            const pivot = new THREE.Group();
            pivot.position.set(-w / 2 + reveal, 0, frontZ);
            const doorMesh = addRoundedBoxMesh(pivot, doorW, doorH, frontT, doorW / 2, 0, 0, frontMat);
            moduleGroup.add(pivot);

            moduleAnimState = {
                kind: 'singleDoor',
                pivot,
                isOpen: false,
                progress: 0,
                autoCloseTimer: null
            };
            animations.push(moduleAnimState);

            doorMesh.userData = { layerIndex, moduleIndex, action: 'select' };
            interactables.push(doorMesh);
        }
    } else if (mod.type === 'drawer') {
        const frontW = w - reveal * 2;
        const layout = mod.drawerLayout || '1';

        // Bottom-to-top height ratios for stacked drawers
        let ratios = [1];
        if (layout === '2-equal' && layerHeightMm >= 270) {
            ratios = [1, 1];
        } else if (layout === '2-asym' && layerHeightMm >= 360) {
            ratios = [2, 1]; // Onderste hoog (240mm), bovenste laag (120mm)
        } else if (layout === '3-equal' && layerHeightMm >= 360) {
            ratios = [1, 1, 1];
        }

        const count = ratios.length;
        const totalRatio = ratios.reduce((a, b) => a + b, 0);
        const betweenGap = 0.0025; // 2.5mm strakke horizontale voeg tussen lades
        const usableH = h - reveal * 2 - betweenGap * (count - 1);
        const boxW = Math.max(0.02, innerW - 0.016);
        const boxD = Math.max(0.05, carcassD - 0.025);
        const boxWall = 0.012;
        const boxZ = frontZ - frontT / 2 - boxD / 2;
        const baseMaxPull = Math.min(0.24, carcassD * 0.62);

        let cursorY = -h / 2 + reveal;

        ratios.forEach((ratio, idx) => {
            const subFrontH = usableH * (ratio / totalRatio);
            const subCenterY = cursorY + subFrontH / 2;
            cursorY += subFrontH + betweenGap;

            const subGroup = new THREE.Group();
            const frontMesh = addRoundedBoxMesh(subGroup, frontW, subFrontH, frontT, 0, subCenterY, frontZ, frontMat);

            // Inner white drawer box behind each front
            const subBoxH = Math.max(0.025, subFrontH - 0.032);
            const subBoxY = subCenterY - (subFrontH - subBoxH) / 2 + 0.008;
            addBoxMesh(subGroup, boxWall, subBoxH, boxD, -boxW / 2 + boxWall / 2, subBoxY, boxZ, carcassMat);
            addBoxMesh(subGroup, boxWall, subBoxH, boxD, boxW / 2 - boxWall / 2, subBoxY, boxZ, carcassMat);
            addBoxMesh(subGroup, boxW, boxWall, boxD, 0, subBoxY - subBoxH / 2 + boxWall / 2, boxZ, carcassMat);
            addBoxMesh(subGroup, boxW, subBoxH, boxWall, 0, subBoxY, boxZ - boxD / 2 + boxWall / 2, carcassMat);

            moduleGroup.add(subGroup);

            // Each stacked drawer opens individually with its own centered play button
            const subAnimState = {
                kind: 'drawerStack',
                items: [{ group: subGroup, maxPull: baseMaxPull }],
                isOpen: false,
                progress: 0,
                autoCloseTimer: null
            };
            animations.push(subAnimState);
            playTargets.push({
                playKey: `${layerIndex}:${moduleIndex}:${idx}`,
                subIndex: idx,
                centerY: subCenterY,
                targetH: subFrontH,
                animState: subAnimState
            });

            frontMesh.userData = { layerIndex, moduleIndex, subIndex: idx, action: 'select' };
            interactables.push(frontMesh);
        });
    } else if (isSliding) {
        // Slim 8mm sliding panel sitting in one of the 2 alternating front rails (rail 0 = back, 1 = front)
        const railIdx = mod.rail !== undefined ? (Number(mod.rail) % 2) : (moduleIndex % 2);
        const slidingT = 0.008; // 8mm schuifpaneel
        const railZs = [
            d / 2 - 0.033, // Spoor 0 (achterste losse U-profiel: 27–39mm vanaf voorrand, hart 33mm)
            d / 2 - 0.016  // Spoor 1 (voorste losse U-profiel: 10–22mm vanaf voorrand, hart 16mm)
        ];
        const panelZ = railZs[railIdx] ?? railZs[0];
        // In overlapMode gebruiken we de exacte fysieke standaard paneelbreedte (300 / 450 / 600 mm)
        // zonder extra +20mm; de 2 sporen vangen het verschil op via gelijkmatig verdeelde overlap.
        const isLeftEdge = xStartM <= -cabinetWidthM / 2 + 0.002;
        const isRightEdge = (xStartM + mod.width / 1000) >= cabinetWidthM / 2 - 0.002;
        const extraW = isOverlapMode ? 0 : 0.020;
        const panelW = mod.width / 1000 + extraW;
        const panelOffsetX = isOverlapMode
            ? 0
            : (isLeftEdge && !isRightEdge
                ? extraW / 2
                : isRightEdge && !isLeftEdge
                    ? -extraW / 2
                    : 0);
        const panelH = h + 0.002; // Rust onderin in het 5mm aluminium opbouwprofiel en steekt boven in de ingefreesde 9mm groef

        const slideGroup = new THREE.Group();

        // Real CNC-drilled through-hole (Ø 26mm) right through the 6mm sliding panel
        const holeRadius = 0.013; // 26mm diameter
        const gripMarginX = Math.min(0.042, panelW * 0.15);
        // Place finger hole on the trailing edge (stays visible when slid open)
        const gripSide = (xStartM + mod.width / 1000) < (cabinetWidthM / 2 - 0.005) ? -1 : 1;
        const gripX = gripSide * (panelW / 2 - gripMarginX);

        const slideGeo = createSlidingPanelWithHoleGeometry(panelW, panelH, slidingT, gripX, holeRadius);
        const valTex = getValchromatPbrTextures();
        const mdfCoreMat = new THREE.MeshStandardMaterial({
            color: 0xc2a47a, // Warm naturel MDF-kern (zichtbaar in de vingergaten en langs de 8mm snijrand)
            map: valTex.albedoMap,
            bumpMap: valTex.bumpMap,
            bumpScale: 0.0009,
            roughness: 0.90,
            metalness: 0.0,
            envMapIntensity: 0.25
        });
        let slidingFrontMat = frontMat;
        if (photoOverlayCtx && photoOverlayCtx.img && photoOverlayCtx.img.complete && photoOverlayCtx.img.naturalWidth > 0) {
            const pLeft = xCenter + panelOffsetX - panelW / 2;
            const pRight = xCenter + panelOffsetX + panelW / 2;
            const pBot = yCenter - panelH / 2;
            const pTop = yCenter + panelH / 2;
            const fx0 = (pLeft + photoOverlayCtx.widthM / 2) / photoOverlayCtx.widthM;
            const fx1 = (pRight + photoOverlayCtx.widthM / 2) / photoOverlayCtx.widthM;
            const fy0 = (pBot - photoOverlayCtx.frontBottomY) / photoOverlayCtx.frontTotalHM;
            const fy1 = (pTop - photoOverlayCtx.frontBottomY) / photoOverlayCtx.frontTotalHM;

            const u0 = photoOverlayCtx.uStart + fx0 * photoOverlayCtx.visU;
            const u1 = photoOverlayCtx.uStart + fx1 * photoOverlayCtx.visU;
            const v0 = photoOverlayCtx.vStart + fy0 * photoOverlayCtx.visV;
            const v1 = photoOverlayCtx.vStart + fy1 * photoOverlayCtx.visV;

            const panelPhotoTex = new THREE.Texture(photoOverlayCtx.img);
            panelPhotoTex.colorSpace = THREE.SRGBColorSpace;
            panelPhotoTex.wrapS = THREE.ClampToEdgeWrapping;
            panelPhotoTex.wrapT = THREE.ClampToEdgeWrapping;
            panelPhotoTex.anisotropy = 8;
            panelPhotoTex.repeat.set(Math.max(0.0001, u1 - u0), Math.max(0.0001, v1 - v0));
            panelPhotoTex.offset.set(u0, v0);
            panelPhotoTex.needsUpdate = true;

            slidingFrontMat = new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: panelPhotoTex,
                roughness: 0.42,
                metalness: 0.02,
                envMapIntensity: 0.45
            });
        }

        const slideMesh = new THREE.Mesh(slideGeo, [slidingFrontMat, mdfCoreMat]);
        slideMesh.position.set(panelOffsetX, 0, panelZ);
        slideMesh.castShadow = true;
        slideMesh.receiveShadow = true;
        slideGroup.add(slideMesh);

        // 3D sustainability eco-leaf outline directly in top-left corner of remnant sliding panels
        if (includeOverlays && typeof window.isFrontColorInRemnantStock === 'function' && window.isFrontColorInRemnantStock(mod.frontColor)) {
            const ecoSize = Math.min(0.048, h * 0.34, w * 0.22);
            const ecoMargin = Math.max(0.030, ecoSize * 0.72);
            const ecoMat = new THREE.MeshBasicMaterial({
                map: getEcoBadgeTexture(),
                transparent: true,
                depthWrite: false,
                toneMapped: false
            });
            const ecoMesh = new THREE.Mesh(new THREE.PlaneGeometry(ecoSize, ecoSize), ecoMat);
            // Top-left corner of the sliding panel (moves smoothly with the panel!)
            ecoMesh.position.set(-panelW / 2 + ecoMargin, panelH / 2 - ecoMargin, panelZ + slidingT / 2 + 0.0012);
            ecoMesh.visible = showRadioButtons;
            slideGroup.add(ecoMesh);
            ecoBadges.push(ecoMesh);
            overlayMeshes.push(ecoMesh);
        }

        moduleGroup.add(slideGroup);

        const gripKeepVisible = 0.068;
        const targetTravel = Math.max(0.14, mod.width / 1000 - gripKeepVisible);
        const baseLeft = xCenter + panelOffsetX - panelW / 2;

        moduleAnimState = {
            kind: 'sliding',
            isLive: includeOverlays,
            layerIndex,
            moduleIndex,
            railIdx,
            group: slideGroup,
            baseLeft,
            panelW,
            cabinetHalfW: cabinetWidthM / 2,
            targetTravel,
            slideDeltaX: targetTravel, // Final direction & physical distance resolved against same-rail neighbors in resolveSlidingRailLimits()
            isOpen: false,
            progress: 0,
            autoCloseTimer: null
        };
        if (includeOverlays) {
            animations.push(moduleAnimState);
        }

        slideMesh.userData = { layerIndex, moduleIndex, action: 'select' };
        interactables.push(slideMesh);
    }

    // 3D UI overlays: radio button (top-right of every module) & play button (center of openable modules)
    if (includeOverlays) {
        const key = `${layerIndex}:${moduleIndex}`;
        const isSelected =
            selectedModuleRef &&
            selectedModuleRef.layerIndex === layerIndex &&
            selectedModuleRef.moduleIndex === moduleIndex;

        // Place overlays flush against the actual front surface (accounting for 2-rail depth on sliding panels)
        const slidingRailIdx = isSliding ? (mod.rail !== undefined ? (Number(mod.rail) % 2) : (moduleIndex % 2)) : 1;
        const overlayBaseZ = isSliding
            ? [d / 2 - 0.033 + 0.004, d / 2 - 0.016 + 0.004][slidingRailIdx]
            : d / 2;

        // Radio button gecentreerd midden-boven (blijft altijd vrij van overlappende buurpanelen op 2 sporen)
        const radioSize = Math.min(0.050, h * 0.32, w * 0.26);
        const radioMargin = Math.max(0.028, radioSize * 0.65);
        const radioMat = new THREE.MeshBasicMaterial({
            map: getRadioTexture(!!isSelected),
            transparent: true,
            depthWrite: false,
            toneMapped: false
        });
        const radioMesh = new THREE.Mesh(new THREE.PlaneGeometry(radioSize, radioSize), radioMat);
        radioMesh.position.set(0, h / 2 - radioMargin, overlayBaseZ + 0.0012);
        radioMesh.visible = showRadioButtons && !photoOverlayCtx;
        radioMesh.userData = { layerIndex, moduleIndex, action: 'select', isOverlayButton: true };
        moduleGroup.add(radioMesh);
        radioButtonsMap.set(key, radioMesh);
        overlayMeshes.push(radioMesh);
        interactables.unshift(radioMesh); // Prioritize over module body in raycast

        // Schuif-overlay (‹ ○ ›) rondom het centrale vingergat — midden blijft transparant zodat het 3D gat zichtbaar blijft
        const targetsToCreate = playTargets.length > 0
            ? playTargets
            : (moduleAnimState ? [{ playKey: key, subIndex: undefined, centerY: 0, targetH: h, animState: moduleAnimState }] : []);

        for (const pt of targetsToCreate) {
            const playH = Math.min(0.088, pt.targetH * 0.56);
            const playW = playH * 2;
            const playMat = new THREE.MeshBasicMaterial({
                map: getPlayTexture(),
                transparent: true,
                opacity: 0,
                depthWrite: false,
                toneMapped: false
            });
            const playMesh = new THREE.Mesh(new THREE.PlaneGeometry(playW, playH), playMat);
            playMesh.position.set(0, pt.centerY, overlayBaseZ + 0.0015);
            playMesh.visible = false; // Only visible on hover & when closed/not animating
            playMesh.userData = {
                layerIndex,
                moduleIndex,
                subIndex: pt.subIndex,
                action: 'play',
                animState: pt.animState,
                isOverlayButton: true
            };
            moduleGroup.add(playMesh);
            playButtonsMap.set(pt.playKey, { mesh: playMesh, animState: pt.animState, targetOpacity: 0 });
            overlayMeshes.push(playMesh);
            interactables.unshift(playMesh); // Prioritize over module body in raycast
        }
    }

    moduleGroupsMap.set(`${layerIndex}:${moduleIndex}`, { group: moduleGroup, w, h, d });

    return moduleGroup;
}

function updateSelectionHighlight() {
    const selectedKey = selectedModuleRef
        ? `${selectedModuleRef.layerIndex}:${selectedModuleRef.moduleIndex}`
        : null;

    // Update all radio buttons (open vs. filled circle)
    radioButtonsMap.forEach((mesh, key) => {
        const isSel = key === selectedKey;
        if (mesh.material) {
            mesh.material.map = getRadioTexture(isSel);
            mesh.material.needsUpdate = true;
        }
    });
}

function createHardcoverBookGroup(w, h, d, coverHex) {
    const book = new THREE.Group();
    const coverT = Math.min(0.0024, h * 0.14);
    const overhang = 0.0035;

    const coverMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(coverHex),
        roughness: 0.86,
        metalness: 0.0
    });
    const pageMat = new THREE.MeshStandardMaterial({
        color: 0xf4f0e6,
        roughness: 0.94,
        metalness: 0.0
    });

    // Paper page block (recessed slightly from cover edges on 3 open sides; spine sits at +Z front)
    const pageGeo = new THREE.BoxGeometry(w - overhang * 2, Math.max(0.004, h - coverT * 2), d - overhang);
    const pageMesh = new THREE.Mesh(pageGeo, pageMat);
    pageMesh.position.set(0, 0, -overhang * 0.5);
    pageMesh.castShadow = true;
    pageMesh.receiveShadow = true;
    book.add(pageMesh);

    // Top cover
    const boardGeo = new RoundedBoxGeometry(w, coverT, d, 2, 0.0008);
    const topCover = new THREE.Mesh(boardGeo, coverMat);
    topCover.position.set(0, h / 2 - coverT / 2, 0);
    topCover.castShadow = true;
    topCover.receiveShadow = true;
    book.add(topCover);

    // Bottom cover
    const botCover = new THREE.Mesh(boardGeo, coverMat);
    botCover.position.set(0, -h / 2 + coverT / 2, 0);
    botCover.castShadow = true;
    botCover.receiveShadow = true;
    book.add(botCover);

    // Spine along +Z front edge (stays facing forward for both flat stacks and upright Z-rotated books)
    const spineGeo = new RoundedBoxGeometry(w, h, coverT * 1.4, 2, 0.0008);
    const spine = new THREE.Mesh(spineGeo, coverMat);
    spine.position.set(0, 0, d / 2 - coverT * 0.7);
    spine.castShadow = true;
    spine.receiveShadow = true;
    book.add(spine);

    return book;
}

function createCeramicVaseMesh(profilePoints, colorHex, roughness = 0.86) {
    const pts = profilePoints.map(([r, y]) => new THREE.Vector2(r, y));
    const geo = new THREE.LatheGeometry(pts, 36);
    const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(colorHex),
        roughness,
        metalness: 0.02,
        side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
}

function createOrganicBranchGroup() {
    const branchGroup = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({
        color: 0x4b3e32,
        roughness: 0.92,
        metalness: 0.0
    });
    const leafMatA = new THREE.MeshStandardMaterial({
        color: 0x67755b,
        roughness: 0.78,
        metalness: 0.0,
        side: THREE.DoubleSide
    });
    const leafMatB = new THREE.MeshStandardMaterial({
        color: 0x7a886d,
        roughness: 0.76,
        metalness: 0.0,
        side: THREE.DoubleSide
    });

    // Elongated olive / eucalyptus leaf shape
    const leafShape = new THREE.Shape();
    leafShape.moveTo(0, 0);
    leafShape.quadraticCurveTo(0.009, 0.015, 0, 0.042);
    leafShape.quadraticCurveTo(-0.009, 0.015, 0, 0);
    const leafGeo = new THREE.ShapeGeometry(leafShape, 8);

    const addTwigWithLeaves = (points, radius, leafSpecs) => {
        const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
        const tubeGeo = new THREE.TubeGeometry(curve, 22, radius, 8, false);
        const tube = new THREE.Mesh(tubeGeo, woodMat);
        tube.castShadow = true;
        branchGroup.add(tube);

        leafSpecs.forEach((spec, idx) => {
            const pt = curve.getPoint(spec.t);
            const leaf = new THREE.Mesh(leafGeo, idx % 2 === 0 ? leafMatA : leafMatB);
            leaf.position.copy(pt);
            leaf.rotation.set(spec.rx, spec.ry, spec.rz);
            const s = spec.scale || 1;
            leaf.scale.set(s, s, s);
            leaf.castShadow = true;
            branchGroup.add(leaf);
        });
    };

    // Main curved branch rising from inside the vase neck
    addTwigWithLeaves(
        [
            [0.0, 0.12, 0.0],
            [0.006, 0.21, 0.004],
            [-0.014, 0.30, 0.012],
            [-0.048, 0.39, 0.005],
            [-0.085, 0.46, -0.010]
        ],
        0.0026,
        [
            { t: 0.56, rx: 0.45, ry: 0.6, rz: 0.55, scale: 0.95 },
            { t: 0.68, rx: -0.35, ry: 2.1, rz: -0.45, scale: 1.05 },
            { t: 0.78, rx: 0.55, ry: 0.3, rz: 0.75, scale: 0.9 },
            { t: 0.88, rx: -0.25, ry: 1.5, rz: 0.50, scale: 0.85 },
            { t: 0.96, rx: 0.35, ry: -0.4, rz: 0.90, scale: 0.75 }
        ]
    );

    // Secondary right-leaning twig
    addTwigWithLeaves(
        [
            [-0.006, 0.27, 0.009],
            [0.028, 0.33, 0.018],
            [0.068, 0.38, 0.012],
            [0.102, 0.41, -0.004]
        ],
        0.0019,
        [
            { t: 0.40, rx: 0.4, ry: -0.8, rz: -0.55, scale: 0.9 },
            { t: 0.62, rx: -0.45, ry: 0.9, rz: -0.75, scale: 1.0 },
            { t: 0.80, rx: 0.35, ry: -0.5, rz: -0.95, scale: 0.85 },
            { t: 0.96, rx: 0.2, ry: 0.2, rz: -1.1, scale: 0.75 }
        ]
    );

    // Delicate forward-left twig
    addTwigWithLeaves(
        [
            [-0.028, 0.34, 0.009],
            [-0.012, 0.39, 0.042],
            [0.010, 0.43, 0.062]
        ],
        0.0016,
        [
            { t: 0.48, rx: 0.75, ry: 0.4, rz: 0.35, scale: 0.85 },
            { t: 0.78, rx: 0.65, ry: -0.9, rz: -0.35, scale: 0.85 },
            { t: 0.96, rx: 0.85, ry: 0.1, rz: 0.15, scale: 0.72 }
        ]
    );

    return branchGroup;
}

function addCabinetStylingProps(group, widthM, depthM, topY, interiorSlots) {
    const propsGroup = new THREE.Group();
    propsGroup.name = 'stylingProps';

    // 1. TOP STYLING: Left stack of 3 hardcover architecture books + small stoneware bowl
    const leftX = Math.max(-widthM / 2 + 0.17, -widthM * 0.24);
    const stackZ = 0.015;
    const topBooks = [
        { w: 0.235, h: 0.025, d: 0.178, hex: '#e9e4da', rotY: 0.04 },
        { w: 0.212, h: 0.022, d: 0.162, hex: '#b6ab9d', rotY: -0.07 },
        { w: 0.192, h: 0.018, d: 0.146, hex: '#373a3d', rotY: 0.05 }
    ];
    let stackY = topY;
    for (const b of topBooks) {
        const bookMesh = createHardcoverBookGroup(b.w, b.h, b.d, b.hex);
        bookMesh.position.set(leftX, stackY + b.h / 2, stackZ);
        bookMesh.rotation.y = b.rotY;
        propsGroup.add(bookMesh);
        stackY += b.h;
    }

    // Small low terracotta-sand stoneware bowl resting on top of the book stack
    const bowlMesh = createCeramicVaseMesh(
        [
            [0.0, 0.0],
            [0.036, 0.0],
            [0.052, 0.018],
            [0.056, 0.044],
            [0.050, 0.052],
            [0.044, 0.046],
            [0.034, 0.014],
            [0.0, 0.010]
        ],
        '#c7a58c',
        0.88
    );
    bowlMesh.position.set(leftX + 0.01, stackY, stackZ - 0.005);
    propsGroup.add(bowlMesh);

    // 2. TOP STYLING: Right sculptural matte ceramic vase with organic olive/eucalyptus branch + companion mini vase
    const rightX = Math.min(widthM / 2 - 0.15, widthM * 0.26);
    const vaseZ = -0.015;
    const tallVase = createCeramicVaseMesh(
        [
            [0.0, 0.0],
            [0.040, 0.0],
            [0.062, 0.045],
            [0.064, 0.105],
            [0.044, 0.165],
            [0.020, 0.205],
            [0.022, 0.228],
            [0.016, 0.228],
            [0.015, 0.195]
        ],
        '#e8e2d8',
        0.88
    );
    tallVase.position.set(rightX, topY, vaseZ);
    propsGroup.add(tallVase);

    const branch = createOrganicBranchGroup();
    branch.position.set(rightX, topY, vaseZ);
    branch.rotation.y = -0.25;
    propsGroup.add(branch);

    // Companion small matte sand vase beside the tall vase
    if (widthM >= 1.15) {
        const smallVase = createCeramicVaseMesh(
            [
                [0.0, 0.0],
                [0.028, 0.0],
                [0.038, 0.032],
                [0.036, 0.078],
                [0.024, 0.104],
                [0.019, 0.104],
                [0.018, 0.086]
            ],
            '#cfc5b8',
            0.86
        );
        smallVase.position.set(rightX - 0.105, topY, vaseZ + 0.042);
        propsGroup.add(smallVase);
    }

    // 3. INTERIOR STYLING: Neat books & small ceramics inside the white carcasses (visible when sliding doors open)
    const spinePalette = ['#e6e1d7', '#3a3d40', '#b7a897', '#6c7968', '#8d5b4c', '#d4cbc0'];
    const interiorZ = -0.035; // Safely behind the 30mm front 3-rail sliding zone

    interiorSlots.forEach((slot, idx) => {
        const usableW = slot.w - 0.048;
        const usableH = slot.usableH !== undefined ? slot.usableH : (slot.h - 0.042);
        if (usableW < 0.18 || usableH < 0.105) return;

        const floorY = slot.yFloor;
        const variant = idx % 3;

        if (variant === 0) {
            // Row of standing hardcover books against the left interior wall, last one gently leaning
            let curX = slot.xCenter - usableW / 2 + 0.015;
            const bookCount = usableW > 0.34 ? 5 : 4;
            const maxBookH = Math.max(0.085, usableH - 0.018);
            for (let i = 0; i < bookCount; i++) {
                const bThick = 0.017 + ((i * 7 + idx) % 4) * 0.0025;
                const bHeight = Math.min(maxBookH, Math.max(0.085, usableH * (0.62 + ((i * 11 + idx) % 5) * 0.045)));
                const bDepth = Math.min(depthM * 0.36, 0.145 + (i % 2) * 0.012);
                const hex = spinePalette[(idx + i) % spinePalette.length];

                // Create upright book by rotating horizontal book 90° around Z
                const bGroup = createHardcoverBookGroup(bHeight, bThick, bDepth, hex);
                const isLast = i === bookCount - 1;
                if (isLast) {
                    // Positive Z tilt leans the top toward -X (resting securely against the previous book)
                    const tilt = 0.20;
                    const halfSpanX = (bHeight * Math.sin(tilt) + bThick * Math.cos(tilt)) / 2;
                    const halfSpanY = (bHeight * Math.cos(tilt) + bThick * Math.sin(tilt)) / 2;
                    bGroup.rotation.z = Math.PI / 2 + tilt;
                    bGroup.position.set(curX + halfSpanX + 0.001, floorY + halfSpanY, interiorZ);
                } else {
                    bGroup.rotation.z = Math.PI / 2;
                    bGroup.position.set(curX + bThick / 2, floorY + bHeight / 2, interiorZ + ((i % 2) * 0.006 - 0.003));
                }
                propsGroup.add(bGroup);
                curX += bThick + 0.002;
            }
        } else if (variant === 1) {
            // Neat horizontal stack of 2 books + small ceramic vessel
            const b1 = createHardcoverBookGroup(Math.min(0.19, usableW * 0.52), 0.022, 0.145, '#e8e3d9');
            b1.position.set(slot.xCenter - usableW * 0.14, floorY + 0.011, interiorZ);
            b1.rotation.y = 0.03;
            propsGroup.add(b1);

            const b2 = createHardcoverBookGroup(Math.min(0.17, usableW * 0.46), 0.018, 0.132, '#5a645a');
            b2.position.set(slot.xCenter - usableW * 0.14, floorY + 0.022 + 0.009, interiorZ + 0.004);
            b2.rotation.y = -0.06;
            propsGroup.add(b2);

            if (usableW >= 0.28) {
                const vesselH = Math.min(0.080, usableH * 0.56);
                const miniVessel = createCeramicVaseMesh(
                    [
                        [0.0, 0.0],
                        [0.024, 0.0],
                        [0.032, vesselH * 0.38],
                        [0.028, vesselH],
                        [0.022, vesselH],
                        [0.020, vesselH * 0.74]
                    ],
                    '#d6ccc0',
                    0.88
                );
                miniVessel.position.set(slot.xCenter + usableW * 0.24, floorY, interiorZ + 0.01);
                propsGroup.add(miniVessel);
            }
        }
        // variant === 2 intentionally left clean & minimal
    });

    group.add(propsGroup);
}

function createCutoutSlabLegGeometry(depth, height, thickness, is3Ply = true) {
    // 19mm CNC bridged slab leg with straight outer edges, slim horizontal top bridge & graceful tapered arched feet
    const hd = depth / 2;
    const hh = height / 2;
    const r = 0.002;
    const topRailH = Math.min(0.048, height * 0.27); // ~48mm crisp horizontal bridge right under cabinet bottom
    const archY = hh - topRailH;
    const footW = Math.min(0.040, depth * 0.12);     // ~40mm sleek foot touching the floor
    const topLegW = Math.min(0.062, depth * 0.175);  // ~62mm leg width at the bridge (~10° clean taper)
    const fillet = 0.022;                            // ~22mm tight architectural inner corner radius

    const shape = new THREE.Shape();
    // Top-left -> top-right -> down right outer edge
    shape.moveTo(-hd + r, hh);
    shape.lineTo(hd - r, hh);
    shape.quadraticCurveTo(hd, hh, hd, hh - r);
    shape.lineTo(hd, -hh + r);
    shape.quadraticCurveTo(hd, -hh, hd - r, -hh);
    // Right foot bottom -> crisp straight tapered edge -> tight fillet into horizontal bridge
    shape.lineTo(hd - footW + r, -hh);
    shape.quadraticCurveTo(hd - footW, -hh, hd - footW - 0.0008, -hh + 0.0025);
    shape.lineTo(hd - topLegW + 0.004, archY - fillet);
    shape.quadraticCurveTo(hd - topLegW, archY, hd - topLegW - fillet, archY);
    // Horizontal bridge bottom -> tight fillet -> crisp straight tapered edge down into left foot
    shape.lineTo(-hd + topLegW + fillet, archY);
    shape.quadraticCurveTo(-hd + topLegW, archY, -hd + topLegW - 0.004, archY - fillet);
    shape.lineTo(-hd + footW + 0.0008, -hh + 0.0025);
    shape.quadraticCurveTo(-hd + footW, -hh, -hd + footW - r, -hh);
    // Left foot bottom -> up left outer edge
    shape.lineTo(-hd + r, -hh);
    shape.quadraticCurveTo(-hd, -hh, -hd, -hh + r);
    shape.lineTo(-hd, hh - r);
    shape.quadraticCurveTo(-hd, hh, -hd + r, hh);

    const bevel = 0.0012;
    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.004, thickness - bevel * 2),
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 2,
        curveSegments: 36
    });
    // Center along Z, then compute clean normalized UVs for both spruce face caps & 3-ply extruded edges/circle wall
    geo.translate(0, 0, -(thickness - bevel * 2) / 2);
    geo.computeVertexNormals();
    if (is3Ply) {
        const pos = geo.attributes.position;
        const norm = geo.attributes.normal;
        const uv = geo.attributes.uv;
        for (let i = 0; i < pos.count; i++) {
            const px = pos.getX(i);
            const py = pos.getY(i);
            const pz = pos.getZ(i);
            const nz = Math.abs(norm.getZ(i));
            if (nz > 0.6) {
                // Flat face cap: rotated 90° so grain runs vertically matching the side panels at exact same real-world scale
                uv.setXY(i, (py + hh) / 0.90, (px + hd) / 0.56);
            } else {
                // Extruded edge & inner circle wall: v spans 0..1 across exact 19mm thickness for crisp 3-ply stripes
                uv.setXY(i, (px + py) / 0.18, (pz + thickness / 2) / thickness);
            }
        }
        uv.needsUpdate = true;
    } else {
        // Isotropic real-world box UVs for Valchromat pressed wood-fiber structure
        applyWorldScaleBoxUVs(geo, 0.13);
    }

    // Rotate 90° around Y so thickness lies along X and depth lies along Z
    geo.rotateY(Math.PI / 2);
    return geo;
}

function buildCabinet(model, includeHighlight = true) {
    const group = new THREE.Group();
    const interiorSlots = [];

    const widthMm = Number(model.width) || 1500;
    const depthMm = Number(model.depth) || 385;
    const shelfTmm = Number(model.shelfThickness) || 19;
    const overhangMm = 0; // Strak gelijk met de buitenrand; bovenblad & schijven lopen door over de 18mm zijkanten heen
    const isFloating = !!model.floating;
    const isLowPlinth = !isFloating && model.baseType === 'low';
    const plinthHmm = isFloating ? 0 : (isLowPlinth ? 60 : 180);
    const floatOffsetM = isFloating ? 0.26 : 0; // 26cm boven de vloer bij zwevende wandmontage
    const layers = Array.isArray(model.layers) ? model.layers : [];
    const hasAnySliding = layers.some((l) => (l.modules || []).some((m) => m.type === 'sliding'));
    const aluTopRailMat = new THREE.MeshStandardMaterial({
        color: 0xd2d6da, // Geanodiseerd naturel aluminium
        roughness: 0.30,
        metalness: 0.78,
        envMapIntensity: 1.0
    });
    const aluGrooveBaseMat = new THREE.MeshStandardMaterial({
        color: 0xadb3b9, // Subtiel schaduw-aluminium op de bodem van het ingefreesde spoor
        roughness: 0.38,
        metalness: 0.72,
        envMapIntensity: 0.85
    });

    const addShelfRails = (ySurface, isTopFace) => {
        // Symmetrisch 4mm / 4mm railsysteem met 2 losse geanodiseerde aluminium U-profielen (12mm breed, 1.5mm wand):
        // - Onder: 12×6×1.5mm (2mm ingefreesd -> 4mm zichtbaar uitstekend)
        // - Boven: 12×10×1.5mm (6mm ingefreesd -> 4mm zichtbaar uitstekend)
        // Resultaat: 11mm massieve kern in de 19mm schijf + 5mm zichtbare rompplaat tussen de 2 sporen
        const uWidth = 0.012;
        const wallT = 0.0015;
        const visibleH = 0.004; // Exact 4mm symmetrische uitsteek boven én onder
        const trackCenters = [depthM / 2 - 0.033, depthM / 2 - 0.016];
        const dir = isTopFace ? 1 : -1;

        for (const cz of trackCenters) {
            // Verzonken aluminium bodem/dak van het spoor (ligt net gelijk met het plaatoppervlak)
            const grooveBase = new THREE.Mesh(new THREE.BoxGeometry(widthM, 0.0008, uWidth - wallT * 2), aluGrooveBaseMat);
            grooveBase.position.set(0, ySurface + dir * 0.0004, cz);
            grooveBase.receiveShadow = true;
            group.add(grooveBase);

            // 2 slanke 4mm uitstekende aluminium U-profiel wandjes per spoor
            for (const side of [-1, 1]) {
                const wall = new THREE.Mesh(new THREE.BoxGeometry(widthM, visibleH, wallT), aluTopRailMat);
                wall.position.set(0, ySurface + dir * (visibleH / 2), cz + side * (uWidth / 2 - wallT / 2));
                wall.castShadow = true;
                wall.receiveShadow = true;
                group.add(wall);
            }
        }
    };

    const widthM = widthMm / 1000;
    const depthM = depthMm / 1000;
    const shelfTM = shelfTmm / 1000;
    const sidePanelT = shelfTM; // 19mm Valchromat & 3-laags vuren zijwanden
    const outerWidthM = widthM + sidePanelT * 2;
    const overhangM = overhangMm / 1000;
    // Exact dezelfde plaatafmeting voor horizontale schijven in alle varianten (+2cm links en rechts, voorkant blijft strak gelijk)
    const shelfWidthM = outerWidthM + overhangM * 2;
    const shelfDepthM = depthM;
    const shelfZ = 0;
    const plinthHM = plinthHmm / 1000;

    const shelfMatRaw = createShelfMaterial(model.shelfColor);
    const is3Ply = Boolean(shelfMatRaw?.is3Ply);
    const shelfMat = is3Ply ? shelfMatRaw.faceMat : shelfMatRaw;
    // Constant real-world tile size for seamless 3-ply spruce PBR texture (no stretching across different board sizes)
    const PLY_TILE_W = 0.90;
    const PLY_TILE_H = 0.56;
    const applyWorldScale3PlyUVs = (geo, w, h, d, orientation) => {
        const pos = geo.attributes.position;
        const norm = geo.attributes.normal;
        const uv = geo.attributes.uv;
        for (let i = 0; i < pos.count; i++) {
            const px = pos.getX(i);
            const py = pos.getY(i);
            const pz = pos.getZ(i);
            const nx = Math.abs(norm.getX(i));
            const ny = Math.abs(norm.getY(i));
            const nz = Math.abs(norm.getZ(i));
            if (orientation === 'horizontal') {
                if (ny > 0.5) {
                    // Grain runs horizontally along X
                    uv.setXY(i, (px + w / 2) / PLY_TILE_W, (pz + d / 2) / PLY_TILE_H);
                } else {
                    const along = nx > 0.5 ? (pz + d / 2) : (px + w / 2);
                    uv.setXY(i, along / 0.18, (py + h / 2) / h);
                }
            } else if (orientation === 'vertical') {
                if (nx > 0.5) {
                    // Rotated 90°: grain runs vertically along Y at identical real-world scale
                    uv.setXY(i, (py + h / 2) / PLY_TILE_W, (pz + d / 2) / PLY_TILE_H);
                } else if (ny > 0.5) {
                    uv.setXY(i, (px + w / 2) / w, (pz + d / 2) / 0.18);
                } else {
                    uv.setXY(i, (px + w / 2) / w, (py + h / 2) / 0.18);
                }
            } else {
                // 'front' stability rails: face on ±Z, grain runs horizontally along X
                if (nz > 0.5) {
                    uv.setXY(i, (px + w / 2) / PLY_TILE_W, (py + h / 2) / PLY_TILE_H);
                } else if (ny > 0.5) {
                    uv.setXY(i, (px + w / 2) / 0.18, (pz + d / 2) / d);
                } else {
                    uv.setXY(i, (pz + d / 2) / d, (py + h / 2) / 0.18);
                }
            }
        }
        uv.needsUpdate = true;
    };

    const addFrameBoard = (w, h, d, x, y, z, orientation = 'horizontal') => {
        if (is3Ply) {
            const mats = orientation === 'vertical'
                ? shelfMatRaw.vertical
                : orientation === 'front'
                    ? shelfMatRaw.front
                    : shelfMatRaw.horizontal;
            const geo = new THREE.BoxGeometry(w, h, d);
            applyWorldScale3PlyUVs(geo, w, h, d, orientation);
            const mesh = new THREE.Mesh(geo, mats);
            mesh.position.set(x, y, z);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            group.add(mesh);
            return mesh;
        }
        const mesh = addRoundedBoxMesh(group, w, h, d, x, y, z, shelfMat, 0.0014, 2);
        applyWorldScaleBoxUVs(mesh.geometry, 0.13);
        return mesh;
    };
    const carcassMat = createCarcassMaterial(model.carcassColor);
    const footMat = createFootMaterial();

    // 1. Onderstel in hetzelfde 19mm framemateriaal op het vaste 540mm grid:
    //    - 'low' (plint): 60mm dichte vlakke plint in dezelfde buitenlijn (zonder inkeping)
    //    - 'high' (poten): 180mm open onderstellaag met taps toelopende boogpoten
    if (!isFloating && plinthHM > 0) {
        const legT = shelfTM; // 19mm Valchromat of 3-laags vuren
        const footH = 0.004;
        const wallInset = 0.022; // 22mm symmetrisch terugliggend aan zowel voor- als achterkant (omkeerbaar, schaduwrand voor & muurplint-ruimte achter)
        const legD = depthM - wallInset * 2;
        const legZ = 0;
        const legH = Math.max(0.04, plinthHM - footH);
        const legY = footH + legH / 2;

        // Optie 2: luchtig onderstel met 2 poten (t/m 140cm) of 3 poten (>140cm, links/midden/rechts)
        // gestabiliseerd door 2 doorlopende 19×48mm langsregels (voor & achter) onder het onderblad
        const legCount = widthMm > 1400 ? 3 : 2;
        const legXs = legCount === 3
            ? [-widthM / 2 - legT / 2, 0, widthM / 2 + legT / 2]
            : [-widthM / 2 - legT / 2, widthM / 2 + legT / 2];

        const footMat = new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.7, metalness: 0.1 });
        const footGeo = new THREE.CylinderGeometry(0.008, 0.009, footH, 12);
        const legGeo = isLowPlinth ? null : createCutoutSlabLegGeometry(legD, legH, legT, is3Ply);
        const legMat = is3Ply ? [shelfMatRaw.faceMat, shelfMatRaw.edgeHMat] : shelfMat;

        for (const lx of legXs) {
            if (isLowPlinth) {
                addFrameBoard(legT, legH, legD, lx, legY, legZ, 'vertical');
            } else {
                const legMesh = new THREE.Mesh(legGeo, legMat);
                legMesh.position.set(lx, legY, legZ);
                legMesh.castShadow = true;
                legMesh.receiveShadow = true;
                group.add(legMesh);
            }

            // Subtiele zwarte steldopjes onder elke steun (voor & achter)
            const footZOff = isLowPlinth ? (legD / 2 - 0.03) : (legD / 2 - 0.022);
            for (const lz of [legZ + footZOff, legZ - footZOff]) {
                const foot = new THREE.Mesh(footGeo, footMat);
                foot.position.set(lx, footH / 2, lz);
                group.add(foot);
            }
        }

        // Voor- en achterregel tussen de schotjes (voorkant strak gelijk met kast, achterkant 22mm terugliggend voor muurplint)
        const railH = isLowPlinth ? legH : 0.048;
        const railY = plinthHM - railH / 2;
        const railFrontZ = legZ + legD / 2 - legT / 2;
        const railBackZ = legZ - legD / 2 + legT / 2;
        for (let i = 0; i < legXs.length - 1; i++) {
            const leftFace = legXs[i] + legT / 2;
            const rightFace = legXs[i + 1] - legT / 2;
            const spanW = rightFace - leftFace;
            if (spanW > 0.02) {
                const midX = (leftFace + rightFace) / 2;
                addFrameBoard(spanW, railH, legT, midX, railY, railFrontZ, 'front');
                addFrameBoard(spanW, railH, legT, midX, railY, railBackZ, 'front');
            }
        }
    }

    // 2. Bottom continuous horizontal shelf (19mm) spanning full outer width
    let currentY = isFloating ? floatOffsetM : plinthHM;
    addFrameBoard(shelfWidthM, shelfTM, shelfDepthM, 0, currentY + shelfTM / 2, shelfZ, 'horizontal');
    currentY += shelfTM;
    const sidePanelsStartY = currentY;
    if (hasAnySliding && (layers[0]?.modules || []).some((m) => m.type === 'sliding')) {
        addShelfRails(currentY, true);
    }

    // 3. Stack each layer + horizontal shelf above it
    const savedHighlight = selectedModuleRef;
    if (!includeHighlight) {
        selectedModuleRef = null;
    }

    const resolveSidePanelColor = (renderedMods, side) => {
        if (!renderedMods.length) return { hex: model.carcassColor || 'F7F7F5', material: 'fenix' };
        const ordered = side === 'left' ? renderedMods : [...renderedMods].reverse();
        if (ordered[0].type !== 'open' && ordered[0].frontColor?.hex) {
            return ordered[0].frontColor;
        }
        const nearestFront = ordered.find((m) => m.type !== 'open' && m.frontColor?.hex);
        if (nearestFront) return nearestFront.frontColor;
        return ordered[0].frontColor || { hex: model.carcassColor || 'F7F7F5', material: 'fenix' };
    };

    const hasDividers = true;

    // Optional continuous custom photo mural across all sliding panels (strict aspect-preserving cover, never stretched)
    let photoOverlayCtx = null;
    if (model.photoOverlay && model.photoOverlay.enabled && model.photoOverlay.dataUrl) {
        const frontTotalHM = Math.max(
            0.1,
            layers.reduce((s, l) => s + (Number(l.height) || 270) / 1000, 0) + Math.max(0, layers.length - 1) * shelfTM
        );
        const img = getPhotoOverlayImage(model.photoOverlay.dataUrl);
        const natW = Number(model.photoOverlay.naturalWidth) || (img?.naturalWidth || 1600);
        const natH = Number(model.photoOverlay.naturalHeight) || (img?.naturalHeight || 1000);
        const imgAspect = natW / Math.max(1, natH);
        const cabAspect = widthM / frontTotalHM;
        const zoom = Math.max(1, Math.min(2.5, Number(model.photoOverlay.zoom) || 1));
        const offsetX = Math.max(-0.5, Math.min(0.5, Number(model.photoOverlay.offsetX) || 0));
        const offsetY = Math.max(-0.5, Math.min(0.5, Number(model.photoOverlay.offsetY) || 0));

        let visU, visV;
        if (imgAspect > cabAspect) {
            // Photo is wider than cabinet: fit height, crop left/right cleanly
            visV = 1 / zoom;
            visU = (cabAspect / imgAspect) / zoom;
        } else {
            // Photo is taller than cabinet: fit width, crop top/bottom cleanly
            visU = 1 / zoom;
            visV = (imgAspect / cabAspect) / zoom;
        }
        visU = Math.min(1, Math.max(0.05, visU));
        visV = Math.min(1, Math.max(0.05, visV));

        const uCenter = 0.5 + offsetX * (1 - visU);
        const vCenter = 0.5 + offsetY * (1 - visV);
        photoOverlayCtx = {
            img,
            widthM,
            frontBottomY: sidePanelsStartY,
            frontTotalHM,
            visU,
            visV,
            uStart: uCenter - visU / 2,
            vStart: vCenter - visV / 2
        };
    }

    layers.forEach((layer, layerIndex) => {
        const layerH = Number(layer.height) || 270;
        const layerHM = layerH / 1000;
        const modules = Array.isArray(layer.modules) ? layer.modules : [];
        const renderedMods = [];
        const isFirstLayer = layerIndex === 0;
        const isLastLayer = layerIndex === layers.length - 1;
        const hasShelfBelow = isFirstLayer || hasDividers;
        const hasShelfAbove = isLastLayer || hasDividers;

        const layerIsSliding = modules.some((m) => m.type === 'sliding');
        const panelY = currentY + layerHM / 2;

        // Open-frame construction: 18mm vertical dividers running ALL the way to the rear edge,
        // with recessed 8mm warm-white back panels seated in grooves per 540mm bay.
        if (layerIsSliding) {
            const backT = 0.008;
            const backInset = 0.012; // 12mm terugliggend vanaf de achterrand (ruimte voor wand/ophanging/kabels)
            const grooveDepth = 0.004; // 4mm groefdiepte in zijwanden & tussenschotten
            const railZoneD = 0.040;
            const dividerT = shelfTM; // 19mm Valchromat & 3-laags vuren tussenschotten
            const dividerD = Math.max(0.05, depthM - railZoneD); // Loopt helemaal door tot aan de achterrand
            const dividerZ = -depthM / 2 + dividerD / 2;
            const backZ = -depthM / 2 + backInset + backT / 2;
            const usableInnerD = Math.max(0.05, depthM - railZoneD - backInset - backT);
            const usableInnerZ = -depthM / 2 + backInset + backT + usableInnerD / 2;
            const warmWhiteBackMat = new THREE.MeshStandardMaterial({
                color: 0xf2efe9,
                roughness: 0.78,
                metalness: 0.0
            });

            // Vertical 19mm dividers on adaptive bay boundaries (warmwit interieur, gelijk aan achterwand)
            const bayCount = Math.max(2, Math.ceil(widthMm / 600));
            const actualBayW = widthM / bayCount;
            for (let b = 1; b < bayCount; b++) {
                const divX = -widthM / 2 + b * actualBayW;
                const divMesh = addBoxMesh(group, dividerT, layerHM, dividerD, divX, panelY, dividerZ, warmWhiteBackMat);
                divMesh.userData.isCabinetInterior = true;
            }

            // Per-bay recessed 8mm warm-white back panel (in groove) + optional 14mm warm-white shelf on 360mm layers + styling slots
            for (let b = 0; b < bayCount; b++) {
                const leftEdge = -widthM / 2 + b * actualBayW + (b > 0 ? dividerT / 2 : 0);
                const rightEdge = -widthM / 2 + (b + 1) * actualBayW - (b < bayCount - 1 ? dividerT / 2 : 0);
                const bayInnerW = rightEdge - leftEdge;
                const bayCenterX = (leftEdge + rightEdge) / 2;

                const backMesh = addBoxMesh(group, bayInnerW + grooveDepth * 2, layerHM + grooveDepth * 2, backT, bayCenterX, panelY, backZ, warmWhiteBackMat);
                backMesh.userData.isCabinetInterior = true;
                backMesh.userData.isBackPanel = true;

                if (layerH >= 360) {
                    const midShelf = addBoxMesh(group, bayInnerW, 0.014, usableInnerD - 0.012, bayCenterX, panelY, usableInnerZ - 0.004, warmWhiteBackMat);
                    midShelf.userData.isCabinetInterior = true;
                    const halfUsableH = (layerHM / 2) - 0.007;
                    interiorSlots.push({ xCenter: bayCenterX, yFloor: currentY, w: bayInnerW, usableH: halfUsableH });
                    interiorSlots.push({ xCenter: bayCenterX, yFloor: currentY + layerHM / 2 + 0.007, w: bayInnerW, usableH: halfUsableH });
                } else {
                    interiorSlots.push({ xCenter: bayCenterX, yFloor: currentY, w: bayInnerW, usableH: layerHM });
                }
            }
        }

        const isAllSlidingLayer = modules.length > 0 && modules.every((m) => m.type === 'sliding');
        const sumModW = modules.reduce((s, m) => s + (Number(m.width) || 450), 0);
        const isOverlapMode = isAllSlidingLayer && modules.length > 1 && sumModW > widthMm + 2;
        const overlapPerSeamM = isOverlapMode ? ((sumModW - widthMm) / (modules.length - 1)) / 1000 : 0;

        let cursorX = -widthM / 2;
        modules.forEach((mod, moduleIndex) => {
            const modW = Number(mod.width) || 450;
            const modWM = modW / 1000;
            if (isOverlapMode || cursorX + modWM <= widthM / 2 + 0.001) {
                const leftNeighbor = modules[moduleIndex - 1];
                const rightNeighbor = modules[moduleIndex + 1];
                const leftNeighborColor = leftNeighbor && leftNeighbor.type !== 'open' ? leftNeighbor.frontColor : null;
                const rightNeighborColor = rightNeighbor && rightNeighbor.type !== 'open' ? rightNeighbor.frontColor : null;

                const modGroup = buildModule(
                    mod,
                    layerH,
                    depthMm,
                    cursorX,
                    currentY,
                    layerIndex,
                    moduleIndex,
                    carcassMat,
                    hasShelfBelow,
                    hasShelfAbove,
                    includeHighlight,
                    leftNeighborColor,
                    rightNeighborColor,
                    widthM,
                    isOverlapMode,
                    photoOverlayCtx
                );
                group.add(modGroup);
                renderedMods.push(mod);
                cursorX += isOverlapMode ? (modWM - overlapPerSeamM) : modWM;
            }
        });

        currentY += layerHM;

        // Horizontal shelf above this layer:
        // - Top board spans full outerWidth (shelfWidthM) over the continuous side panels
        // - Intermediate shelves fit cleanly between the continuous side panels (widthM)
        if (hasShelfAbove) {
            const isTopBoard = layerIndex === layers.length - 1;
            const layerHasSliding = (layer.modules || []).some((m) => m.type === 'sliding');
            const nextLayerHasSliding = (layers[layerIndex + 1]?.modules || []).some((m) => m.type === 'sliding');
            if (layerHasSliding) {
                addShelfRails(currentY, false);
            }
            const thisShelfW = isTopBoard ? shelfWidthM : widthM;
            addFrameBoard(thisShelfW, shelfTM, shelfDepthM, 0, currentY + shelfTM / 2, shelfZ, 'horizontal');
            currentY += shelfTM;
            if (nextLayerHasSliding) {
                addShelfRails(currentY, true);
            }
        }
    });

    // 2 doorlopende 19mm zijwanden uit één stuk tussen onderblad en bovenblad (geen horizontale naden aan de zijkant!)
    const sidePanelsTotalH = Math.max(0, (currentY - shelfTM) - sidePanelsStartY);
    if (sidePanelsTotalH > 0.01) {
        const sideMidY = sidePanelsStartY + sidePanelsTotalH / 2;
        addFrameBoard(sidePanelT, sidePanelsTotalH, depthM, -widthM / 2 - sidePanelT / 2, sideMidY, 0, 'vertical');
        addFrameBoard(sidePanelT, sidePanelsTotalH, depthM, widthM / 2 + sidePanelT / 2, sideMidY, 0, 'vertical');
    }

    // Optioneel los 8mm HPL opleg-topblad (2-zijdig beplakt HPL op naturel MDF-kern, gelijk aan de 8mm frontjes)
    if (model.topPanel && model.topPanel.enabled && model.topPanel.hex) {
        const topSheetT = 0.008; // 8mm los oplegblad
        const topHex = String(model.topPanel.hex).replace('#', '');
        const topMat = new THREE.MeshPhysicalMaterial({
            color: new THREE.Color('#' + topHex),
            roughness: 0.78,
            metalness: 0.01,
            clearcoat: 0.04,
            clearcoatRoughness: 0.65,
            envMapIntensity: 0.55
        });
        const valTex = getValchromatPbrTextures();
        const mdfEdgeMat = new THREE.MeshStandardMaterial({
            color: 0xc2a47a, // Naturel MDF-kern zichtbaar langs de 8mm snijrand
            map: valTex.albedoMap,
            bumpMap: valTex.bumpMap,
            bumpScale: 0.0009,
            roughness: 0.90,
            metalness: 0.0,
            envMapIntensity: 0.25
        });
        const topGeo = new THREE.BoxGeometry(shelfWidthM, topSheetT, shelfDepthM);
        const topSheetMesh = new THREE.Mesh(topGeo, [mdfEdgeMat, mdfEdgeMat, topMat, topMat, mdfEdgeMat, mdfEdgeMat]);
        topSheetMesh.position.set(0, currentY + topSheetT / 2, shelfZ);
        topSheetMesh.castShadow = true;
        topSheetMesh.receiveShadow = true;
        group.add(topSheetMesh);
        currentY += topSheetT;
    }

    // Minimalist 3D editorial styling (books, stoneware vases & organic branch on top + books inside carcasses)
    if (model.showStyling !== false) {
        addCabinetStylingProps(group, widthM, depthM, currentY, interiorSlots);
    }

    if (includeHighlight) {
        resolveSlidingRailLimits();
    }

    // Soft ambient occlusion contact shadow on the floor (softer & wider when floating)
    if (includeHighlight) {
        const shadowSpread = isFloating ? 0.58 : 0.36;
        const contactGeo = new THREE.PlaneGeometry(outerWidthM + shadowSpread, depthM + shadowSpread);
        const contactMat = new THREE.MeshBasicMaterial({
            map: getContactShadowTexture(),
            transparent: true,
            opacity: isFloating ? 0.55 : 1.0,
            depthWrite: false
        });
        const contactMesh = new THREE.Mesh(contactGeo, contactMat);
        contactMesh.rotation.x = -Math.PI / 2;
        contactMesh.position.set(0, 0.001, 0);
        group.add(contactMesh);
    }

    selectedModuleRef = savedHighlight;

    return { group, totalHeightM: currentY };
}

function clearCabinet() {
    for (const anim of animations) {
        if (anim.autoCloseTimer) {
            clearTimeout(anim.autoCloseTimer);
            anim.autoCloseTimer = null;
        }
    }
    if (cabinetGroup) {
        scene.remove(cabinetGroup);
        cabinetGroup.traverse((obj) => {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) {
                if (Array.isArray(obj.material)) {
                    obj.material.forEach((m) => m.dispose());
                } else {
                    obj.material.dispose();
                }
            }
        });
        cabinetGroup = null;
    }
    interactables = [];
    animations = [];
    moduleGroupsMap.clear();
    radioButtonsMap.clear();
    playButtonsMap.clear();
    ecoBadges = [];
    overlayMeshes = [];
    hoveredModuleKey = null;
}

function isAnyAnimationActive() {
    return animations.some((a) => a.isOpen || a.progress > 0.005);
}

function applyRadioButtonsVisibility() {
    const hasPhotoOverlay = Boolean(window.FEATUREDMODEL?.photoOverlay?.enabled);
    const visible = showRadioButtons && !hasPhotoOverlay && !isAnyAnimationActive();
    radioButtonsMap.forEach((mesh) => {
        mesh.visible = visible;
    });
    ecoBadges.forEach((mesh) => {
        mesh.visible = visible;
    });
}

function isTouchInteraction(event) {
    if (event?.pointerType === 'touch') return true;
    if (event?.pointerType === 'mouse') return false;
    return typeof window !== 'undefined' && (
        Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
        ('ontouchstart' in window && navigator.maxTouchPoints > 0)
    );
}

export function setRadioButtonsVisible(visible) {
    showRadioButtons = !!visible;
    applyRadioButtonsVisibility();
    updatePlayButtonsVisibility();
}

export function setSelectedModule(layerIndex, moduleIndex, rebuild = true) {
    selectedModuleRef =
        layerIndex !== null && layerIndex !== undefined && moduleIndex !== null && moduleIndex !== undefined
            ? { layerIndex, moduleIndex }
            : null;
    if (rebuild && window.FEATUREDMODEL) {
        loadModelData(window.FEATUREDMODEL);
    } else {
        updateSelectionHighlight();
    }
}

export function loadModelData(model) {
    if (!scene || !model) return;

    scene.background = getStudioBackgroundTexture();

    clearCabinet();
    const { group, totalHeightM } = buildCabinet(model, true);
    cabinetGroup = group;
    scene.add(cabinetGroup);
    updateSelectionHighlight();

    // Smoothly center OrbitControls target vertically on the cabinet
    if (controls) {
        controls.target.set(0, Math.max(0.35, totalHeightM / 2), 0);
        controls.update();
    }
}

function updatePlayButtonsVisibility() {
    const disablePlayOnTouch = showRadioButtons && isTouchInteraction();
    playButtonsMap.forEach((entry, key) => {
        if (disablePlayOnTouch) {
            entry.targetOpacity = 0;
            entry.mesh.visible = false;
            return;
        }
        const isAnimatingOrOpen = entry.animState.isOpen || entry.animState.progress > 0.005;
        entry.targetOpacity = !isAnimatingOrOpen && key === hoveredModuleKey ? 1 : 0;
        if (entry.targetOpacity > 0) {
            entry.mesh.visible = true;
        }
    });
    applyRadioButtonsVisibility();
}

function onPointerMove(event) {
    if (!renderer || !camera) return;
    const rect = renderer.domElement.getBoundingClientRect();
    mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);
    const hits = raycaster.intersectObjects(interactables, false).filter((h) => h.object.visible);
    renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';

    if (hits.length > 0) {
        const { layerIndex, moduleIndex, subIndex } = hits[0].object.userData || {};
        hoveredModuleKey =
            layerIndex !== undefined && moduleIndex !== undefined
                ? (subIndex !== undefined ? `${layerIndex}:${moduleIndex}:${subIndex}` : `${layerIndex}:${moduleIndex}`)
                : null;
    } else {
        hoveredModuleKey = null;
    }
    updatePlayButtonsVisibility();
}

function triggerOpenWithAutoClose(animState) {
    if (!animState) return;
    if (animState.autoCloseTimer) {
        clearTimeout(animState.autoCloseTimer);
        animState.autoCloseTimer = null;
    }

    if (animState.isOpen) {
        animState.isOpen = false;
    } else {
        animState.isOpen = true;
        // Blijft ~2 seconden volledig open staan na het openen, en sluit dan weer rustig
        animState.autoCloseTimer = setTimeout(() => {
            animState.isOpen = false;
            animState.autoCloseTimer = null;
        }, Math.round(ANIM_DURATION_SEC * 1000) + 2000);
    }
    updatePlayButtonsVisibility();
}

function onPointerUp(event) {
    // Ignore drag gestures (OrbitControls)
    const dx = event.clientX - pointerDownPos.x;
    const dy = event.clientY - pointerDownPos.y;
    if (Math.hypot(dx, dy) > 6) return;

    const rect = renderer.domElement.getBoundingClientRect();
    mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);
    const hits = raycaster.intersectObjects(interactables, false).filter((h) => h.object.visible);

    if (hits.length > 0) {
        const hitResult = hits[0];
        const hit = hitResult.object;
        const { layerIndex, moduleIndex, action, animState } = hit.userData || {};
        const touchSelecting = showRadioButtons && isTouchInteraction(event);

        // Op mobiel / touch met 'vakvulling' open: schuifanimatie uitschakelen en het hele paneel gebruiken om te selecteren
        if (!touchSelecting && action === 'play' && animState) {
            if (animState.kind === 'sliding' && !animState.isOpen && animState.progress < 0.05) {
                const maxL = animState.maxLeft || 0;
                const maxR = animState.maxRight || 0;
                const clickUvX = hitResult.uv ? hitResult.uv.x : 0.5;
                if (clickUvX < 0.5 && maxL > 0.08) {
                    animState.slideDeltaX = -Math.min(animState.targetTravel, maxL);
                } else if (clickUvX >= 0.5 && maxR > 0.08) {
                    animState.slideDeltaX = Math.min(animState.targetTravel, maxR);
                }
            }
            triggerOpenWithAutoClose(animState);
            return;
        }

        if (showRadioButtons && !isAnyAnimationActive() && layerIndex !== undefined && moduleIndex !== undefined) {
            selectedModuleRef = { layerIndex, moduleIndex };
            updateSelectionHighlight();
            if (typeof window.onModuleSelectedFrom3D === 'function') {
                window.onModuleSelectedFrom3D(layerIndex, moduleIndex);
            }
        }
    }
}

const SLIDING_PANEL_GAP = 0.0015; // 1.5mm cushion between touching panels on the same rail

function getSlidingRailGroups() {
    const groups = new Map();
    for (const anim of animations) {
        if (anim.kind !== 'sliding' || !anim.isLive) continue;
        const key = `${anim.layerIndex}:${anim.railIdx}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(anim);
    }
    for (const list of groups.values()) {
        list.sort((a, b) => a.baseLeft - b.baseLeft);
    }
    return groups;
}

function resolveSlidingRailLimits() {
    const groups = getSlidingRailGroups();
    for (const list of groups.values()) {
        for (let i = 0; i < list.length; i++) {
            const p = list[i];
            let rightBlocked = 0;
            for (let j = i + 1; j < list.length; j++) rightBlocked += list[j].panelW + SLIDING_PANEL_GAP;
            let leftBlocked = 0;
            for (let j = 0; j < i; j++) leftBlocked += list[j].panelW + SLIDING_PANEL_GAP;

            const maxRight = Math.max(0, (p.cabinetHalfW - rightBlocked) - (p.baseLeft + p.panelW));
            const maxLeft = Math.max(0, p.baseLeft - (-p.cabinetHalfW + leftBlocked));
            p.maxRight = maxRight;
            p.maxLeft = maxLeft;
            if (maxRight >= p.targetTravel) {
                p.slideDeltaX = p.targetTravel;
            } else if (maxLeft >= p.targetTravel) {
                p.slideDeltaX = -p.targetTravel;
            } else if (maxRight >= maxLeft) {
                p.slideDeltaX = maxRight;
            } else {
                p.slideDeltaX = -maxLeft;
            }

            // Update schuif-icoon rondom vingergat: alleen relevante pijl (‹ ○ / ○ ›) of beide (‹ ○ ›) als beide kanten mogelijk zijn
            const canRight = maxRight > 0.08;
            const canLeft = maxLeft > 0.08;
            const arrowMode = (canLeft && canRight) ? 'both' : (canLeft ? 'left' : 'right');
            const playEntry = playButtonsMap.get(`${p.layerIndex}:${p.moduleIndex}`);
            if (playEntry?.mesh?.material) {
                playEntry.mesh.material.map = getPlayTexture(arrowMode);
                playEntry.mesh.material.needsUpdate = true;
            }
        }
    }
}

function applySlidingRailCollisions() {
    const groups = getSlidingRailGroups();
    for (const list of groups.values()) {
        if (!list.length) continue;
        const pos = list.map((p) => p.baseLeft + easeInOutCubic(p.progress) * p.slideDeltaX);
        const halfW = list[0].cabinetHalfW;
        const last = list.length - 1;

        // Propagate pushes in the actual direction of each moving/open panel (left-moving panels push left neighbors, right-moving push right neighbors)
        for (let i = 0; i < list.length; i++) {
            const p = list[i];
            if (p.progress <= 0 || p.slideDeltaX === 0) continue;
            if (p.slideDeltaX > 0) {
                for (let j = i + 1; j < list.length; j++) {
                    const minX = pos[j - 1] + list[j - 1].panelW + SLIDING_PANEL_GAP;
                    if (pos[j] < minX) pos[j] = minX;
                }
            } else {
                for (let j = i - 1; j >= 0; j--) {
                    const maxX = pos[j + 1] - list[j].panelW - SLIDING_PANEL_GAP;
                    if (pos[j] > maxX) pos[j] = maxX;
                }
            }
        }

        // Resolve any remaining overlap & clamp strictly inside both outer cabinet side walls
        if (pos[0] < -halfW) pos[0] = -halfW;
        for (let i = 1; i < list.length; i++) {
            const minX = pos[i - 1] + list[i - 1].panelW + SLIDING_PANEL_GAP;
            if (pos[i] < minX) pos[i] = minX;
        }
        if (pos[last] + list[last].panelW > halfW) {
            pos[last] = halfW - list[last].panelW;
        }
        for (let i = last - 1; i >= 0; i--) {
            const maxX = pos[i + 1] - list[i].panelW - SLIDING_PANEL_GAP;
            if (pos[i] > maxX) pos[i] = maxX;
        }

        for (let i = 0; i < list.length; i++) {
            list[i].group.position.x = pos[i] - list[i].baseLeft;
        }
    }
}

function render() {
    requestAnimationFrame(render);

    const now = performance.now();
    const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
    lastFrameTime = now;

    // Smoothly animate doors, drawers & sliding panels with cubic ease-in-out
    let anyAnimating = false;
    let anySlidingAnimating = false;
    for (const anim of animations) {
        const target = anim.isOpen ? 1 : 0;
        if (anim.progress !== target) {
            anyAnimating = true;
            const step = dt / ANIM_DURATION_SEC;
            if (target > anim.progress) {
                anim.progress = Math.min(1, anim.progress + step);
            } else {
                anim.progress = Math.max(0, anim.progress - step);
            }
            const eased = easeInOutCubic(anim.progress);
            if (anim.kind === 'singleDoor') {
                anim.pivot.rotation.y = -eased * (Math.PI * 0.52);
            } else if (anim.kind === 'doubleDoor') {
                anim.leftPivot.rotation.y = -eased * (Math.PI * 0.52);
                anim.rightPivot.rotation.y = eased * (Math.PI * 0.52);
            } else if (anim.kind === 'drawer') {
                anim.group.position.z = eased * anim.maxPull;
            } else if (anim.kind === 'drawerStack') {
                for (const item of anim.items) {
                    item.group.position.z = eased * item.maxPull;
                }
            } else if (anim.kind === 'sliding') {
                anySlidingAnimating = true;
            }
        }
    }
    if (anySlidingAnimating) {
        applySlidingRailCollisions();
    }
    if (anyAnimating) {
        updatePlayButtonsVisibility();
    }

    // Smooth fade-in / fade-out for play buttons
    playButtonsMap.forEach((entry) => {
        const mat = entry.mesh.material;
        const diff = entry.targetOpacity - mat.opacity;
        if (Math.abs(diff) > 0.005) {
            const deltaOp = dt * PLAY_FADE_SPEED;
            mat.opacity = diff > 0
                ? Math.min(entry.targetOpacity, mat.opacity + deltaOp)
                : Math.max(entry.targetOpacity, mat.opacity - deltaOp);
            entry.mesh.visible = mat.opacity > 0.01;
        } else if (mat.opacity !== entry.targetOpacity) {
            mat.opacity = entry.targetOpacity;
            entry.mesh.visible = mat.opacity > 0.01;
        }
    });

    if (controls) controls.update();
    if (renderer && scene && camera) {
        renderer.render(scene, camera);
    }
}

function onWindowResize(containerElem, cam, rend) {
    if (!containerElem || !cam || !rend) return;
    const w = containerElem.offsetWidth;
    const h = containerElem.offsetHeight;
    if (w === 0 || h === 0) return;
    const curW = rend.domElement ? rend.domElement.clientWidth : 0;
    const curH = rend.domElement ? rend.domElement.clientHeight : 0;
    if (curW === w && curH === h && Math.abs(cam.aspect - w / h) < 0.0001) return;
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    rend.setSize(w, h);
    if (scene) {
        rend.render(scene, cam);
    }
}

function fullscreenToggle() {
    const mv = document.getElementById('modelviewer');
    const cp = document.getElementById('controlpanel');
    if (!mv || !cp) return;

    if (mv.classList.contains('col-12')) {
        mv.classList.remove('col-12');
        mv.classList.add('col-7', 'col-xl-7', 'col-xxl-8');
        cp.classList.remove('d-none');
        cp.classList.add('d-block');
    } else {
        mv.classList.remove('col-7', 'col-xl-7', 'col-xxl-8');
        mv.classList.add('col-12');
        cp.classList.remove('d-block');
        cp.classList.add('d-none');
    }
    onWindowResize(mv, camera, renderer);
}

function dataURLToBlob(dataURL) {
    const parts = dataURL.split(',');
    const mimeString = parts[0].split(':')[1].split(';')[0];
    const byteString = atob(parts[1]);
    const arrayBuffer = new ArrayBuffer(byteString.length);
    const uint8Array = new Uint8Array(arrayBuffer);
    for (let i = 0; i < byteString.length; i++) {
        uint8Array[i] = byteString.charCodeAt(i);
    }
    return new Blob([arrayBuffer], { type: mimeString });
}

export function captureScreenshot() {
    // Temporarily hide 3D UI overlays for a clean screenshot
    overlayMeshes.forEach((m) => { m.visible = false; });
    renderer.render(scene, camera);

    const originalCanvas = renderer.domElement;
    const originalWidth = originalCanvas.width;
    const originalHeight = originalCanvas.height;

    const size = Math.min(originalWidth, originalHeight);
    const squareCanvas = document.createElement('canvas');
    squareCanvas.width = size;
    squareCanvas.height = size;
    const context = squareCanvas.getContext('2d');

    const offsetX = (originalWidth - size) / 2;
    const offsetY = (originalHeight - size) / 2;
    context.drawImage(originalCanvas, offsetX, offsetY, size, size, 0, 0, size, size);

    radioButtonsMap.forEach((mesh) => { mesh.visible = showRadioButtons; });
    ecoBadges.forEach((mesh) => { mesh.visible = showRadioButtons; });
    updatePlayButtonsVisibility();

    const dataURL = squareCanvas.toDataURL('image/png');
    const blob = dataURLToBlob(dataURL);
    return { dataURL, blob };
}

function downscaleTextureForAr(tex, maxSize = 256) {
    if (!tex || !tex.image) return null;
    try {
        const img = tex.image;
        const w = img.width || img.naturalWidth || 0;
        const h = img.height || img.naturalHeight || 0;
        if (!w || !h) return null;
        const scale = Math.min(1, maxSize / Math.max(w, h));
        const tw = Math.max(16, Math.round(w * scale));
        const th = Math.max(16, Math.round(h * scale));
        const c = document.createElement('canvas');
        c.width = tw;
        c.height = th;
        const ctx = c.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0, tw, th);
        const smallTex = new THREE.CanvasTexture(c);
        smallTex.wrapS = tex.wrapS;
        smallTex.wrapT = tex.wrapT;
        smallTex.repeat.copy(tex.repeat);
        smallTex.offset.copy(tex.offset);
        smallTex.rotation = tex.rotation || 0;
        smallTex.colorSpace = tex.colorSpace || THREE.SRGBColorSpace;
        smallTex.needsUpdate = true;
        return smallTex;
    } catch {
        return null;
    }
}

function sanitizeSceneForAr(rootGroup, stripTextures = false, flattenMultiMat = false) {
    const toRemove = [];
    const matCache = new Map();
    const texCache = new Map();

    const convertMaterial = (m) => {
        if (!m) return m;
        const key = `${m.uuid}|${stripTextures ? 'notex' : 'tex'}`;
        if (matCache.has(key)) return matCache.get(key);

        let map = null;
        if (!stripTextures && m.map) {
            if (texCache.has(m.map.uuid)) {
                map = texCache.get(m.map.uuid);
            } else {
                map = downscaleTextureForAr(m.map, 256);
                texCache.set(m.map.uuid, map);
            }
        }
        const std = new THREE.MeshStandardMaterial({
            color: m.color ? m.color.clone() : new THREE.Color(0xcccccc),
            roughness: typeof m.roughness === 'number' ? m.roughness : 0.65,
            metalness: typeof m.metalness === 'number' ? m.metalness : 0.05,
            map: map || null,
            side: m.side ?? THREE.FrontSide
        });
        matCache.set(key, std);
        return std;
    };

    rootGroup.traverse((obj) => {
        if (!obj.isMesh) return;
        const ud = obj.userData || {};
        const mat = obj.material;
        const isInvisibleHit = !Array.isArray(mat) && mat && mat.transparent && mat.opacity === 0;
        if (ud.isOverlayButton || isInvisibleHit || !obj.visible) {
            toRemove.push(obj);
            return;
        }
        if (Array.isArray(mat)) {
            obj.material = flattenMultiMat ? convertMaterial(mat[0]) : mat.map(convertMaterial);
        } else if (mat) {
            obj.material = convertMaterial(mat);
        }
    });

    toRemove.forEach((obj) => {
        if (obj.parent) obj.parent.remove(obj);
    });
}

function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            const res = String(reader.result || '');
            const idx = res.indexOf(',');
            resolve(idx >= 0 ? res.slice(idx + 1) : res);
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

async function uploadArBlob(blob, format) {
    const dataBase64 = await blobToBase64(blob);
    const origin = (window.location.origin && /^https:\/\/(tripledesign-system01\.web\.app|tripledesign-system01\.firebaseapp\.com|(www\.)?system01\.nl)$/i.test(window.location.origin))
        ? window.location.origin
        : 'https://tripledesign-system01.web.app';
    const resp = await fetch(`${origin}/ar-model/upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format, dataBase64 })
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || !json.url) {
        throw new Error(json.error || `AR upload failed (${resp.status})`);
    }
    return json.url;
}

let modelViewerLoadPromise = null;
function ensureModelViewerLoaded() {
    if (customElements.get('model-viewer')) return Promise.resolve();
    if (!modelViewerLoadPromise) {
        modelViewerLoadPromise = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.type = 'module';
            s.src = 'https://ajax.googleapis.com/ajax/libs/model-viewer/3.5.0/model-viewer.min.js';
            s.crossOrigin = 'anonymous';
            s.onload = () => resolve();
            s.onerror = () => reject(new Error('Kon AR viewer niet laden'));
            document.head.appendChild(s);
        });
    }
    return modelViewerLoadPromise;
}

async function showArLaunchOverlay({ glbURL, usdzURL, useQuickLook, inIframe }) {
    const existing = document.getElementById('arLaunchOverlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'arLaunchOverlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.65);display:flex;align-items:center;justify-content:center;padding:16px;';

    const card = document.createElement('div');
    card.style.cssText = 'background:#fff;padding:18px 16px;max-width:360px;width:100%;text-align:center;box-shadow:0 12px 32px rgba(0,0,0,0.3);';

    const title = document.createElement('div');
    title.textContent = 'Bekijk in je ruimte (AR)';
    title.style.cssText = 'font-weight:600;font-size:16px;margin-bottom:6px;color:#111;';

    const sub = document.createElement('div');
    sub.textContent = 'Tik op de knop hieronder om de kast op ware grootte te plaatsen.';
    sub.style.cssText = 'font-size:12.5px;color:#555;margin-bottom:12px;line-height:1.4;';

    card.appendChild(title);
    card.appendChild(sub);

    if (!useQuickLook && glbURL) {
        try {
            await ensureModelViewerLoaded();
            const mv = document.createElement('model-viewer');
            mv.setAttribute('src', glbURL);
            mv.setAttribute('alt', 'TripleDesign System 01');
            mv.setAttribute('ar', '');
            mv.setAttribute('ar-modes', 'webxr scene-viewer quick-look');
            mv.setAttribute('ar-scale', 'fixed');
            mv.setAttribute('camera-controls', '');
            mv.setAttribute('shadow-intensity', '0.8');
            mv.style.cssText = 'width:100%;height:240px;background:#e5e5e5;margin-bottom:12px;display:block;';

            const arBtn = document.createElement('button');
            arBtn.setAttribute('slot', 'ar-button');
            arBtn.type = 'button';
            arBtn.textContent = 'Plaats in je ruimte (AR)';
            arBtn.style.cssText = 'position:absolute;left:50%;bottom:12px;transform:translateX(-50%);background:#111;color:#fff;border:none;padding:11px 20px;font-size:14px;font-weight:500;letter-spacing:0.3px;white-space:nowrap;box-shadow:0 4px 14px rgba(0,0,0,0.28);cursor:pointer;';
            mv.appendChild(arBtn);
            card.appendChild(mv);
        } catch (e) {
            console.warn('model-viewer fallback:', e);
        }

        // Direct Scene Viewer fallback button (official com.google.android.googlequicksearchbox package)
        const fallback = encodeURIComponent(typeof window.getConfiguratorHostUrl === 'function' ? window.getConfiguratorHostUrl() : 'https://tripledesign-system01.web.app');
        const sceneTitle = encodeURIComponent('TripleDesign System 01');
        const intentHref = `intent://arvr.google.com/scene-viewer/1.0?file=${encodeURIComponent(glbURL)}&mode=ar_preferred&resizable=false&title=${sceneTitle}#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;S.browser_fallback_url=${fallback};end;`;
        const directLink = document.createElement('a');
        directLink.href = intentHref;
        directLink.textContent = 'Open in Google Scene Viewer';
        directLink.style.cssText = 'display:block;width:100%;background:#111;color:#fff;text-decoration:none;padding:11px 16px;font-size:13.5px;font-weight:500;margin-bottom:8px;';
        card.appendChild(directLink);
    } else if (usdzURL) {
        const link = document.createElement('a');
        link.href = `${usdzURL}#allowsContentScaling=0`;
        if (!inIframe) {
            link.setAttribute('rel', 'ar');
            const img = document.createElement('img');
            img.src = 'img/logo_tripledesign.svg';
            img.alt = '';
            img.style.cssText = 'width:1px;height:1px;opacity:0;position:absolute;pointer-events:none;';
            link.appendChild(img);
        } else {
            link.setAttribute('target', '_blank');
            link.setAttribute('rel', 'noopener');
        }
        const label = document.createElement('span');
        label.textContent = 'Open in Apple AR';
        link.appendChild(label);
        link.style.cssText = 'display:inline-block;width:100%;background:#111;color:#fff;text-decoration:none;padding:12px 18px;font-size:14px;font-weight:500;letter-spacing:0.4px;margin-bottom:10px;';
        card.appendChild(link);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = 'Sluiten';
    closeBtn.style.cssText = 'background:transparent;border:none;color:#666;font-size:13px;padding:6px 12px;cursor:pointer;';
    closeBtn.addEventListener('click', () => overlay.remove());
    card.appendChild(closeBtn);

    overlay.appendChild(card);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
}

const arButton = document.getElementById('arButton');
if (arButton) {
    arButton.addEventListener('click', async () => {
        const loader = document.getElementById('loader');
        if (loader) loader.style.display = 'flex';

        try {
            const exportResult = await exportModel();
            const { glbURL, usdzURL } = exportResult || {};

            const osName = window.uap?.getOS().name || '';
            const browserName = window.uap?.getBrowser().name || '';
            const isIOS = osName.toLowerCase().includes('ios') || (/iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream);
            const useQuickLook = isIOS || browserName.toLowerCase().includes('safari');
            const inIframe = (() => { try { return window.self !== window.top; } catch { return true; } })();

            if (useQuickLook && !usdzURL) throw new Error('USDZ URL ontbreekt.');
            if (!useQuickLook && !glbURL) throw new Error('GLB URL ontbreekt.');

            await showArLaunchOverlay({ glbURL, usdzURL, useQuickLook, inIframe });
        } catch (error) {
            console.error('Error during AR setup:', error);
            alert(`AR-ervaring kon niet worden gestart: ${error?.message || error}`);
        } finally {
            if (loader) loader.style.display = 'none';
        }
    });
}

async function exportModel() {
    const gltfExporter = new GLTFExporter();
    const usdzExporter = new USDZExporter();
    const model = window.FEATUREDMODEL;
    if (!model) throw new Error('Geen kastmodel gevonden.');

    const buildCleanExportScene = (stripTextures, flattenMultiMat) => {
        // Save live viewer interaction state so exporting never mutates the interactive scene
        const prevInteractables = [...interactables];
        const prevOverlays = [...overlayMeshes];
        const prevRadios = new Map(radioButtonsMap);
        const prevPlays = new Map(playButtonsMap);
        const prevGroups = new Map(moduleGroupsMap);

        const exportScene = new THREE.Scene();
        const { group } = buildCabinet(model, false);
        sanitizeSceneForAr(group, stripTextures, flattenMultiMat);
        exportScene.add(group);
        exportScene.updateMatrixWorld(true);

        // Restore live viewer interaction state
        interactables.length = 0;
        interactables.push(...prevInteractables);
        overlayMeshes.length = 0;
        overlayMeshes.push(...prevOverlays);
        radioButtonsMap.clear();
        prevRadios.forEach((v, k) => radioButtonsMap.set(k, v));
        playButtonsMap.clear();
        prevPlays.forEach((v, k) => playButtonsMap.set(k, v));
        moduleGroupsMap.clear();
        prevGroups.forEach((v, k) => moduleGroupsMap.set(k, v));

        return exportScene;
    };

    const osName = window.uap?.getOS().name || '';
    const browserName = window.uap?.getBrowser().name || '';
    const isIOS = osName.toLowerCase().includes('ios') || (/iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream);
    const isSafari = browserName.toLowerCase().includes('safari');

    if (isIOS || isSafari) {
        let exportScene = buildCleanExportScene(false, true);
        let arraybuffer = await usdzExporter.parseAsync(exportScene);
        if (!arraybuffer) throw new Error('USDZ export failed');
        let usdzBlob = new Blob([arraybuffer], { type: 'model/vnd.usdz+zip' });
        if (usdzBlob.size > 4500000) {
            exportScene = buildCleanExportScene(true, true);
            arraybuffer = await usdzExporter.parseAsync(exportScene);
            usdzBlob = new Blob([arraybuffer], { type: 'model/vnd.usdz+zip' });
        }
        const usdzURL = await uploadArBlob(usdzBlob, 'usdz');
        return { usdzURL };
    } else {
        const parseGlb = (sc) => new Promise((resolve, reject) => {
            gltfExporter.parse(
                sc,
                (result) => {
                    if (result instanceof ArrayBuffer) {
                        resolve(new Blob([result], { type: 'model/gltf-binary' }));
                    } else {
                        resolve(new Blob([JSON.stringify(result)], { type: 'application/json' }));
                    }
                },
                (err) => reject(err),
                { binary: true }
            );
        });
        let glbBlob = await parseGlb(buildCleanExportScene(false, false));
        if (glbBlob.size > 4500000) {
            glbBlob = await parseGlb(buildCleanExportScene(true, false));
        }
        const glbURL = await uploadArBlob(glbBlob, 'glb');
        return { glbURL };
    }
}

// ====== Photorealistic GPU Path Tracer (non-destructive, isolated scene) ======
export function stopPhotorealisticRender() {
    if (!activePathTracerSession) return;
    const s = activePathTracerSession;
    activePathTracerSession = null;

    if (s.rafId) cancelAnimationFrame(s.rafId);
    if (s.ptTextures) {
        s.ptTextures.forEach((t) => t.dispose());
    }
    if (s.ptScene) {
        s.ptScene.traverse((obj) => {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) {
                if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
                else obj.material.dispose();
            }
        });
    }
    if (s.pathTracer && typeof s.pathTracer.dispose === 'function') {
        s.pathTracer.dispose();
    }
    if (s.denoisedCanvas?.parentNode) {
        s.denoisedCanvas.parentNode.removeChild(s.denoisedCanvas);
    }
    if (s.ptRenderer) {
        s.ptRenderer.dispose();
        if (s.ptRenderer.domElement?.parentNode) {
            s.ptRenderer.domElement.parentNode.removeChild(s.ptRenderer.domElement);
        }
    }
}

export function downloadPhotorealisticRender() {
    const canvas = activePathTracerSession?.denoisedCanvas || activePathTracerSession?.ptRenderer?.domElement;
    if (!canvas) return;
    const dataURL = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataURL;
    a.download = `System01_Render_${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
}

// Returns a clean full-frame PNG of the cabinet (prefers active path-traced render if available)
export function getCleanCabinetRenderDataUrl(preferPathTracer = true) {
    if (preferPathTracer && activePathTracerSession) {
        const ptCanvas = activePathTracerSession.denoisedCanvas ||
            ((activePathTracerSession.pathTracer?.samples || 0) >= 8 ? activePathTracerSession.ptRenderer?.domElement : null);
        if (ptCanvas) {
            return { dataUrl: ptCanvas.toDataURL('image/png'), source: 'pathtracer' };
        }
    }

    // Fallback: crisp full-frame Three.js render with all 3D UI overlays hidden
    overlayMeshes.forEach((m) => { m.visible = false; });
    renderer.render(scene, camera);

    const srcCanvas = renderer.domElement;
    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(srcCanvas.width, srcCanvas.height));
    const outCanvas = document.createElement('canvas');
    outCanvas.width = Math.max(1, Math.round(srcCanvas.width * scale));
    outCanvas.height = Math.max(1, Math.round(srcCanvas.height * scale));
    const ctx = outCanvas.getContext('2d');
    ctx.drawImage(srcCanvas, 0, 0, outCanvas.width, outCanvas.height);

    radioButtonsMap.forEach((mesh) => { mesh.visible = showRadioButtons; });
    ecoBadges.forEach((mesh) => { mesh.visible = showRadioButtons; });
    updatePlayButtonsVisibility();
    renderer.render(scene, camera);

    return { dataUrl: outCanvas.toDataURL('image/png'), source: 'threejs' };
}

// Fast edge-preserving À-Trous Wavelet Bilateral Denoiser for Monte Carlo path tracing
function denoiseRenderCanvas(sourceCanvas) {
    const w = sourceCanvas.width;
    const h = sourceCanvas.height;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = w;
    outCanvas.height = h;
    outCanvas.style.maxWidth = '100%';
    outCanvas.style.height = 'auto';
    outCanvas.style.display = 'block';

    const ctx = outCanvas.getContext('2d');
    ctx.drawImage(sourceCanvas, 0, 0);
    const imgData = ctx.getImageData(0, 0, w, h);
    let src = new Uint8ClampedArray(imgData.data);
    let dst = new Uint8ClampedArray(src.length);

    // 1. Firefly suppression (removes isolated hot Monte Carlo speckles)
    dst.set(src);
    for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
            const idx = (y * w + x) * 4;
            const lC = src[idx] * 0.299 + src[idx + 1] * 0.587 + src[idx + 2] * 0.114;
            const iL = idx - 4;
            const iR = idx + 4;
            const iU = idx - w * 4;
            const iD = idx + w * 4;
            const avgR = (src[iL] + src[iR] + src[iU] + src[iD]) * 0.25;
            const avgG = (src[iL + 1] + src[iR + 1] + src[iU + 1] + src[iD + 1]) * 0.25;
            const avgB = (src[iL + 2] + src[iR + 2] + src[iU + 2] + src[iD + 2]) * 0.25;
            const lAvg = avgR * 0.299 + avgG * 0.587 + avgB * 0.114;
            if (Math.abs(lC - lAvg) > 28) {
                dst[idx] = avgR;
                dst[idx + 1] = avgG;
                dst[idx + 2] = avgB;
            }
        }
    }
    let tmp = src; src = dst; dst = tmp;

    // 2. Balanced two-pass edge-preserving bilateral filter (smooths shadow/matte grain while keeping seams & wood grain crisp)
    const kernel1D = [0.0625, 0.25, 0.375, 0.25, 0.0625];
    const passes = [
        { step: 1, sigmaC: 16 },
        { step: 2, sigmaC: 10 }
    ];

    for (const pass of passes) {
        const step = pass.step;
        const invTwoSigma2 = 1 / (2 * pass.sigmaC * pass.sigmaC * 3);
        const lut = new Float32Array(2048);
        for (let i = 0; i < 2048; i++) {
            lut[i] = Math.exp(-(i * 32) * invTwoSigma2);
        }

        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const cIdx = (y * w + x) * 4;
                const cR = src[cIdx];
                const cG = src[cIdx + 1];
                const cB = src[cIdx + 2];

                let sumR = 0, sumG = 0, sumB = 0, sumW = 0;

                for (let ky = -2; ky <= 2; ky++) {
                    const ny = y + ky * step;
                    if (ny < 0 || ny >= h) continue;
                    const wy = kernel1D[ky + 2];
                    const rowOff = ny * w;

                    for (let kx = -2; kx <= 2; kx++) {
                        const nx = x + kx * step;
                        if (nx < 0 || nx >= w) continue;

                        const nIdx = (rowOff + nx) * 4;
                        const nR = src[nIdx];
                        const nG = src[nIdx + 1];
                        const nB = src[nIdx + 2];

                        const dr = nR - cR;
                        const dg = nG - cG;
                        const db = nB - cB;
                        const dist2 = dr * dr + dg * dg + db * db;
                        const lutIdx = dist2 >> 5;
                        const wc = lutIdx < 2048 ? lut[lutIdx] : 0;

                        const weight = wy * kernel1D[kx + 2] * wc;
                        sumR += nR * weight;
                        sumG += nG * weight;
                        sumB += nB * weight;
                        sumW += weight;
                    }
                }

                const invW = sumW > 0 ? 1 / sumW : 1;
                dst[cIdx] = sumR * invW;
                dst[cIdx + 1] = sumG * invW;
                dst[cIdx + 2] = sumB * invW;
                dst[cIdx + 3] = 255;
            }
        }
        tmp = src; src = dst; dst = tmp;
    }

    imgData.data.set(src);
    ctx.putImageData(imgData, 0, 0);
    return outCanvas;
}

function createStudioPlasterTexture(baseHex, variation = 0.03) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 512);

    // Soft architectural plaster / microcement tonal clouds
    for (let i = 0; i < 120; i++) {
        const x = Math.random() * 512;
        const y = Math.random() * 512;
        const r = 35 + Math.random() * 90;
        const g = ctx.createRadialGradient(x, y, 2, x, y, r);
        const shade = Math.random() > 0.5
            ? `rgba(255, 252, 246, ${variation})`
            : `rgba(80, 72, 62, ${variation * 0.9})`;
        g.addColorStop(0, shade);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 2);
    return tex;
}

export async function startPhotorealisticRender(containerElem, onProgress, onError, options = {}) {
    stopPhotorealisticRender();

    const model = options.model || window.FEATUREDMODEL;
    if (!model || !containerElem) return;

    try {
        const isMobile =
            window.innerHeight > window.innerWidth ||
            /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
        const width = options.width || (isMobile ? 640 : 1600);
        const height = options.height || (isMobile ? 540 : 1120);
        const targetSamples = options.targetSamples || (isMobile ? 96 : 600);

        onProgress?.(0, targetSamples, 'Studio path tracer laden...');
        const ptModule = await import('three-gpu-pathtracer');
        const { WebGLPathTracer, ShapedAreaLight } = ptModule;

        const ptRenderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
        ptRenderer.setPixelRatio(1);
        ptRenderer.setSize(width, height);
        ptRenderer.toneMapping = THREE.ACESFilmicToneMapping;
        ptRenderer.toneMappingExposure = 0.88;
        ptRenderer.domElement.style.maxWidth = '100%';
        ptRenderer.domElement.style.height = 'auto';
        ptRenderer.domElement.style.display = 'block';

        containerElem.innerHTML = '';
        containerElem.appendChild(ptRenderer.domElement);

        // Build an isolated architectural photography studio scene (zero mutation to live scene)
        const ptScene = new THREE.Scene();
        ptScene.background = new THREE.Color(0xe2dfd8);
        if (loadedHdriTexture) {
            ptScene.environment = loadedHdriTexture;
            ptScene.environmentIntensity = 0.42; // Balanced HDRI fill helps matte walls & shadows converge smoothly
        }

        const depthM = (Number(model.depth) || 385) / 1000;
        const wallZ = -depthM / 2 - 0.035; // 3.5cm behind the cabinet back for realistic wall shadow

        // 1. Microcement / cast studio floor with subtle satin reflection
        const floorTex = createStudioPlasterTexture('#d8d4cc', 0.025);
        const studioFloor = new THREE.Mesh(
            new THREE.PlaneGeometry(18, 18),
            new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: floorTex,
                roughness: 0.42,
                metalness: 0.02
            })
        );
        studioFloor.rotation.x = -Math.PI / 2;
        studioFloor.position.y = 0;
        ptScene.add(studioFloor);

        // 2. Warm lime-plaster studio backdrop wall catching soft cabinet shadows
        const wallTex = createStudioPlasterTexture('#e6e2da', 0.03);
        const backWall = new THREE.Mesh(
            new THREE.PlaneGeometry(18, 9),
            new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: wallTex,
                roughness: 0.92,
                metalness: 0
            })
        );
        backWall.position.set(0, 4.5, wallZ);
        ptScene.add(backWall);

        // Subtle architectural baseboard along the back wall
        const baseboard = new THREE.Mesh(
            new THREE.BoxGeometry(18, 0.075, 0.014),
            new THREE.MeshStandardMaterial({ color: 0xd9d5cd, roughness: 0.78, metalness: 0 })
        );
        baseboard.position.set(0, 0.0375, wallZ + 0.007);
        ptScene.add(baseboard);

        // 3. Large studio softbox area lights for buttery-soft shadows & rich depth
        if (ShapedAreaLight) {
            // Key softbox (front-right-top, warm natural daylight)
            const keySoftbox = new ShapedAreaLight(0xfff5e6, 4.6, 2.8, 1.9);
            keySoftbox.position.set(2.4, 2.7, 2.6);
            keySoftbox.lookAt(0, 0.55, 0);
            ptScene.add(keySoftbox);

            // Cool subtle fill softbox (front-left)
            const fillSoftbox = new ShapedAreaLight(0xeef4ff, 1.3, 2.6, 1.9);
            fillSoftbox.position.set(-2.9, 1.9, 2.1);
            fillSoftbox.lookAt(0, 0.55, 0);
            ptScene.add(fillSoftbox);

            // Overhead strip softbox (highlights top 12mm shelf & rounded bevels)
            const topStrip = new ShapedAreaLight(0xffffff, 1.9, 3.2, 0.65);
            topStrip.position.set(0, 3.0, 0.2);
            topStrip.lookAt(0, 0.5, 0);
            ptScene.add(topStrip);
        } else {
            // Fallback directional light if ShapedAreaLight is unavailable
            const ptKeyLight = new THREE.DirectionalLight(0xfff7ea, 2.0);
            ptKeyLight.position.set(2.8, 4.4, 3.2);
            ptScene.add(ptKeyLight);
        }

        const { group } = buildCabinet(model, false);

        // 1. Only add subtle emissive bounce to warm-white back panels (never to Valchromat dividers/shelves, which would shift their color)
        const interiorMatCache = new Map();
        group.traverse((obj) => {
            if (obj.isMesh && obj.userData?.isBackPanel && obj.material && !Array.isArray(obj.material)) {
                const uuid = obj.material.uuid;
                if (!interiorMatCache.has(uuid)) {
                    const cloned = obj.material.clone();
                    cloned.emissive = new THREE.Color(0xc8c6c0);
                    cloned.emissiveIntensity = 0.16;
                    interiorMatCache.set(uuid, cloned);
                }
                obj.material = interiorMatCache.get(uuid);
            }
        });

        // 2. Split any multi-material meshes into single-material meshes so three-gpu-pathtracer never scrambles group material indices
        const multiMeshes = [];
        group.traverse((obj) => {
            if (obj.isMesh && Array.isArray(obj.material) && obj.geometry?.groups?.length) {
                multiMeshes.push(obj);
            }
        });
        for (const mesh of multiMeshes) {
            const parent = mesh.parent;
            if (!parent) continue;
            const srcGeo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
            const posAttr = srcGeo.attributes.position;
            const normAttr = srcGeo.attributes.normal;
            const uvAttr = srcGeo.attributes.uv;
            for (const grp of srcGeo.groups) {
                const mat = mesh.material[grp.materialIndex];
                if (!mat || grp.count <= 0) continue;
                const subGeo = new THREE.BufferGeometry();
                const start = grp.start;
                const end = start + grp.count;
                subGeo.setAttribute('position', new THREE.BufferAttribute(posAttr.array.slice(start * 3, end * 3), 3));
                if (normAttr) subGeo.setAttribute('normal', new THREE.BufferAttribute(normAttr.array.slice(start * 3, end * 3), 3));
                if (uvAttr) subGeo.setAttribute('uv', new THREE.BufferAttribute(uvAttr.array.slice(start * 2, end * 2), 2));
                const subMesh = new THREE.Mesh(subGeo, mat);
                subMesh.position.copy(mesh.position);
                subMesh.rotation.copy(mesh.rotation);
                subMesh.scale.copy(mesh.scale);
                parent.add(subMesh);
            }
            parent.remove(mesh);
            if (srcGeo !== mesh.geometry) srcGeo.dispose();
            mesh.geometry.dispose();
        }

        // 3. Wait for all image textures to finish loading, then clone textures into this isolated WebGL context
        const texSlots = ['map', 'normalMap', 'bumpMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'];
        const waitPromises = [];
        const seenSrcTex = new Set();
        const collectTex = (mat) => {
            if (!mat) return;
            for (const slot of texSlots) {
                const t = mat[slot];
                if (!t || seenSrcTex.has(t)) continue;
                seenSrcTex.add(t);
                if (t.userData?.loadPromise) {
                    waitPromises.push(t.userData.loadPromise);
                } else {
                    const img = t.image;
                    if (img && img instanceof HTMLImageElement && !img.complete) {
                        waitPromises.push(new Promise((res) => {
                            img.addEventListener('load', res, { once: true });
                            img.addEventListener('error', res, { once: true });
                        }));
                    }
                }
            }
        };
        group.traverse((obj) => {
            if (!obj.isMesh || !obj.material) return;
            if (Array.isArray(obj.material)) obj.material.forEach(collectTex);
            else collectTex(obj.material);
        });
        if (waitPromises.length > 0) {
            onProgress?.(0, targetSamples, 'Texturen laden...');
            await Promise.all(waitPromises);
        }

        const ptTexMap = new Map();
        const ptTextures = [floorTex, wallTex];
        const cloneTexForPt = (t) => {
            if (!t || !t.image) return t || null;
            if (ptTexMap.has(t)) return ptTexMap.get(t);
            const c = t.clone();
            c.image = t.image;
            c.needsUpdate = true;
            ptTexMap.set(t, c);
            ptTextures.push(c);
            return c;
        };
        const seenPtMats = new Set();
        group.traverse((obj) => {
            if (!obj.isMesh || !obj.material) return;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
                if (!m || seenPtMats.has(m)) continue;
                seenPtMats.add(m);
                for (const slot of texSlots) {
                    if (m[slot]) m[slot] = cloneTexForPt(m[slot]);
                }
            }
        });

        ptScene.add(group);
        ptScene.updateMatrixWorld(true);

        // Clone the user's exact live camera view (or use explicit camera overrides for thumbnail generation)
        const ptCamera = new THREE.PerspectiveCamera(options.fov || camera?.fov || 34, width / height, 0.05, 100);
        if (options.cameraPos) {
            ptCamera.position.set(options.cameraPos[0], options.cameraPos[1], options.cameraPos[2]);
            const tgt = options.cameraTarget || [0, 0.45, 0];
            ptCamera.lookAt(tgt[0], tgt[1], tgt[2]);
        } else {
            ptCamera.position.copy(camera.position);
            if (controls) {
                ptCamera.lookAt(controls.target);
            } else {
                ptCamera.quaternion.copy(camera.quaternion);
            }
        }
        ptCamera.updateMatrixWorld(true);

        onProgress?.(0, targetSamples, 'Studio-geometrie opbouwen...');
        const pathTracer = new WebGLPathTracer(ptRenderer);
        pathTracer.bounces = isMobile ? 3 : 4;
        pathTracer.filterGlossyFactor = 0.7;
        pathTracer.renderScale = 1;
        pathTracer.tiles.set(isMobile ? 3 : 1, isMobile ? 3 : 1);
        pathTracer.setScene(ptScene, ptCamera);

        const session = {
            ptRenderer,
            ptScene,
            ptTextures,
            pathTracer,
            denoisedCanvas: null,
            rafId: null
        };
        activePathTracerSession = session;

        const step = () => {
            if (activePathTracerSession !== session) return;

            const frameStart = performance.now();
            const maxPerFrame = options.maxPerFrame || (isMobile ? 1 : 4);
            const budgetMs = options.frameBudgetMs || 12;
            for (let s = 0; s < maxPerFrame; s++) {
                pathTracer.renderSample();
                if (Math.floor(pathTracer.samples || 0) >= targetSamples) break;
                if (performance.now() - frameStart > budgetMs) break;
            }
            const samples = Math.floor(pathTracer.samples || 0);
            const done = samples >= targetSamples;

            if (!done) {
                onProgress?.(
                    Math.min(samples, targetSamples),
                    targetSamples,
                    `Studio renderen... (${samples} / ${targetSamples} samples)`
                );
                session.rafId = requestAnimationFrame(step);
            } else {
                onProgress?.(targetSamples - 1, targetSamples, 'Ruis wegwerken (denoising)...');
                session.rafId = requestAnimationFrame(() => {
                    if (activePathTracerSession !== session) return;
                    const denoised = denoiseRenderCanvas(ptRenderer.domElement);
                    session.denoisedCanvas = denoised;
                    containerElem.innerHTML = '';
                    containerElem.appendChild(denoised);
                    onProgress?.(targetSamples, targetSamples, 'Studio render gereed!');
                    options.onDone?.(denoised);
                });
            }
        };

        session.rafId = requestAnimationFrame(step);
    } catch (err) {
        console.error('Path tracer error:', err);
        stopPhotorealisticRender();
        onError?.(err);
    }
}
