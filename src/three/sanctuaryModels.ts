import * as THREE from 'three';
import type { SanctuaryMaterials } from './materials';

export type InspectableId = 'desk' | 'journal' | 'teaset' | 'lantern' | 'bonsai' | 'pond';

export interface InspectableMeta {
  id: InspectableId;
  title: string;
  subtitle: string;
  cameraPos: [number, number, number];
  targetPos: [number, number, number];
}

export const INSPECTABLE_INFO: Record<InspectableId, InspectableMeta> = {
  desk: {
    id: 'desk',
    title: 'Bàn Viết Gỗ Sồi Ven Hồ',
    subtitle: 'Mặt gỗ sồi bo cạnh thủ công đặt trên sàn gỗ mộc hướng ra mặt hồ yên ả.',
    cameraPos: [2.4, 2.05, 3.2],
    targetPos: [0, 0.85, 0],
  },
  journal: {
    id: 'journal',
    title: 'Sổ Tay Da & Bút Máy',
    subtitle: 'Trang giấy kẻ dòng mở sẵn cùng lọ mực thủy tinh và dải ruy-băng đánh dấu.',
    cameraPos: [0.42, 1.62, 1.38],
    targetPos: [-0.26, 0.96, 0.08],
  },
  teaset: {
    id: 'teaset',
    title: 'Bộ Ấm Trà Gốm Men Ngọc',
    subtitle: 'Ấm trà gốm bóng đặt trên khay gỗ mộc, tỏa hơi ấm nhẹ bên tách trà chiều.',
    cameraPos: [1.35, 1.56, 1.35],
    targetPos: [0.48, 0.96, -0.04],
  },
  lantern: {
    id: 'lantern',
    title: 'Đèn Bàn Giấy Dó & Đồng Thau',
    subtitle: 'Khung đồng mảnh ôm lấy chụp giấy dó dệt sợi, hắt ánh sáng vàng dịu ấm áp.',
    cameraPos: [-0.25, 1.72, 1.48],
    targetPos: [-0.88, 1.15, -0.26],
  },
  bonsai: {
    id: 'bonsai',
    title: 'Cây Tùng Bonsai & Đèn Đá Vườn',
    subtitle: 'Tán thông uốn lượn bên chiếc đèn đá rêu phong tạo nhịp cân bằng tĩnh tại.',
    cameraPos: [-1.45, 2.15, 2.45],
    targetPos: [-2.65, 1.05, -0.85],
  },
  pond: {
    id: 'pond',
    title: 'Hồ Sen Tĩnh Lặng',
    subtitle: 'Gợn sóng nhẹ trôi giữa lá sen xanh và ánh đom đóm khi trời chuyển tối.',
    cameraPos: [3.2, 2.45, 3.8],
    targetPos: [1.5, 0.15, -2.2],
  },
};

export interface SanctuaryAnimatedHandles {
  fireflyInstanced: THREE.InstancedMesh;
  fireflySeeds: Array<{ x: number; y: number; z: number; phase: number; speed: number }>;
  reedInstanced: THREE.InstancedMesh;
  reedSeeds: Array<{ x: number; z: number; height: number; rotY: number; phase: number }>;
  steamWisps: THREE.Mesh[];
  deskLanternLight: THREE.PointLight;
  stoneLanternLight: THREE.PointLight;
  dispose: () => void;
}

const DECK_TOP_Y = 0.24;

function createRoundedRectShape(width: number, height: number, radius: number): THREE.Shape {
  const shape = new THREE.Shape();
  const hw = width / 2;
  const hh = height / 2;
  const r = Math.min(radius, hw * 0.45, hh * 0.45);
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return shape;
}

function tagInspectable(group: THREE.Object3D, inspectId: InspectableId): void {
  group.userData.inspectId = inspectId;
  group.traverse((child) => {
    child.userData.inspectId = inspectId;
  });
}

function addContactShadow(
  parent: THREE.Group,
  material: THREE.MeshBasicMaterial,
  width: number,
  depth: number,
  yOffset = 0.004
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(width, depth);
  const mesh = new THREE.Mesh(geo, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = yOffset;
  mesh.renderOrder = 1;
  parent.add(mesh);
  return mesh;
}

function buildPavilionDeck(mats: SanctuaryMaterials): THREE.Group {
  const deckGroup = new THREE.Group();
  deckGroup.name = 'PavilionDeck';

  // Stone foundation pad sitting flush on terrain y = 0
  const stonePlinthGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(4.8, 3.6, 0.16), {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  stonePlinthGeo.rotateX(Math.PI / 2);
  const stonePlinth = new THREE.Mesh(stonePlinthGeo, mats.stoneCarved);
  stonePlinth.position.y = 0.14;
  stonePlinth.receiveShadow = true;
  stonePlinth.castShadow = true;
  deckGroup.add(stonePlinth);

  // Individual chamfered wooden planks across deck
  const plankCount = 14;
  const plankWidth = 4.55;
  const plankDepth = 0.21;
  const plankGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(plankWidth, plankDepth, 0.015), {
    depth: 0.065,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  plankGeo.rotateX(Math.PI / 2);

  for (let i = 0; i < plankCount; i++) {
    const plank = new THREE.Mesh(plankGeo, mats.oakWood);
    const z = -1.52 + i * 0.234;
    plank.position.set(0, DECK_TOP_Y, z);
    plank.receiveShadow = true;
    plank.castShadow = true;
    deckGroup.add(plank);
  }

  // Timber perimeter rim beams + 4 corner low posts
  const postGeo = new THREE.CylinderGeometry(0.068, 0.078, 0.72, 12);
  const postCapGeo = new THREE.CylinderGeometry(0.088, 0.088, 0.032, 12);
  const postPositions: Array<[number, number]> = [
    [-2.18, -1.62],
    [2.18, -1.62],
    [-2.18, 1.62],
    [2.18, 1.62],
  ];
  for (const [px, pz] of postPositions) {
    const post = new THREE.Mesh(postGeo, mats.darkWalnut);
    post.position.set(px, DECK_TOP_Y + 0.36, pz);
    post.castShadow = true;
    post.receiveShadow = true;
    deckGroup.add(post);

    const brassCap = new THREE.Mesh(postCapGeo, mats.brass);
    brassCap.position.set(px, DECK_TOP_Y + 0.73, pz);
    brassCap.castShadow = true;
    deckGroup.add(brassCap);
  }

  // Low back railing along -Z & left side (-X) leaving front/lake side open
  const backRailGeo = new THREE.BoxGeometry(4.36, 0.055, 0.06);
  const backRailTop = new THREE.Mesh(backRailGeo, mats.darkWalnut);
  backRailTop.position.set(0, DECK_TOP_Y + 0.6, -1.62);
  backRailTop.castShadow = true;
  deckGroup.add(backRailTop);

  const backRailMid = new THREE.Mesh(new THREE.BoxGeometry(4.36, 0.035, 0.04), mats.oakWood);
  backRailMid.position.set(0, DECK_TOP_Y + 0.34, -1.62);
  backRailMid.castShadow = true;
  deckGroup.add(backRailMid);

  const sideRailTop = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.055, 3.24), mats.darkWalnut);
  sideRailTop.position.set(-2.18, DECK_TOP_Y + 0.6, 0);
  sideRailTop.castShadow = true;
  deckGroup.add(sideRailTop);

  // Soft perimeter contact shadow under stone plinth on meadow ground
  addContactShadow(deckGroup, mats.contactShadow, 5.4, 4.2, 0.008);

  return deckGroup;
}

function buildWritingDeskAndBench(mats: SanctuaryMaterials): THREE.Group {
  const deskGroup = new THREE.Group();
  deskGroup.name = 'WritingDesk';

  // Beveled oak tabletop at y = 0.74 (relative to group origin at DECK_TOP_Y)
  const topGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(2.26, 1.08, 0.06), {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 3,
  });
  topGeo.rotateX(Math.PI / 2);
  const tabletop = new THREE.Mesh(topGeo, mats.oakWood);
  tabletop.position.set(0, 0.74, 0);
  tabletop.castShadow = true;
  tabletop.receiveShadow = true;
  deskGroup.add(tabletop);

  // Apron frame beneath tabletop
  const apronLongGeo = new THREE.BoxGeometry(1.94, 0.075, 0.036);
  for (const zOff of [-0.41, 0.41]) {
    const apron = new THREE.Mesh(apronLongGeo, mats.darkWalnut);
    apron.position.set(0, 0.645, zOff);
    apron.castShadow = true;
    deskGroup.add(apron);
  }
  const apronShortGeo = new THREE.BoxGeometry(0.036, 0.075, 0.82);
  for (const xOff of [-0.95, 0.95]) {
    const apron = new THREE.Mesh(apronShortGeo, mats.darkWalnut);
    apron.position.set(xOff, 0.645, 0);
    apron.castShadow = true;
    deskGroup.add(apron);
  }

  // Four tapered wooden legs with brass foot ferrules
  const legGeo = new THREE.CylinderGeometry(0.036, 0.024, 0.64, 12);
  const ferruleGeo = new THREE.CylinderGeometry(0.026, 0.025, 0.055, 12);
  const legCoords: Array<[number, number]> = [
    [-0.95, -0.41],
    [0.95, -0.41],
    [-0.95, 0.41],
    [0.95, 0.41],
  ];
  for (const [lx, lz] of legCoords) {
    const leg = new THREE.Mesh(legGeo, mats.darkWalnut);
    leg.position.set(lx, 0.36, lz);
    leg.castShadow = true;
    leg.receiveShadow = true;
    deskGroup.add(leg);

    const ferrule = new THREE.Mesh(ferruleGeo, mats.brass);
    ferrule.position.set(lx, 0.028, lz);
    ferrule.castShadow = true;
    deskGroup.add(ferrule);
  }

  // Lower stretcher bars connecting legs
  const stretcherSideGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.82, 8);
  stretcherSideGeo.rotateX(Math.PI / 2);
  for (const xOff of [-0.95, 0.95]) {
    const s = new THREE.Mesh(stretcherSideGeo, mats.darkWalnut);
    s.position.set(xOff, 0.16, 0);
    s.castShadow = true;
    deskGroup.add(s);
  }
  const stretcherCenterGeo = new THREE.CylinderGeometry(0.016, 0.016, 1.9, 8);
  stretcherCenterGeo.rotateZ(Math.PI / 2);
  const centerStretcher = new THREE.Mesh(stretcherCenterGeo, mats.darkWalnut);
  centerStretcher.position.set(0, 0.16, 0);
  centerStretcher.castShadow = true;
  deskGroup.add(centerStretcher);

  // Brass corner inlays on tabletop edges
  const cornerGeo = new THREE.BoxGeometry(0.075, 0.018, 0.075);
  for (const [cx, cz] of [
    [-1.08, -0.49],
    [1.08, -0.49],
    [-1.08, 0.49],
    [1.08, 0.49],
  ]) {
    const inlay = new THREE.Mesh(cornerGeo, mats.brass);
    inlay.position.set(cx, 0.745, cz);
    deskGroup.add(inlay);
  }

  // Matching wooden bench tucked in front (+Z side)
  const benchGroup = new THREE.Group();
  benchGroup.position.set(0, 0, 0.88);
  const seatGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(1.38, 0.4, 0.045), {
    depth: 0.042,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  seatGeo.rotateX(Math.PI / 2);
  const seat = new THREE.Mesh(seatGeo, mats.oakWood);
  seat.position.y = 0.44;
  seat.castShadow = true;
  seat.receiveShadow = true;
  benchGroup.add(seat);

  const benchLegGeo = new THREE.CylinderGeometry(0.028, 0.02, 0.41, 10);
  for (const [bx, bz] of [
    [-0.54, -0.13],
    [0.54, -0.13],
    [-0.54, 0.13],
    [0.54, 0.13],
  ]) {
    const bLeg = new THREE.Mesh(benchLegGeo, mats.darkWalnut);
    bLeg.position.set(bx, 0.205, bz);
    bLeg.castShadow = true;
    benchGroup.add(bLeg);
  }
  addContactShadow(benchGroup, mats.contactShadow, 1.5, 0.56, 0.004);
  deskGroup.add(benchGroup);

  addContactShadow(deskGroup, mats.contactShadow, 2.45, 1.25, 0.004);
  tagInspectable(deskGroup, 'desk');
  return deskGroup;
}

function buildJournalAndPen(mats: SanctuaryMaterials): THREE.Group {
  const journalGroup = new THREE.Group();
  journalGroup.name = 'OpenJournal';

  // Open leather cover base
  const coverLeft = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.014, 0.44), mats.leatherCover);
  coverLeft.position.set(-0.166, 0.007, 0);
  coverLeft.rotation.z = -0.025;
  coverLeft.castShadow = true;
  coverLeft.receiveShadow = true;
  journalGroup.add(coverLeft);

  const coverRight = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.014, 0.44), mats.leatherCover);
  coverRight.position.set(0.166, 0.007, 0);
  coverRight.rotation.z = 0.025;
  coverRight.castShadow = true;
  coverRight.receiveShadow = true;
  journalGroup.add(coverRight);

  const spine = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.016, 0.44, 12),
    mats.leatherCover
  );
  spine.rotation.x = Math.PI / 2;
  spine.position.set(0, 0.01, 0);
  journalGroup.add(spine);

  // Left & right slightly arched paper page stacks
  const pageLeft = new THREE.Mesh(new THREE.BoxGeometry(0.285, 0.024, 0.4), mats.journalPage);
  pageLeft.position.set(-0.155, 0.024, 0);
  pageLeft.rotation.z = -0.04;
  pageLeft.castShadow = true;
  pageLeft.receiveShadow = true;
  journalGroup.add(pageLeft);

  const pageRight = new THREE.Mesh(new THREE.BoxGeometry(0.285, 0.024, 0.4), mats.journalPage);
  pageRight.position.set(0.155, 0.024, 0);
  pageRight.rotation.z = 0.04;
  pageRight.castShadow = true;
  pageRight.receiveShadow = true;
  journalGroup.add(pageRight);

  // Woven bookmark ribbon draped out of bottom edge
  const ribbonCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.005, 0.037, -0.05),
    new THREE.Vector3(0.02, 0.036, 0.12),
    new THREE.Vector3(0.04, 0.018, 0.24),
    new THREE.Vector3(0.065, 0.006, 0.31),
  ]);
  const ribbonGeo = new THREE.TubeGeometry(ribbonCurve, 16, 0.006, 6, false);
  const ribbon = new THREE.Mesh(ribbonGeo, mats.bookmarkRibbon);
  ribbon.castShadow = true;
  journalGroup.add(ribbon);

  // Inkwell (LatheGeometry ceramic pot + brass cap)
  const inkPts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.036, 0),
    new THREE.Vector2(0.042, 0.022),
    new THREE.Vector2(0.034, 0.048),
    new THREE.Vector2(0.021, 0.058),
    new THREE.Vector2(0.021, 0.072),
    new THREE.Vector2(0, 0.072),
  ];
  const inkwell = new THREE.Mesh(new THREE.LatheGeometry(inkPts, 20), mats.celadonCeramic);
  inkwell.position.set(0.39, 0, -0.14);
  inkwell.castShadow = true;
  journalGroup.add(inkwell);

  const inkCap = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.018, 16), mats.brass);
  inkCap.position.set(0.39, 0.078, -0.14);
  inkCap.castShadow = true;
  journalGroup.add(inkCap);

  // Turned Fountain Pen resting beside journal
  const penGroup = new THREE.Group();
  const penPoints = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.006, 0.018),
    new THREE.Vector2(0.011, 0.042),
    new THREE.Vector2(0.012, 0.14),
    new THREE.Vector2(0.0085, 0.21),
    new THREE.Vector2(0, 0.216),
  ];
  const penBody = new THREE.Mesh(new THREE.LatheGeometry(penPoints, 14), mats.darkWalnut);
  penBody.rotation.x = Math.PI / 2;
  penBody.castShadow = true;
  penGroup.add(penBody);

  const penBand = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0125, 0.012, 14), mats.brass);
  penBand.rotation.x = Math.PI / 2;
  penBand.position.z = 0.055;
  penGroup.add(penBand);

  const penNib = new THREE.Mesh(new THREE.ConeGeometry(0.0055, 0.024, 8), mats.brass);
  penNib.rotation.x = -Math.PI / 2;
  penNib.position.z = -0.01;
  penGroup.add(penNib);

  penGroup.position.set(0.35, 0.013, 0.02);
  penGroup.rotation.y = -0.35;
  journalGroup.add(penGroup);

  addContactShadow(journalGroup, mats.contactShadow, 0.72, 0.56, 0.002);
  tagInspectable(journalGroup, 'journal');
  return journalGroup;
}

function buildTeaSet(mats: SanctuaryMaterials): {
  group: THREE.Group;
  steamWisps: THREE.Mesh[];
} {
  const teaGroup = new THREE.Group();
  teaGroup.name = 'PorcelainTeaSet';

  // Beveled timber tea tray
  const trayGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(0.56, 0.4, 0.04), {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 2,
  });
  trayGeo.rotateX(Math.PI / 2);
  const tray = new THREE.Mesh(trayGeo, mats.darkWalnut);
  tray.position.y = 0.022;
  tray.castShadow = true;
  tray.receiveShadow = true;
  teaGroup.add(tray);

  // Teapot Lathe body
  const potProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.068, 0),
    new THREE.Vector2(0.098, 0.042),
    new THREE.Vector2(0.104, 0.088),
    new THREE.Vector2(0.086, 0.132),
    new THREE.Vector2(0.052, 0.155),
    new THREE.Vector2(0.056, 0.166),
    new THREE.Vector2(0.045, 0.166),
    new THREE.Vector2(0.045, 0.145),
    new THREE.Vector2(0, 0.145),
  ];
  const teapot = new THREE.Group();
  teapot.position.set(-0.075, 0.024, -0.02);

  const potBody = new THREE.Mesh(new THREE.LatheGeometry(potProfile, 28), mats.celadonCeramic);
  potBody.castShadow = true;
  potBody.receiveShadow = true;
  teapot.add(potBody);

  // Curved spout via TubeGeometry
  const spoutCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.078, 0.055, 0),
    new THREE.Vector3(0.125, 0.085, 0),
    new THREE.Vector3(0.145, 0.136, 0),
    new THREE.Vector3(0.158, 0.152, 0),
  ]);
  const spout = new THREE.Mesh(new THREE.TubeGeometry(spoutCurve, 16, 0.014, 10, false), mats.celadonCeramic);
  spout.castShadow = true;
  teapot.add(spout);

  // Arched handle via TubeGeometry
  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.08, 0.125, 0),
    new THREE.Vector3(-0.145, 0.132, 0),
    new THREE.Vector3(-0.148, 0.068, 0),
    new THREE.Vector3(-0.085, 0.048, 0),
  ]);
  const handle = new THREE.Mesh(
    new THREE.TubeGeometry(handleCurve, 18, 0.012, 10, false),
    mats.celadonCeramic
  );
  handle.castShadow = true;
  teapot.add(handle);

  // Lid & brass finial knob
  const lidGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0, 0.022),
      new THREE.Vector2(0.052, 0.008),
      new THREE.Vector2(0.054, 0),
      new THREE.Vector2(0, 0),
    ],
    24
  );
  const lid = new THREE.Mesh(lidGeo, mats.celadonCeramic);
  lid.position.y = 0.165;
  lid.castShadow = true;
  teapot.add(lid);

  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.015, 14, 12), mats.brass);
  finial.position.y = 0.194;
  finial.castShadow = true;
  teapot.add(finial);

  teaGroup.add(teapot);

  // Two glazed teacups with warm amber tea inside
  const cupProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.024, 0),
    new THREE.Vector2(0.038, 0.025),
    new THREE.Vector2(0.042, 0.055),
    new THREE.Vector2(0.036, 0.055),
    new THREE.Vector2(0.032, 0.024),
    new THREE.Vector2(0, 0.012),
  ];
  const cupGeo = new THREE.LatheGeometry(cupProfile, 22);
  const teaDiskGeo = new THREE.CircleGeometry(0.033, 20);
  teaDiskGeo.rotateX(-Math.PI / 2);

  const steamWisps: THREE.Mesh[] = [];
  const steamGeo = new THREE.SphereGeometry(0.016, 10, 8);

  const cupOffsets: Array<[number, number]> = [
    [0.145, 0.07],
    [0.145, -0.07],
  ];
  for (let i = 0; i < cupOffsets.length; i++) {
    const [cx, cz] = cupOffsets[i];
    const cup = new THREE.Mesh(cupGeo, mats.celadonCeramic);
    cup.position.set(cx, 0.024, cz);
    cup.castShadow = true;
    cup.receiveShadow = true;
    teaGroup.add(cup);

    const tea = new THREE.Mesh(teaDiskGeo, mats.teaLiquid);
    tea.position.set(cx, 0.068, cz);
    teaGroup.add(tea);

    // Subtle rising steam spheres
    for (let s = 0; s < 2; s++) {
      const steamMat = new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      });
      const wisp = new THREE.Mesh(steamGeo, steamMat);
      wisp.position.set(cx, 0.095 + s * 0.045, cz);
      wisp.userData.baseX = cx;
      wisp.userData.baseZ = cz;
      wisp.userData.phase = i * 1.9 + s * 2.4;
      teaGroup.add(wisp);
      steamWisps.push(wisp);
    }
  }

  addContactShadow(teaGroup, mats.contactShadow, 0.62, 0.46, 0.002);
  tagInspectable(teaGroup, 'teaset');
  return { group: teaGroup, steamWisps };
}

function buildDeskLantern(mats: SanctuaryMaterials): {
  group: THREE.Group;
  pointLight: THREE.PointLight;
} {
  const lanternGroup = new THREE.Group();
  lanternGroup.name = 'DeskLantern';

  // Turned walnut base
  const baseProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.095, 0),
    new THREE.Vector2(0.102, 0.018),
    new THREE.Vector2(0.082, 0.036),
    new THREE.Vector2(0.072, 0.046),
    new THREE.Vector2(0, 0.046),
  ];
  const base = new THREE.Mesh(new THREE.LatheGeometry(baseProfile, 24), mats.darkWalnut);
  base.castShadow = true;
  base.receiveShadow = true;
  lanternGroup.add(base);

  // Brass neck ring
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.08, 0.014, 24), mats.brass);
  neck.position.y = 0.052;
  neck.castShadow = true;
  lanternGroup.add(neck);

  // Translucent rice paper shade
  const shadeGeo = new THREE.CylinderGeometry(0.075, 0.088, 0.28, 24, 1, true);
  const shade = new THREE.Mesh(shadeGeo, mats.ricePaperShade);
  shade.position.y = 0.195;
  lanternGroup.add(shade);

  // Inner warm filament bulb glow
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 10), mats.lanternCoreGlow);
  bulb.position.y = 0.185;
  lanternGroup.add(bulb);

  // 4 slender brass vertical frame ribs
  const ribGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.295, 8);
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    const rib = new THREE.Mesh(ribGeo, mats.brass);
    rib.position.set(Math.cos(angle) * 0.084, 0.198, Math.sin(angle) * 0.084);
    rib.castShadow = true;
    lanternGroup.add(rib);
  }

  // Top brass cap & hanging finial ring
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.092, 0.045, 24), mats.darkWalnut);
  cap.position.y = 0.358;
  cap.castShadow = true;
  lanternGroup.add(cap);

  const topRing = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0038, 8, 18), mats.brass);
  topRing.position.y = 0.392;
  lanternGroup.add(topRing);

  const pointLight = new THREE.PointLight('#ffab4e', 1.4, 5.2, 1.6);
  pointLight.position.set(0, 0.22, 0);
  pointLight.castShadow = false;
  lanternGroup.add(pointLight);

  addContactShadow(lanternGroup, mats.contactShadow, 0.24, 0.24, 0.002);
  tagInspectable(lanternGroup, 'lantern');
  return { group: lanternGroup, pointLight };
}

function buildStoneGardenLantern(mats: SanctuaryMaterials): {
  group: THREE.Group;
  pointLight: THREE.PointLight;
} {
  const stoneGroup = new THREE.Group();
  stoneGroup.name = 'StoneGardenLantern';

  // Pedestal base
  const baseGeo = new THREE.CylinderGeometry(0.28, 0.34, 0.18, 6);
  const base = new THREE.Mesh(baseGeo, mats.stoneCarved);
  base.position.y = 0.09;
  base.castShadow = true;
  base.receiveShadow = true;
  stoneGroup.add(base);

  // Sculpted stone pillar
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.56, 8), mats.stoneCarved);
  pillar.position.y = 0.46;
  pillar.castShadow = true;
  pillar.receiveShadow = true;
  stoneGroup.add(pillar);

  // Lotus mid-platform
  const platform = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.17, 0.11, 6), mats.stoneCarved);
  platform.position.y = 0.79;
  platform.castShadow = true;
  platform.receiveShadow = true;
  stoneGroup.add(platform);

  // Firebox chamber: 4 corner pillars + warm glowing core
  const boxCore = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.19, 8), mats.lanternCoreGlow);
  boxCore.position.y = 0.96;
  stoneGroup.add(boxCore);

  const cornerPillarGeo = new THREE.BoxGeometry(0.045, 0.22, 0.045);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const cp = new THREE.Mesh(cornerPillarGeo, mats.stoneCarved);
    cp.position.set(Math.cos(a) * 0.155, 0.96, Math.sin(a) * 0.155);
    cp.castShadow = true;
    stoneGroup.add(cp);
  }

  // Pagoda curved stone roof
  const roofProfile = [
    new THREE.Vector2(0, 0.19),
    new THREE.Vector2(0.08, 0.15),
    new THREE.Vector2(0.22, 0.09),
    new THREE.Vector2(0.38, 0.03),
    new THREE.Vector2(0.35, 0),
    new THREE.Vector2(0, 0),
  ];
  const roof = new THREE.Mesh(new THREE.LatheGeometry(roofProfile, 6), mats.stoneCarved);
  roof.position.y = 1.07;
  roof.castShadow = true;
  roof.receiveShadow = true;
  stoneGroup.add(roof);

  // Lotus finial
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), mats.stoneCarved);
  finial.position.y = 1.29;
  finial.castShadow = true;
  stoneGroup.add(finial);

  const pointLight = new THREE.PointLight('#ff9f40', 1.2, 5.5, 1.7);
  pointLight.position.set(0, 0.96, 0);
  pointLight.castShadow = false;
  stoneGroup.add(pointLight);

  addContactShadow(stoneGroup, mats.contactShadow, 0.85, 0.85, 0.01);
  tagInspectable(stoneGroup, 'bonsai');
  return { group: stoneGroup, pointLight };
}

function buildPineBonsaiAndPlanter(mats: SanctuaryMaterials): THREE.Group {
  const treeGroup = new THREE.Group();
  treeGroup.name = 'SculptedPineBonsai';

  // Carved stone/ceramic planter base flush with y = 0
  const potProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.42, 0),
    new THREE.Vector2(0.52, 0.34),
    new THREE.Vector2(0.56, 0.39),
    new THREE.Vector2(0.47, 0.39),
    new THREE.Vector2(0.44, 0.32),
    new THREE.Vector2(0, 0.32),
  ];
  const pot = new THREE.Mesh(new THREE.LatheGeometry(potProfile, 22), mats.stoneCarved);
  pot.castShadow = true;
  pot.receiveShadow = true;
  treeGroup.add(pot);

  // Soil mound inside planter
  const soil = new THREE.Mesh(new THREE.SphereGeometry(0.43, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), mats.bark);
  soil.scale.set(1, 0.22, 1);
  soil.position.y = 0.32;
  treeGroup.add(soil);

  // Gnarled main trunk + 3 sweeping branches via TubeGeometry
  const branches: Array<{ pts: THREE.Vector3[]; radius: number }> = [
    {
      radius: 0.095,
      pts: [
        new THREE.Vector3(0, 0.32, 0),
        new THREE.Vector3(-0.14, 0.82, 0.08),
        new THREE.Vector3(0.08, 1.38, -0.04),
        new THREE.Vector3(0.24, 1.92, 0.06),
      ],
    },
    {
      radius: 0.056,
      pts: [
        new THREE.Vector3(-0.08, 0.96, 0.04),
        new THREE.Vector3(-0.46, 1.18, 0.22),
        new THREE.Vector3(-0.78, 1.34, 0.32),
      ],
    },
    {
      radius: 0.052,
      pts: [
        new THREE.Vector3(0.08, 1.34, -0.02),
        new THREE.Vector3(0.48, 1.54, -0.22),
        new THREE.Vector3(0.84, 1.68, -0.32),
      ],
    },
    {
      radius: 0.045,
      pts: [
        new THREE.Vector3(0.16, 1.62, 0.03),
        new THREE.Vector3(-0.18, 1.92, -0.28),
        new THREE.Vector3(-0.34, 2.12, -0.44),
      ],
    },
  ];

  for (const branch of branches) {
    const curve = new THREE.CatmullRomCurve3(branch.pts);
    const tubeGeo = new THREE.TubeGeometry(curve, 16, branch.radius, 8, false);
    const mesh = new THREE.Mesh(tubeGeo, mats.bark);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    treeGroup.add(mesh);
  }

  // Instanced foliage needle clusters across 4 cloud pads (28 instances with scale & emerald tint variance)
  const padCenters: Array<{ x: number; y: number; z: number; spread: number; count: number }> = [
    { x: 0.26, y: 2.02, z: 0.06, spread: 0.42, count: 9 },
    { x: -0.78, y: 1.4, z: 0.32, spread: 0.36, count: 7 },
    { x: 0.84, y: 1.74, z: -0.32, spread: 0.36, count: 7 },
    { x: -0.34, y: 2.16, z: -0.44, spread: 0.3, count: 5 },
  ];

  const totalPuffs = padCenters.reduce((acc, p) => acc + p.count, 0);
  const puffGeo = new THREE.IcosahedronGeometry(0.24, 1);
  const foliageMesh = new THREE.InstancedMesh(puffGeo, mats.pineFoliage, totalPuffs);
  foliageMesh.castShadow = true;
  foliageMesh.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const baseColor = new THREE.Color('#2c5e42');
  const altColor = new THREE.Color('#3f7a53');
  const tmpColor = new THREE.Color();

  let idx = 0;
  let seed = 17;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (const pad of padCenters) {
    for (let i = 0; i < pad.count; i++) {
      const ang = (i / pad.count) * Math.PI * 2 + nextRand() * 0.7;
      const dist = pad.spread * (0.2 + nextRand() * 0.75);
      dummy.position.set(
        pad.x + Math.cos(ang) * dist,
        pad.y + (nextRand() - 0.35) * 0.18,
        pad.z + Math.sin(ang) * dist
      );
      const sx = 0.85 + nextRand() * 0.35;
      const sy = 0.56 + nextRand() * 0.22;
      const sz = 0.85 + nextRand() * 0.35;
      dummy.scale.set(sx, sy, sz);
      dummy.rotation.set(nextRand() * 0.4, nextRand() * Math.PI, nextRand() * 0.4);
      dummy.updateMatrix();
      foliageMesh.setMatrixAt(idx, dummy.matrix);

      tmpColor.copy(baseColor).lerp(altColor, nextRand());
      foliageMesh.setColorAt(idx, tmpColor);
      idx++;
    }
  }
  foliageMesh.instanceMatrix.needsUpdate = true;
  if (foliageMesh.instanceColor) foliageMesh.instanceColor.needsUpdate = true;
  foliageMesh.computeBoundingSphere();
  treeGroup.add(foliageMesh);

  addContactShadow(treeGroup, mats.contactShadow, 1.35, 1.35, 0.008);
  tagInspectable(treeGroup, 'bonsai');
  return treeGroup;
}

function buildGardenPondAndLotus(mats: SanctuaryMaterials): {
  group: THREE.Group;
  fireflyInstanced: THREE.InstancedMesh;
  fireflySeeds: Array<{ x: number; y: number; z: number; phase: number; speed: number }>;
  reedInstanced: THREE.InstancedMesh;
  reedSeeds: Array<{ x: number; z: number; height: number; rotY: number; phase: number }>;
} {
  const pondGroup = new THREE.Group();
  pondGroup.name = 'GardenPond';

  // Water surface plane extending softly into terrain depression
  const waterGeo = new THREE.PlaneGeometry(16, 12, 48, 36);
  waterGeo.rotateX(-Math.PI / 2);
  const water = new THREE.Mesh(waterGeo, mats.waterSurface);
  water.position.set(1.6, 0.03, -3.4);
  water.receiveShadow = true;
  pondGroup.add(water);

  // River boulders around the shore
  const rockGeo = new THREE.DodecahedronGeometry(0.4, 1);
  const rockPlacements: Array<[number, number, number, number, number, number]> = [
    [-2.4, 0.14, -2.5, 1.2, 0.65, 0.9],
    [-1.7, 0.1, -3.0, 0.85, 0.55, 0.8],
    [2.7, 0.12, -1.6, 1.15, 0.6, 0.95],
    [3.4, 0.16, -2.4, 1.4, 0.72, 1.1],
    [3.9, 0.1, -3.7, 1.0, 0.52, 0.9],
    [-3.1, 0.14, 0.8, 0.95, 0.5, 0.85],
    [-2.6, 0.1, 1.4, 0.75, 0.42, 0.7],
  ];
  for (const [rx, ry, rz, sx, sy, sz] of rockPlacements) {
    const rock = new THREE.Mesh(rockGeo, mats.stoneCarved);
    rock.position.set(rx, ry, rz);
    rock.scale.set(sx, sy, sz);
    rock.rotation.set(rx * 0.4, rz * 0.7, 0.15);
    rock.castShadow = true;
    rock.receiveShadow = true;
    pondGroup.add(rock);
  }

  // Stepping stone path leading to deck front-left
  const stepGeo = new THREE.CylinderGeometry(0.36, 0.4, 0.08, 9);
  const stepPositions: Array<[number, number]> = [
    [-0.4, 2.35],
    [-1.05, 3.05],
    [-1.75, 3.65],
    [-2.5, 4.25],
  ];
  for (const [sx, sz] of stepPositions) {
    const stone = new THREE.Mesh(stepGeo, mats.stoneCarved);
    stone.position.set(sx, 0.035, sz);
    stone.scale.set(1.15, 1, 0.85);
    stone.rotation.y = sx * 0.8;
    stone.receiveShadow = true;
    pondGroup.add(stone);
  }

  // Floating lily pads & multi-petal lotus flowers on pond
  const padShape = new THREE.Shape();
  padShape.absarc(0, 0, 0.24, 0.25, Math.PI * 2 - 0.25, false);
  padShape.lineTo(0, 0);
  padShape.closePath();
  const padGeo = new THREE.ExtrudeGeometry(padShape, {
    depth: 0.012,
    bevelEnabled: false,
  });
  padGeo.rotateX(Math.PI / 2);

  const petalGeo = new THREE.ConeGeometry(0.036, 0.11, 5);
  const lotusSpots: Array<{ x: number; z: number; scale: number; hasFlower: boolean }> = [
    { x: 0.9, z: -2.6, scale: 1.05, hasFlower: true },
    { x: 1.45, z: -2.2, scale: 0.85, hasFlower: false },
    { x: 2.1, z: -2.9, scale: 1.15, hasFlower: true },
    { x: 0.3, z: -3.2, scale: 0.9, hasFlower: true },
    { x: 2.6, z: -2.35, scale: 0.78, hasFlower: false },
  ];

  for (const spot of lotusSpots) {
    const pad = new THREE.Mesh(padGeo, mats.lotusLeaf);
    pad.position.set(spot.x, 0.042, spot.z);
    pad.rotation.y = spot.x * 1.4;
    pad.scale.setScalar(spot.scale);
    pad.receiveShadow = true;
    pondGroup.add(pad);

    if (spot.hasFlower) {
      const flower = new THREE.Group();
      flower.position.set(spot.x + 0.04, 0.055, spot.z + 0.02);
      for (let p = 0; p < 7; p++) {
        const petal = new THREE.Mesh(petalGeo, mats.lotusPetal);
        const angle = (p / 7) * Math.PI * 2;
        petal.position.set(Math.cos(angle) * 0.045, 0.03, Math.sin(angle) * 0.045);
        petal.rotation.z = -Math.cos(angle) * 0.65;
        petal.rotation.x = Math.sin(angle) * 0.65;
        flower.add(petal);
      }
      pondGroup.add(flower);
    }
  }

  // Instanced shoreline reeds swaying gently in breeze
  const reedCount = 42;
  const reedGeo = new THREE.ConeGeometry(0.022, 1.0, 5);
  reedGeo.translate(0, 0.5, 0);
  const reedInstanced = new THREE.InstancedMesh(reedGeo, mats.reedBlade, reedCount);
  reedInstanced.frustumCulled = false;

  const reedSeeds: Array<{ x: number; z: number; height: number; rotY: number; phase: number }> = [];
  const rColor1 = new THREE.Color('#476b48');
  const rColor2 = new THREE.Color('#6a8752');
  const rTmp = new THREE.Color();
  const rDummy = new THREE.Object3D();

  for (let i = 0; i < reedCount; i++) {
    const cluster = i % 3;
    const base =
      cluster === 0
        ? { x: -2.2, z: -2.2 }
        : cluster === 1
          ? { x: 2.9, z: -1.8 }
          : { x: 3.6, z: -3.2 };
    const x = base.x + Math.sin(i * 2.3) * 0.65;
    const z = base.z + Math.cos(i * 1.9) * 0.6;
    const height = 0.65 + (i % 5) * 0.14;
    const rotY = (i * 1.1) % (Math.PI * 2);
    const phase = i * 0.45;
    reedSeeds.push({ x, z, height, rotY, phase });

    rDummy.position.set(x, 0.02, z);
    rDummy.scale.set(1, height, 1);
    rDummy.rotation.set(0.08, rotY, 0);
    rDummy.updateMatrix();
    reedInstanced.setMatrixAt(i, rDummy.matrix);

    rTmp.copy(rColor1).lerp(rColor2, (i % 7) / 6);
    reedInstanced.setColorAt(i, rTmp);
  }
  reedInstanced.instanceMatrix.needsUpdate = true;
  if (reedInstanced.instanceColor) reedInstanced.instanceColor.needsUpdate = true;
  pondGroup.add(reedInstanced);

  // Instanced drifting fireflies over pond & garden
  const fireflyCount = 26;
  const fireflyGeo = new THREE.SphereGeometry(0.032, 8, 8);
  const fireflyInstanced = new THREE.InstancedMesh(fireflyGeo, mats.fireflyGlow, fireflyCount);
  fireflyInstanced.frustumCulled = false;

  const fireflySeeds: Array<{ x: number; y: number; z: number; phase: number; speed: number }> = [];
  const fDummy = new THREE.Object3D();
  for (let i = 0; i < fireflyCount; i++) {
    const x = -2.8 + ((i * 1.73) % 7.2);
    const y = 0.35 + ((i * 0.31) % 1.65);
    const z = -4.2 + ((i * 1.47) % 5.4);
    const phase = i * 0.91;
    const speed = 0.45 + (i % 5) * 0.11;
    fireflySeeds.push({ x, y, z, phase, speed });

    fDummy.position.set(x, y, z);
    fDummy.scale.setScalar(1);
    fDummy.updateMatrix();
    fireflyInstanced.setMatrixAt(i, fDummy.matrix);
  }
  fireflyInstanced.instanceMatrix.needsUpdate = true;
  pondGroup.add(fireflyInstanced);

  tagInspectable(pondGroup, 'pond');
  return {
    group: pondGroup,
    fireflyInstanced,
    fireflySeeds,
    reedInstanced,
    reedSeeds,
  };
}

function buildEndlessTerrainAndTrees(mats: SanctuaryMaterials): THREE.Group {
  const envGroup = new THREE.Group();
  envGroup.name = 'NaturalGround';

  // Sculpted outdoor ground stretching to fog horizon (radius ~90m)
  const terrainGeo = new THREE.PlaneGeometry(180, 180, 72, 72);
  terrainGeo.rotateX(-Math.PI / 2);
  const pos = terrainGeo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);

    // Pond depression on +X / -Z quadrant
    const pondDist = Math.hypot((x - 1.6) / 6.8, (z + 3.4) / 4.6);
    let y = 0;
    if (pondDist < 1.1) {
      const dip = Math.cos(Math.min(1, pondDist / 1.1) * (Math.PI / 2));
      y = -0.38 * dip;
    }

    // Gentle distant rolling hills beyond 8m radius (keeps deck flat)
    const radial = Math.hypot(x, z);
    if (radial > 8) {
      const blend = Math.min(1, (radial - 8) / 14);
      const hill =
        Math.sin(x * 0.085) * Math.cos(z * 0.075) * 2.2 +
        Math.sin(x * 0.038 + z * 0.044) * 3.1;
      y += Math.max(0, hill + 0.9) * blend;
    }
    pos.setY(i, y);
  }
  terrainGeo.computeVertexNormals();

  const terrain = new THREE.Mesh(terrainGeo, mats.mossGround);
  terrain.receiveShadow = true;
  envGroup.add(terrain);

  // Background silhouette pines in distance (instanced trunks + canopies)
  const treeCount = 24;
  const trunkGeo = new THREE.CylinderGeometry(0.12, 0.22, 2.4, 7);
  trunkGeo.translate(0, 1.2, 0);
  const canopyGeo = new THREE.ConeGeometry(1.15, 3.2, 8);
  canopyGeo.translate(0, 3.1, 0);

  const trunks = new THREE.InstancedMesh(trunkGeo, mats.bark, treeCount);
  const canopies = new THREE.InstancedMesh(canopyGeo, mats.pineFoliage, treeCount);
  trunks.castShadow = false;
  canopies.castShadow = false;

  const dummy = new THREE.Object3D();
  const c1 = new THREE.Color('#274a38');
  const c2 = new THREE.Color('#375d45');
  const tmpC = new THREE.Color();

  for (let i = 0; i < treeCount; i++) {
    const angle = (i / treeCount) * Math.PI * 1.45 + Math.PI * 0.72;
    const dist = 12.5 + (i % 5) * 3.8;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist - 3.5;
    const sc = 0.85 + (i % 4) * 0.24;

    dummy.position.set(x, 0.2, z);
    dummy.scale.set(sc, sc * (0.9 + (i % 3) * 0.14), sc);
    dummy.rotation.y = i * 0.7;
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    canopies.setMatrixAt(i, dummy.matrix);

    tmpC.copy(c1).lerp(c2, (i % 5) / 4);
    canopies.setColorAt(i, tmpC);
  }
  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  canopies.computeBoundingSphere();

  envGroup.add(trunks);
  envGroup.add(canopies);

  return envGroup;
}

export function buildSanctuarySceneContent(
  scene: THREE.Scene,
  mats: SanctuaryMaterials
): SanctuaryAnimatedHandles {
  // Sky dome centered far out
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(120, 32, 20), mats.skyDome);
  skyMesh.name = 'SkyDome';
  scene.add(skyMesh);

  const ground = buildEndlessTerrainAndTrees(mats);
  scene.add(ground);

  const deck = buildPavilionDeck(mats);
  scene.add(deck);

  // Desk + Bench seated cleanly at DECK_TOP_Y
  const desk = buildWritingDeskAndBench(mats);
  desk.position.set(0, DECK_TOP_Y, 0);
  scene.add(desk);

  // Tabletop props seated at tabletop height = DECK_TOP_Y + 0.74
  const TABLETOP_Y = DECK_TOP_Y + 0.74;

  const journal = buildJournalAndPen(mats);
  journal.position.set(-0.24, TABLETOP_Y, 0.08);
  journal.rotation.y = 0.06;
  scene.add(journal);

  const teaSet = buildTeaSet(mats);
  teaSet.group.position.set(0.48, TABLETOP_Y, -0.04);
  teaSet.group.rotation.y = -0.18;
  scene.add(teaSet.group);

  const deskLantern = buildDeskLantern(mats);
  deskLantern.group.position.set(-0.88, TABLETOP_Y, -0.26);
  scene.add(deskLantern.group);

  // Bonsai + Stone Lantern grounded beside the pavilion
  const bonsai = buildPineBonsaiAndPlanter(mats);
  bonsai.position.set(-2.95, 0.02, -0.65);
  bonsai.rotation.y = 0.35;
  scene.add(bonsai);

  const stoneLantern = buildStoneGardenLantern(mats);
  stoneLantern.group.position.set(-2.15, 0.02, -1.95);
  stoneLantern.group.rotation.y = 0.42;
  scene.add(stoneLantern.group);

  // Pond, Stepping Stones, Lotus & Fireflies
  const pond = buildGardenPondAndLotus(mats);
  scene.add(pond.group);

  return {
    fireflyInstanced: pond.fireflyInstanced,
    fireflySeeds: pond.fireflySeeds,
    reedInstanced: pond.reedInstanced,
    reedSeeds: pond.reedSeeds,
    steamWisps: teaSet.steamWisps,
    deskLanternLight: deskLantern.pointLight,
    stoneLanternLight: stoneLantern.pointLight,
    dispose: () => {
      for (const wisp of teaSet.steamWisps) {
        if (wisp.material instanceof THREE.Material) {
          wisp.material.dispose();
        }
      }
    },
  };
}
