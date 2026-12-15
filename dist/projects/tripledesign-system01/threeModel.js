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
let playButtonTextureCache = null;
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

    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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

function createShelfMaterial(shelfColor) {
    const hex = (shelfColor?.hex || 'EFEFED').replace('#', '');
    const faceMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#' + hex),
        roughness: shelfColor?.roughness ?? 0.78,
        metalness: 0.02
    });

    if (shelfColor?.edgeHex && shelfColor.edgeHex.toUpperCase() !== hex.toUpperCase()) {
        const edgeMat = new THREE.MeshStandardMaterial({
            color: new THREE.Color('#' + shelfColor.edgeHex.replace('#', '')),
            roughness: shelfColor?.edgeRoughness ?? 0.72,
            metalness: shelfColor?.edgeMetalness ?? 0.04
        });
        // BoxGeometry face order: [+x (right), -x (left), +y (top), -y (bottom), +z (front), -z (back)]
        return [edgeMat, edgeMat, faceMat, faceMat, edgeMat, edgeMat];
    }

    return faceMat;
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

function getPlayTexture() {
    if (playButtonTextureCache) return playButtonTextureCache;

    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;

    // Crisp soft shadow so pure white outline stays clearly visible
    ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
    ctx.shadowBlur = 5;

    // Clean hollow white play triangle matching radio ring world-space stroke weight
    ctx.beginPath();
    ctx.moveTo(c - 26, c - 36);
    ctx.lineTo(c - 26, c + 36);
    ctx.lineTo(c + 34, c);
    ctx.closePath();
    ctx.lineWidth = 8.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    playButtonTextureCache = texture;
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

function createSlidingPanelWithHoleGeometry(w, h, depth, holeX, holeRadius) {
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

    // Real see-through circular finger hole (Ø 26mm)
    const holePath = new THREE.Path();
    holePath.absarc(holeX, 0, holeRadius, 0, Math.PI * 2, true);
    shape.holes.push(holePath);

    const bevel = 0.0012;
    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.002, depth - bevel * 2),
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 3,
        curveSegments: 28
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

function buildModule(mod, layerHeightMm, depthMm, xStartM, yBottomM, layerIndex, moduleIndex, carcassMat, hasShelfBelow = true, hasShelfAbove = true, includeOverlays = true, leftNeighborColor = null, rightNeighborColor = null, cabinetWidthM = 1.5) {
    const gap = 0.0015; // 1.5mm crisp seam between adjacent modules
    const w = mod.width / 1000 - gap * 2;
    const h = layerHeightMm / 1000;
    const d = depthMm / 1000;
    const panelT = 0.018; // 18mm carcass wall thickness
    const backT = 0.008;  // 8mm back panel
    const frontT = 0.018; // 18mm hinged door / drawer front thickness
    const railZoneD = 0.030; // 30mm front zone for 3 parallel sliding rails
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

    // Carcass walls (white). For open modules, omit bottom/top panel where a horizontal shelf already sits directly against it.
    const needBottomPanel = hasFront || !hasShelfBelow;
    const needTopPanel = hasFront || !hasShelfAbove;
    const innerW = Math.max(0.01, w - panelT * 2);
    const innerH = Math.max(0.01, h - (needBottomPanel ? panelT : 0) - (needTopPanel ? panelT : 0));
    const backY = ((needBottomPanel ? panelT : 0) - (needTopPanel ? panelT : 0)) / 2;

    // Left & right walls: for open modules, always match the color & finish of the adjacent neighboring module
    const leftWallMat = !hasFront && leftNeighborColor ? createFrontMaterial(leftNeighborColor) : carcassMat;
    const rightWallMat = !hasFront && rightNeighborColor ? createFrontMaterial(rightNeighborColor) : carcassMat;

    // Left wall
    addBoxMesh(moduleGroup, panelT, h, carcassD, -w / 2 + panelT / 2, 0, carcassZ, leftWallMat);
    // Right wall
    addBoxMesh(moduleGroup, panelT, h, carcassD, w / 2 - panelT / 2, 0, carcassZ, rightWallMat);
    if (needBottomPanel) {
        addBoxMesh(moduleGroup, innerW, panelT, carcassD, 0, -h / 2 + panelT / 2, carcassZ, carcassMat);
    }
    if (needTopPanel) {
        addBoxMesh(moduleGroup, innerW, panelT, carcassD, 0, h / 2 - panelT / 2, carcassZ, carcassMat);
    }
    // Back panel
    addBoxMesh(moduleGroup, innerW, innerH, backT, 0, backY, carcassZ - carcassD / 2 + backT / 2, carcassMat);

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
        // Slim 6mm sliding panel sitting in one of the 3 front rails (rail 0 = back, 1 = mid, 2 = front)
        const railIdx = mod.rail !== undefined ? (Number(mod.rail) % 3) : (moduleIndex % 3);
        const slidingT = 0.006; // 6mm licht schuifpaneel (HPL / alu / stof / ribbel)
        const railZs = [
            d / 2 - 0.025, // Spoor 1 (achterste rail)
            d / 2 - 0.015, // Spoor 2 (middelste rail)
            d / 2 - 0.005  // Spoor 3 (voorste rail)
        ];
        const panelZ = railZs[railIdx] ?? railZs[1];
        // Eén vaste productiemaat per rompbreedte (+20mm -> 320 / 470 / 620mm) voor 100% uitwisselbaarheid (links, midden en rechts identiek).
        // Randpanelen liggen met hun buitenkant strak tegen het 18mm zijframe; binnenzijden overlappen elkaar 20–30mm vóór de 36mm tussenwand.
        const isLeftEdge = xStartM <= -cabinetWidthM / 2 + 0.002;
        const isRightEdge = (xStartM + mod.width / 1000) >= cabinetWidthM / 2 - 0.002;
        const extraW = 0.020; // Altijd +20mm
        const panelW = mod.width / 1000 + extraW;
        const panelOffsetX = isLeftEdge && !isRightEdge
            ? extraW / 2
            : isRightEdge && !isLeftEdge
                ? -extraW / 2
                : 0;
        const panelH = h + 0.006; // Steekt 3mm in boven- en ondergroef

        // Subtle white interior shelf on tall 360mm sliding carcasses for extra realism when opened
        if (layerHeightMm >= 360) {
            addBoxMesh(moduleGroup, innerW, 0.014, carcassD - 0.02, 0, 0, carcassZ - 0.005, carcassMat);
        }

        const slideGroup = new THREE.Group();

        // Real CNC-drilled through-hole (Ø 26mm) right through the 6mm sliding panel
        const holeRadius = 0.013; // 26mm diameter
        const gripMarginX = Math.min(0.042, panelW * 0.15);
        // Place finger hole on the trailing edge (stays visible when slid open)
        const gripSide = (xStartM + mod.width / 1000) < (cabinetWidthM / 2 - 0.005) ? -1 : 1;
        const gripX = gripSide * (panelW / 2 - gripMarginX);

        const slideGeo = createSlidingPanelWithHoleGeometry(panelW, panelH, slidingT, gripX, holeRadius);
        const slideMesh = new THREE.Mesh(slideGeo, frontMat);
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

        // Slide horizontally to the right if room allows inside cabinet, otherwise to the left.
        // Stop 68mm short so the trailing finger pull always remains visible & grabbable (never hides behind a front rail).
        const gripKeepVisible = 0.068;
        const targetTravel = Math.max(0.14, mod.width / 1000 - gripKeepVisible);
        const maxRightSlide = (cabinetWidthM / 2) - (xStartM + mod.width / 1000);
        const maxLeftSlide = xStartM - (-cabinetWidthM / 2);
        let slideDeltaX = 0;
        if (maxRightSlide >= targetTravel) {
            slideDeltaX = targetTravel;
        } else if (maxLeftSlide >= targetTravel) {
            slideDeltaX = -targetTravel;
        } else if (maxRightSlide >= maxLeftSlide) {
            slideDeltaX = Math.max(0.12, maxRightSlide);
        } else {
            slideDeltaX = -Math.max(0.12, maxLeftSlide);
        }

        moduleAnimState = {
            kind: 'sliding',
            group: slideGroup,
            slideDeltaX,
            isOpen: false,
            progress: 0,
            autoCloseTimer: null
        };
        animations.push(moduleAnimState);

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

        // Place overlays flush against the actual front surface (accounting for rail depth on sliding panels)
        const slidingRailIdx = isSliding ? (mod.rail !== undefined ? (Number(mod.rail) % 3) : (moduleIndex % 3)) : 2;
        const overlayBaseZ = isSliding
            ? [d / 2 - 0.025 + 0.003, d / 2 - 0.015 + 0.003, d / 2 - 0.005 + 0.003][slidingRailIdx]
            : d / 2;

        // Radio button in top-right corner
        const radioSize = Math.min(0.056, h * 0.44, w * 0.28);
        const radioMargin = Math.max(0.032, radioSize * 0.72);
        const radioMat = new THREE.MeshBasicMaterial({
            map: getRadioTexture(!!isSelected),
            transparent: true,
            depthWrite: false,
            toneMapped: false
        });
        const radioMesh = new THREE.Mesh(new THREE.PlaneGeometry(radioSize, radioSize), radioMat);
        radioMesh.position.set(w / 2 - radioMargin, h / 2 - radioMargin, overlayBaseZ + 0.0012);
        radioMesh.visible = showRadioButtons;
        radioMesh.userData = { layerIndex, moduleIndex, action: 'select', isOverlayButton: true };
        moduleGroup.add(radioMesh);
        radioButtonsMap.set(key, radioMesh);
        overlayMeshes.push(radioMesh);
        interactables.unshift(radioMesh); // Prioritize over module body in raycast

        // Play button(s) in center of openable modules (individual button per stacked drawer front)
        const targetsToCreate = playTargets.length > 0
            ? playTargets
            : (moduleAnimState ? [{ playKey: key, subIndex: undefined, centerY: 0, targetH: h, animState: moduleAnimState }] : []);

        for (const pt of targetsToCreate) {
            const playSize = Math.min(0.088, pt.targetH * 0.62, w * 0.42);
            const playMat = new THREE.MeshBasicMaterial({
                map: getPlayTexture(),
                transparent: true,
                opacity: 0,
                depthWrite: false,
                toneMapped: false
            });
            const playMesh = new THREE.Mesh(new THREE.PlaneGeometry(playSize, playSize), playMat);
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

function buildCabinet(model, includeHighlight = true) {
    const group = new THREE.Group();
    const interiorSlots = [];

    const widthMm = Number(model.width) || 1500;
    const depthMm = Number(model.depth) || 385;
    const shelfTmm = Number(model.shelfThickness) || 18;
    const overhangMm = 0; // Strak gelijk met de buitenrand; bovenblad & schijven lopen door over de 18mm zijkanten heen
    const isFloating = !!model.floating;
    const plinthHmm = isFloating ? 0 : (Number(model.plinthHeight) ?? 40);
    const floatOffsetM = isFloating ? 0.26 : 0; // 26cm boven de vloer bij zwevende wandmontage
    const layers = Array.isArray(model.layers) ? model.layers : [];
    const hasAnySliding = layers.some((l) => (l.modules || []).some((m) => m.type === 'sliding'));
    const railGrooveMat = new THREE.MeshStandardMaterial({ color: 0x1d1e20, roughness: 0.9, metalness: 0.1 });

    const addShelfRails = (ySurface, isTopFace) => {
        const railZs = [depthM / 2 - 0.025, depthM / 2 - 0.015, depthM / 2 - 0.005];
        const yPos = isTopFace ? ySurface + 0.0004 : ySurface - 0.0004;
        for (const rz of railZs) {
            const groove = new THREE.Mesh(new THREE.BoxGeometry(widthM, 0.0012, 0.0032), railGrooveMat);
            groove.position.set(0, yPos, rz);
            group.add(groove);
        }
    };

    const widthM = widthMm / 1000;
    const depthM = depthMm / 1000;
    const shelfTM = shelfTmm / 1000;
    const sidePanelT = 0.018; // 18mm zij-afdekplaten (in frontkleur bij 'horizontaal', of in framekleur bij 'rondom')
    const outerWidthM = widthM + sidePanelT * 2;
    const overhangM = overhangMm / 1000;
    // Exact dezelfde plaatafmeting voor horizontale schijven in alle varianten (+2cm links en rechts, voorkant blijft strak gelijk)
    const shelfWidthM = outerWidthM + overhangM * 2;
    const shelfDepthM = depthM;
    const shelfZ = 0;
    const plinthHM = plinthHmm / 1000;

    const shelfMat = createShelfMaterial(model.shelfColor);
    const carcassMat = createCarcassMaterial(model.carcassColor);
    const footMat = createFootMaterial();

    // 1. Terugliggende plint (recessed plinth) — weggelaten bij zwevende wandmontage
    if (!isFloating && plinthHM > 0) {
        const insetSide = 0.04;  // 40mm terugliggend aan linker- en rechterzijde
        const insetFront = 0.04; // 40mm terugliggend aan de voorzijde
        const insetBack = 0.01;  // 10mm terugliggend aan de achterzijde
        const plinthW = Math.max(0.1, outerWidthM - insetSide * 2);
        const plinthD = Math.max(0.1, depthM - insetFront - insetBack);
        const plinthZ = -(insetFront - insetBack) / 2;

        addBoxMesh(group, plinthW, plinthHM, plinthD, 0, plinthHM / 2, plinthZ, shelfMat);
    }

    // 2. Bottom horizontal shelf (18mm, flush or with 2cm overhang on front/left/right)
    let currentY = isFloating ? floatOffsetM : plinthHM;
    addRoundedBoxMesh(group, shelfWidthM, shelfTM, shelfDepthM, 0, currentY + shelfTM / 2, shelfZ, shelfMat, 0.0014, 2);
    currentY += shelfTM;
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

    layers.forEach((layer, layerIndex) => {
        const layerH = Number(layer.height) || 270;
        const layerHM = layerH / 1000;
        const modules = Array.isArray(layer.modules) ? layer.modules : [];
        const renderedMods = [];
        const isFirstLayer = layerIndex === 0;
        const isLastLayer = layerIndex === layers.length - 1;
        const hasShelfBelow = isFirstLayer || hasDividers;
        const hasShelfAbove = isLastLayer || hasDividers;

        let cursorX = -widthM / 2;
        modules.forEach((mod, moduleIndex) => {
            const modW = Number(mod.width) || 400;
            // Only render if it fits within cabinet width
            if (cursorX + modW / 1000 <= widthM / 2 + 0.001) {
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
                    widthM
                );
                group.add(modGroup);
                renderedMods.push(mod);
                const xCenterM = cursorX + (modW / 1000) / 2;
                if (mod.type === 'sliding' && layerH >= 360) {
                    // Tall 360mm sliding carcasses have a 14mm interior shelf centered at layerHM / 2
                    const halfUsableH = (layerHM / 2) - 0.007 - 0.018;
                    interiorSlots.push({
                        xCenter: xCenterM,
                        yFloor: currentY + 0.018,
                        w: modW / 1000,
                        usableH: halfUsableH
                    });
                    interiorSlots.push({
                        xCenter: xCenterM,
                        yFloor: currentY + layerHM / 2 + 0.007,
                        w: modW / 1000,
                        usableH: halfUsableH
                    });
                } else if (mod.type === 'sliding' || mod.type === 'door') {
                    interiorSlots.push({
                        xCenter: xCenterM,
                        yFloor: currentY + 0.018,
                        w: modW / 1000,
                        usableH: layerHM - 0.036
                    });
                }
                cursorX += modW / 1000;
            }
        });

        // 18mm zij-afdekplaten links & rechts per laag, standaard in de frame-/schijfkleur (frame rondom)
        if (renderedMods.length > 0) {
            const panelY = currentY + layerHM / 2;
            addRoundedBoxMesh(group, sidePanelT, layerHM, depthM, -widthM / 2 - sidePanelT / 2, panelY, 0, shelfMat, 0.0014, 2);
            addRoundedBoxMesh(group, sidePanelT, layerHM, depthM, cursorX + sidePanelT / 2, panelY, 0, shelfMat, 0.0014, 2);
        }

        currentY += layerHM;

        // Horizontal shelf above this layer
        if (hasShelfAbove) {
            const layerHasSliding = (layer.modules || []).some((m) => m.type === 'sliding');
            const nextLayerHasSliding = (layers[layerIndex + 1]?.modules || []).some((m) => m.type === 'sliding');
            if (layerHasSliding) {
                addShelfRails(currentY, false);
            }
            addRoundedBoxMesh(group, shelfWidthM, shelfTM, shelfDepthM, 0, currentY + shelfTM / 2, shelfZ, shelfMat, 0.0014, 2);
            currentY += shelfTM;
            if (nextLayerHasSliding) {
                addShelfRails(currentY, true);
            }
        }
    });

    // Minimalist 3D editorial styling (books, stoneware vases & organic branch on top + books inside carcasses)
    if (model.showStyling !== false) {
        addCabinetStylingProps(group, widthM, depthM, currentY, interiorSlots);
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

export function setRadioButtonsVisible(visible) {
    showRadioButtons = !!visible;
    radioButtonsMap.forEach((mesh) => {
        mesh.visible = showRadioButtons;
    });
    ecoBadges.forEach((mesh) => {
        mesh.visible = showRadioButtons;
    });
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
    playButtonsMap.forEach((entry, key) => {
        const isAnimatingOrOpen = entry.animState.isOpen || entry.animState.progress > 0.005;
        entry.targetOpacity = !isAnimatingOrOpen && key === hoveredModuleKey ? 1 : 0;
        if (entry.targetOpacity > 0) {
            entry.mesh.visible = true;
        }
    });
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
        const hit = hits[0].object;
        const { layerIndex, moduleIndex, action, animState } = hit.userData || {};

        if (action === 'play' && animState) {
            triggerOpenWithAutoClose(animState);
            return;
        }

        if (layerIndex !== undefined && moduleIndex !== undefined) {
            selectedModuleRef = { layerIndex, moduleIndex };
            updateSelectionHighlight();
            if (typeof window.onModuleSelectedFrom3D === 'function') {
                window.onModuleSelectedFrom3D(layerIndex, moduleIndex);
            }
        }
    }
}

function render() {
    requestAnimationFrame(render);

    const now = performance.now();
    const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
    lastFrameTime = now;

    // Smoothly animate doors & drawers with cubic ease-in-out
    let anyAnimating = false;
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
                anim.group.position.x = eased * anim.slideDeltaX;
            }
        }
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
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    rend.setSize(w, h);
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

            if (osName.toLowerCase().includes('ios') || browserName.toLowerCase().includes('safari')) {
                if (!usdzURL) throw new Error('USDZ URL ontbreekt.');
                const a = document.createElement('a');
                const arParams = 'allowsContentScaling=0';
                a.href = usdzURL.includes('?') ? `${usdzURL}&${arParams}` : `${usdzURL}?${arParams}`;
                a.setAttribute('rel', 'ar');
                const img = document.createElement('img');
                img.src = 'img/logo_tripledesign.svg';
                img.alt = 'Bekijk in AR';
                a.appendChild(img);
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
            } else {
                if (!glbURL) throw new Error('GLB URL ontbreekt.');
                const intentUrl = `intent://arvr.google.com/scene-viewer/1.0?file=${encodeURIComponent(glbURL)}&mode=ar_only&resizable=false&disable_occlusion=true#Intent;scheme=https;package=com.google.ar.core;action=android.intent.action.VIEW;S.browser_fallback_url=https://tripledesign-system01.web.app;end;`;
                window.location.href = intentUrl;
            }
        } catch (error) {
            console.error('Error during AR setup:', error);
            alert('AR-ervaring kon niet worden gestart. Probeer opnieuw.');
        } finally {
            if (loader) loader.style.display = 'none';
        }
    });
}

async function exportModel() {
    const gltfExporter = new GLTFExporter();
    const usdzExporter = new USDZExporter();
    const model = window.FEATUREDMODEL;

    const exportScene = new THREE.Scene();
    const { group } = buildCabinet(model, false);
    exportScene.add(group);
    exportScene.updateMatrixWorld(true);

    const osName = window.uap?.getOS().name || '';
    const browserName = window.uap?.getBrowser().name || '';
    const isIOS = osName.toLowerCase().includes('ios');
    const isSafari = browserName.toLowerCase().includes('safari');

    if (isIOS || isSafari) {
        const usdzBlob = await usdzExporter.parseAsync(exportScene);
        if (!usdzBlob) throw new Error('USDZ export failed');
        const metadata = { contentType: 'model/vnd.usdz+zip' };
        const usdzRef = window.ref(window.storage, 'usdzModels/model.usdz');
        await window.uploadBytes(usdzRef, usdzBlob, metadata);
        const usdzURL = await window.getDownloadURL(usdzRef);
        return { usdzURL };
    } else {
        const glbBlob = await new Promise((resolve, reject) => {
            gltfExporter.parse(
                exportScene,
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
        const glbRef = window.ref(window.storage, 'glbModels/model.glb');
        await window.uploadBytes(glbRef, glbBlob);
        const glbURL = await window.getDownloadURL(glbRef);
        return { glbURL };
    }
}

// ====== Photorealistic GPU Path Tracer (non-destructive, isolated scene) ======
export function stopPhotorealisticRender() {
    if (!activePathTracerSession) return;
    const s = activePathTracerSession;
    activePathTracerSession = null;

    if (s.rafId) cancelAnimationFrame(s.rafId);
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
            if (lC - lAvg > 42) {
                dst[idx] = avgR;
                dst[idx + 1] = avgG;
                dst[idx + 2] = avgB;
            }
        }
    }
    let tmp = src; src = dst; dst = tmp;

    // 2. Two-pass edge-preserving À-Trous bilateral filter (preserves crisp seams & finger holes)
    const kernel1D = [0.0625, 0.25, 0.375, 0.25, 0.0625];
    const passes = [
        { step: 1, sigmaC: 24 },
        { step: 2, sigmaC: 16 }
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

export async function startPhotorealisticRender(containerElem, onProgress, onError) {
    stopPhotorealisticRender();

    const model = window.FEATUREDMODEL;
    if (!model || !containerElem) return;

    try {
        const isMobile =
            window.innerHeight > window.innerWidth ||
            /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
        const width = isMobile ? 640 : 1024;
        const height = isMobile ? 540 : 720;
        const targetSamples = isMobile ? 96 : 200;

        onProgress?.(0, targetSamples, 'Studio path tracer laden...');
        const ptModule = await import('three-gpu-pathtracer');
        const { WebGLPathTracer, ShapedAreaLight } = ptModule;

        const ptRenderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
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
        // Prevent tiny 26mm finger holes from rendering pitch-black in path tracing by giving interior white carcasses subtle indirect bounce
        const carcassHex = (model.carcassColor || 'F7F7F5').replace('#', '').toLowerCase();
        group.traverse((obj) => {
            if (obj.isMesh && obj.material && !Array.isArray(obj.material) && obj.material.color) {
                if (obj.material.color.getHexString().toLowerCase() === carcassHex && !obj.material.map) {
                    obj.material.emissive = new THREE.Color(0xd8d6d0);
                    obj.material.emissiveIntensity = 0.22;
                }
            }
        });
        ptScene.add(group);
        ptScene.updateMatrixWorld(true);

        // Clone the user's exact live camera view
        const ptCamera = new THREE.PerspectiveCamera(camera.fov, width / height, 0.05, 100);
        ptCamera.position.copy(camera.position);
        if (controls) {
            ptCamera.lookAt(controls.target);
        } else {
            ptCamera.quaternion.copy(camera.quaternion);
        }
        ptCamera.updateMatrixWorld(true);

        onProgress?.(0, targetSamples, 'Studio-geometrie opbouwen...');
        const pathTracer = new WebGLPathTracer(ptRenderer);
        pathTracer.bounces = isMobile ? 3 : 4;
        pathTracer.filterGlossyFactor = 0.85;
        pathTracer.renderScale = 1;
        pathTracer.tiles.set(isMobile ? 3 : 2, isMobile ? 3 : 2);
        pathTracer.setScene(ptScene, ptCamera);

        const session = {
            ptRenderer,
            ptScene,
            pathTracer,
            denoisedCanvas: null,
            rafId: null
        };
        activePathTracerSession = session;

        const step = () => {
            if (activePathTracerSession !== session) return;

            pathTracer.renderSample();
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
