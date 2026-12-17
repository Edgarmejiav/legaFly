import * as THREE from 'three';
import type { TransportMode } from '../types';

/**
 * Helper to create a smooth tapered axisymmetric body along +Z using LatheGeometry.
 * `profile` is an array of [radius, zPosition] pairs from tail to nose.
 */
function createLatheAlongZ(profile: Array<[number, number]>, segments = 24): THREE.BufferGeometry {
  const pts = profile.map(([r, z]) => new THREE.Vector2(r, z));
  const geo = new THREE.LatheGeometry(pts, segments);
  // LatheGeometry revolves around +Y; rotate +90deg around X so +Y becomes +Z (forward)
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper to extrude a 2D side silhouette (x = length along Z, y = height along Y)
 * symmetrically across the vehicle width (X axis) with smooth bevels.
 */
function createSideProfileBody(
  shape: THREE.Shape,
  width: number,
  bevel = 0.08
): THREE.BufferGeometry {
  const depth = Math.max(0.05, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 16,
  });
  // Center along extrusion axis (Z before rotation), then rotate -90deg around Y so shape X -> +Z
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds sculpted, high-craft 3D vehicle miniatures oriented with:
 *   +Z = forward nose direction
 *   +Y = dorsal up (away from globe surface)
 *   +X = starboard / right
 */
export function createVehicleMesh(
  mode: TransportMode,
  primaryHex: string,
  accentHex: string
): THREE.Group {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(primaryHex),
    roughness: 0.22,
    metalness: 0.14,
    emissive: new THREE.Color(primaryHex),
    emissiveIntensity: 0.24,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentHex),
    roughness: 0.3,
    metalness: 0.25,
    emissive: new THREE.Color(accentHex),
    emissiveIntensity: 0.14,
  });

  const glassMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#0F172A'),
    roughness: 0.08,
    metalness: 0.72,
  });

  const headlightMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#FEF9C3'),
  });

  const tailLightMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#EF4444'),
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#111318'),
    roughness: 0.85,
    metalness: 0.05,
  });

  if (mode === 'plane-jet' || mode === 'plane-jumbo') {
    const isJumbo = mode === 'plane-jumbo';
    const s = isJumbo ? 1.12 : 0.96;

    // Sculpted aerodynamic fuselage (smooth nose cone -> sleek cylinder -> tapered tail cone)
    const fuselageGeo = createLatheAlongZ(
      [
        [0.01, -1.95 * s],
        [0.14 * s, -1.65 * s],
        [0.27 * s, -1.05 * s],
        [0.32 * s, -0.35 * s],
        [0.33 * s, 0.75 * s],
        [0.30 * s, 1.28 * s],
        [0.22 * s, 1.62 * s],
        [0.10 * s, 1.88 * s],
        [0.01, 2.02 * s],
      ],
      22
    );
    const fuselage = new THREE.Mesh(fuselageGeo, bodyMat);
    group.add(fuselage);

    // Subtle upper deck fairing for Jumbo (747-inspired profile)
    if (isJumbo) {
      const humpGeo = new THREE.SphereGeometry(0.24 * s, 16, 12);
      humpGeo.scale(0.82, 0.65, 2.2);
      const hump = new THREE.Mesh(humpGeo, bodyMat);
      hump.position.set(0, 0.21 * s, 0.82 * s);
      group.add(hump);
    }

    // Sleek wrap-around cockpit windshield
    const cockpitGeo = new THREE.SphereGeometry(0.25 * s, 14, 10);
    cockpitGeo.scale(0.92, 0.42, 1.25);
    const cockpit = new THREE.Mesh(cockpitGeo, glassMat);
    cockpit.position.set(0, isJumbo ? 0.24 * s : 0.16 * s, 1.36 * s);
    group.add(cockpit);

    // Swept tapered wings (crisp airfoil silhouette)
    const span = isJumbo ? 2.35 * s : 1.92 * s;
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0.52 * s);
    wingShape.lineTo(0.32 * s, 0.46 * s);
    wingShape.lineTo(span, -0.58 * s);
    wingShape.lineTo(span, -0.78 * s);
    wingShape.lineTo(0.26 * s, -0.22 * s);
    wingShape.lineTo(0, -0.26 * s);
    wingShape.lineTo(-0.26 * s, -0.22 * s);
    wingShape.lineTo(-span, -0.78 * s);
    wingShape.lineTo(-span, -0.58 * s);
    wingShape.lineTo(-0.32 * s, 0.46 * s);
    wingShape.closePath();

    const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.06 * s,
      bevelEnabled: true,
      bevelThickness: 0.025 * s,
      bevelSize: 0.025 * s,
      bevelSegments: 2,
    });
    wingGeo.rotateX(-Math.PI / 2);
    const wings = new THREE.Mesh(wingGeo, bodyMat);
    wings.position.set(0, -0.06 * s, 0.12 * s);
    group.add(wings);

    // Upturned sleek winglets
    const wingletShape = new THREE.Shape();
    wingletShape.moveTo(0, 0);
    wingletShape.lineTo(0.2 * s, 0);
    wingletShape.lineTo(0.34 * s, 0.3 * s);
    wingletShape.lineTo(0.22 * s, 0.3 * s);
    wingletShape.closePath();
    const wingletGeo = new THREE.ExtrudeGeometry(wingletShape, {
      depth: 0.03 * s,
      bevelEnabled: false,
    });
    wingletGeo.rotateY(Math.PI / 2);
    for (const side of [-1, 1]) {
      const wl = new THREE.Mesh(wingletGeo, accentMat);
      wl.position.set(side * (span - 0.02 * s), -0.02 * s, -0.46 * s);
      wl.rotation.z = side * -0.22;
      group.add(wl);
    }

    // Swept horizontal tailplane
    const stabSpan = isJumbo ? 0.88 * s : 0.72 * s;
    const stabShape = new THREE.Shape();
    stabShape.moveTo(0, 0.2 * s);
    stabShape.lineTo(stabSpan, -0.28 * s);
    stabShape.lineTo(stabSpan, -0.44 * s);
    stabShape.lineTo(0, -0.16 * s);
    stabShape.lineTo(-stabSpan, -0.44 * s);
    stabShape.lineTo(-stabSpan, -0.28 * s);
    stabShape.closePath();
    const stabGeo = new THREE.ExtrudeGeometry(stabShape, {
      depth: 0.045 * s,
      bevelEnabled: true,
      bevelThickness: 0.015 * s,
      bevelSize: 0.015 * s,
      bevelSegments: 2,
    });
    stabGeo.rotateX(-Math.PI / 2);
    const stab = new THREE.Mesh(stabGeo, bodyMat);
    stab.position.set(0, 0.05 * s, -1.42 * s);
    group.add(stab);

    // Swept vertical tail fin
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(0.68 * s, 0);
    finShape.lineTo(0.06 * s, 0.86 * s);
    finShape.lineTo(-0.18 * s, 0.86 * s);
    finShape.closePath();
    const finGeo = createSideProfileBody(finShape, 0.07 * s, 0.02 * s);
    const fin = new THREE.Mesh(finGeo, accentMat);
    fin.position.set(0, 0.1 * s, -1.52 * s);
    group.add(fin);

    // Sculpted turbofan engine pods
    const engGeo = createLatheAlongZ(
      [
        [0.08 * s, -0.32 * s],
        [0.13 * s, -0.1 * s],
        [0.14 * s, 0.22 * s],
        [0.12 * s, 0.34 * s],
        [0.09 * s, 0.34 * s],
      ],
      14
    );
    const engPositions: Array<[number, number, number]> = isJumbo
      ? [
          [-1.38 * s, -0.16 * s, -0.15 * s],
          [-0.78 * s, -0.18 * s, 0.14 * s],
          [0.78 * s, -0.18 * s, 0.14 * s],
          [1.38 * s, -0.16 * s, -0.15 * s],
        ]
      : [
          [-0.72 * s, -0.17 * s, 0.12 * s],
          [0.72 * s, -0.17 * s, 0.12 * s],
        ];
    for (const [ex, ey, ez] of engPositions) {
      const eng = new THREE.Mesh(engGeo, accentMat);
      eng.position.set(ex, ey, ez);
      group.add(eng);
    }
  } else if (mode === 'car') {
    // Sleek sculpted fastback coupe silhouette (curved hood, sloped glasshouse, clean rear)
    const carShape = new THREE.Shape();
    carShape.moveTo(-1.15, 0.18);
    carShape.lineTo(1.18, 0.18);
    carShape.quadraticCurveTo(1.28, 0.22, 1.24, 0.42);
    carShape.quadraticCurveTo(1.05, 0.56, 0.58, 0.58);
    carShape.quadraticCurveTo(0.25, 0.92, -0.18, 0.94);
    carShape.quadraticCurveTo(-0.72, 0.92, -1.04, 0.62);
    carShape.quadraticCurveTo(-1.24, 0.54, -1.22, 0.32);
    carShape.closePath();

    const bodyGeo = createSideProfileBody(carShape, 1.06, 0.11);
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    group.add(body);

    // Tinted curved cabin greenhouse
    const cabinShape = new THREE.Shape();
    cabinShape.moveTo(-0.84, 0.58);
    cabinShape.lineTo(0.46, 0.58);
    cabinShape.quadraticCurveTo(0.18, 0.88, -0.18, 0.89);
    cabinShape.quadraticCurveTo(-0.62, 0.87, -0.84, 0.58);
    const cabinGeo = createSideProfileBody(cabinShape, 0.94, 0.05);
    const cabin = new THREE.Mesh(cabinGeo, glassMat);
    cabin.position.y = 0.02;
    group.add(cabin);

    // Crisp headlights & taillight bar
    const hlGeo = new THREE.BoxGeometry(0.24, 0.08, 0.06);
    for (const sx of [-0.34, 0.34]) {
      const hl = new THREE.Mesh(hlGeo, headlightMat);
      hl.position.set(sx, 0.42, 1.24);
      group.add(hl);
    }
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.08, 0.06), tailLightMat);
    tl.position.set(0, 0.48, -1.22);
    group.add(tl);

    // 4 sculpted wheels with rims
    const wheelGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.18, 16);
    wheelGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.2, 12);
    rimGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [
      [-0.5, 0.72],
      [0.5, 0.72],
      [-0.5, -0.68],
      [0.5, -0.68],
    ]) {
      const tire = new THREE.Mesh(wheelGeo, tireMat);
      tire.position.set(wx, 0.22, wz);
      group.add(tire);
      const rim = new THREE.Mesh(rimGeo, accentMat);
      rim.position.set(wx, 0.22, wz);
      group.add(rim);
    }
  } else if (mode === 'bus') {
    // Sleek modern touring coach with rounded aerodynamic front
    const busShape = new THREE.Shape();
    busShape.moveTo(-1.45, 0.22);
    busShape.lineTo(1.38, 0.22);
    busShape.quadraticCurveTo(1.56, 0.24, 1.56, 0.52);
    busShape.quadraticCurveTo(1.52, 1.06, 1.25, 1.12);
    busShape.lineTo(-1.35, 1.12);
    busShape.quadraticCurveTo(-1.52, 1.1, -1.52, 0.9);
    busShape.lineTo(-1.52, 0.32);
    busShape.closePath();

    const bodyGeo = createSideProfileBody(busShape, 1.04, 0.09);
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    group.add(body);

    // Panoramic dark tinted glass wrap
    const glassBand = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.36, 2.52), glassMat);
    glassBand.position.set(0, 0.82, 0.04);
    group.add(glassBand);

    const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.44, 0.12), glassMat);
    frontGlass.position.set(0, 0.8, 1.48);
    frontGlass.rotation.x = -0.14;
    group.add(frontGlass);

    // Roof AC pod
    const acPod = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 1.1), accentMat);
    acPod.position.set(0, 1.15, -0.1);
    group.add(acPod);

    // Headlights & wheels
    const hlGeo = new THREE.BoxGeometry(0.2, 0.08, 0.06);
    for (const sx of [-0.34, 0.34]) {
      const hl = new THREE.Mesh(hlGeo, headlightMat);
      hl.position.set(sx, 0.38, 1.55);
      group.add(hl);
    }

    const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.18, 16);
    wheelGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [
      [-0.48, 0.92],
      [0.48, 0.92],
      [-0.48, -0.88],
      [0.48, -0.88],
    ]) {
      const wheel = new THREE.Mesh(wheelGeo, tireMat);
      wheel.position.set(wx, 0.22, wz);
      group.add(wheel);
    }
  } else if (mode === 'train') {
    // Aerodynamic Shinkansen / TGV high-speed bullet train (sculpted nose, sleek curved roof, 2 articulated cars)
    const leadShape = new THREE.Shape();
    leadShape.moveTo(-0.92, 0.14);
    leadShape.lineTo(1.22, 0.14);
    leadShape.quadraticCurveTo(1.88, 0.16, 1.98, 0.34);
    leadShape.quadraticCurveTo(1.75, 0.68, 1.02, 0.84);
    leadShape.lineTo(-0.88, 0.84);
    leadShape.quadraticCurveTo(-0.98, 0.82, -0.98, 0.68);
    leadShape.lineTo(-0.98, 0.22);
    leadShape.closePath();

    const leadGeo = createSideProfileBody(leadShape, 0.82, 0.12);
    const leadCar = new THREE.Mesh(leadGeo, bodyMat);
    leadCar.position.set(0, 0, 0.45);
    group.add(leadCar);

    // Sleek cockpit visor & continuous window stripe on lead car (prominent from top-down angle too)
    const visorGeo = new THREE.SphereGeometry(0.36, 16, 12);
    visorGeo.scale(1.06, 0.45, 1.8);
    const visor = new THREE.Mesh(visorGeo, glassMat);
    visor.position.set(0, 0.72, 1.54);
    visor.rotation.x = 0.24;
    group.add(visor);

    // Sleek roof detail strips so the train reads unmistakably as a high-speed rail from above
    const roofStripLead = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 1.35), glassMat);
    roofStripLead.position.set(0, 0.94, 0.35);
    group.add(roofStripLead);

    const leadGlass = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.22, 1.75), glassMat);
    leadGlass.position.set(0, 0.58, 0.46);
    group.add(leadGlass);

    // Subtle accent stripe along lower skirt
    const accentStripe = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.08, 1.8), accentMat);
    accentStripe.position.set(0, 0.34, 0.46);
    group.add(accentStripe);

    // Articulated coupling bellows (clearly separates lead & second coach from top view)
    const coupler = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.72, 0.32), tireMat);
    coupler.position.set(0, 0.52, -0.62);
    group.add(coupler);

    // Second streamlined passenger car
    const coachShape = new THREE.Shape();
    coachShape.moveTo(-0.86, 0.14);
    coachShape.lineTo(0.86, 0.14);
    coachShape.quadraticCurveTo(0.94, 0.16, 0.94, 0.26);
    coachShape.lineTo(0.94, 0.72);
    coachShape.quadraticCurveTo(0.92, 0.84, 0.8, 0.84);
    coachShape.lineTo(-0.8, 0.84);
    coachShape.quadraticCurveTo(-0.94, 0.82, -0.94, 0.68);
    coachShape.lineTo(-0.94, 0.22);
    coachShape.closePath();

    const coachGeo = createSideProfileBody(coachShape, 0.82, 0.11);
    const coach = new THREE.Mesh(coachGeo, bodyMat);
    coach.position.set(0, 0, -1.62);
    group.add(coach);

    const roofStripCoach = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 1.35), glassMat);
    roofStripCoach.position.set(0, 0.94, -1.62);
    group.add(roofStripCoach);

    const coachGlass = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.22, 1.6), glassMat);
    coachGlass.position.set(0, 0.58, -1.62);
    group.add(coachGlass);

    const coachStripe = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.08, 1.62), accentMat);
    coachStripe.position.set(0, 0.34, -1.62);
    group.add(coachStripe);

    // Warm bullet nose headlight
    const noseLight = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.07, 0.08), headlightMat);
    noseLight.position.set(0, 0.34, 2.38);
    group.add(noseLight);
  } else if (mode === 'boat') {
    // Sleek modern superyacht / cruise vessel
    const hullShape = new THREE.Shape();
    hullShape.moveTo(0, 1.85);
    hullShape.bezierCurveTo(0.55, 1.35, 0.72, 0.4, 0.66, -1.45);
    hullShape.quadraticCurveTo(0.58, -1.62, 0, -1.62);
    hullShape.quadraticCurveTo(-0.58, -1.62, -0.66, -1.45);
    hullShape.bezierCurveTo(-0.72, 0.4, -0.55, 1.35, 0, 1.85);

    const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.34,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.06,
      bevelSegments: 3,
    });
    hullGeo.rotateX(-Math.PI / 2);
    const hull = new THREE.Mesh(hullGeo, bodyMat);
    hull.position.set(0, 0.06, 0);
    group.add(hull);

    // Sculpted tiered superstructure
    const deckShape = new THREE.Shape();
    deckShape.moveTo(-1.2, 0);
    deckShape.lineTo(0.95, 0);
    deckShape.quadraticCurveTo(0.7, 0.38, 0.32, 0.42);
    deckShape.lineTo(-1.05, 0.42);
    deckShape.quadraticCurveTo(-1.22, 0.4, -1.24, 0.18);
    deckShape.closePath();
    const deckGeo = createSideProfileBody(deckShape, 0.88, 0.07);
    const deck = new THREE.Mesh(deckGeo, accentMat);
    deck.position.set(0, 0.4, -0.1);
    group.add(deck);

    // Panoramic bridge glass
    const bridgeGeo = new THREE.BoxGeometry(0.84, 0.18, 1.25);
    const bridge = new THREE.Mesh(bridgeGeo, glassMat);
    bridge.position.set(0, 0.64, -0.05);
    group.add(bridge);

    // Upper flybridge deck + angled sleek mast/funnel
    const flybridge = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.16, 0.86), bodyMat);
    flybridge.position.set(0, 0.88, -0.25);
    group.add(flybridge);

    const funnelShape = new THREE.Shape();
    funnelShape.moveTo(-0.22, 0);
    funnelShape.lineTo(0.14, 0);
    funnelShape.lineTo(-0.02, 0.42);
    funnelShape.lineTo(-0.28, 0.42);
    funnelShape.closePath();
    const funnelGeo = createSideProfileBody(funnelShape, 0.24, 0.03);
    const funnel = new THREE.Mesh(funnelGeo, accentMat);
    funnel.position.set(0, 0.94, -0.45);
    group.add(funnel);
  }

  return group;
}
