/**
 * Modul B6: Visualisasi 3D Realistis Kandang Ayam Close House (Three.js r128 global THREE)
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
    chickens: [],          // daftar ayam multi-part & parameter perilaku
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
   * Membuat peta warna & bump map sekam padi (litter) lantai kandang
   */
  function createLitterTextures() {
    var size = 256;
    var colorCanvas = document.createElement('canvas');
    colorCanvas.width = size;
    colorCanvas.height = size;
    var cCtx = colorCanvas.getContext('2d');

    var bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    var bCtx = bumpCanvas.getContext('2d');

    cCtx.fillStyle = '#b99c72';
    cCtx.fillRect(0, 0, size, size);

    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);

    var huskColors = ['#cbb087', '#a6875c', '#d8c29d', '#94764c', '#c3a476'];
    for (var i = 0; i < 2400; i++) {
      var x = (i * 97 + Math.floor(i / 32) * 13) % size;
      var y = (i * 53 + Math.floor(i / 16) * 29) % size;
      var angle = ((i * 37) % 360) * (Math.PI / 180);
      var len = 3 + (i % 5);

      cCtx.save();
      cCtx.translate(x, y);
      cCtx.rotate(angle);
      cCtx.fillStyle = huskColors[i % huskColors.length];
      cCtx.fillRect(-len * 0.5, -0.8, len, 1.6);
      cCtx.restore();

      bCtx.save();
      bCtx.translate(x, y);
      bCtx.rotate(angle);
      var shade = 95 + (i % 135);
      bCtx.fillStyle = 'rgb(' + shade + ',' + shade + ',' + shade + ')';
      bCtx.fillRect(-len * 0.5, -0.9, len, 1.8);
      bCtx.restore();
    }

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

    // 2. Lantai sekam padi realistis (12 x 5 m pada y = 0)
    var litterTex = createLitterTextures();
    var floorGeo = new THREE.PlaneGeometry(11.92, 4.92);
    var floorMat = new THREE.MeshStandardMaterial({
      map: litterTex.map,
      bumpMap: litterTex.bumpMap,
      bumpScale: 0.025,
      roughness: 0.94,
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

    // 8. Lampu LED Kandang Gantung (4 titik terpasang di balok tengah y=2.97, z=0)
    var lampXs = [-4.2, -1.4, 1.4, 4.2];
    var bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      emissive: 0xfef08a,
      emissiveIntensity: 1.4,
      roughness: 0.2
    });
    for (var li = 0; li < lampXs.length; li++) {
      var lx = lampXs[li];

      var ceilingBox = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.075, 0.11),
        darkSteelMat
      );
      ceilingBox.position.set(lx, 2.96, 0);
      coopGroup.add(ceilingBox);

      var cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.28, 8), darkSteelMat);
      cord.position.set(lx, 2.80, 0);
      coopGroup.add(cord);

      var shade = new THREE.Mesh(
        new THREE.ConeGeometry(0.15, 0.08, 16, 1, true),
        steelMat
      );
      shade.position.set(lx, 2.66, 0);
      coopGroup.add(shade);

      var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), bulbMat);
      bulb.position.set(lx, 2.61, 0);
      coopGroup.add(bulb);
    }

    // 9. Jalur Pakan Otomatis (Pan Feeder Line) & Nipple Drinker Line (Layer 1 & 2 Terhubung)
    buildFeedingAndDrinkingLines(coopGroup, steelMat, darkSteelMat, shadowTex);

    scene.add(coopGroup);
  }

  /**
   * Membangun jalur tempat pakan bundar (pan feeder) & 2 jalur pipa minum (nipple drinker)
   * yang saling terhubung melalui pipa manifold melintang di kedua ujung + gantungan ke atap
   */
  function buildFeedingAndDrinkingLines(parent, steelMat, darkSteelMat, shadowTex) {
    var pvcWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.35,
      metalness: 0.05
    });
    var pvcFittingMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.35,
      metalness: 0.15
    });
    var panRedMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.45
    });
    var panYellowMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.45
    });

    // Jalur Pan Feeder utama di tengah (z = 0, x = -4.8 .. +4.8, y = 0.34)
    var feederPipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 9.6, 10),
      steelMat
    );
    feederPipe.rotation.z = Math.PI / 2;
    feederPipe.position.set(0, 0.34, 0);
    parent.add(feederPipe);

    var hangerXs = [-4.5, -1.5, 1.5, 4.5];
    for (var fhi = 0; fhi < hangerXs.length; fhi++) {
      var fhx = hangerXs[fhi];

      var fTopClamp = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, 0.09), darkSteelMat);
      fTopClamp.position.set(fhx, 2.96, 0);
      parent.add(fTopClamp);

      var fPulley = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.025, 12), panRedMat);
      fPulley.rotation.x = Math.PI / 2;
      fPulley.position.set(fhx, 2.90, 0);
      parent.add(fPulley);

      var fWire = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 2.56, 6), steelMat);
      fWire.position.set(fhx, 1.62, 0);
      parent.add(fWire);

      var fPipeClamp = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.05, 10), darkSteelMat);
      fPipeClamp.rotation.z = Math.PI / 2;
      fPipeClamp.position.set(fhx, 0.34, 0);
      parent.add(fPipeClamp);
    }

    var panCount = 9;
    for (var i = 0; i < panCount; i++) {
      var px = -4.2 + i * 1.05;
      var panGroup = new THREE.Group();
      panGroup.position.set(px, 0, 0);

      var dish = new THREE.Mesh(
        new THREE.CylinderGeometry(0.17, 0.13, 0.06, 16),
        panRedMat
      );
      dish.position.y = 0.05;
      dish.castShadow = true;
      dish.receiveShadow = true;
      panGroup.add(dish);

      var cone = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.11, 0.24, 14),
        panYellowMat
      );
      cone.position.y = 0.19;
      panGroup.add(cone);

      addContactShadow(panGroup, 0, 0, 0.22, 0.22, shadowTex, 0.35);
      parent.add(panGroup);
    }

    // -------------------------------------------------------------------------
    // Dua Jalur Pipa Minum Nipple Drinker (Layer 1: z = -1.05, Layer 2: z = +1.05)
    // Saling terhubung di kedua ujung lewat pipa manifold melintang pada y = 0.48
    // -------------------------------------------------------------------------
    var drinkZs = [-1.05, 1.05];
    var pipeLengthX = 9.74; // bentang x = -4.87 .. +4.87

    for (var dzIdx = 0; dzIdx < drinkZs.length; dzIdx++) {
      var dz = drinkZs[dzIdx];
      var waterPipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, pipeLengthX, 12),
        pvcWhiteMat
      );
      waterPipe.rotation.z = Math.PI / 2;
      waterPipe.position.set(0, 0.48, dz);
      waterPipe.castShadow = true;
      parent.add(waterPipe);

      // Kawat & katrol penggantung vertikal dari balok gantung atap (y = 2.97)
      for (var hi = 0; hi < hangerXs.length; hi++) {
        var sx = hangerXs[hi];

        var dTopClamp = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.075, 0.09), darkSteelMat);
        dTopClamp.position.set(sx, 2.96, dz);
        parent.add(dTopClamp);

        var dPulley = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.025, 12), panRedMat);
        dPulley.rotation.x = Math.PI / 2;
        dPulley.position.set(sx, 2.90, dz);
        parent.add(dPulley);

        var hanger = new THREE.Mesh(
          new THREE.CylinderGeometry(0.006, 0.006, 2.42, 6),
          steelMat
        );
        hanger.position.set(sx, 1.69, dz);
        parent.add(hanger);

        var dPipeClamp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.055, 0.055), panRedMat);
        dPipeClamp.position.set(sx, 0.48, dz);
        parent.add(dPipeClamp);
      }

      // Cangkir nipple merah kecil setiap 0.8 m
      for (var nx = -4.4; nx <= 4.4; nx += 0.8) {
        var cup = new THREE.Mesh(
          new THREE.CylinderGeometry(0.024, 0.016, 0.025, 10),
          panRedMat
        );
        cup.position.set(nx, 0.43, dz);
        parent.add(cup);
      }
    }

    // Pipa Header Penghubung (Manifold) antara Layer 1 (z = -1.05) & Layer 2 (z = +1.05)
    // Dipasang pada x = +4.85 (sisi suplai tangki) dan x = -4.85 (sisi loop penyeimbang)
    var headerXs = [-4.85, 4.85];
    for (var hxi = 0; hxi < headerXs.length; hxi++) {
      var hx = headerXs[hxi];

      // Pipa melintang horizontal z = -1.05 .. +1.05 pada y = 0.48 (di atas pan feeder y = 0.34)
      var crossHeader = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.024, 2.14, 12),
        pvcWhiteMat
      );
      crossHeader.rotation.x = Math.PI / 2;
      crossHeader.position.set(hx, 0.48, 0);
      crossHeader.castShadow = true;
      parent.add(crossHeader);

      // Sambungan siku (PVC elbow fitting) di pertemuan jalur 1 & jalur 2
      for (var ez = 0; ez < drinkZs.length; ez++) {
        var elbow = new THREE.Mesh(
          new THREE.SphereGeometry(0.036, 12, 10),
          pvcFittingMat
        );
        elbow.position.set(hx, 0.48, drinkZs[ez]);
        parent.add(elbow);
      }

      // Kawat penggantung tengah manifold (z = 0) agar terikat ke balok atap tengah y = 2.97
      var midClamp = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.065, 0.08), darkSteelMat);
      midClamp.position.set(hx, 2.96, 0);
      parent.add(midClamp);

      var midWire = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 2.48, 6), steelMat);
      midWire.position.set(hx, 1.72, 0);
      parent.add(midWire);

      var midTee = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.07, 10), pvcFittingMat);
      midTee.rotation.x = Math.PI / 2;
      midTee.position.set(hx, 0.48, 0);
      parent.add(midTee);
    }

    // Katup penguras (flush valve) di header ujung kiri (x = -4.85, z = 0)
    var flushValve = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.07, 0.07),
      panRedMat
    );
    flushValve.position.set(-4.85, 0.48, 0);
    parent.add(flushValve);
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

    // Pipa outlet PVC + katup + riser vertikal + Tee fitting ke jalur minum 1 (z = -1.05, y = 0.48)
    var wPipeOut = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.95, 10), pvcMat);
    wPipeOut.rotation.x = Math.PI / 2;
    wPipeOut.position.set(0, 0.32, 0.48);
    waterGroup.add(wPipeOut);

    var wPipeUp = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.18, 10), pvcMat);
    wPipeUp.position.set(0, 0.40, 0.95);
    waterGroup.add(wPipeUp);

    var wTeeJoint = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.10, 12),
      pvcFittingMat
    );
    wTeeJoint.rotation.z = Math.PI / 2;
    wTeeJoint.position.set(0, 0.48, 0.95);
    waterGroup.add(wTeeJoint);

    var wValve = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.06, 0.08),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 })
    );
    wValve.position.set(0, 0.32, 0.56);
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
      new THREE.CylinderGeometry(0.032, 0.032, 1.94, 10),
      standMat
    );
    augerPipe.rotation.x = Math.PI / 2;
    augerPipe.position.set(0, 0.34, 1.03);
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
  // PEMBANGUNAN ±26 AYAM BROILER MULTI-BAGIAN & PARTIKEL ALIRAN UDARA
  // ===========================================================================
  function buildChickens(scene, shadowTex) {
    state.chickens = [];
    var chickenCount = 26;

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

    var wingGeo = new THREE.SphereGeometry(0.075, 8, 8);
    wingGeo.scale(1.35, 0.75, 0.35);

    var headGeo = new THREE.SphereGeometry(0.056, 10, 10);
    headGeo.scale(1.1, 1.05, 0.95);

    var combGeo = new THREE.BoxGeometry(0.055, 0.036, 0.014);
    var wattleGeo = new THREE.SphereGeometry(0.016, 6, 6);
    var beakGeo = new THREE.ConeGeometry(0.018, 0.048, 6);
    var legGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.09, 6);

    var featherMat = new THREE.MeshStandardMaterial({
      color: 0xfefce8,
      roughness: 0.78,
      metalness: 0.0
    });
    var wingMat = new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      roughness: 0.82
    });
    var combMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.45
    });
    var beakLegMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.5
    });

    var obstacles = [
      { x:  4.0, z: -2.0, r: 0.80 },
      { x:  1.5, z: -2.0, r: 0.80 },
      { x: -4.5, z: -2.0, r: 0.75 },
      { x: -3.0, z:  1.8, r: 0.35 }
    ];

    function isClear(x, z) {
      for (var k = 0; k < obstacles.length; k++) {
        var dx = x - obstacles[k].x;
        var dz = z - obstacles[k].z;
        if (dx * dx + dz * dz < obstacles[k].r * obstacles[k].r) return false;
      }
      return true;
    }

    function pseudoPoint(seed) {
      var x = (((seed * 9301 + 49297) % 233280) / 233280) * 10.4 - 5.2;
      var z = (((seed * 4253 + 17321) % 233280) / 233280) * 3.8 - 1.9;
      if (!isClear(x, z)) {
        z = z < 0 ? Math.abs(z) * 0.65 : z;
      }
      return { x: x, z: z };
    }

    for (var i = 0; i < chickenCount; i++) {
      var root = new THREE.Group();
      addContactShadow(root, 0, 0, 0.18, 0.15, shadowTex, 0.34);

      var rig = new THREE.Group();
      root.add(rig);

      var body = new THREE.Mesh(bodyGeo, featherMat);
      body.position.set(0, 0.145, 0);
      body.castShadow = true;
      rig.add(body);

      var wingL = new THREE.Mesh(wingGeo, wingMat);
      wingL.position.set(-0.01, 0.15, 0.105);
      rig.add(wingL);

      var wingR = new THREE.Mesh(wingGeo, wingMat);
      wingR.position.set(-0.01, 0.15, -0.105);
      rig.add(wingR);

      var headGroup = new THREE.Group();
      headGroup.position.set(0.13, 0.21, 0);

      var head = new THREE.Mesh(headGeo, featherMat);
      headGroup.add(head);

      var comb = new THREE.Mesh(combGeo, combMat);
      comb.position.set(0.0, 0.062, 0);
      headGroup.add(comb);

      var wattle = new THREE.Mesh(wattleGeo, combMat);
      wattle.position.set(0.032, -0.048, 0);
      headGroup.add(wattle);

      var beak = new THREE.Mesh(beakGeo, beakLegMat);
      beak.rotation.z = -Math.PI / 2;
      beak.position.set(0.072, -0.006, 0);
      headGroup.add(beak);

      rig.add(headGroup);

      var legL = new THREE.Mesh(legGeo, beakLegMat);
      legL.position.set(0.01, 0.045, 0.042);
      rig.add(legL);

      var legR = new THREE.Mesh(legGeo, beakLegMat);
      legR.position.set(0.01, 0.045, -0.042);
      rig.add(legR);

      var p0 = pseudoPoint(i + 1);
      var p1 = pseudoPoint(i + 41);
      root.position.set(p0.x, 0, p0.z);
      root.rotation.y = Math.atan2(-(p1.z - p0.z), p1.x - p0.x);

      scene.add(root);

      state.chickens.push({
        root: root,
        rig: rig,
        headGroup: headGroup,
        targetX: p1.x,
        targetZ: p1.z,
        speed: 0.20 + (i % 5) * 0.04,
        phase: i * 1.15,
        pauseTimer: (i % 4) * 0.7
      });
    }
  }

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
        metalness: 0.1
      });
      var coreMesh = new THREE.Mesh(coreGeo, coreMat);
      group.add(coreMesh);

      var ringMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.75
      });
      var ringMesh = new THREE.Mesh(ringGeo, ringMat);
      group.add(ringMesh);

      var haloMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.24,
        depthWrite: false
      });
      var haloMesh = new THREE.Mesh(haloGeo, haloMat);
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

    for (var c = 0; c < state.chickens.length; c++) {
      var ch = state.chickens[c];
      if (ch.pauseTimer > 0) {
        ch.pauseTimer -= delta;
        ch.rig.rotation.x = 0;
        var peck = Math.max(0, Math.sin(elapsed * 8.5 + ch.phase));
        ch.headGroup.rotation.z = -peck * 0.45;
        ch.headGroup.position.y = 0.21 - peck * 0.04;
        continue;
      }

      ch.headGroup.rotation.z = Math.sin(elapsed * 11 + ch.phase) * 0.08;
      ch.headGroup.position.y = 0.21;

      var dx = ch.targetX - ch.root.position.x;
      var dz = ch.targetZ - ch.root.position.z;
      var dist = Math.sqrt(dx * dx + dz * dz);

      if (dist < 0.14) {
        ch.targetX = (Math.random() * 10.2) - 5.1;
        ch.targetZ = (Math.random() * 3.6) - 1.8;
        if (ch.targetZ < -1.15 && (ch.targetX > 0.6 || ch.targetX < -3.6)) {
          ch.targetZ = 0.35 + Math.random() * 1.4;
        }
        ch.pauseTimer = 0.9 + Math.random() * 2.4;
      } else {
        var desiredYaw = Math.atan2(-dz, dx);
        var diffYaw = desiredYaw - ch.root.rotation.y;
        while (diffYaw > Math.PI) diffYaw -= Math.PI * 2;
        while (diffYaw < -Math.PI) diffYaw += Math.PI * 2;
        ch.root.rotation.y += diffYaw * Math.min(1, delta * 4.2);

        var step = Math.min(dist, ch.speed * delta);
        ch.root.position.x += (dx / dist) * step;
        ch.root.position.z += (dz / dist) * step;
        ch.rig.rotation.x = Math.sin(elapsed * 12 + ch.phase) * 0.07;
        ch.rig.position.y = Math.abs(Math.sin(elapsed * 12 + ch.phase)) * 0.012;
      }
    }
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
      dirLight.shadow.mapSize.width = 1024;
      dirLight.shadow.mapSize.height = 1024;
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
      buildChickens(scene, shadowTex);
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