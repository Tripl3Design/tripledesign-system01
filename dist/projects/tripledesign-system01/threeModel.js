import { SUBTRACTION, Brush, Evaluator } from 'three-bvh-csg';

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { USDZExporter } from 'three/addons/exporters/USDZExporter.js';

let scene, camera, renderer, hdrloader, controls;
let groundGeometry, groundMaterial, ground;
let backwallGeometry, backwallMaterial, backwall;
let videoElement = null;
let videoTexture = null;
let imageTexture = null;
let interactables = [];
let raycaster, mouse;

let projectmap = 'projects/tripledesign-system01/';

export function initThree(containerElem) {
    // Scene setup
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xd4d4d4);

    // Camera setup
    camera = new THREE.PerspectiveCamera(60, containerElem.offsetWidth / containerElem.offsetHeight, 0.1, 100);
    camera.position.set(-4, 1.7, 4);
    camera.updateProjectionMatrix();

    // Renderer setup
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(containerElem.offsetWidth, containerElem.offsetHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;

    containerElem.appendChild(renderer.domElement);

    const resizeObserver = new ResizeObserver(() => {
        onWindowResize(containerElem, camera, renderer);
    });

    resizeObserver.observe(modelviewer);

    hdrloader = new HDRLoader();
    hdrloader.load(projectmap + 'img/hdri/yoga_room_2k.hdr', function (texture) {
        texture.mapping = THREE.EquirectangularReflectionMapping;
        const envMap = texture.clone();
        const exposure = 0.5;
        scene.environment = envMap;
        renderer.toneMappingExposure = exposure;
    });

    // OrbitControls setup
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.minDistance = 2;
    controls.maxDistance = 10;

    // Verhoog maxPolarAngle iets, maar niet te veel
    controls.minPolarAngle = Math.PI / 3;  // Minimum in 45 graden
    controls.maxPolarAngle = Math.PI / 2 + 0.1;  // Verhoog een beetje voor meer vrijheid, maar niet te veel

    controls.minAzimuthAngle = -Math.PI / 2 + 0.05;
    controls.maxAzimuthAngle = Math.PI / 2 - 0.05;

    controls.target.set(0, 1.2, 0);
    controls.update();

    raycaster = new THREE.Raycaster();
    mouse = new THREE.Vector2();
    containerElem.addEventListener('click', onMouseClick);

    // desktop version
    if (windowHeight < windowWidth) {
        document.getElementById('fullscreen').addEventListener('click', fullscreenToggle);
    }

    // Start the render loop
    render();
}

function addGround() {
    groundGeometry = new THREE.PlaneGeometry(20, 20);
    groundMaterial = new THREE.ShadowMaterial({ opacity: 0.5 });
    ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0;
    ground.receiveShadow = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    scene.add(ground);
    /*
        backwallGeometry = new THREE.PlaneGeometry(1000, 20);
        backwallMaterial = new THREE.MeshStandardMaterial({
            color: '#d2d2d2',
            side: THREE.FrontSide
        });
        backwall = new THREE.Mesh(backwallGeometry, backwallMaterial);
        backwall.position.set(0, 10, 0);
        backwall.castShadow = true;
        backwall.receiveShadow = true;
        scene.add(backwall);
        */
}

// Desktop versie
if (windowHeight < windowWidth) {
    document.getElementById('downloadModel').addEventListener('click', () => {
        exportModel();
    });
}

function createCinewall(width, height, depth, tvSize, wallColor, soundbar, fireplaceWidth, fireplaceHeight, fireplaceFrontTexture, video, alcoveRight, alcoveRightShelves, alcoveRightSpots, alcoveLeft, alcoveLeftShelves, alcoveLeftSpots, hatchLeft, hatchRight) {
    let widthInMeters = width / 100;
    let heightInMeters = height / 100;
    let depthInMeters = depth / 100;
    let fireplaceWidthInMeters;
    if (fireplaceWidth) {
        fireplaceWidthInMeters = fireplaceWidth / 100;
    }
    let fireplaceHeightInMeters;
    if (fireplaceHeight) {
        fireplaceHeightInMeters = fireplaceHeight / 100;
    }

    let alcoveRightWidthInMeters = alcoveRight / 100;
    let alcoveLeftWidthInMeters = alcoveLeft / 100;

    const evaluator = new Evaluator();



    const wallGeometry = new THREE.BoxGeometry(widthInMeters, heightInMeters, depthInMeters);
    const wallMaterial = new THREE.MeshStandardMaterial({ color: '#' + wallColor });

    let wall = new Brush(wallGeometry, wallMaterial);
    wall.updateMatrixWorld();

    const tvWidth = tvSize * (16 / 18.3576) * 0.0254;
    const tvHeight = tvSize * (9 / 18.3576) * 0.0254;
    const recessWidth = tvWidth + 0.03;
    const recessHeight = tvHeight + 0.03;

    const tvRecess = new Brush(new THREE.BoxGeometry(recessWidth, recessHeight, 0.15), wallMaterial);
    tvRecess.position.set(0, 1 - (heightInMeters / 2) + (recessHeight / 2), depthInMeters / 2);
    tvRecess.updateMatrixWorld();

    let wallResult = evaluator.evaluate(wall, tvRecess, SUBTRACTION);

    if (soundbar && soundbar.active) {
        const soundbarWidthInMeters = (soundbar.width || 1000) / 1000; // mm to m, default 1m
        const soundbarHeightInMeters = (soundbar.height || 100) / 1000; // mm to m, default 10cm
        const soundbarDepthInMeters = (soundbar.depth || 150) / 1000; // mm to m, default 15cm

        // Recess for the soundbar, with 3cm clearance
        const soundbarRecess = new Brush(new THREE.BoxGeometry(soundbarWidthInMeters + 0.03, soundbarHeightInMeters + 0.03, soundbarDepthInMeters), wallMaterial);
        // Position the recess relative to the wall brush (which is centered at origin before being moved)
        soundbarRecess.position.set(0, 0.8 - (heightInMeters / 2) + (soundbarHeightInMeters / 2), (depthInMeters / 2) - (soundbarDepthInMeters / 2));
        soundbarRecess.updateMatrixWorld();

        wallResult = evaluator.evaluate(wallResult, soundbarRecess, SUBTRACTION);

        // Soundbar geometry itself
        const soundbarGeometry = new THREE.BoxGeometry(soundbarWidthInMeters, soundbarHeightInMeters, soundbarDepthInMeters - 0.03);
        const soundbarMaterial = new THREE.MeshStandardMaterial({ color: 0x555555 });

        const soundbarMesh = new THREE.Mesh(soundbarGeometry, soundbarMaterial);
        soundbarMesh.name = "Soundbar";
        // Position the mesh in world coordinates, inside the recess
        soundbarMesh.position.set(0, 0.8 + (soundbarHeightInMeters / 2), depthInMeters - (soundbarDepthInMeters / 2));
        scene.add(soundbarMesh);

        soundbarMesh.castShadow = true;
        soundbarMesh.receiveShadow = true;
    }

    if (fireplaceWidth) {
        // Maak de recess voor de haard
        const blackMaterial = new THREE.MeshStandardMaterial({ color: 0x000000 });
        const fireplaceRecess = new Brush(new THREE.BoxGeometry(fireplaceWidthInMeters, fireplaceHeightInMeters, 0.30), blackMaterial);
        fireplaceRecess.position.set(0, 0.2 - (heightInMeters / 2) + (fireplaceHeightInMeters / 2), (depthInMeters / 2) - 0.075);
        fireplaceRecess.updateMatrixWorld();

        wallResult = evaluator.evaluate(wallResult, fireplaceRecess, SUBTRACTION);

        // Video-element ophalen en afspelen
        const fireElement = document.getElementById('optiflame');
        fireElement.play().catch(error => console.error("Video afspelen mislukt:", error));

        // Video-textuur aanmaken
        const fireplaceTexture = new THREE.VideoTexture(fireElement);
        fireplaceTexture.minFilter = THREE.LinearFilter;
        fireplaceTexture.magFilter = THREE.LinearFilter;

        // Materiaal aanmaken met video als textuur
        const fireplaceMaterial = new THREE.MeshBasicMaterial({ map: fireplaceTexture });

        // Geometrie en mesh voor de video-textuur
        const fireplaceGeometry = new THREE.BoxGeometry(fireplaceWidthInMeters, fireplaceHeightInMeters, 0.005);
        const fireplaceMesh = new THREE.Mesh(fireplaceGeometry, fireplaceMaterial);
        fireplaceMesh.position.set(0, 0.2 + (fireplaceHeightInMeters / 2), depthInMeters - 0.15);
        scene.add(fireplaceMesh);

        if (fireplaceFrontTexture) {
            const fireplaceFrontMaterial = new THREE.MeshStandardMaterial({ map: fireplaceFrontTexture, transparent: true });
            const fireplaceFrontGeometry = new THREE.PlaneGeometry(fireplaceWidthInMeters, fireplaceHeightInMeters);
            const fireplaceFront = new THREE.Mesh(fireplaceFrontGeometry, fireplaceFrontMaterial);
            fireplaceFront.position.set(0, 0.2 + (fireplaceHeightInMeters / 2), depthInMeters + 0.001);
            scene.add(fireplaceFront);

            fireplaceFront.castShadow = true;
            fireplaceFront.receiveShadow = true;
        }
    }

    if (hatchLeft && !alcoveLeft) {
        const hatchHeight = 0.40; // 40cm
        const hatchSideMargin = 0.04; // 4cm
        const hatchWidth = depthInMeters - (2 * hatchSideMargin);
        const hatchRecessDepth = 0.025; // 2.5cm recess

        // Dark material for the inside of the niche to create contrast
        const shadowMaterial = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 });

        const hatchCutout = new Brush(new THREE.BoxGeometry(hatchRecessDepth, hatchHeight, hatchWidth), shadowMaterial);
        hatchCutout.position.set(
            -widthInMeters / 2 + (hatchRecessDepth / 2), // recess from left side
            -heightInMeters / 2 + 0.20 + (hatchHeight / 2), // 20cm from bottom of wall
            0 // centered in depth
        );
        hatchCutout.updateMatrixWorld();
        wallResult = evaluator.evaluate(wallResult, hatchCutout, SUBTRACTION);

        // Add a door
        const doorThickness = 0.018;
        const doorGeometry = new THREE.BoxGeometry(doorThickness, hatchHeight - 0.006, hatchWidth - 0.006);
        const door = new THREE.Mesh(doorGeometry, wallMaterial);
        door.name = "DeurRechts";

        const pivotGroup = new THREE.Group();
        pivotGroup.position.set(
            -widthInMeters / 2 + (doorThickness / 2),
            0.20 + (hatchHeight / 2),
            hatchSideMargin
        );
        door.position.set(0, 0, (depthInMeters / 2) - hatchSideMargin);
        pivotGroup.add(door);
        pivotGroup.userData = { isOpen: false, targetRotation: 0, openRotation: -Math.PI / 2 };
        door.userData = { group: pivotGroup };

        door.castShadow = true;
        door.receiveShadow = true;
        scene.add(pivotGroup);
        interactables.push(door);
    }

    if (hatchRight && !alcoveRight) {
        const hatchHeight = 0.40; // 40cm
        const hatchSideMargin = 0.04; // 4cm
        const hatchWidth = depthInMeters - (2 * hatchSideMargin);
        const hatchRecessDepth = 0.025; // 2.5cm recess

        // Dark material for the inside of the niche to create contrast
        const shadowMaterial = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 });

        const hatchCutout = new Brush(new THREE.BoxGeometry(hatchRecessDepth, hatchHeight, hatchWidth), shadowMaterial);
        hatchCutout.position.set(
            widthInMeters / 2 - (hatchRecessDepth / 2), // recess from right side
            -heightInMeters / 2 + 0.20 + (hatchHeight / 2), // 20cm from bottom of wall
            0 // centered in depth
        );
        hatchCutout.updateMatrixWorld();
        wallResult = evaluator.evaluate(wallResult, hatchCutout, SUBTRACTION);

        // Add a door
        const doorThickness = 0.02; // 2cm
        const doorGeometry = new THREE.BoxGeometry(doorThickness, hatchHeight - 0.004, hatchWidth - 0.004);
        const door = new THREE.Mesh(doorGeometry, wallMaterial);
        door.name = "DeurLinks";

        const pivotGroup = new THREE.Group();
        pivotGroup.position.set(
            widthInMeters / 2 - (doorThickness / 2) - 0.002, // Recess 2mm
            0.20 + (hatchHeight / 2),
            hatchSideMargin
        );
        door.position.set(0, 0, (depthInMeters / 2) - hatchSideMargin);
        pivotGroup.add(door);
        pivotGroup.userData = { isOpen: false, targetRotation: 0, openRotation: Math.PI / 2 };
        door.userData = { group: pivotGroup };

        door.castShadow = true;
        door.receiveShadow = true;
        scene.add(pivotGroup);
        interactables.push(door);
    }


    let wallMesh = null;

    if (wallResult) {
        const wallGeom = wallResult.geometry.clone();
        wallGeom.computeVertexNormals(); // Cruciaal voor USDZ weergave
        wallMesh = new THREE.Mesh(wallGeom, wallResult.material);
        wallMesh.name = "HoofdWand";
        wallMesh.position.set(0, heightInMeters / 2, depthInMeters / 2);
        scene.add(wallMesh);

        wallMesh.castShadow = true;
        wallMesh.receiveShadow = true;
    }

    const tvDepth = 0.02;
    const bezelThickness = 0.015;

    const tvFrameMesh = new Brush(new THREE.BoxGeometry(tvWidth + bezelThickness, tvHeight + bezelThickness, tvDepth));
    const tvMesh = new Brush(new THREE.BoxGeometry(tvWidth, tvHeight, tvDepth));
    const tvBezelResult = evaluator.evaluate(tvFrameMesh, tvMesh, SUBTRACTION);

    if (tvBezelResult) {
        const tvFrameMesh = new THREE.Mesh(tvBezelResult.geometry, new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.9, metalness: 0.6 }));
        tvFrameMesh.name = "TVLijst";
        tvFrameMesh.position.set(0, 1 + (tvHeight / 2) + 0.015, depthInMeters - 0.02);
        scene.add(tvFrameMesh);

        tvFrameMesh.castShadow = true;
        tvFrameMesh.receiveShadow = true;
    }

    // Determine the texture for the TV screen.
    // If 'video' is already a Texture, use it. Otherwise, create one from the string.
    const screenTexture = video instanceof THREE.Texture ? video : updateVideoTexture(video);

    // Gebruik de functie in je TV-materiaal
    const tvScreenMaterial = new THREE.MeshStandardMaterial({
        map: screenTexture, // Use the determined texture
        //color: 0x000000,

        roughness: 0.1,
        metalness: 0.5,
    });

    // Maak en plaats het TV-scherm
    const tvScreenGeometry = new THREE.BoxGeometry(tvWidth, tvHeight, tvDepth - 0.005);
    const tvScreenMesh = new THREE.Mesh(tvScreenGeometry, tvScreenMaterial);
    tvScreenMesh.name = "TVScherm";
    tvScreenMesh.position.set(0, 1 + (tvHeight / 2) + 0.015, depthInMeters - 0.02);
    scene.add(tvScreenMesh);

    tvScreenMesh.castShadow = true;
    tvScreenMesh.receiveShadow = true;

    if (alcoveLeft) {
        // Geometry
        const alcoveLeftGeometry = new Brush(new THREE.BoxGeometry(alcoveLeftWidthInMeters, heightInMeters, depthInMeters - 0.05));

        // Recess
        const alcoveLeftRecess = new Brush(new THREE.BoxGeometry(alcoveLeftWidthInMeters - 0.2, heightInMeters - 0.4, depthInMeters - 0.07));
        alcoveLeftRecess.position.set(0, 0, 0.035);
        alcoveLeftRecess.updateMatrixWorld();

        const alcoveLeftResult = evaluator.evaluate(alcoveLeftGeometry, alcoveLeftRecess, SUBTRACTION);

        if (alcoveLeftResult) {
            const alcoveLeftGeom = alcoveLeftResult.geometry.clone();
            alcoveLeftGeom.computeVertexNormals();
            const alcoveLeftMesh = new THREE.Mesh(alcoveLeftGeom, wallMaterial);
            alcoveLeftMesh.name = "VakkenkastLinks";
            alcoveLeftMesh.position.set(-(widthInMeters / 2) - (alcoveLeftWidthInMeters / 2), heightInMeters / 2, depthInMeters / 2 - 0.025);

            scene.add(alcoveLeftMesh);

            alcoveLeftMesh.castShadow = true;
            alcoveLeftMesh.receiveShadow = true;
            if (alcoveLeftSpots) {
                const lampCeilingLeftGeometry = new THREE.CylinderGeometry(0.035, 0.035, 0.005, 32);
                const lampCeilingLeftMaterial = new THREE.MeshStandardMaterial({
                    color: 0xfff5e1,
                    emissive: 0xfff5e1,
                    emissiveIntensity: 1.5,
                    roughness: 0.3
                });
                const lampCeilingLeft = new THREE.Mesh(lampCeilingLeftGeometry, lampCeilingLeftMaterial);

                lampCeilingLeft.position.set(-(widthInMeters / 2) - (alcoveLeftWidthInMeters / 2), heightInMeters - 0.2, depthInMeters / 2);
                scene.add(lampCeilingLeft);

                const ceilingLeftLight = new THREE.SpotLight(0xffcc88, 1.5);
                ceilingLeftLight.position.copy(lampCeilingLeft.position);
                ceilingLeftLight.position.y -= -0.2;
                ceilingLeftLight.angle = Math.PI / 6;
                ceilingLeftLight.penumbra = 0.5;
                ceilingLeftLight.decay = 2;
                ceilingLeftLight.distance = 2;

                ceilingLeftLight.castShadow = false;
                ceilingLeftLight.shadow.mapSize.width = 1024;
                ceilingLeftLight.shadow.mapSize.height = 1024;

                ceilingLeftLight.target.position.set(lampCeilingLeft.position.x, lampCeilingLeft.position.y, lampCeilingLeft.position.z);

                scene.add(ceilingLeftLight);
                scene.add(ceilingLeftLight.target);
            }
        }

        for (let i = 0; i < alcoveLeftShelves; i++) {
            const alcoveLeftShelveGeometry = new THREE.BoxGeometry(alcoveLeftWidthInMeters - 0.2, 0.06, depthInMeters - 0.07);
            const alcoveLeftShelve = new THREE.Mesh(alcoveLeftShelveGeometry, wallMaterial);
            alcoveLeftShelve.name = `PlankLinks_${i}`;

            const shelfStartY = (heightInMeters - 0.37) / (alcoveLeftShelves + 1);
            const shelfY = (shelfStartY * (i + 1) + 0.185);

            alcoveLeftShelve.position.set(-(widthInMeters / 2) - (alcoveLeftWidthInMeters / 2), shelfY, depthInMeters / 2 - 0.017);
            alcoveLeftShelve.castShadow = false;
            alcoveLeftShelve.receiveShadow = false;
            scene.add(alcoveLeftShelve);

            if (alcoveLeftSpots) {
                const lampGeometry = new THREE.CylinderGeometry(0.035, 0.035, 0.005, 32);
                const lampMaterial = new THREE.MeshStandardMaterial({
                    color: 0xfff5e1,  // Warm lichtkleur
                    emissive: 0xfff5e1, // Laat de lamp zelf licht uitstralen
                    emissiveIntensity: 1.5,
                    roughness: 0.3
                });
                const lamp = new THREE.Mesh(lampGeometry, lampMaterial);

                lamp.position.set(alcoveLeftShelve.position.x, alcoveLeftShelve.position.y - 0.03, alcoveLeftShelve.position.z);
                scene.add(lamp);

                const shelfLight = new THREE.SpotLight(0xffcc88, 1.5);
                shelfLight.position.copy(lamp.position);
                shelfLight.position.y -= -0.2;
                shelfLight.angle = Math.PI / 6;
                shelfLight.penumbra = 0.5;
                shelfLight.decay = 2;
                shelfLight.distance = 2;

                shelfLight.castShadow = false;
                shelfLight.shadow.mapSize.width = 1024;
                shelfLight.shadow.mapSize.height = 1024;

                shelfLight.target.position.set(lamp.position.x, lamp.position.y, lamp.position.z);

                scene.add(shelfLight);
                scene.add(shelfLight.target);
            }
        }
    }

    // Verbetering: alcoveRight niet meer nesten binnen alcoveLeft
    if (alcoveRight) {
        // Geometry
        const alcoveRightGeometry = new Brush(new THREE.BoxGeometry(alcoveRightWidthInMeters, heightInMeters, depthInMeters - 0.05));

        // Recess
        const alcoveRightRecess = new Brush(new THREE.BoxGeometry(alcoveRightWidthInMeters - 0.2, heightInMeters - 0.4, depthInMeters - 0.07));
        alcoveRightRecess.position.set(0, 0, 0.035);
        alcoveRightRecess.updateMatrixWorld();

        const alcoveRightResult = evaluator.evaluate(alcoveRightGeometry, alcoveRightRecess, SUBTRACTION);

        if (alcoveRightSpots) {
            const lampCeilingRightGeometry = new THREE.CylinderGeometry(0.035, 0.035, 0.005, 32);
            const lampCeilingRightMaterial = new THREE.MeshStandardMaterial({
                color: 0xfff5e1,
                emissive: 0xfff5e1,
                emissiveIntensity: 1.5,
                roughness: 0.3
            });
            const lampCeilingRight = new THREE.Mesh(lampCeilingRightGeometry, lampCeilingRightMaterial);

            lampCeilingRight.position.set((widthInMeters / 2) + (alcoveRightWidthInMeters / 2), heightInMeters - 0.2, depthInMeters / 2);
            scene.add(lampCeilingRight);

            const ceilingRightLight = new THREE.SpotLight(0xffcc88, 1.5);
            ceilingRightLight.position.copy(lampCeilingRight.position);
            ceilingRightLight.position.y -= -0.2;
            ceilingRightLight.angle = Math.PI / 6;
            ceilingRightLight.penumbra = 0.5;
            ceilingRightLight.decay = 2;
            ceilingRightLight.distance = 2;

            ceilingRightLight.castShadow = false;
            ceilingRightLight.shadow.mapSize.width = 1024;
            ceilingRightLight.shadow.mapSize.height = 1024;

            ceilingRightLight.target.position.set(lampCeilingRight.position.x, lampCeilingRight.position.y, lampCeilingRight.position.z);

            scene.add(ceilingRightLight);
            scene.add(ceilingRightLight.target);
        }

        if (alcoveRightResult) {
            const alcoveRightGeom = alcoveRightResult.geometry.clone();
            alcoveRightGeom.computeVertexNormals();
            const alcoveRightMesh = new THREE.Mesh(alcoveRightGeom, wallMaterial);
            alcoveRightMesh.name = "VakkenkastRechts";
            alcoveRightMesh.position.set((widthInMeters / 2) + (alcoveRightWidthInMeters / 2), heightInMeters / 2, depthInMeters / 2 - 0.025);

            scene.add(alcoveRightMesh);

            alcoveRightMesh.castShadow = true;
            alcoveRightMesh.receiveShadow = true;
        }
        for (let i = 0; i < alcoveRightShelves; i++) {
            const alcoveRightShelveGeometry = new THREE.BoxGeometry(alcoveRightWidthInMeters - 0.2, 0.06, depthInMeters - 0.07);
            const alcoveRightShelve = new THREE.Mesh(alcoveRightShelveGeometry, wallMaterial);
            alcoveRightShelve.name = `PlankRechts_${i}`;

            const shelfStartY = (heightInMeters - 0.37) / (alcoveRightShelves + 1);
            const shelfY = (shelfStartY * (i + 1) + 0.185);

            alcoveRightShelve.position.set((widthInMeters / 2) + (alcoveRightWidthInMeters / 2), shelfY, depthInMeters / 2 - 0.017);
            alcoveRightShelve.castShadow = true;
            alcoveRightShelve.receiveShadow = true;
            scene.add(alcoveRightShelve);
            if (alcoveRightSpots) {
                const lampGeometry = new THREE.CylinderGeometry(0.035, 0.035, 0.005, 32);
                const lampMaterial = new THREE.MeshStandardMaterial({
                    color: 0xfff5e1,
                    emissive: 0xfff5e1,
                    emissiveIntensity: 1.5,
                    roughness: 0.3
                });
                const lamp = new THREE.Mesh(lampGeometry, lampMaterial);

                lamp.position.set(alcoveRightShelve.position.x, alcoveRightShelve.position.y - 0.03, alcoveRightShelve.position.z);
                scene.add(lamp);

                const shelfLight = new THREE.SpotLight(0xffcc88, 1.5);
                shelfLight.position.copy(lamp.position);
                shelfLight.position.y -= -0.2;
                shelfLight.angle = Math.PI / 6;
                shelfLight.penumbra = 0.5;
                shelfLight.decay = 2;
                shelfLight.distance = 2;

                shelfLight.castShadow = false;
                shelfLight.shadow.mapSize.width = 1024;
                shelfLight.shadow.mapSize.height = 1024;

                shelfLight.target.position.set(lamp.position.x, lamp.position.y, lamp.position.z);

                scene.add(shelfLight);
                scene.add(shelfLight.target);
            }
        }
    }
}

function clearScene(video) {
    while (scene.children.length > 0) {
        let child = scene.children[0];
        scene.remove(child);
    }
    interactables = [];
}

function updateVideoTexture(videoOrImage) {
    // Controleer of het een afbeelding is
    if (videoOrImage.endsWith('.png') || videoOrImage.endsWith('.jpg')) {
        // Maak een HTMLImageElement aan voor de afbeelding
        const imageElement = new Image();
        imageElement.src = videoOrImage;
        console.log(videoOrImage);

        const texture = new THREE.Texture();

        imageElement.onload = () => {
            texture.image = imageElement;
            texture.needsUpdate = true;
        };

        return texture;
    }

    // Als het geen afbeelding is, ga door met het video-proces zoals normaal
    if (!videoElement) {
        videoElement = document.createElement('video');
        videoElement.loop = true;
        videoElement.muted = true;
        videoElement.setAttribute('playsinline', '');
    }

    if (videoElement.src.includes(videoOrImage)) {
        if (videoElement.paused || videoElement.ended) {
            videoElement.play().catch(error => console.error("Video kan niet automatisch starten:", error));
        }
        return videoTexture;
    }

    videoElement.src = `projects/tripledesign-system01/video/${videoOrImage}.mp4`;
    videoElement.load();

    if (!videoTexture) {
        videoTexture = new THREE.VideoTexture(videoElement);
        videoTexture.minFilter = THREE.LinearFilter;
        videoTexture.magFilter = THREE.LinearFilter;
        videoTexture.format = THREE.RGBFormat;
    }

    videoElement.play().catch(error => console.error("Video kan niet automatisch starten:", error));

    return videoTexture;
}

export async function loadModelData(model) {
    const group = new THREE.Group();
    clearScene(model.video ?? "logoAnimation");

    const ambientLight = new THREE.AmbientLight(0xeeeeee, 1);
    scene.add(ambientLight);

    const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
    directionalLight.position.set(3, model.height / 100, 4);
    directionalLight.target.position.set(0, 0, 0);
    directionalLight.shadow.mapSize.width = 2048;
    directionalLight.shadow.mapSize.height = 2048;

    directionalLight.castShadow = true;
    scene.add(directionalLight);

    let fireplaceFrontTexture = null;
    if (model.fireplace) {
        try {
            const fileName = model.fireplace.isCustom
                ? 'myOwnFireplace.png'
                : (model.fireplace.brand + '_' + model.fireplace.type.replace(/ /g, '_').replace(/"/g, '')).toLowerCase() + '.png';
            fireplaceFrontTexture = await loadImageTexture(projectmap + 'video/' + fileName);
        } catch (error) {
            console.warn('Fireplace texture not found');
        }
    }

    // Ground plane setup
    addGround();
    createCinewall(
        model.width,
        model.height,
        model.depth,
        model.tvSize,
        model.color.hex,
        model.soundbar,
        model.fireplace?.width ?? 0,
        model.fireplace?.height ?? 0,
        fireplaceFrontTexture,
        model.video ?? "logoAnimation",
        model.alcove?.right?.width ?? 0,
        model.alcove?.right?.shelves ?? 0,
        model.alcove?.right?.spots ?? false,
        model.alcove?.left?.width ?? 0,
        model.alcove?.left?.shelves ?? 0,
        model.alcove?.left?.spots ?? false,
        model.hatchLeft ?? false,
        model.hatchRight ?? false
    );

    scene.add(group);
}

function render() {
    renderer.setAnimationLoop((timestamp, frame) => {
        controls.update();

        interactables.forEach(door => {
            const group = door.userData.group;
            if (group) {
                group.rotation.y += (group.userData.targetRotation - group.rotation.y) * 0.1;
            }
        });

        renderer.render(scene, camera);
    });
}

function onWindowResize(container, camera, renderer) {
    const width = container.clientWidth;
    const height = container.clientHeight;

    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);

    // Optioneel: Schaal de rendering voor high-DPI schermen
    renderer.setPixelRatio(window.devicePixelRatio || 1);
}

export function fullscreenToggle() {
    var controlpanelCol = document.getElementById('controlpanelCol');
    var modelviewerCol = document.getElementById('modelviewerCol');

    if (controlpanelCol.classList.contains('d-none')) {
        // Show control panel and shrink model viewer to 50%
        modelviewerCol.classList.add('col-md-6');
        modelviewerCol.style.width = '50%';
        controlpanelCol.classList.remove('d-none');
        document.getElementById('fullscreen').innerHTML = '<span class="material-symbols-outlined m-0 p-1">open_in_full</span>';
    } else {
        // Hide control panel and make model viewer full width
        modelviewerCol.classList.remove('col-md-6');
        modelviewerCol.style.width = '100%';
        controlpanelCol.classList.add('d-none');
        document.getElementById('fullscreen').innerHTML = '<span class="material-symbols-outlined m-0 p-1">close_fullscreen</span>';
    }

    // Get new dimensions of the modelviewerCol
    const newWidth = modelviewerCol.offsetWidth;
    const newHeight = modelviewerCol.offsetHeight;

    // Resize the Three.js renderer
    renderer.setSize(newWidth, newHeight);

    // Update the camera aspect ratio and projection matrix
    camera.aspect = newWidth / newHeight;
    camera.updateProjectionMatrix();
}

function onMouseClick(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObjects(interactables);

    if (intersects.length > 0) {
        const group = intersects[0].object.userData.group;

        if (group) {
            group.userData.isOpen = !group.userData.isOpen;
            group.userData.targetRotation = group.userData.isOpen ? group.userData.openRotation : 0;
        }
    }
}

function dataURLToBlob(dataURL) {
    // Split the data URL into its parts
    const byteString = atob(dataURL.split(',')[1]);
    const mimeString = dataURL.split(',')[0].split(':')[1].split(';')[0];

    // Create a Uint8Array to hold the binary data
    const arrayBuffer = new Uint8Array(byteString.length);
    for (let i = 0; i < byteString.length; i++) {
        arrayBuffer[i] = byteString.charCodeAt(i);
    }

    // Create a Blob from the binary data
    return new Blob([arrayBuffer], { type: mimeString });
}

export function captureScreenshot() {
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

    // Convert the canvas content to a data URL
    const dataURL = squareCanvas.toDataURL('image/png');

    // Convert the data URL to a Blob
    const blob = dataURLToBlob(dataURL);

    // Return both the dataURL and the Blob
    return { dataURL, blob };
}

const arButton = document.getElementById("arButton");

if (arButton) {
    arButton.addEventListener("click", async () => {
        const loader = document.getElementById("loader");
        loader.style.display = "flex"; // Laat de loader zien

        try {
            const exportResult = await exportModel();
            const { glbURL, usdzURL } = exportResult || {};

            const osName = window.uap?.getOS().name || "";
            const browserName = window.uap?.getBrowser().name || "";

            if (osName.toLowerCase().includes("ios") || browserName.toLowerCase().includes("safari")) {
                if (!usdzURL) {
                    throw new Error('USDZ URL ontbreekt.');
                }
                console.log('Generated URL (iOS):', usdzURL);

                const a = document.createElement('a');
                //a.href = usdzURL;
                const arParams = 'allowsContentScaling=0&placement=wall';
                const finalURL = usdzURL.includes('?')
                    ? `${usdzURL}&${arParams}`
                    : `${usdzURL}?${arParams}`;
                a.href = finalURL;

                a.setAttribute('rel', 'ar');
                const img = document.createElement('img');
                img.src = 'img/logo_tripledesign.svg';
                img.alt = 'Bekijk in AR';
                a.appendChild(img);
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
            } else {
                if (!glbURL) {
                    throw new Error('GLB URL ontbreekt.');
                }
                const intentUrl = `intent://arvr.google.com/scene-viewer/1.0?file=${encodeURIComponent(glbURL)}&mode=ar_only&resizable=false&disable_occlusion=true&enable_vertical_placement=true#Intent;scheme=https;package=com.google.ar.core;action=android.intent.action.VIEW;S.browser_fallback_url=system01.nl/ar;end;`;
                console.log('Generated URL (Android):', intentUrl);
                window.location.href = intentUrl;
            }
        } catch (error) {
            console.error('Error during AR setup:', error);
            alert('AR-ervaring kon niet worden gestart. Probeer opnieuw.');
        } finally {
            loader.style.display = "none"; // Verberg de loader
        }
    });
}

async function exportModel() {
    const gltfExporter = new GLTFExporter();
    const usdzExporter = new USDZExporter();
    const options = {
        binary: true,
        includeCustomExtensions: true,
    };

    clearScene();

    const tvTexture = await loadImageTexture('projects/tripledesign-system01/video/logoAnimation.png');

    const model = window.FEATUREDMODEL;
    createCinewall(
        model.width,
        model.height,
        model.depth,
        model.tvSize,
        model.color.hex,
        null, // Soundbar-uitsparing niet exporteren voor AR
        0, // Sfeerhaard niet exporteren voor AR
        0, // Sfeerhaard niet exporteren voor AR
        null, // Sfeerhaard niet exporteren voor AR
        tvTexture, // gebruik hier de echte texture
        model.alcove?.right?.width ?? 0,
        model.alcove?.right?.shelves ?? 0,
        false, // Spots niet exporteren voor AR
        model.alcove?.left?.width ?? 0,
        model.alcove?.left?.shelves ?? 0,
        false, // Spots niet exporteren voor AR
        model.hatchLeft ?? false,
        model.hatchRight ?? false
    );

    try {
        if (ground) scene.remove(ground);
        scene.remove(backwall);

        // Check of we een iOS/Safari device hebben
        const osName = window.uap?.getOS().name || "";
        const browserName = window.uap?.getBrowser().name || "";
        const isIOS = osName.toLowerCase().includes("ios");
        const isSafari = browserName.toLowerCase().includes("safari");

        // Update de scene matrices voor export
        scene.updateMatrixWorld(true);

        if (isIOS || isSafari) {
            // --- Generate USDZ ---
            const usdzBlob = await usdzExporter.parseAsync(scene);
            console.log('USDZ Blob created:', usdzBlob);

            if (!usdzBlob) {
                throw new Error('USDZ export failed: Invalid output.');
            }

            // Upload USDZ naar cloud storage
            const metadata = { contentType: 'model/vnd.usdz+zip' };
            const usdzRef = window.ref(window.storage, 'usdzModels/model.usdz');
            await window.uploadBytes(usdzRef, usdzBlob, metadata);
            const usdzURL = await window.getDownloadURL(usdzRef);
            console.log('USDZ model URL:', usdzURL);

            return { usdzURL };

        } else {
            // --- Generate GLB ---
            const glbBlob = await new Promise((resolve, reject) => {
                gltfExporter.parse(
                    scene,
                    (result) => {
                        if (result instanceof ArrayBuffer) {
                            resolve(new Blob([result], { type: 'model/gltf-binary' }));
                        } else if (typeof result === 'object') {
                            resolve(new Blob([JSON.stringify(result)], { type: 'application/json' }));
                        } else {
                            reject(new Error('Unexpected GLB export format.'));
                        }
                    },
                    (error) => {
                        console.error('Error during GLB export:', error);
                        reject(error);
                    },
                    options
                );
            });

            // Upload GLB naar cloud storage
            const glbRef = window.ref(window.storage, 'glbModels/model.glb');
            await window.uploadBytes(glbRef, glbBlob);
            const glbURL = await window.getDownloadURL(glbRef);
            console.log('GLB model URL:', glbURL);

            return { glbURL };
        }

    } catch (error) {
        console.error('Error during exportModel:', error);
        throw error;

    } finally {
        // Herstel de originele scene na de export
        loadModelData(window.FEATUREDMODEL);
    }
}

function loadImageTexture(path) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous'; // belangrijk als je extern laadt
        img.src = path;

        img.onload = () => {
            const texture = new THREE.Texture(img);
            texture.needsUpdate = true;
            resolve(texture);
        };

        img.onerror = () => reject(new Error(`Image failed to load: ${path}`));
    });
}
