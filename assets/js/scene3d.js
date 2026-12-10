/**
 * Modul B6: Visualisasi 3D Realistis Kandang Ayam Petelur Close House (Three.js r128 global THREE)
 * Kandang baterai bertingkat: tiap ayam menempati ruang sangkar sendiri (1 ruang = 1 ayam).
 * Kontrak: window.Kandang_Ayam3D (Bagian 9, 10, dan 11)
 * Tanpa ES module import, tanpa fetch/API eksternal.
 */
(function (global) {
  'use strict';

  // Daftar kunci sensor kanonis sesuai Bagian 3 & 10
  var SENSOR_KEYS = [
    'temperature',
    'humidity',
    'ammonia',
    'water',
    'feed',
    'disinfectant',
    'fan'
  ];

  // Koordinat 3D anchor dalam meter (asal 0,0,0 = tengah lantai; ukuran 12 x 5 x 3 m)
  var ANCHOR_COORDS = {
    temperature:  { x: -0.3, y: 1.6, z:  0.0 },
    humidity:     { x:  0.3, y: 1.6, z:  0.0 },
    ammonia:      { x: -3.0, y: 1.0, z:  1.8 },
    water:        { x:  4.0, y: 0.9, z: -2.0 },
    feed:         { x:  1.5, y: 1.1, z: -2.0 },
    disinfectant: { x: -4.5, y: 0.9, z: -2.0 },
    fan:          { x:  6.0, y: 1.6, z:  0.0 }
  };

  // Palet warna status sesuai Bagian 11
  var STATUS_COLORS = {
    normal:   0x0ea5e9,
    warning:  0xf59e0b,
    critical: 0xef4444,
    offline:  0x94a3b8,
    unknown:  0x94a3b8
  };

  // State internal modul
  var state = {
    initialized: false,
    containerEl: null,
    scene: null,
    camera: null,
    renderer: null,
    envMapTexture: null,
    resizeObserver: null,
    windowResizeHandler: null,
    rafId: null,
    clock: null,

    // Koleksi objek dinamis
    markers: {},           // { [sensorKey]: { group, coreMesh, ringMesh, haloMesh } }
    hens: [],              // data tiap ayam petelur (1 ruang sangkar = 1 ayam)
    henBodyMesh: null,     // InstancedMesh badan ayam
    henHeadMesh: null,     // InstancedMesh kepala ayam (dianimasikan terpisah)
    eggMesh: null,         // InstancedMesh telur
    henStress: 0,          // 0..1, naik saat suhu warning/critical (ayam terengah)
    cageStats: null,       // ringkasan jumlah ruang/ayam
    fanBladesGroup: null,
    fanLouvers: [],        // bilah shutter louver luar kipas
    fanSpeedPct: 0,
    currentFanRadPerSec: 0,
    airflowPoints: null,   // partikel aliran udara tunnel ventilation
    airflowPositions: null,

    // Status & interaksi sensor
    sensorStatuses: {
      temperature:  'unknown',
      humidity:     'unknown',
      ammonia:      'unknown',
      water:        'unknown',
      feed:         'unknown',
      disinfectant: 'unknown',
      fan:          'unknown'
    },
    highlightedSensor: null,
    frameCallbacks: [],

    // Kontrol kamera orbit buatan sendiri
    orbit: {
      target: null,
      radius: 16,
      targetRadius: 16,
      theta: -0.58,
      targetTheta: -0.58,
      phi: 1.06,
      targetPhi: 1.06,
      minRadius: 3.5,
      maxRadius: 23.0,
      minPhi: 0.16,
      maxPhi: Math.PI / 2 - 0.05, // batas bawah agar tidak tembus lantai
      autoRotate: false,
      autoRotateSpeed: 0.12,
      isDragging: false,
      lastX: 0,
      lastY: 0,
      pinchStartDist: 0,
      pinchStartRadius: 16,
      cleanupListeners: null
    },

    demoTimer: null
  };

  // ===========================================================================
  // GENERATOR TEKSTUR PROSEDURAL (TANPA FILE EKSTERNAL)
  // ===========================================================================

  /**
   * Membuat peta warna & bump map lantai beton kandang baterai (dengan sambungan 1 m)
   */
  function createConcreteTextures() {
    var size = 256;
    var colorCanvas = document.createElement('canvas');
    colorCanvas.width = size;
    colorCanvas.height = size;
    var cCtx = colorCanvas.getContext('2d');

    var bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    var bCtx = bumpCanvas.getContext('2d');

    cCtx.fillStyle = '#aab2bd';
    cCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);

    // Bintik-bintik agregat beton (deterministik, tanpa Math.random)
    var speck = ['rgba(255,255,255,0.20)', 'rgba(71,85,105,0.18)', 'rgba(148,163,184,0.30)', 'rgba(30,41,59,0.12)'];
    for (var i = 0; i < 3200; i++) {
      var x = (i * 97 + Math.floor(i / 29) * 13) % size;
      var y = (i * 53 + Math.floor(i / 17) * 31) % size;
      var r = 0.6 + (i % 4) * 0.45;
      cCtx.fillStyle = speck[i % speck.length];
      cCtx.fillRect(x, y, r, r);
      var shade = 90 + ((i * 7) % 90);
      bCtx.fillStyle = 'rgb(' + shade + ',' + shade + ',' + shade + ')';
      bCtx.fillRect(x, y, r, r);
    }

    // Garis sambungan (expansion joint) pada tepi tiap ubin 1 m
    cCtx.fillStyle = 'rgba(51,65,85,0.55)';
    cCtx.fillRect(0, 0, size, 2);
    cCtx.fillRect(0, 0, 2, size);
    bCtx.fillStyle = '#2a2a2a';
    bCtx.fillRect(0, 0, size, 2);
    bCtx.fillRect(0, 0, 2, size);

    var map = new THREE.CanvasTexture(colorCanvas);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(12, 5);
    map.anisotropy = 4;

    var bumpMap = new THREE.CanvasTexture(bumpCanvas);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(12, 5);

    return { map: map, bumpMap: bumpMap };
  }

  /**
   * Membuat bump map gelombang atap seng & dinding tirai
   */
  function createCorrugatedBumpTexture(repeatX, repeatY) {
    var canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    var ctx = canvas.getContext('2d');

    var imgData = ctx.createImageData(64, 64);
    for (var y = 0; y < 64; y++) {
      for (var x = 0; x < 64; x++) {
        var wave = Math.sin((x / 64) * Math.PI * 8) * 0.5 + 0.5;
        var val = Math.floor(60 + wave * 165);
        var idx = (y * 64 + x) * 4;
        imgData.data[idx] = val;
        imgData.data[idx + 1] = val;
        imgData.data[idx + 2] = val;
        imgData.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);

    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 12, repeatY || 1);
    return tex;
  }

  /**
   * Membuat tekstur radial untuk bayangan kontak lembut & partikel udara
   */
  function createSoftRadialTexture(innerRgba, outerRgba) {
    var canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    var ctx = canvas.getContext('2d');

    var grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, innerRgba);
    grad.addColorStop(1, outerRgba);

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);

    return new THREE.CanvasTexture(canvas);
  }

  /**
   * Membuat environment map prosedural agar logam, plastik & kaca punya refleksi realistis
   */
  function createProceduralEnvMap(renderer) {
    if (typeof THREE.PMREMGenerator === 'undefined') return null;
    try {
      var pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();

      var envScene = new THREE.Scene();
      var skyGeo = new THREE.SphereGeometry(20, 16, 12);
      var skyCanvas = document.createElement('canvas');
      skyCanvas.width = 64;
      skyCanvas.height = 64;
      var sCtx = skyCanvas.getContext('2d');
      var grad = sCtx.createLinearGradient(0, 0, 0, 64);
      grad.addColorStop(0.0, '#e0f2fe');
      grad.addColorStop(0.48, '#f8fafc');
      grad.addColorStop(0.52, '#cbd5e1');
      grad.addColorStop(1.0, '#94a3b8');
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, 64, 64);

      var skyTex = new THREE.CanvasTexture(skyCanvas);
      var skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide });
      envScene.add(new THREE.Mesh(skyGeo, skyMat));

      var renderTarget = pmrem.fromScene(envScene, 0.04);
      pmrem.dispose();
      skyGeo.dispose();
      skyMat.dispose();
      skyTex.dispose();
      return renderTarget.texture;
    } catch (e) {
      return null;
    }
  }

  /**
   * Menambahkan bayangan kontak lembut di lantai di bawah peralatan/tangki
   */
  function addContactShadow(parent, x, z, radiusX, radiusZ, shadowTex, opacity) {
    var geo = new THREE.PlaneGeometry(radiusX * 2, radiusZ * 2);
    var mat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: opacity !== undefined ? opacity : 0.42,
      depthWrite: false
    });
    var mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.004, z);
    parent.add(mesh);
    return mesh;
  }

  // ===========================================================================
  // PEMBANGUNAN STRUKTUR KANDANG CLOSE HOUSE (12 x 5 x 3 m) & RANGKA ATAP
  // ===========================================================================
  function buildCoopStructure(scene, shadowTex) {
    var coopGroup = new THREE.Group();
    coopGroup.name = 'CoopStructure';

    // 1. Lantai pondasi beton & selasar luar tipis
    var slabGeo = new THREE.BoxGeometry(12.5, 0.16, 5.5);
    var concreteMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.88,
      metalness: 0.04
    });
    var slabMesh = new THREE.Mesh(slabGeo, concreteMat);
    slabMesh.position.set(0, -0.08, 0);
    slabMesh.receiveShadow = true;
    coopGroup.add(slabMesh);

    // Tembok pondasi rendah (dwarf wall 32 cm) di sekeliling kandang
    var curbHeight = 0.32;
    var curbMat = new THREE.MeshStandardMaterial({
      color: 0x788596,
      roughness: 0.85,
      metalness: 0.05
    });
    var backCurb = new THREE.Mesh(new THREE.BoxGeometry(12.08, curbHeight, 0.12), curbMat);
    backCurb.position.set(0, curbHeight * 0.5, -2.5);
    backCurb.castShadow = true;
    backCurb.receiveShadow = true;
    coopGroup.add(backCurb);

    var frontCurbLeft = new THREE.Mesh(new THREE.BoxGeometry(0.75, curbHeight, 0.12), curbMat);
    frontCurbLeft.position.set(-5.625, curbHeight * 0.5, 2.5);
    frontCurbLeft.receiveShadow = true;
    coopGroup.add(frontCurbLeft);

    var frontCurbRight = new THREE.Mesh(new THREE.BoxGeometry(10.35, curbHeight, 0.12), curbMat);
    frontCurbRight.position.set(0.825, curbHeight * 0.5, 2.5);
    frontCurbRight.castShadow = true;
    frontCurbRight.receiveShadow = true;
    coopGroup.add(frontCurbRight);

    var endCurbGeo = new THREE.BoxGeometry(0.12, curbHeight, 5.0);
    var leftCurb = new THREE.Mesh(endCurbGeo, curbMat);
    leftCurb.position.set(-6.0, curbHeight * 0.5, 0);
    leftCurb.receiveShadow = true;
    coopGroup.add(leftCurb);

    var rightCurb = new THREE.Mesh(endCurbGeo, curbMat);
    rightCurb.position.set(6.0, curbHeight * 0.5, 0);
    rightCurb.receiveShadow = true;
    coopGroup.add(rightCurb);

    // 2. Lantai beton kandang baterai (12 x 5 m pada y = 0)
    var litterTex = createConcreteTextures();
    var floorGeo = new THREE.PlaneGeometry(11.92, 4.92);
    var floorMat = new THREE.MeshStandardMaterial({
      map: litterTex.map,
      bumpMap: litterTex.bumpMap,
      bumpScale: 0.012,
      roughness: 0.9,
      metalness: 0.0
    });
    var floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = 0.002;
    floorMesh.receiveShadow = true;
    coopGroup.add(floorMesh);

    // 3. Rangka Baja Galvanis & Kuda-Kuda Atap Pelana Lengkap (jarak tiap 1.5 m)
    var steelMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.34,
      metalness: 0.74
    });
    var darkSteelMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.38,
      metalness: 0.78
    });

    var xBays = [-6.0, -4.5, -3.0, -1.5, 0.0, 1.5, 3.0, 4.5, 6.0];
    var zSides = [-2.5, 2.5];
    var ridgeHeight = 1.15;
    var halfSpan = 2.82;

    var postGeo = new THREE.BoxGeometry(0.085, 3.0, 0.085);
    var tieBeamGeo = new THREE.BoxGeometry(0.065, 0.075, 5.06);
    var kingPostGeo = new THREE.BoxGeometry(0.055, ridgeHeight, 0.055);

    var subPostZ = 1.05;
    var subPostH = ridgeHeight * (1 - subPostZ / 2.5);
    var subPostGeo = new THREE.BoxGeometry(0.045, subPostH, 0.045);

    var diagLen = Math.sqrt(subPostZ * subPostZ + subPostH * subPostH);
    var diagAngle = Math.atan2(subPostZ, subPostH);
    var diagGeo = new THREE.BoxGeometry(0.04, diagLen, 0.04);

    var rafterLen = Math.sqrt(halfSpan * halfSpan + ridgeHeight * ridgeHeight);
    var rafterAngle = Math.atan2(ridgeHeight, halfSpan);
    var rafterGeo = new THREE.BoxGeometry(0.055, 0.065, rafterLen);

    for (var bi = 0; bi < xBays.length; bi++) {
      var bx = xBays[bi];

      for (var zi = 0; zi < zSides.length; zi++) {
        var post = new THREE.Mesh(postGeo, steelMat);
        post.position.set(bx, 1.5, zSides[zi]);
        post.castShadow = true;
        coopGroup.add(post);
      }

      var tieBeam = new THREE.Mesh(tieBeamGeo, steelMat);
      tieBeam.position.set(bx, 3.02, 0);
      tieBeam.castShadow = true;
      coopGroup.add(tieBeam);

      var kingPost = new THREE.Mesh(kingPostGeo, steelMat);
      kingPost.position.set(bx, 3.02 + ridgeHeight * 0.5, 0);
      coopGroup.add(kingPost);

      for (var sSign = -1; sSign <= 1; sSign += 2) {
        var sp = new THREE.Mesh(subPostGeo, steelMat);
        sp.position.set(bx, 3.02 + subPostH * 0.5, sSign * subPostZ);
        coopGroup.add(sp);

        var dg = new THREE.Mesh(diagGeo, steelMat);
        dg.position.set(bx, 3.02 + subPostH * 0.5, sSign * subPostZ * 0.5);
        dg.rotation.x = sSign * diagAngle;
        coopGroup.add(dg);
      }

      var rafterFront = new THREE.Mesh(rafterGeo, steelMat);
      rafterFront.position.set(bx, 3.02 + ridgeHeight * 0.5 - 0.04, halfSpan * 0.5);
      rafterFront.rotation.x = rafterAngle;
      coopGroup.add(rafterFront);

      var rafterBack = new THREE.Mesh(rafterGeo, steelMat);
      rafterBack.position.set(bx, 3.02 + ridgeHeight * 0.5 - 0.04, -halfSpan * 0.5);
      rafterBack.rotation.x = -rafterAngle;
      coopGroup.add(rafterBack);
    }

    var wallBeamGeo = new THREE.BoxGeometry(12.1, 0.055, 0.055);
    var wallBeamHeights = [1.6, 3.02];
    for (var wh = 0; wh < wallBeamHeights.length; wh++) {
      for (var zs = 0; zs < zSides.length; zs++) {
        var wBeam = new THREE.Mesh(wallBeamGeo, steelMat);
        wBeam.position.set(0, wallBeamHeights[wh], zSides[zs]);
        coopGroup.add(wBeam);
      }
    }

    // Balok gantung memanjang langit-langit (y = 2.97)
    var ceilingBeamGeo = new THREE.BoxGeometry(12.06, 0.06, 0.06);
    var hangerBeamZs = [-1.05, 0.0, 1.05];
    for (var hbz = 0; hbz < hangerBeamZs.length; hbz++) {
      var cBeam = new THREE.Mesh(ceilingBeamGeo, darkSteelMat);
      cBeam.position.set(0, 2.97, hangerBeamZs[hbz]);
      cBeam.castShadow = true;
      coopGroup.add(cBeam);

      for (var bi2 = 0; bi2 < xBays.length; bi2++) {
        var bracket = new THREE.Mesh(
          new THREE.BoxGeometry(0.10, 0.09, 0.09),
          darkSteelMat
        );
        bracket.position.set(xBays[bi2], 3.0, hangerBeamZs[hbz]);
        coopGroup.add(bracket);
      }
    }

    // Gording atap miring & bubungan atap
    var purlinLongGeo = new THREE.BoxGeometry(12.4, 0.045, 0.045);
    var purlinZs = [-2.55, -1.70, -0.85, 0.85, 1.70, 2.55];
    for (var pzIdx = 0; pzIdx < purlinZs.length; pzIdx++) {
      var pz = purlinZs[pzIdx];
      var py = 3.02 + ridgeHeight * (1 - Math.abs(pz) / halfSpan) + 0.01;
      var rPurlin = new THREE.Mesh(purlinLongGeo, steelMat);
      rPurlin.position.set(0, py, pz);
      rPurlin.rotation.x = (pz >= 0 ? 1 : -1) * rafterAngle;
      coopGroup.add(rPurlin);
    }

    var ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(12.42, 0.08, 0.12), steelMat);
    ridgeBeam.position.set(0, 3.02 + ridgeHeight + 0.02, 0);
    coopGroup.add(ridgeBeam);

    // 4. Dinding Tirai Close House Semi-Transparan
    var curtainBump = createCorrugatedBumpTexture(24, 1);
    var curtainMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      bumpMap: curtainBump,
      bumpScale: 0.008,
      transparent: true,
      opacity: 0.19,
      roughness: 0.42,
      metalness: 0.05,
      side: THREE.DoubleSide,
      depthWrite: false
    });

    var curtainH = 3.0 - curbHeight;
    var curtainCenterY = curbHeight + curtainH * 0.5;

    var backCurtain = new THREE.Mesh(new THREE.PlaneGeometry(12.0, curtainH), curtainMat);
    backCurtain.position.set(0, curtainCenterY, -2.5);
    coopGroup.add(backCurtain);

    var frontCurtainLeft = new THREE.Mesh(new THREE.PlaneGeometry(0.75, curtainH), curtainMat);
    frontCurtainLeft.position.set(-5.625, curtainCenterY, 2.5);
    coopGroup.add(frontCurtainLeft);

    var frontCurtainRight = new THREE.Mesh(new THREE.PlaneGeometry(10.35, curtainH), curtainMat);
    frontCurtainRight.position.set(0.825, curtainCenterY, 2.5);
    coopGroup.add(frontCurtainRight);

    var transomCurtain = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.92), curtainMat);
    transomCurtain.position.set(-4.8, 2.54, 2.5);
    coopGroup.add(transomCurtain);

    var endCurtainGeo = new THREE.PlaneGeometry(5.0, curtainH);
    var leftCurtain = new THREE.Mesh(endCurtainGeo, curtainMat);
    leftCurtain.rotation.y = Math.PI / 2;
    leftCurtain.position.set(-6.0, curtainCenterY, 0);
    coopGroup.add(leftCurtain);

    var rightCurtain = new THREE.Mesh(endCurtainGeo, curtainMat);
    rightCurtain.rotation.y = Math.PI / 2;
    rightCurtain.position.set(6.0, curtainCenterY, 0);
    coopGroup.add(rightCurtain);

    // 5. Ventilasi Udara Masuk (Inlet Louver Grille) di dinding ujung kiri (x = -5.98)
    // Menggantikan filter/cooling pad coklat dengan kisi-kisi ventilasi metalik bersih
    var ventGroup = new THREE.Group();
    ventGroup.position.set(-5.98, 1.50, 0);

    var ventW = 3.30;
    var ventH = 1.24;

    // Bingkai luar ventilasi baja galvanis
    var vFrameTop = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, ventW + 0.10), steelMat);
    vFrameTop.position.y = ventH * 0.5;
    ventGroup.add(vFrameTop);

    var vFrameBot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, ventW + 0.10), steelMat);
    vFrameBot.position.y = -ventH * 0.5;
    ventGroup.add(vFrameBot);

    var vFrameLeft = new THREE.Mesh(new THREE.BoxGeometry(0.08, ventH, 0.06), steelMat);
    vFrameLeft.position.z = -ventW * 0.5;
    ventGroup.add(vFrameLeft);

    var vFrameRight = new THREE.Mesh(new THREE.BoxGeometry(0.08, ventH, 0.06), steelMat);
    vFrameRight.position.z = ventW * 0.5;
    ventGroup.add(vFrameRight);

    // Tiang pembagi tengah ventilasi
    var vDividerZs = [-1.1, 0, 1.1];
    for (var vdi = 0; vdi < vDividerZs.length; vdi++) {
      var vDiv = new THREE.Mesh(new THREE.BoxGeometry(0.05, ventH - 0.04, 0.03), darkSteelMat);
      vDiv.position.z = vDividerZs[vdi];
      ventGroup.add(vDiv);
    }

    // Bilah kisi-kisi (louver slats) miring abu-abu terang
    var slatMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.35,
      metalness: 0.65
    });
    var slatCount = 11;
    var slatGeo = new THREE.BoxGeometry(0.065, 0.012, ventW - 0.06);
    for (var si = 0; si < slatCount; si++) {
      var sy = (ventH * 0.5 - 0.09) - si * ((ventH - 0.18) / (slatCount - 1));
      var slat = new THREE.Mesh(slatGeo, slatMat);
      slat.position.y = sy;
      slat.rotation.z = 0.42; // kemiringan bilah ventilasi
      ventGroup.add(slat);
    }

    coopGroup.add(ventGroup);

    // 6. Pintu Akses Operator di z = +2.5, x = -4.8 (sedikit terbuka 12 derajat)
    var doorPivot = new THREE.Group();
    doorPivot.position.set(-5.25, 0.02, 2.5);
    doorPivot.rotation.y = -0.22;

    var doorLeaf = new THREE.Mesh(
      new THREE.BoxGeometry(0.88, 2.04, 0.05),
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.45,
        metalness: 0.4
      })
    );
    doorLeaf.position.set(0.44, 1.02, 0);
    doorLeaf.castShadow = true;
    doorPivot.add(doorLeaf);

    var doorWindow = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.46, 0.06),
      new THREE.MeshStandardMaterial({
        color: 0x93c5fd,
        transparent: true,
        opacity: 0.55,
        roughness: 0.15
      })
    );
    doorWindow.position.set(0.44, 1.48, 0);
    doorPivot.add(doorWindow);

    var doorHandle = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.03, 0.12),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.8, roughness: 0.2 })
    );
    doorHandle.position.set(0.78, 1.0, 0);
    doorPivot.add(doorHandle);

    coopGroup.add(doorPivot);

    // 7. Atap Pelana Seng Gelombang Semi-Transparan
    var slopeLen = Math.sqrt(halfSpan * halfSpan + ridgeHeight * ridgeHeight);
    var roofBump = createCorrugatedBumpTexture(36, 1);

    var roofMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      bumpMap: roofBump,
      bumpScale: 0.015,
      transparent: true,
      opacity: 0.27,
      roughness: 0.38,
      metalness: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false
    });

    var roofGeo = new THREE.PlaneGeometry(12.4, slopeLen);
    var roofFront = new THREE.Mesh(roofGeo, roofMat);
    roofFront.position.set(0, 3.04 + ridgeHeight * 0.5 - 0.04, halfSpan * 0.5);
    roofFront.rotation.x = -Math.PI / 2 + rafterAngle;
    coopGroup.add(roofFront);

    var roofBack = new THREE.Mesh(roofGeo, roofMat);
    roofBack.position.set(0, 3.04 + ridgeHeight * 0.5 - 0.04, -halfSpan * 0.5);
    roofBack.rotation.x = Math.PI / 2 - rafterAngle;
    coopGroup.add(roofBack);

    var gableShape = new THREE.Shape();
    gableShape.moveTo(-2.5, 0);
    gableShape.lineTo(2.5, 0);
    gableShape.lineTo(0, ridgeHeight);
    gableShape.closePath();

    var gableGeo = new THREE.ShapeGeometry(gableShape);
    var gableLeft = new THREE.Mesh(gableGeo, curtainMat);
    gableLeft.rotation.y = Math.PI / 2;
    gableLeft.position.set(-6.0, 3.02, 0);
    coopGroup.add(gableLeft);

    var gableRight = new THREE.Mesh(gableGeo, curtainMat);
    gableRight.rotation.y = Math.PI / 2;
    gableRight.position.set(6.0, 3.02, 0);
    coopGroup.add(gableRight);

    // 8. Lampu LED Kandang Gantung (8 titik di atas lorong kiri & kanan blok sangkar, y = 2.97)
    var lampXs = [-4.2, -1.4, 1.4, 4.2];
    var lampZs = [-1.05, 1.05];
    var bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      emissive: 0xfef08a,
      emissiveIntensity: 1.4,
      roughness: 0.2
    });
    for (var lzi = 0; lzi < lampZs.length; lzi++) {
      var lz = lampZs[lzi];
      for (var li = 0; li < lampXs.length; li++) {
        var lx = lampXs[li];

        var ceilingBox = new THREE.Mesh(
          new THREE.BoxGeometry(0.11, 0.075, 0.11),
          darkSteelMat
        );
        ceilingBox.position.set(lx, 2.96, lz);
        coopGroup.add(ceilingBox);

        var cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.28, 8), darkSteelMat);
        cord.position.set(lx, 2.80, lz);
        coopGroup.add(cord);

        var shade = new THREE.Mesh(
          new THREE.ConeGeometry(0.15, 0.08, 16, 1, true),
          steelMat
        );
        shade.position.set(lx, 2.66, lz);
        coopGroup.add(shade);

        var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), bulbMat);
        bulb.position.set(lx, 2.61, lz);
        coopGroup.add(bulb);
      }
    }

    scene.add(coopGroup);
  }

  // ===========================================================================
  // PEMBANGUNAN PERALATAN & SENSOR SESUAI KOORDINAT BAGIAN 10
  // ===========================================================================
  function buildEquipmentAndSensors(scene, shadowTex) {
    var eqGroup = new THREE.Group();
    eqGroup.name = 'CoopEquipment';

    var standMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.5,
      metalness: 0.65
    });
    var pvcMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.35,
      metalness: 0.1
    });
    var pvcFittingMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.35,
      metalness: 0.15
    });

    // -------------------------------------------------------------------------
    // 1. Tangki Air (silinder biru HDPE berusuk) di (4.0, 0.9, -2.0)
    // -------------------------------------------------------------------------
    var waterGroup = new THREE.Group();
    waterGroup.position.set(4.0, 0, -2.0);
    addContactShadow(waterGroup, 0, 0, 0.68, 0.68, shadowTex, 0.5);

    var wStand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.49, 0.24, 20),
      standMat
    );
    wStand.position.y = 0.12;
    wStand.castShadow = true;
    wStand.receiveShadow = true;
    waterGroup.add(wStand);

    var wPts = [
      new THREE.Vector2(0.00, 0.24),
      new THREE.Vector2(0.45, 0.24),
      new THREE.Vector2(0.46, 0.45),
      new THREE.Vector2(0.43, 0.50),
      new THREE.Vector2(0.46, 0.55),
      new THREE.Vector2(0.46, 0.85),
      new THREE.Vector2(0.43, 0.90),
      new THREE.Vector2(0.46, 0.95),
      new THREE.Vector2(0.46, 1.25),
      new THREE.Vector2(0.43, 1.30),
      new THREE.Vector2(0.45, 1.35),
      new THREE.Vector2(0.32, 1.52),
      new THREE.Vector2(0.18, 1.56),
      new THREE.Vector2(0.00, 1.56)
    ];
    var waterTankMat = new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      roughness: 0.28,
      metalness: 0.08
    });
    var waterTank = new THREE.Mesh(new THREE.LatheGeometry(wPts, 28), waterTankMat);
    waterTank.castShadow = true;
    waterTank.receiveShadow = true;
    waterGroup.add(waterTank);

    var wLid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.19, 0.07, 18),
      new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.35 })
    );
    wLid.position.y = 1.59;
    waterGroup.add(wLid);

    // Pipa outlet PVC pendek + katup; jalur utama ke 6 pipa nipple dibangun di buildLayerCages()
    var wPipeOut = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.12, 10), pvcMat);
    wPipeOut.rotation.x = Math.PI / 2;
    wPipeOut.position.set(0, 0.32, 0.52);
    waterGroup.add(wPipeOut);

    var wValve = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.06, 0.08),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 })
    );
    wValve.position.set(0, 0.32, 0.50);
    waterGroup.add(wValve);

    eqGroup.add(waterGroup);

    // -------------------------------------------------------------------------
    // 2. Hopper Pakan (kerucut/kotak kuning industrial) di (1.5, 1.1, -2.0)
    // -------------------------------------------------------------------------
    var feedGroup = new THREE.Group();
    feedGroup.position.set(1.5, 0, -2.0);
    addContactShadow(feedGroup, 0, 0, 0.65, 0.65, shadowTex, 0.5);

    var feedMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.34,
      metalness: 0.22
    });
    var hopperRimMat = new THREE.MeshStandardMaterial({
      color: 0xca8a04,
      roughness: 0.4,
      metalness: 0.35
    });

    var legGeo = new THREE.BoxGeometry(0.055, 1.62, 0.055);
    var legCoords = [
      [-0.38, -0.38],
      [ 0.38, -0.38],
      [-0.38,  0.38],
      [ 0.38,  0.38]
    ];
    for (var li = 0; li < legCoords.length; li++) {
      var leg = new THREE.Mesh(legGeo, standMat);
      leg.position.set(legCoords[li][0], 0.81, legCoords[li][1]);
      leg.castShadow = true;
      feedGroup.add(leg);
    }

    var hopperBody = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.68, 0.86), feedMat);
    hopperBody.position.y = 1.32;
    hopperBody.castShadow = true;
    hopperBody.receiveShadow = true;
    feedGroup.add(hopperBody);

    var hopperFlange = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.05, 0.92), hopperRimMat);
    hopperFlange.position.y = 0.98;
    feedGroup.add(hopperFlange);

    var hopperLid = new THREE.Mesh(new THREE.BoxGeometry(0.90, 0.06, 0.90), hopperRimMat);
    hopperLid.position.y = 1.68;
    feedGroup.add(hopperLid);

    var hopperCone = new THREE.Mesh(new THREE.ConeGeometry(0.60, 0.58, 4), feedMat);
    hopperCone.rotation.x = Math.PI;
    hopperCone.rotation.y = Math.PI / 4;
    hopperCone.position.y = 0.68;
    hopperCone.castShadow = true;
    feedGroup.add(hopperCone);

    var augerBoot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.28), standMat);
    augerBoot.position.set(0, 0.32, 0.06);
    feedGroup.add(augerBoot);

    var augerPipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 0.52, 10),
      standMat
    );
    augerPipe.rotation.x = Math.PI / 2;
    augerPipe.position.set(0, 0.34, 0.32);
    feedGroup.add(augerPipe);

    eqGroup.add(feedGroup);

    // -------------------------------------------------------------------------
    // 3. Tangki Disinfektan (silinder hijau muda + pipa misting ke rangka atap) di (-4.5, 0.9, -2.0)
    // -------------------------------------------------------------------------
    var disinfGroup = new THREE.Group();
    disinfGroup.position.set(-4.5, 0, -2.0);
    addContactShadow(disinfGroup, 0, 0, 0.58, 0.58, shadowTex, 0.48);

    var dStand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.40, 0.42, 0.22, 18),
      standMat
    );
    dStand.position.y = 0.11;
    dStand.castShadow = true;
    disinfGroup.add(dStand);

    var dPts = [
      new THREE.Vector2(0.00, 0.22),
      new THREE.Vector2(0.39, 0.22),
      new THREE.Vector2(0.39, 0.65),
      new THREE.Vector2(0.37, 0.68),
      new THREE.Vector2(0.39, 0.71),
      new THREE.Vector2(0.39, 1.15),
      new THREE.Vector2(0.37, 1.18),
      new THREE.Vector2(0.39, 1.21),
      new THREE.Vector2(0.36, 1.44),
      new THREE.Vector2(0.24, 1.50),
      new THREE.Vector2(0.00, 1.50)
    ];
    var disinfMat = new THREE.MeshStandardMaterial({
      color: 0x60a5fa,
      roughness: 0.3,
      metalness: 0.06
    });
    var disinfTank = new THREE.Mesh(new THREE.LatheGeometry(dPts, 24), disinfMat);
    disinfTank.castShadow = true;
    disinfTank.receiveShadow = true;
    disinfGroup.add(disinfTank);

    var mistPipeMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.35 });
    var dosingPump = new THREE.Mesh(
      new THREE.BoxGeometry(0.20, 0.18, 0.16),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.5 })
    );
    dosingPump.position.set(0.0, 1.58, 0);
    disinfGroup.add(dosingPump);

    var mistRiser = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 1.36, 8),
      mistPipeMat
    );
    mistRiser.position.set(0.0, 2.32, 0);
    disinfGroup.add(mistRiser);

    var mistHeader = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 2.0, 8),
      mistPipeMat
    );
    mistHeader.rotation.x = Math.PI / 2;
    mistHeader.position.set(0.0, 2.95, 1.0);
    disinfGroup.add(mistHeader);

    eqGroup.add(disinfGroup);

    // -------------------------------------------------------------------------
    // 4. Kotak Sensor DHT22 dengan Radiation Shield di (0, 1.6, 0)
    // -------------------------------------------------------------------------
    var dhtGroup = new THREE.Group();
    dhtGroup.position.set(0, 1.6, 0);

    var dhtClamp = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.07, 0.09),
      standMat
    );
    dhtClamp.position.y = 1.37;
    dhtGroup.add(dhtClamp);

    var conduit = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 1.37, 10),
      standMat
    );
    conduit.position.y = 0.685;
    dhtGroup.add(conduit);

    var jBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.16, 0.14),
      pvcMat
    );
    jBox.position.y = 0.16;
    jBox.castShadow = true;
    dhtGroup.add(jBox);

    var plateGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.014, 16);
    for (var p = 0; p < 5; p++) {
      var plate = new THREE.Mesh(plateGeo, pvcMat);
      plate.position.y = 0.04 - p * 0.022;
      dhtGroup.add(plate);
    }

    var probeArm = new THREE.Mesh(
      new THREE.BoxGeometry(0.60, 0.022, 0.022),
      standMat
    );
    dhtGroup.add(probeArm);

    eqGroup.add(dhtGroup);

    // -------------------------------------------------------------------------
    // 5. Kotak Sensor MQ-135 (Amonia) IP65 di (-3.0, 1.0, 1.8)
    // -------------------------------------------------------------------------
    var mqGroup = new THREE.Group();
    mqGroup.position.set(-3.0, 0, 1.8);
    addContactShadow(mqGroup, 0, 0, 0.24, 0.24, shadowTex, 0.35);

    var flange = new THREE.Mesh(
      new THREE.CylinderGeometry(0.10, 0.11, 0.02, 14),
      standMat
    );
    flange.position.y = 0.01;
    mqGroup.add(flange);

    var mqPost = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.024, 1.02, 12),
      standMat
    );
    mqPost.position.y = 0.51;
    mqPost.castShadow = true;
    mqGroup.add(mqPost);

    var ipBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.26, 0.15),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.42, metalness: 0.25 })
    );
    ipBox.position.y = 1.02;
    ipBox.castShadow = true;
    mqGroup.add(ipBox);

    var sensorCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.07, 16),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.85, roughness: 0.2 })
    );
    sensorCap.position.set(0, 0.86, 0);
    mqGroup.add(sensorCap);

    eqGroup.add(mqGroup);

    // -------------------------------------------------------------------------
    // 6. Exhaust Fan 50-inch Industrial di dinding x = +6, y = 1.6, z = 0
    // -------------------------------------------------------------------------
    var fanGroup = new THREE.Group();
    fanGroup.position.set(6.0, 1.6, 0);

    var galvMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.32,
      metalness: 0.78
    });

    var frameTop = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.10, 1.24), galvMat);
    frameTop.position.y = 0.57;
    fanGroup.add(frameTop);

    var frameBottom = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.10, 1.24), galvMat);
    frameBottom.position.y = -0.57;
    fanGroup.add(frameBottom);

    var frameLeft = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.04, 0.10), galvMat);
    frameLeft.position.z = -0.57;
    fanGroup.add(frameLeft);

    var frameRight = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.04, 0.10), galvMat);
    frameRight.position.z = 0.57;
    fanGroup.add(frameRight);

    var shroud = new THREE.Mesh(
      new THREE.CylinderGeometry(0.51, 0.51, 0.30, 28, 1, true),
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        side: THREE.DoubleSide,
        roughness: 0.4,
        metalness: 0.7
      })
    );
    shroud.rotation.z = Math.PI / 2;
    fanGroup.add(shroud);

    var strutH = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 1.04), standMat);
    strutH.position.x = -0.08;
    fanGroup.add(strutH);

    var strutV = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.04, 0.04), standMat);
    strutV.position.x = -0.08;
    fanGroup.add(strutV);

    var bladesGroup = new THREE.Group();
    var hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.12, 0.16, 18),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.25 })
    );
    hub.rotation.z = Math.PI / 2;
    bladesGroup.add(hub);

    var bladeMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      metalness: 0.82,
      roughness: 0.22,
      side: THREE.DoubleSide
    });
    var bladeCount = 6;
    var bladeGeo = new THREE.BoxGeometry(0.014, 0.35, 0.13);
    for (var b = 0; b < bladeCount; b++) {
      var angle = (b / bladeCount) * Math.PI * 2;
      var holder = new THREE.Group();
      holder.rotation.x = angle;

      var blade = new THREE.Mesh(bladeGeo, bladeMat);
      blade.position.set(0.01, 0.26, 0);
      blade.rotation.y = 0.42;
      holder.add(blade);
      bladesGroup.add(holder);
    }
    fanGroup.add(bladesGroup);
    state.fanBladesGroup = bladesGroup;

    state.fanLouvers = [];
    var louverCount = 6;
    var louverGeo = new THREE.BoxGeometry(0.012, 0.14, 1.02);
    for (var lv = 0; lv < louverCount; lv++) {
      var pivot = new THREE.Group();
      var ly = 0.44 - lv * 0.175;
      pivot.position.set(0.16, ly, 0);

      var slat = new THREE.Mesh(louverGeo, galvMat);
      slat.position.y = -0.07;
      pivot.add(slat);

      fanGroup.add(pivot);
      state.fanLouvers.push(pivot);
    }

    eqGroup.add(fanGroup);
    scene.add(eqGroup);
  }

  // ===========================================================================
  // KANDANG BATERAI AYAM PETELUR (LAYER): 1 RUANG SANGKAR = 1 AYAM
  //
  // Susunan (sumbu X = panjang kandang, sumbu Z = lebar):
  //   - 2 seksi (kiri & kanan lorong silang tempat sensor suhu/kelembapan)
  //   - 2 baris back-to-back (baris depan menghadap +Z, baris belakang menghadap -Z)
  //   - 3 tingkat, masing-masing 10 ruang per seksi
  //   => 2 x 2 x 3 x 10 = 120 ruang sangkar, 120 ayam petelur
  // Tiap ruang punya sekat kawat sendiri, lantai miring (telur menggelinding ke
  // nampan depan), tempat pakan, dan nipple minum sendiri. Belt kotoran di bawah
  // tiap tingkat. Ayam bergerak di tempat (makan, menoleh, bernapas); telur
  // muncul, menggelinding ke nampan, lalu "dipanen" bergantian.
  // ===========================================================================
  var CAGE = {
    W: 0.38,                      // lebar satu ruang (sumbu X)
    D: 0.50,                      // kedalaman satu ruang (sumbu Z)
    H: 0.44,                      // tinggi bersih satu ruang
    PER_SECTION: 10,              // ruang per seksi per tingkat
    SECTION_X0: [-4.70, 0.90],    // tepi kiri tiap seksi (lorong silang x = -0.9 .. 0.9)
    FLOORS: [0.22, 0.80, 1.38],   // tinggi lantai tiap tingkat
    SPINE: 0.04,                  // jarak dinding punggung dari sumbu Z
    FRONT: 0.54,                  // sisi depan ruang (jeruji)
    TRAY_END: 0.80,               // ujung nampan telur
    SLOPE: 0.125,                 // kemiringan lantai (turun per meter ke depan)
    POST_Z: 0.88,                 // posisi tiang depan
    FEED_Z: -1.42,                // jalur pakan/air dari tangki & hopper
    FEED_Y: 2.20
  };

  var _cP = new THREE.Vector3();
  var _cQ = new THREE.Quaternion();
  var _cS = new THREE.Vector3();
  var _cE = new THREE.Euler();

  function composeM(m, x, y, z, rx, ry, rz, sx, sy, sz) {
    _cP.set(x, y, z);
    _cE.set(rx || 0, ry || 0, rz || 0);
    _cQ.setFromEuler(_cE);
    _cS.set(sx === undefined ? 1 : sx, sy === undefined ? 1 : sy, sz === undefined ? 1 : sz);
    return m.compose(_cP, _cQ, _cS);
  }

  function cageFloorY(F, zAbs) {
    return F + 0.05 - (zAbs - CAGE.SPINE) * CAGE.SLOPE;
  }

  function mulberry32(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Menggabungkan banyak geometri (sudah diberi matriks) menjadi satu BufferGeometry.
   * withColor=true menambahkan atribut warna per-vertex (dipakai ayam).
   */
  function mergeGeos(items, withColor) {
    var geos = [];
    var total = 0;
    var i;
    for (i = 0; i < items.length; i++) {
      var g = items[i].geo.index ? items[i].geo.toNonIndexed() : items[i].geo.clone();
      g.applyMatrix4(items[i].matrix);
      geos.push(g);
      total += g.attributes.position.count;
    }
    var pos = new Float32Array(total * 3);
    var nor = new Float32Array(total * 3);
    var uv = new Float32Array(total * 2);
    var col = withColor ? new Float32Array(total * 3) : null;
    var color = new THREE.Color();
    var off = 0;
    for (i = 0; i < geos.length; i++) {
      var gi = geos[i];
      var n = gi.attributes.position.count;
      pos.set(gi.attributes.position.array, off * 3);
      nor.set(gi.attributes.normal.array, off * 3);
      if (gi.attributes.uv) uv.set(gi.attributes.uv.array, off * 2);
      if (withColor) {
        color.setHex(items[i].color);
        for (var k = 0; k < n; k++) {
          col[(off + k) * 3] = color.r;
          col[(off + k) * 3 + 1] = color.g;
          col[(off + k) * 3 + 2] = color.b;
        }
      }
      off += n;
      gi.dispose();
    }
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (withColor) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.computeBoundingSphere();
    return out;
  }

  /**
   * Batch statis: kumpulkan banyak potongan per-material, gabung jadi 1 mesh per material
   * (ratusan batang rangka/sekat/nipple menjadi hanya beberapa draw call).
   */
  function createStaticBatch() {
    var buckets = [];
    return {
      add: function (geo, mat, x, y, z, rx, ry, rz) {
        var b = null;
        for (var i = 0; i < buckets.length; i++) {
          if (buckets[i].mat === mat) { b = buckets[i]; break; }
        }
        if (!b) {
          b = { mat: mat, items: [] };
          buckets.push(b);
        }
        b.items.push({ geo: geo, matrix: composeM(new THREE.Matrix4(), x, y, z, rx, ry, rz) });
      },
      flush: function (parent) {
        for (var i = 0; i < buckets.length; i++) {
          var b = buckets[i];
          var mesh = new THREE.Mesh(mergeGeos(b.items, false), b.mat);
          var isWire = !!(b.mat.userData && b.mat.userData.wire);
          mesh.castShadow = !isWire;
          mesh.receiveShadow = !isWire;
          parent.add(mesh);
        }
      }
    };
  }

  /**
   * Tekstur kawat (jeruji) prosedural berupa DataTexture RGBA: warna kawat tetap di semua
   * piksel, hanya alpha yang berubah -> mipmap tidak menggelapkan kawat dari kejauhan.
   */
  function createWireTexture(vertical, horizontal) {
    var N = 64;
    var data = new Uint8Array(N * N * 4);
    var halfW = 1.5;
    for (var y = 0; y < N; y++) {
      for (var x = 0; x < N; x++) {
        var dx = Math.min(x + 0.5, N - (x + 0.5));
        var dy = Math.min(y + 0.5, N - (y + 0.5));
        var aV = vertical ? Math.max(0, Math.min(1, halfW + 0.5 - dx)) : 0;
        var aH = horizontal ? Math.max(0, Math.min(1, halfW + 0.5 - dy)) : 0;
        var a = Math.max(aV, aH);
        var idx = (y * N + x) * 4;
        data[idx] = 226;
        data[idx + 1] = 232;
        data[idx + 2] = 240;
        data[idx + 3] = Math.round(a * 255);
      }
    }
    var tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }

  function createWireMaterial(tex) {
    var mat = new THREE.MeshStandardMaterial({
      map: tex,
      color: 0xffffff,
      transparent: true,
      alphaTest: 0.03,
      side: THREE.DoubleSide,
      depthWrite: false,
      roughness: 0.38,
      metalness: 0.55
    });
    mat.userData = { wire: true };
    return mat;
  }

  function createWirePlaneGeo(w, h, cell) {
    var g = new THREE.PlaneGeometry(w, h);
    var uv = g.attributes.uv;
    for (var i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * (w / cell), uv.getY(i) * (h / cell));
    }
    return g;
  }

  /**
   * Geometri ayam petelur (coklat) dalam dua bagian: badan (sayap, ekor, kaki) & kepala.
   * Koordinat lokal: hadap +X, titik asal di lantai tepat di bawah pusat badan.
   */
  function buildHenGeometries() {
    var C_BODY = 0xa44f1a;
    var C_WING = 0x823912;
    var C_TAIL = 0x3f2514;
    var C_LEG = 0xe0a63c;
    var C_RED = 0xd92424;
    var C_BEAK = 0xf0b030;
    var C_EYE = 0x0a0a0a;

    var bodyItems = [];
    var headItems = [];
    function add(list, geo, color, x, y, z, rx, ry, rz, sx, sy, sz) {
      list.push({
        geo: geo,
        color: color,
        matrix: composeM(new THREE.Matrix4(), x, y, z, rx, ry, rz, sx, sy, sz)
      });
    }

    var bodyPts = [
      new THREE.Vector2(0.00, -0.15),
      new THREE.Vector2(0.08, -0.13),
      new THREE.Vector2(0.13, -0.05),
      new THREE.Vector2(0.135, 0.04),
      new THREE.Vector2(0.10, 0.12),
      new THREE.Vector2(0.04, 0.16),
      new THREE.Vector2(0.00, 0.17)
    ];
    var bodyGeo = new THREE.LatheGeometry(bodyPts, 14);
    bodyGeo.rotateZ(-Math.PI / 2);
    bodyGeo.scale(1.0, 0.88, 0.84);
    add(bodyItems, bodyGeo, C_BODY, 0, 0.145, 0);

    // Leher penghubung badan-kepala
    add(bodyItems, new THREE.SphereGeometry(0.06, 10, 8), C_BODY, 0.105, 0.185, 0, 0, 0, 0, 1.0, 1.15, 0.9);

    // Sayap kiri & kanan
    var wingGeo = new THREE.SphereGeometry(0.075, 8, 8);
    wingGeo.scale(1.35, 0.75, 0.35);
    add(bodyItems, wingGeo, C_WING, -0.01, 0.15, 0.108, 0, 0.06, -0.06);
    add(bodyItems, wingGeo, C_WING, -0.01, 0.15, -0.108, 0, -0.06, -0.06);

    // Ekor (3 helai bulu)
    var tailGeo = new THREE.SphereGeometry(0.05, 8, 6);
    add(bodyItems, tailGeo, C_TAIL, -0.185, 0.215, 0, 0, 0, 0.55, 1.5, 0.7, 0.28);
    add(bodyItems, tailGeo, C_TAIL, -0.175, 0.205, 0.03, 0, 0.25, 0.5, 1.4, 0.65, 0.25);
    add(bodyItems, tailGeo, C_TAIL, -0.175, 0.205, -0.03, 0, -0.25, 0.5, 1.4, 0.65, 0.25);

    // Kaki & cakar
    var legGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.09, 6);
    var footGeo = new THREE.BoxGeometry(0.05, 0.008, 0.03);
    add(bodyItems, legGeo, C_LEG, 0.01, 0.045, 0.042);
    add(bodyItems, legGeo, C_LEG, 0.01, 0.045, -0.042);
    add(bodyItems, footGeo, C_LEG, 0.025, 0.004, 0.042);
    add(bodyItems, footGeo, C_LEG, 0.025, 0.004, -0.042);

    // Kepala (koordinat relatif terhadap titik pangkal kepala)
    var headGeo = new THREE.SphereGeometry(0.056, 10, 10);
    add(headItems, headGeo, C_BODY, 0, 0, 0, 0, 0, 0, 1.1, 1.05, 0.95);

    var combGeo = new THREE.SphereGeometry(0.017, 8, 6);
    add(headItems, combGeo, C_RED, -0.016, 0.060, 0, 0, 0, 0, 1.0, 1.4, 0.45);
    add(headItems, combGeo, C_RED, 0.0, 0.067, 0, 0, 0, 0, 1.0, 1.5, 0.45);
    add(headItems, combGeo, C_RED, 0.016, 0.058, 0, 0, 0, 0, 1.0, 1.3, 0.45);

    add(headItems, new THREE.SphereGeometry(0.016, 6, 6), C_RED, 0.032, -0.048, 0, 0, 0, 0, 0.8, 1.4, 0.7);
    add(headItems, new THREE.ConeGeometry(0.018, 0.048, 6), C_BEAK, 0.072, -0.006, 0, 0, 0, -Math.PI / 2);

    var eyeGeo = new THREE.SphereGeometry(0.008, 6, 6);
    add(headItems, eyeGeo, C_EYE, 0.036, 0.014, 0.045);
    add(headItems, eyeGeo, C_EYE, 0.036, 0.014, -0.045);

    return {
      body: mergeGeos(bodyItems, true),
      head: mergeGeos(headItems, true)
    };
  }

  function buildLayerCages(scene, shadowTex) {
    var C = CAGE;
    var group = new THREE.Group();
    group.name = 'LayerCages';
    var batch = createStaticBatch();

    var SEC_LEN = C.W * C.PER_SECTION;
    var slopeAng = Math.atan(C.SLOPE);
    var slopeLen = (C.TRAY_END - C.SPINE) / Math.cos(slopeAng);
    var rows = [1, -1];

    // ---- Material ----
    var galv = new THREE.MeshStandardMaterial({ color: 0xaeb8c4, roughness: 0.34, metalness: 0.82 });
    var darkM = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4, metalness: 0.75 });
    var beltM = new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 0.95, metalness: 0.0 });
    var troughM = new THREE.MeshStandardMaterial({ color: 0x9aa6b4, roughness: 0.4, metalness: 0.7 });
    var feedM = new THREE.MeshStandardMaterial({ color: 0xc9a366, roughness: 0.95, metalness: 0.0 });
    var pvcM = new THREE.MeshStandardMaterial({ color: 0xe8edf3, roughness: 0.35, metalness: 0.08 });
    var nippleM = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 });
    var feedPipeM = new THREE.MeshStandardMaterial({ color: 0xd4a017, roughness: 0.4, metalness: 0.5 });
    var dividerM = new THREE.MeshStandardMaterial({ color: 0xcfd6df, roughness: 0.5, metalness: 0.2 });
    var gridM = createWireMaterial(createWireTexture(true, true));
    var barsM = createWireMaterial(createWireTexture(true, false));
    var CELL = 0.05;

    // ---- Geometri bersama ----
    var postGeo = new THREE.BoxGeometry(0.045, 1.9, 0.045);
    var armGeo = new THREE.BoxGeometry(0.04, 0.03, C.POST_Z * 2);
    var railGeo = new THREE.BoxGeometry(SEC_LEN, 0.03, 0.03);
    var topRailGeo = new THREE.BoxGeometry(SEC_LEN, 0.04, 0.04);
    var topTieGeo = new THREE.BoxGeometry(0.04, 0.04, C.POST_Z * 2);
    var floorGeo = createWirePlaneGeo(SEC_LEN, slopeLen, CELL);
    var roofGeo = createWirePlaneGeo(SEC_LEN, C.FRONT - C.SPINE, CELL);
    var wallGeo = createWirePlaneGeo(SEC_LEN, C.H, CELL);
    var partGeo = createWirePlaneGeo(C.D, 0.50, CELL);
    var beltGeo = new THREE.BoxGeometry(SEC_LEN + 0.10, 0.02, 0.60);
    var tBottomGeo = new THREE.BoxGeometry(SEC_LEN, 0.012, 0.11);
    var tOuterGeo = new THREE.BoxGeometry(SEC_LEN, 0.09, 0.012);
    var tInnerGeo = new THREE.BoxGeometry(SEC_LEN, 0.07, 0.012);
    var tCapGeo = new THREE.BoxGeometry(0.012, 0.09, 0.11);
    var feedFillGeo = new THREE.BoxGeometry(SEC_LEN - 0.04, 0.03, 0.085);
    var lipGeo = new THREE.BoxGeometry(SEC_LEN, 0.035, 0.014);
    var divGeo = new THREE.BoxGeometry(0.008, 0.045, C.TRAY_END - C.FRONT);
    var nippleGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.05, 6);

    var HALF_PI = Math.PI / 2;

    // ---- Seksi, tingkat, baris ----
    for (var si = 0; si < C.SECTION_X0.length; si++) {
      var x0 = C.SECTION_X0[si];
      var xc = x0 + SEC_LEN / 2;

      // Tiang tegak (tengah/dinding punggung & depan kedua baris), rail atas & lengan penopang
      for (var pj = 0; pj < 3; pj++) {
        var px = x0 + pj * (SEC_LEN / 2);
        batch.add(postGeo, galv, px, 0.95, 0);
        batch.add(postGeo, galv, px, 0.95, C.POST_Z);
        batch.add(postGeo, galv, px, 0.95, -C.POST_Z);
        batch.add(topTieGeo, galv, px, 1.88, 0);
        for (var ta = 0; ta < C.FLOORS.length; ta++) {
          batch.add(armGeo, darkM, px, C.FLOORS[ta] - 0.09, 0);
        }
      }
      batch.add(topRailGeo, galv, xc, 1.88, 0);
      batch.add(topRailGeo, galv, xc, 1.88, C.POST_Z);
      batch.add(topRailGeo, galv, xc, 1.88, -C.POST_Z);

      for (var ti = 0; ti < C.FLOORS.length; ti++) {
        var F = C.FLOORS[ti];

        batch.add(railGeo, darkM, xc, F - 0.09, C.POST_Z);
        batch.add(railGeo, darkM, xc, F - 0.09, -C.POST_Z);

        for (var ri = 0; ri < rows.length; ri++) {
          var s = rows[ri];

          // Lantai kawat miring (telur menggelinding ke nampan depan)
          batch.add(floorGeo, gridM, xc, F + 0.0025, s * ((C.SPINE + C.TRAY_END) / 2), -HALF_PI + s * slopeAng, 0, 0);
          // Atap ruang
          batch.add(roofGeo, gridM, xc, F + C.H, s * ((C.SPINE + C.FRONT) / 2), -HALF_PI, 0, 0);
          // Dinding punggung (kawat) & sisi depan (jeruji vertikal)
          batch.add(wallGeo, gridM, xc, F + C.H / 2, s * C.SPINE, 0, 0, 0);
          batch.add(wallGeo, barsM, xc, F + C.H / 2, s * C.FRONT, 0, 0, 0);
          // Belt kotoran di bawah lantai
          batch.add(beltGeo, beltM, xc, F - 0.065, s * 0.34);

          // Tempat pakan memanjang + pakan
          batch.add(tBottomGeo, troughM, xc, F + 0.045, s * 0.615);
          batch.add(tOuterGeo, troughM, xc, F + 0.085, s * 0.67);
          batch.add(tInnerGeo, troughM, xc, F + 0.075, s * 0.56);
          batch.add(tCapGeo, troughM, x0, F + 0.085, s * 0.615);
          batch.add(tCapGeo, troughM, x0 + SEC_LEN, F + 0.085, s * 0.615);
          batch.add(feedFillGeo, feedM, xc, F + 0.066, s * 0.615);

          // Lip nampan telur
          batch.add(lipGeo, dividerM, xc, cageFloorY(F, C.TRAY_END) + 0.0175, s * C.TRAY_END);

          // Sekat antar ruang (kawat) + sekat jalur telur
          for (var ci = 0; ci <= C.PER_SECTION; ci++) {
            var sx = x0 + ci * C.W;
            batch.add(partGeo, gridM, sx, F + 0.19, s * ((C.SPINE + C.FRONT) / 2), 0, HALF_PI, 0);
            batch.add(divGeo, dividerM, sx, cageFloorY(F, (C.FRONT + C.TRAY_END) / 2) + 0.0225,
              s * ((C.FRONT + C.TRAY_END) / 2), s * slopeAng, 0, 0);
          }

          // Nipple minum (1 per ruang)
          for (var ni = 0; ni < C.PER_SECTION; ni++) {
            batch.add(nippleGeo, nippleM, x0 + (ni + 0.5) * C.W, F + 0.355, s * 0.18);
          }
        }
      }
    }

    // ---- Jalur pipa minum: 6 jalur (3 tingkat x 2 baris) tersambung ke tangki air ----
    var waterX0 = -4.80;
    var waterX1 = 4.95;
    var waterLen = waterX1 - waterX0;
    var waterLineGeo = new THREE.CylinderGeometry(0.011, 0.011, waterLen, 8);
    var risGeo = new THREE.CylinderGeometry(0.016, 0.016, 1.50, 8);
    var elbowGeo = new THREE.SphereGeometry(0.024, 10, 8);
    var capGeo = new THREE.SphereGeometry(0.014, 8, 6);
    for (var wr = 0; wr < rows.length; wr++) {
      var ws = rows[wr];
      batch.add(risGeo, pvcM, waterX1, 1.07, ws * 0.18);
      batch.add(elbowGeo, pvcM, waterX1, 0.32, ws * 0.18);
      for (var wt = 0; wt < C.FLOORS.length; wt++) {
        var wy = C.FLOORS[wt] + 0.39;
        batch.add(waterLineGeo, pvcM, (waterX0 + waterX1) / 2, wy, ws * 0.18, 0, 0, HALF_PI);
        batch.add(elbowGeo, pvcM, waterX1, wy, ws * 0.18);
        batch.add(capGeo, pvcM, waterX0, wy, ws * 0.18);
      }
    }
    // Pipa dari tangki air (4.0, -2.0) -> sepanjang x -> sepanjang z -> riser
    batch.add(new THREE.CylinderGeometry(0.02, 0.02, waterX1 - 4.0, 8), pvcM, (4.0 + waterX1) / 2, 0.32, C.FEED_Z, 0, 0, HALF_PI);
    batch.add(new THREE.CylinderGeometry(0.02, 0.02, 0.18 - C.FEED_Z, 8), pvcM, waterX1, 0.32, (C.FEED_Z + 0.18) / 2, HALF_PI, 0, 0);
    batch.add(elbowGeo, pvcM, 4.0, 0.32, C.FEED_Z);
    batch.add(elbowGeo, pvcM, waterX1, 0.32, C.FEED_Z);
    batch.add(elbowGeo, pvcM, waterX1, 0.32, -0.18);

    // ---- Jalur pakan: hopper (1.5, -2.0) -> pipa utama di atas -> turun ke tiap tempat pakan ----
    var fz = C.FEED_Z;
    var fy = C.FEED_Y;
    var feedX = 4.82;
    var feedMainLen = feedX * 2;
    var fRiserGeo = new THREE.CylinderGeometry(0.03, 0.03, fy - 0.34, 10);
    var fMainGeo = new THREE.CylinderGeometry(0.03, 0.03, feedMainLen, 10);
    var fElbowGeo = new THREE.SphereGeometry(0.04, 10, 8);
    var fCrossLen = 0.615 - fz;
    var fCrossGeo = new THREE.CylinderGeometry(0.03, 0.03, fCrossLen, 10);
    var fDropGeo = new THREE.CylinderGeometry(0.025, 0.025, fy - 0.27, 8);
    var fStubGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.14, 8);

    batch.add(fRiserGeo, feedPipeM, 1.5, 0.34 + (fy - 0.34) / 2, fz);
    batch.add(fElbowGeo, feedPipeM, 1.5, 0.34, fz);
    batch.add(fElbowGeo, feedPipeM, 1.5, fy, fz);
    batch.add(fMainGeo, feedPipeM, 0, fy, fz, 0, 0, HALF_PI);

    for (var fe = -1; fe <= 1; fe += 2) {
      var ex = fe * feedX;
      batch.add(fCrossGeo, feedPipeM, ex, fy, (fz + 0.615) / 2, HALF_PI, 0, 0);
      batch.add(fElbowGeo, feedPipeM, ex, fy, fz);
      batch.add(fElbowGeo, feedPipeM, ex, fy, 0.615);
      batch.add(fElbowGeo, feedPipeM, ex, fy, -0.615);
      for (var fr = 0; fr < rows.length; fr++) {
        var dz = rows[fr] * 0.615;
        batch.add(fDropGeo, feedPipeM, ex, 0.27 + (fy - 0.27) / 2, dz);
        for (var ft = 0; ft < C.FLOORS.length; ft++) {
          batch.add(fStubGeo, feedPipeM, fe * (feedX - 0.07), C.FLOORS[ft] + 0.075, dz, 0, 0, HALF_PI);
        }
      }
    }

    batch.flush(group);

    // ---- Ayam & telur (InstancedMesh: 1 ruang = 1 ayam) ----
    var total = C.SECTION_X0.length * C.FLOORS.length * rows.length * C.PER_SECTION;
    var rng = mulberry32(20261210);
    var henGeos = buildHenGeometries();
    var henMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.0 });
    var bodyMesh = new THREE.InstancedMesh(henGeos.body, henMat, total);
    var headMesh = new THREE.InstancedMesh(henGeos.head, henMat, total);
    var eggMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.0 }),
      total
    );
    bodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    headMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    eggMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    bodyMesh.castShadow = true;
    headMesh.castShadow = true;
    eggMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    headMesh.receiveShadow = true;
    eggMesh.receiveShadow = true;
    // Bounding sphere InstancedMesh hanya mengikuti geometri dasar -> matikan frustum culling
    bodyMesh.frustumCulled = false;
    headMesh.frustumCulled = false;
    eggMesh.frustumCulled = false;

    var tints = [0xffffff, 0xf2e6da, 0xe6d3c0, 0xfff0e0, 0xdcc4ab, 0xf7ebe0];
    var eggTints = [0xd9a77a, 0xc58d5a, 0xe8c9a0, 0xcf9a68];
    var tintColor = new THREE.Color();
    var hens = [];
    var yAxis = new THREE.Vector3(0, 1, 0);
    var zAxis = new THREE.Vector3(0, 0, 1);
    var idx = 0;

    for (var s1 = 0; s1 < C.SECTION_X0.length; s1++) {
      for (var t1 = 0; t1 < C.FLOORS.length; t1++) {
        for (var r1 = 0; r1 < rows.length; r1++) {
          for (var c1 = 0; c1 < C.PER_SECTION; c1++) {
            var side = rows[r1];
            var Fh = C.FLOORS[t1];
            var jitterX = (rng() - 0.5) * 0.05;
            var jitterYaw = (rng() - 0.5) * 0.22;
            var hz = side * 0.295;

            var q = new THREE.Quaternion().setFromAxisAngle(yAxis, (side > 0 ? -HALF_PI : HALF_PI) + jitterYaw);
            q.multiply(new THREE.Quaternion().setFromAxisAngle(zAxis, -slopeAng));

            var eggPeriod = 55 + rng() * 95;
            hens.push({
              x: C.SECTION_X0[s1] + (c1 + 0.5) * C.W + jitterX,
              y: cageFloorY(Fh, Math.abs(hz)),
              z: hz,
              F: Fh,
              side: side,
              quat: q,
              phase: rng() * Math.PI * 2,
              rate: 1 / (10 + rng() * 10),
              phase2: rng(),
              feedFrac: 0.32 + rng() * 0.2,
              peckHz: 1.7 + rng() * 1.0,
              eggPeriod: eggPeriod,
              eggOffset: rng() * eggPeriod,
              eggDx: (rng() - 0.5) * 0.16,
              eggRoll: rng() * 6.28
            });

            tintColor.setHex(tints[Math.floor(rng() * tints.length)]);
            bodyMesh.setColorAt(idx, tintColor);
            headMesh.setColorAt(idx, tintColor);
            tintColor.setHex(eggTints[Math.floor(rng() * eggTints.length)]);
            eggMesh.setColorAt(idx, tintColor);
            idx++;
          }
        }
      }
    }
    bodyMesh.instanceColor.needsUpdate = true;
    headMesh.instanceColor.needsUpdate = true;
    eggMesh.instanceColor.needsUpdate = true;

    group.add(bodyMesh);
    group.add(headMesh);
    group.add(eggMesh);
    scene.add(group);

    state.hens = hens;
    state.henBodyMesh = bodyMesh;
    state.henHeadMesh = headMesh;
    state.eggMesh = eggMesh;
    state.henStress = 0;
    state.cageStats = {
      sections: C.SECTION_X0.length,
      tiers: C.FLOORS.length,
      rows: rows.length,
      perSection: C.PER_SECTION,
      cages: total,
      hens: total
    };
    updateHens(0, 0);
  }

  // Matriks sementara untuk animasi ayam (hindari alokasi per frame)
  var _hPos = new THREE.Vector3();
  var _hScale = new THREE.Vector3();
  var _hOne = new THREE.Vector3(1, 1, 1);
  var _hRigM = new THREE.Matrix4();
  var _hBodyM = new THREE.Matrix4();
  var _hHeadLocal = new THREE.Matrix4();
  var _hHeadM = new THREE.Matrix4();
  var _hHeadQ = new THREE.Quaternion();
  var _hHeadE = new THREE.Euler();
  var _hEggM = new THREE.Matrix4();
  var _hEggQ = new THREE.Quaternion();
  var _hEggE = new THREE.Euler();

  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }

  /**
   * Animasi ayam petelur: bernapas, makan (mematuk), menoleh; siklus telur
   * (muncul -> menggelinding ke nampan -> dipanen). Suhu warning/critical membuat
   * ayam terengah-engah (napas lebih cepat & kepala bergetar).
   */
  function updateHens(delta, elapsed) {
    var hens = state.hens;
    if (!hens || !hens.length || !state.henBodyMesh) return;

    var tStatus = state.sensorStatuses.temperature;
    var targetStress = tStatus === 'critical' ? 1 : (tStatus === 'warning' ? 0.5 : 0);
    state.henStress += (targetStress - state.henStress) * Math.min(1, delta * 1.5);
    var stress = state.henStress;

    var t = elapsed;
    var EGG_HOLD = 14;
    var EGG_START_Z = 0.20;
    var EGG_REST_Z = 0.745;

    for (var i = 0; i < hens.length; i++) {
      var h = hens[i];

      // --- Napas ---
      var br = Math.sin(t * (1.7 + stress * 9.0) + h.phase);
      var by = 1 + br * (0.010 + stress * 0.022);
      _hPos.set(h.x, h.y + br * 0.0015 * (1 + stress * 3), h.z);
      _hScale.set(1, by, 1);
      _hBodyM.compose(_hPos, h.quat, _hScale);
      _hRigM.compose(_hPos, h.quat, _hOne);
      state.henBodyMesh.setMatrixAt(i, _hBodyM);

      // --- Kepala: makan (mematuk) vs diam/menoleh ---
      var cyc = (t * h.rate + h.phase2) % 1;
      var feedEnv = clamp01(cyc / 0.06) * clamp01((h.feedFrac - cyc) / 0.06);
      var pk = Math.max(0, Math.sin(t * h.peckHz * 6.2832 + h.phase));
      pk = pk * pk * feedEnv * (1 - stress * 0.6);
      var look = Math.sin(t * 0.6 + h.phase * 1.7) * 0.5 * (1 - feedEnv);
      look += Math.sin(t * 17 + h.phase) * 0.10 * stress;
      var bob = Math.sin(t * 2.1 + h.phase) * 0.004 * (1 - feedEnv);

      _hHeadE.set(0, look, -(pk * 0.8) - 0.04 * (1 - feedEnv) * Math.sin(t * 1.3 + h.phase), 'YZX');
      _hHeadQ.setFromEuler(_hHeadE);
      _hPos.set(0.13 + pk * 0.09, 0.21 - pk * 0.10 + bob + br * 0.002, 0);
      _hHeadLocal.compose(_hPos, _hHeadQ, _hOne);
      _hHeadM.multiplyMatrices(_hRigM, _hHeadLocal);
      state.henHeadMesh.setMatrixAt(i, _hHeadM);

      // --- Telur ---
      var ph = (t + h.eggOffset) % h.eggPeriod;
      var eScale = 0;
      var f = 0;
      if (ph < 0.7) {
        eScale = ph / 0.7;
        f = 0;
      } else if (ph < 3.2) {
        var u = (ph - 0.7) / 2.5;
        f = u * u;
        eScale = 1;
      } else if (ph < 3.2 + EGG_HOLD) {
        f = 1;
        eScale = 1;
      } else if (ph < 3.2 + EGG_HOLD + 0.5) {
        f = 1;
        eScale = 1 - (ph - 3.2 - EGG_HOLD) / 0.5;
      }
      var ez = EGG_START_Z + (EGG_REST_Z - EGG_START_Z) * f;
      var ey = cageFloorY(h.F, ez) + 0.024 * eScale;
      _hPos.set(h.x + h.eggDx, ey, h.side * ez);
      _hEggE.set(h.eggRoll + h.side * f * 9.0, 0, 0);
      _hEggQ.setFromEuler(_hEggE);
      var es = eScale < 0.001 ? 0.0001 : eScale;
      _hScale.set(0.024 * es, 0.026 * es, 0.032 * es);
      _hEggM.compose(_hPos, _hEggQ, _hScale);
      state.eggMesh.setMatrixAt(i, _hEggM);
    }

    state.henBodyMesh.instanceMatrix.needsUpdate = true;
    state.henHeadMesh.instanceMatrix.needsUpdate = true;
    state.eggMesh.instanceMatrix.needsUpdate = true;
  }

  // ===========================================================================
  // PARTIKEL ALIRAN UDARA TUNNEL VENTILATION
  // ===========================================================================
  /**
   * Partikel aliran udara halus dari ventilasi inlet (-X) menuju exhaust fan (+X)
   */
  function buildAirflowParticles(scene) {
    var count = 75;
    var positions = new Float32Array(count * 3);
    for (var i = 0; i < count; i++) {
      positions[i * 3]     = ((i * 73) % 114) * 0.1 - 5.7;
      positions[i * 3 + 1] = 0.65 + ((i * 37) % 18) * 0.11;
      positions[i * 3 + 2] = ((i * 53) % 42) * 0.1 - 2.1;
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    var spriteTex = createSoftRadialTexture('rgba(224,242,254,0.85)', 'rgba(224,242,254,0)');
    var mat = new THREE.PointsMaterial({
      color: 0xe0f2fe,
      size: 0.11,
      map: spriteTex,
      transparent: true,
      opacity: 0.0,
      depthWrite: false
    });

    var points = new THREE.Points(geo, mat);
    scene.add(points);

    state.airflowPoints = points;
    state.airflowPositions = positions;
  }

  /**
   * Membangun marker bola bercahaya + cincin target untuk tiap anchor sensor
   */
  function buildAnchorMarkers(scene) {
    state.markers = {};

    var coreGeo = new THREE.SphereGeometry(0.095, 18, 18);
    var ringGeo = new THREE.TorusGeometry(0.155, 0.014, 8, 24);
    var haloGeo = new THREE.SphereGeometry(0.19, 16, 16);

    for (var i = 0; i < SENSOR_KEYS.length; i++) {
      var key = SENSOR_KEYS[i];
      var coord = ANCHOR_COORDS[key];
      var status = state.sensorStatuses[key] || 'unknown';
      var colorHex = STATUS_COLORS[status] || STATUS_COLORS.unknown;

      var group = new THREE.Group();
      group.position.set(coord.x, coord.y, coord.z);

      var coreMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 0.9,
        roughness: 0.2,
        metalness: 0.1,
        depthTest: false
      });
      var coreMesh = new THREE.Mesh(coreGeo, coreMat);
      coreMesh.renderOrder = 20;
      group.add(coreMesh);

      var ringMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.75,
        depthTest: false
      });
      var ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.renderOrder = 21;
      group.add(ringMesh);

      var haloMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        depthTest: false
      });
      var haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.renderOrder = 19;
      group.add(haloMesh);

      scene.add(group);

      state.markers[key] = {
        group: group,
        coreMesh: coreMesh,
        ringMesh: ringMesh,
        haloMesh: haloMesh
      };
    }
  }

  // ===========================================================================
  // KONTROL KAMERA ORBIT BUATAN SENDIRI (MOUSE & TOUCH)
  // ===========================================================================
  function setupOrbitControls(domElement) {
    var orbit = state.orbit;
    domElement.style.touchAction = 'pan-y'; // scroll halaman tetap jalan di HP
    domElement.style.cursor = 'grab';

    function stopAutoRotate() {
      orbit.autoRotate = false;
    }

    function onMouseDown(e) {
      if (e.button !== 0) return;
      stopAutoRotate();
      orbit.isDragging = true;
      orbit.lastX = e.clientX;
      orbit.lastY = e.clientY;
      domElement.style.cursor = 'grabbing';
    }

    function onMouseMove(e) {
      if (!orbit.isDragging) return;
      var dx = e.clientX - orbit.lastX;
      var dy = e.clientY - orbit.lastY;
      orbit.lastX = e.clientX;
      orbit.lastY = e.clientY;

      orbit.targetTheta -= dx * 0.0075;
      orbit.targetPhi = Math.max(
        orbit.minPhi,
        Math.min(orbit.maxPhi, orbit.targetPhi - dy * 0.0065)
      );
    }

    function onMouseUp() {
      if (!orbit.isDragging) return;
      orbit.isDragging = false;
      domElement.style.cursor = 'grab';
    }

    function onWheel(e) {
      e.preventDefault();
      stopAutoRotate();
      var scale = 1 + Math.max(-0.25, Math.min(0.25, e.deltaY * 0.001));
      orbit.targetRadius = Math.max(
        orbit.minRadius,
        Math.min(orbit.maxRadius, orbit.targetRadius * scale)
      );
    }

    function getTouchDist(t1, t2) {
      var dx = t1.clientX - t2.clientX;
      var dy = t1.clientY - t2.clientY;
      return Math.sqrt(dx * dx + dy * dy);
    }

    function onTouchStart(e) {
      stopAutoRotate();
      if (e.touches.length === 1) {
        orbit.isDragging = true;
        orbit.lastX = e.touches[0].clientX;
        orbit.lastY = e.touches[0].clientY;
      } else if (e.touches.length === 2) {
        orbit.isDragging = false;
        orbit.pinchStartDist = getTouchDist(e.touches[0], e.touches[1]);
        orbit.pinchStartRadius = orbit.targetRadius;
      }
    }

    function onTouchMove(e) {
      if (e.touches.length === 1 && orbit.isDragging) {
        var dx = e.touches[0].clientX - orbit.lastX;
        var dy = e.touches[0].clientY - orbit.lastY;
        // gerak dominan vertikal = pengguna ingin scroll halaman, jangan putar
        if (Math.abs(dy) > Math.abs(dx) * 1.2) { orbit.lastX = e.touches[0].clientX; orbit.lastY = e.touches[0].clientY; return; }
        if (e.cancelable) e.preventDefault();
        orbit.lastX = e.touches[0].clientX;
        orbit.lastY = e.touches[0].clientY;
        orbit.targetTheta -= dx * 0.0085;
      } else if (e.touches.length === 2 && orbit.pinchStartDist > 0) {
        if (e.cancelable) e.preventDefault();
        var curDist = getTouchDist(e.touches[0], e.touches[1]);
        var ratio = orbit.pinchStartDist / Math.max(10, curDist);
        orbit.targetRadius = Math.max(
          orbit.minRadius,
          Math.min(orbit.maxRadius, orbit.pinchStartRadius * ratio)
        );
      }
    }

    function onTouchEnd(e) {
      if (e.touches.length === 0) {
        orbit.isDragging = false;
        orbit.pinchStartDist = 0;
      } else if (e.touches.length === 1) {
        orbit.isDragging = true;
        orbit.lastX = e.touches[0].clientX;
        orbit.lastY = e.touches[0].clientY;
        orbit.pinchStartDist = 0;
      }
    }

    domElement.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    domElement.addEventListener('wheel', onWheel, { passive: false });
    domElement.addEventListener('touchstart', onTouchStart, { passive: false });
    domElement.addEventListener('touchmove', onTouchMove, { passive: false });
    domElement.addEventListener('touchend', onTouchEnd);
    domElement.addEventListener('touchcancel', onTouchEnd);

    orbit.cleanupListeners = function () {
      domElement.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      domElement.removeEventListener('wheel', onWheel);
      domElement.removeEventListener('touchstart', onTouchStart);
      domElement.removeEventListener('touchmove', onTouchMove);
      domElement.removeEventListener('touchend', onTouchEnd);
      domElement.removeEventListener('touchcancel', onTouchEnd);
    };
  }

  function updateCameraTransform(delta) {
    var orbit = state.orbit;
    if (!state.camera || !orbit.target) return;

    if (orbit.autoRotate && !orbit.isDragging) {
      orbit.targetTheta += orbit.autoRotateSpeed * delta;
    }

    var damp = Math.min(1, delta * 10);
    orbit.radius += (orbit.targetRadius - orbit.radius) * damp;
    orbit.theta  += (orbit.targetTheta - orbit.theta) * damp;
    orbit.phi    += (orbit.targetPhi - orbit.phi) * damp;

    var sinPhi = Math.sin(orbit.phi);
    var cosPhi = Math.cos(orbit.phi);
    var sinTheta = Math.sin(orbit.theta);
    var cosTheta = Math.cos(orbit.theta);

    var camX = orbit.target.x + orbit.radius * sinPhi * sinTheta;
    var camY = Math.max(0.35, orbit.target.y + orbit.radius * cosPhi);
    var camZ = orbit.target.z + orbit.radius * sinPhi * cosTheta;

    state.camera.position.set(camX, camY, camZ);
    state.camera.lookAt(orbit.target);
  }

  // ===========================================================================
  // LOOP ANIMASI & RENDER
  // ===========================================================================
  function updateAnimations(delta, elapsed) {
    var fanStatus = state.sensorStatuses.fan;
    var effectivePct = fanStatus === 'offline' ? 0 : state.fanSpeedPct;
    var targetRadPerSec = (effectivePct / 100) * 20.0;
    state.currentFanRadPerSec += (targetRadPerSec - state.currentFanRadPerSec) * Math.min(1, delta * 5);

    if (state.fanBladesGroup && Math.abs(state.currentFanRadPerSec) > 0.001) {
      state.fanBladesGroup.rotation.x += state.currentFanRadPerSec * delta;
    }

    var openRatio = Math.min(1, state.currentFanRadPerSec / 18.0);
    var louverAngle = openRatio * 1.25;
    for (var lv = 0; lv < state.fanLouvers.length; lv++) {
      state.fanLouvers[lv].rotation.z = louverAngle;
    }

    if (state.airflowPoints && state.airflowPositions) {
      state.airflowPoints.material.opacity = openRatio * 0.32;
      if (openRatio > 0.02) {
        var airSpeed = 0.6 + openRatio * 3.2;
        var posAttr = state.airflowPoints.geometry.attributes.position;
        for (var p = 0; p < posAttr.count; p++) {
          var px = posAttr.getX(p) + airSpeed * delta;
          if (px > 5.85) px = -5.85;
          posAttr.setX(p, px);
        }
        posAttr.needsUpdate = true;
      }
    }

    for (var i = 0; i < SENSOR_KEYS.length; i++) {
      var key = SENSOR_KEYS[i];
      var marker = state.markers[key];
      if (!marker) continue;

      if (state.camera) {
        marker.ringMesh.quaternion.copy(state.camera.quaternion);
      }

      var status = state.sensorStatuses[key] || 'unknown';
      var isHighlighted = state.highlightedSensor === key;
      var baseScale = isHighlighted ? 1.4 : 1.0;

      if (status === 'critical') {
        var pulseCrit = 0.5 + 0.5 * Math.sin(elapsed * 9.0 + i);
        marker.coreMesh.scale.setScalar(baseScale * (1.0 + 0.24 * pulseCrit));
        marker.ringMesh.scale.setScalar(baseScale * (1.05 + 0.45 * pulseCrit));
        marker.haloMesh.scale.setScalar(baseScale * (1.15 + 0.80 * pulseCrit));
        marker.haloMesh.material.opacity = 0.20 + 0.44 * pulseCrit;
        marker.coreMesh.material.emissiveIntensity = 0.85 + 0.75 * pulseCrit;
      } else if (status === 'warning') {
        var pulseWarn = 0.5 + 0.5 * Math.sin(elapsed * 4.8 + i);
        marker.coreMesh.scale.setScalar(baseScale * (1.0 + 0.14 * pulseWarn));
        marker.ringMesh.scale.setScalar(baseScale * (1.02 + 0.25 * pulseWarn));
        marker.haloMesh.scale.setScalar(baseScale * (1.05 + 0.48 * pulseWarn));
        marker.haloMesh.material.opacity = 0.18 + 0.30 * pulseWarn;
        marker.coreMesh.material.emissiveIntensity = 0.8 + 0.45 * pulseWarn;
      } else {
        marker.coreMesh.scale.setScalar(baseScale);
        marker.ringMesh.scale.setScalar(isHighlighted ? 1.55 : 1.0);
        marker.haloMesh.scale.setScalar(isHighlighted ? 1.65 : 1.0);
        marker.haloMesh.material.opacity = isHighlighted ? 0.42 : 0.22;
        marker.coreMesh.material.emissiveIntensity = isHighlighted ? 1.3 : 0.8;
      }
    }

    updateHens(delta, elapsed);
  }

  function animate() {
    state.rafId = global.requestAnimationFrame(animate);
    if (!state.renderer || !state.scene || !state.camera) return;

    var delta = Math.min(0.05, state.clock.getDelta());
    var elapsed = state.clock.elapsedTime;

    updateCameraTransform(delta);
    updateAnimations(delta, elapsed);

    state.renderer.render(state.scene, state.camera);

    for (var i = 0; i < state.frameCallbacks.length; i++) {
      try {
        state.frameCallbacks[i]({ delta: delta, elapsed: elapsed });
      } catch (err) {
        console.error('[Kandang_Ayam3D] Error pada callback onFrame:', err);
      }
    }
  }

  function disposePrevious() {
    if (state.rafId !== null) {
      global.cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    if (state.orbit.cleanupListeners) {
      state.orbit.cleanupListeners();
      state.orbit.cleanupListeners = null;
    }
    if (state.resizeObserver) {
      state.resizeObserver.disconnect();
      state.resizeObserver = null;
    }
    if (state.windowResizeHandler) {
      global.removeEventListener('resize', state.windowResizeHandler);
      state.windowResizeHandler = null;
    }
    if (state.envMapTexture) {
      state.envMapTexture.dispose();
      state.envMapTexture = null;
    }
    if (state.renderer && state.renderer.domElement && state.renderer.domElement.parentNode) {
      state.renderer.domElement.parentNode.removeChild(state.renderer.domElement);
    }
    if (state.renderer) {
      state.renderer.dispose();
      state.renderer = null;
    }
    state.initialized = false;
  }

  // ===========================================================================
  // API PUBLIK SESUAI KONTRAK BAGIAN 9
  // ===========================================================================
  var Kandang_Ayam3D = {
    init: function (containerEl) {
      if (!containerEl) {
        throw new Error('Kandang_Ayam3D.init membutuhkan containerEl yang valid.');
      }
      if (typeof THREE === 'undefined') {
        throw new Error('Three.js (global THREE) belum dimuat sebelum scene3d.js.');
      }

      disposePrevious();

      state.containerEl = containerEl;
      state.clock = new THREE.Clock();

      var computedPos = global.getComputedStyle(containerEl).position;
      if (computedPos === 'static') {
        containerEl.style.position = 'relative';
      }

      var scene = new THREE.Scene();
      state.scene = scene;

      var ambientLight = new THREE.AmbientLight(0xffffff, 0.32);
      scene.add(ambientLight);

      var hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x856d4d, 0.58);
      hemiLight.position.set(0, 10, 0);
      scene.add(hemiLight);

      var dirLight = new THREE.DirectionalLight(0xfff7ed, 0.95);
      dirLight.position.set(7.5, 13.5, 8.5);
      dirLight.castShadow = true;
      dirLight.shadow.mapSize.width = 2048;
      dirLight.shadow.mapSize.height = 2048;
      dirLight.shadow.camera.near = 2;
      dirLight.shadow.camera.far = 32;
      dirLight.shadow.camera.left = -8;
      dirLight.shadow.camera.right = 8;
      dirLight.shadow.camera.top = 6;
      dirLight.shadow.camera.bottom = -6;
      dirLight.shadow.bias = -0.0008;
      scene.add(dirLight);

      var fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.28);
      fillLight.position.set(-8, 6, -7);
      scene.add(fillLight);

      var width = Math.max(1, containerEl.clientWidth || 640);
      var height = Math.max(1, containerEl.clientHeight || 400);
      var camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 100);
      state.camera = camera;
      state.orbit.target = new THREE.Vector3(0, 1.2, 0);

      var renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance'
      });
      renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.04;

      state.envMapTexture = createProceduralEnvMap(renderer);
      if (state.envMapTexture) {
        scene.environment = state.envMapTexture;
      }

      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      containerEl.appendChild(renderer.domElement);
      state.renderer = renderer;

      var shadowTex = createSoftRadialTexture('rgba(15,23,42,0.52)', 'rgba(15,23,42,0)');
      buildCoopStructure(scene, shadowTex);
      buildEquipmentAndSensors(scene, shadowTex);
      buildLayerCages(scene, shadowTex);
      buildAirflowParticles(scene);
      buildAnchorMarkers(scene);

      for (var i = 0; i < SENSOR_KEYS.length; i++) {
        var k = SENSOR_KEYS[i];
        this.setSensorStatus(k, state.sensorStatuses[k]);
      }

      setupOrbitControls(renderer.domElement);
      updateCameraTransform(0.016);

      var self = this;
      if (typeof ResizeObserver !== 'undefined') {
        state.resizeObserver = new ResizeObserver(function () {
          self.resize();
        });
        state.resizeObserver.observe(containerEl);
      }
      state.windowResizeHandler = function () {
        self.resize();
      };
      global.addEventListener('resize', state.windowResizeHandler);

      state.initialized = true;
      self.resize();
      animate();
    },

    getAnchors: function () {
      var result = {};
      var container = state.containerEl;
      var camera = state.camera;

      if (!container || !camera) {
        for (var i = 0; i < SENSOR_KEYS.length; i++) {
          result[SENSOR_KEYS[i]] = { x: 0, y: 0, visible: false };
        }
        return result;
      }

      var width = container.clientWidth;
      var height = container.clientHeight;
      if (width <= 0 || height <= 0) {
        for (var j = 0; j < SENSOR_KEYS.length; j++) {
          result[SENSOR_KEYS[j]] = { x: 0, y: 0, visible: false };
        }
        return result;
      }

      camera.updateMatrixWorld();

      var worldVec = new THREE.Vector3();
      var camSpaceVec = new THREE.Vector3();

      for (var k = 0; k < SENSOR_KEYS.length; k++) {
        var key = SENSOR_KEYS[k];
        var coord = ANCHOR_COORDS[key];
        worldVec.set(coord.x, coord.y, coord.z);

        camSpaceVec.copy(worldVec).applyMatrix4(camera.matrixWorldInverse);
        var inFrontOfCamera = camSpaceVec.z < -camera.near;

        worldVec.project(camera);

        var px = (worldVec.x * 0.5 + 0.5) * width;
        var py = (-worldVec.y * 0.5 + 0.5) * height;

        var inViewport =
          inFrontOfCamera &&
          worldVec.z >= -1 &&
          worldVec.z <= 1 &&
          worldVec.x >= -1 &&
          worldVec.x <= 1 &&
          worldVec.y >= -1 &&
          worldVec.y <= 1;

        result[key] = {
          x: px,
          y: py,
          visible: Boolean(inViewport)
        };
      }

      return result;
    },

    onFrame: function (cb) {
      if (typeof cb === 'function' && state.frameCallbacks.indexOf(cb) === -1) {
        state.frameCallbacks.push(cb);
      }
    },

    setSensorStatus: function (sensorKey, status) {
      if (SENSOR_KEYS.indexOf(sensorKey) === -1) return;

      var normalizedStatus = STATUS_COLORS.hasOwnProperty(status) ? status : 'unknown';
      state.sensorStatuses[sensorKey] = normalizedStatus;

      var marker = state.markers[sensorKey];
      if (!marker) return;

      var hex = STATUS_COLORS[normalizedStatus];
      marker.coreMesh.material.color.setHex(hex);
      marker.coreMesh.material.emissive.setHex(hex);
      marker.ringMesh.material.color.setHex(hex);
      marker.haloMesh.material.color.setHex(hex);
    },

    setFanSpeed: function (pct) {
      var val = Number(pct);
      if (!isFinite(val)) val = 0;
      state.fanSpeedPct = Math.max(0, Math.min(100, val));
    },

    highlight: function (sensorKey) {
      if (!sensorKey || SENSOR_KEYS.indexOf(sensorKey) === -1) {
        state.highlightedSensor = null;
      } else {
        state.highlightedSensor = sensorKey;
      }
    },

    resize: function () {
      if (!state.containerEl || !state.renderer || !state.camera) return;
      var width = Math.max(1, state.containerEl.clientWidth);
      var height = Math.max(1, state.containerEl.clientHeight);

      state.camera.aspect = width / height;
      // layar potret (HP): lebarkan FOV vertikal agar lebar kandang tetap terlihat
      var REF_ASPECT = 1.5, BASE_FOV = 44;
      if (state.camera.aspect < REF_ASPECT) {
        var halfH = Math.tan(BASE_FOV * Math.PI / 360) * REF_ASPECT; // setengah lebar tampilan acuan
        state.camera.fov = Math.min(88, 2 * Math.atan(halfH / state.camera.aspect) * 180 / Math.PI);
      } else {
        state.camera.fov = BASE_FOV;
      }
      state.camera.updateProjectionMatrix();
      state.renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
      state.renderer.setSize(width, height, false);
    },

    getCageInfo: function () {
      return state.cageStats ? JSON.parse(JSON.stringify(state.cageStats)) : null;
    },

    // Helper pengembangan: atur kamera langsung (theta, phi, radius, target [x,y,z])
    _setView: function (v) {
      v = v || {};
      var o = state.orbit;
      if (isFinite(v.theta)) { o.theta = o.targetTheta = v.theta; }
      if (isFinite(v.phi)) { o.phi = o.targetPhi = v.phi; }
      if (isFinite(v.radius)) { o.radius = o.targetRadius = v.radius; }
      if (v.target && o.target) { o.target.set(v.target[0], v.target[1], v.target[2]); }
      updateCameraTransform(0.016);
    },

    _demo: function (intervalMs) {
      if (state.demoTimer !== null) {
        global.clearInterval(state.demoTimer);
        state.demoTimer = null;
      }

      if (intervalMs === false) {
        return;
      }

      var self = this;
      var pool = ['normal', 'normal', 'warning', 'critical', 'offline'];

      function randomizeOnce() {
        for (var i = 0; i < SENSOR_KEYS.length; i++) {
          var key = SENSOR_KEYS[i];
          var randStatus = pool[Math.floor(Math.random() * pool.length)];
          self.setSensorStatus(key, randStatus);
        }
        var fanStat = state.sensorStatuses.fan;
        var speed = fanStat === 'offline' ? 0 : Math.floor(25 + Math.random() * 76);
        self.setFanSpeed(speed);
      }

      randomizeOnce();
      state.demoTimer = global.setInterval(randomizeOnce, Number(intervalMs) || 2500);
    }
  };

  global.Kandang_Ayam3D = Kandang_Ayam3D;
})(window);
