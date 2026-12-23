import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const STATUS_COLORS = {
  siap: '#7a9a52',
  menunggu: '#d9a441',
  dikerjakan: '#4f83a6',
  persetujuan: '#9a6aa6',
  revisi: '#e07b39',
  gagal: '#c2483d',
};

const ROOM_WIDTH = 4.7;
const ROOM_CENTERS = [-14.1, -9.4, -4.7, 0, 4.7, 9.4, 14.1];
const ROOM_DEFS = {
  'riset-naskah': { centerX: ROOM_CENTERS[0], floor: '#232936', deskSide: -1, shelfSide: 1 },
  animator: { centerX: ROOM_CENTERS[1], floor: '#1E2A38', deskSide: 1, shelfSide: -1 },
  qc: { centerX: ROOM_CENTERS[2], floor: '#252B3A', deskSide: -1, shelfSide: 1 },
  scheduler: { centerX: ROOM_CENTERS[3], floor: '#1B2B33', deskSide: 1, shelfSide: -1 },
  monitor: { centerX: ROOM_CENTERS[4], floor: '#2A2433', deskSide: -1, shelfSide: 1 },
  analis: { centerX: ROOM_CENTERS[5], floor: '#1E332E', deskSide: 1, shelfSide: -1 },
  'long-form': { centerX: ROOM_CENTERS[6], floor: '#2B2A35', deskSide: -1, shelfSide: 1 },
};

const APPEARANCE = {
  'riset-naskah': { skin: '#b97a56', hair: '#241a16', pants: '#334155', hairStyle: 'long', glasses: true },
  animator: { skin: '#e0aa7e', hair: '#171717', pants: '#3f3a32', hairStyle: 'short', headphones: true },
  qc: { skin: '#8d5a3b', hair: '#2b1d16', pants: '#43302e', hairStyle: 'bun', glasses: true },
  scheduler: { skin: '#c98d64', hair: '#111827', pants: '#263746', hairStyle: 'cap' },
  monitor: { skin: '#f0c29b', hair: '#4a2c1a', pants: '#3b3348', hairStyle: 'long' },
  analis: { skin: '#a96f4b', hair: '#1f2937', pants: '#2f4032', hairStyle: 'short', glasses: true },
  'long-form': { skin: '#d99c72', hair: '#332016', pants: '#29464b', hairStyle: 'bun', headphones: true },
};

const MEETING_POINTS = [
  { x: -1.35, z: 3.72, facing: 0 },
  { x: 0, z: 3.72, facing: 0 },
  { x: 1.35, z: 3.72, facing: 0 },
  { x: -2.45, z: 4.55, facing: Math.PI / 2 },
  { x: 2.45, z: 4.55, facing: -Math.PI / 2 },
  { x: -1.35, z: 5.38, facing: Math.PI },
  { x: 1.35, z: 5.38, facing: Math.PI },
];

const PANTRY_POINTS = [
  { x: 13.05, z: 4.05, facing: Math.PI / 2 },
  { x: 13.05, z: 4.85, facing: Math.PI / 2 },
  { x: 13.45, z: 5.45, facing: Math.PI / 2 },
  { x: 12.55, z: 4.45, facing: Math.PI / 2 },
  { x: 13.75, z: 3.75, facing: Math.PI / 2 },
  { x: 12.85, z: 5.55, facing: Math.PI },
  { x: 13.95, z: 5.25, facing: Math.PI / 2 },
];

const ACTIVITY_DURATIONS = {
  desk: 10,
  board: 7,
  shelf: 5,
  meeting: 8,
  pantry: 6,
};

function material(color, options = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.74,
    metalness: 0.03,
    ...options,
  });
}

function box(width, height, depth, color, position, options = {}) {
  const { castShadow = true, receiveShadow = true, ...materialOptions } = options;
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    material(color, materialOptions),
  );
  mesh.position.set(...position);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  return mesh;
}

function cylinder(radiusTop, radiusBottom, height, color, position, options = {}) {
  const { segments = 24, castShadow = true, receiveShadow = true, ...materialOptions } = options;
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments),
    material(color, materialOptions),
  );
  mesh.position.set(...position);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  return mesh;
}

function sphere(radius, color, position, options = {}) {
  const { castShadow = true, receiveShadow = true, ...materialOptions } = options;
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 28, 20),
    material(color, materialOptions),
  );
  mesh.position.set(...position);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  return mesh;
}

function plane(width, height, color, position, options = {}) {
  const { castShadow = false, receiveShadow = true, ...materialOptions } = options;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    material(color, materialOptions),
  );
  mesh.position.set(...position);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  return mesh;
}

function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function makeFloorTexture() {
  const texture = canvasTexture(512, 512, (ctx) => {
    ctx.fillStyle = '#b98f5f';
    ctx.fillRect(0, 0, 512, 512);
    for (let row = 0; row < 8; row += 1) {
      ctx.fillStyle = row % 2 ? '#ad8558' : '#c29a68';
      ctx.fillRect(0, row * 64, 512, 64);
      ctx.strokeStyle = 'rgba(92, 70, 43, 0.34)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, row * 64);
      ctx.lineTo(512, row * 64);
      ctx.stroke();
      const joint = ((row * 173) % 512);
      ctx.beginPath();
      ctx.moveTo(joint, row * 64);
      ctx.lineTo(joint, row * 64 + 64);
      ctx.stroke();
    }
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(9, 3);
  return texture;
}

function makeSignTexture(title, subtitle, accent = '#d98a16') {
  return canvasTexture(768, 190, (ctx) => {
    ctx.fillStyle = '#1B202B';
    ctx.beginPath();
    ctx.roundRect(8, 8, 752, 174, 10);
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.fillRect(8, 158, 752, 12);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#F1F5F9';
    ctx.font = '800 58px "Comfortaa", Arial, sans-serif';
    ctx.fillText(title, 384, 92);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '650 34px "Comfortaa", Arial, sans-serif';
    ctx.fillText(subtitle, 384, 140);
  });
}

function makeSign(title, subtitle, accent, width = 2.9) {
  const texture = makeSignTexture(title, subtitle, accent);
  const group = new THREE.Group();
  const signMaterial = new THREE.MeshBasicMaterial({ map: texture, transparent: true });
  const front = new THREE.Mesh(new THREE.PlaneGeometry(width, width * 0.247), signMaterial);
  front.position.z = 0.035;
  const back = front.clone();
  back.position.z = -0.035;
  back.rotation.y = Math.PI;
  group.add(front, back);
  return group;
}

function makeMainSign() {
  const texture = canvasTexture(1024, 220, (ctx) => {
    ctx.fillStyle = '#F1F5F9';
    ctx.beginPath();
    ctx.roundRect(10, 10, 1004, 200, 10);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 76px "Comfortaa", Arial, sans-serif';
    ctx.fillText('TAHUKAH PIKIRAN', 512, 102);
    ctx.fillStyle = '#5EEAD4';
    ctx.font = '600 37px "Comfortaa", Arial, sans-serif';
    ctx.fillText('Ruang produksi, monitoring, dan evaluasi', 512, 164);
  });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(6.4, 1.38),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true }),
  );
  sign.position.set(0, 3.18, -4.72);
  return sign;
}

function makeBoardTexture(employee) {
  return canvasTexture(640, 420, (ctx) => {
    ctx.fillStyle = '#1B202B';
    ctx.fillRect(0, 0, 640, 420);
    ctx.fillStyle = employee.color;
    ctx.fillRect(0, 0, 640, 66);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 34px "Comfortaa", Arial, sans-serif';
    ctx.fillText(employee.division, 28, 44);

    const noteColors = ['#e9c46a', '#a8b98a', '#d99a82', '#91a8a4', '#1B202B'];
    for (let i = 0; i < 5; i += 1) {
      ctx.save();
      ctx.translate(42 + i * 112, 96 + (i % 2) * 18);
      ctx.rotate((i - 2) * 0.025);
      ctx.fillStyle = noteColors[i];
      ctx.fillRect(0, 0, 88, 82);
      ctx.strokeStyle = 'rgba(23, 32, 29, 0.45)';
      ctx.lineWidth = 3;
      for (let line = 0; line < 3; line += 1) {
        ctx.beginPath();
        ctx.moveTo(12, 24 + line * 18);
        ctx.lineTo(70 - line * 9, 24 + line * 18);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.strokeStyle = '#40534d';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(52, 350);
    ctx.lineTo(300, 350);
    ctx.lineTo(300, 238);
    ctx.stroke();
    const bars = [42, 68, 54, 92, 76];
    bars.forEach((height, index) => {
      ctx.fillStyle = index % 2 ? employee.accent : employee.color;
      ctx.fillRect(72 + index * 43, 350 - height, 28, height);
    });

    ctx.strokeStyle = 'rgba(64, 83, 77, 0.72)';
    ctx.lineWidth = 4;
    for (let i = 0; i < 4; i += 1) {
      ctx.beginPath();
      ctx.moveTo(350, 252 + i * 34);
      ctx.lineTo(580 - i * 28, 252 + i * 34);
      ctx.stroke();
    }
  });
}

function makeBoard(employee) {
  const group = new THREE.Group();
  group.add(box(2.42, 1.58, 0.09, '#5b4632', [0, 1.42, 0]));
  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(2.24, 1.42),
    new THREE.MeshBasicMaterial({ map: makeBoardTexture(employee) }),
  );
  surface.position.set(0, 1.42, 0.055);
  group.add(surface);
  group.add(box(2.1, 0.07, 0.16, '#8a5a33', [0, 0.58, 0.08]));
  for (const x of [-0.95, 0.95]) {
    const leg = box(0.09, 0.72, 0.09, '#475569', [x, 0.32, 0]);
    leg.rotation.x = 0.08;
    group.add(leg);
    group.add(box(0.42, 0.07, 0.34, '#475569', [x, 0.035, 0.03]));
  }
  return group;
}

function makePlant(x, z, scale = 1) {
  const plant = new THREE.Group();
  plant.position.set(x, 0, z);
  plant.scale.setScalar(scale);
  plant.add(cylinder(0.27, 0.35, 0.54, '#9a5a2e', [0, 0.27, 0]));
  plant.add(cylinder(0.04, 0.055, 0.78, '#166534', [0, 0.82, 0]));
  for (let i = 0; i < 8; i += 1) {
    const leaf = sphere(0.27, i % 2 ? '#2f7d4f' : '#1f633d', [0, 1.3, 0]);
    const angle = (i / 8) * Math.PI * 2;
    leaf.scale.set(0.5, 1.28, 0.5);
    leaf.position.set(Math.cos(angle) * 0.23, 1.28 + (i % 3) * 0.12, Math.sin(angle) * 0.23);
    leaf.rotation.z = Math.cos(angle) * 0.46;
    leaf.rotation.x = Math.sin(angle) * -0.46;
    plant.add(leaf);
  }
  return plant;
}

function makePendant(x, z) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.add(cylinder(0.018, 0.018, 0.62, '#12151C', [0, 3.05, 0], { segments: 10 }));
  const shade = cylinder(0.12, 0.34, 0.34, '#12151C', [0, 2.62, 0], { segments: 28 });
  group.add(shade);
  group.add(sphere(0.1, '#ffd98a', [0, 2.43, 0], {
    emissive: new THREE.Color('#ffb84d'),
    emissiveIntensity: 1.5,
    castShadow: false,
  }));
  return group;
}

function roomLayout(employee) {
  const def = ROOM_DEFS[employee.id];
  const minX = def.centerX - ROOM_WIDTH / 2;
  const maxX = def.centerX + ROOM_WIDTH / 2;
  const minZ = -5.6;
  const maxZ = 0.7;
  const centerX = def.centerX;
  const centerZ = -2.45;
  const deskX = def.deskSide < 0 ? minX + 0.72 : maxX - 0.72;
  const deskZ = -3.35;
  const deskPersonX = deskX - def.deskSide * 0.98;
  const boardX = centerX - def.deskSide * 0.52;
  const boardZ = minZ + 0.34;
  const shelfX = def.shelfSide < 0 ? minX + 0.4 : maxX - 0.4;
  const shelfZ = -1.25;
  const shelfPersonX = shelfX - def.shelfSide * 0.82;

  return {
    ...def,
    minX,
    minZ,
    maxX,
    maxZ,
    centerX,
    centerZ,
    desk: {
      x: deskX,
      z: deskZ,
      personX: deskPersonX,
      personZ: deskZ,
      facing: def.deskSide * Math.PI / 2,
    },
    board: {
      x: boardX,
      z: boardZ,
      personX: boardX,
      personZ: boardZ + 0.92,
      facing: Math.PI,
      rotationY: 0,
    },
    shelf: {
      x: shelfX,
      z: shelfZ,
      personX: shelfPersonX,
      personZ: shelfZ,
      facing: def.shelfSide * Math.PI / 2,
    },
    door: {
      x: centerX,
      insideZ: 0.05,
      outsideZ: 1.05,
      partitionZ: maxZ,
      corridorZone: 'corridor',
    },
    waypoint: { x: centerX, z: -0.35 },
  };
}

function makeDesk(employee, layout) {
  const group = new THREE.Group();
  const { desk, deskSide } = layout;
  group.position.set(desk.x, 0, desk.z);

  group.add(box(1.08, 0.13, 2.28, '#8a5a33', [0, 0.79, 0]));
  group.add(box(0.92, 0.08, 2.08, '#a06a3b', [0, 0.7, 0]));
  for (const x of [-0.43, 0.43]) {
    for (const z of [-1.0, 1.0]) {
      group.add(box(0.09, 0.74, 0.09, '#3f4a4a', [x, 0.37, z]));
    }
  }
  group.add(box(0.72, 0.52, 0.62, '#6b4a2f', [deskSide * 0.08, 0.42, 0.72]));

  const monitorCount = ['animator', 'qc', 'monitor', 'analis'].includes(employee.id) ? 2 : 1;
  const screens = [];
  for (let i = 0; i < monitorCount; i += 1) {
    const z = monitorCount === 1 ? 0 : (i === 0 ? -0.48 : 0.48);
    const monitor = new THREE.Group();
    monitor.position.set(deskSide * 0.31, 1.18, z);
    monitor.rotation.y = -deskSide * Math.PI / 2 + (monitorCount === 2 ? (i === 0 ? 0.16 : -0.16) : 0);
    monitor.add(box(0.94, 0.62, 0.07, '#14201d', [0, 0, 0]));
    const screen = plane(0.82, 0.5, employee.color, [0, 0, 0.042], {
      emissive: new THREE.Color(employee.color),
      emissiveIntensity: 0.62,
      roughness: 0.35,
    });
    monitor.add(screen);
    screens.push(screen);
    monitor.add(box(0.1, 0.34, 0.08, '#263746', [0, -0.45, -0.03]));
    monitor.add(box(0.42, 0.05, 0.24, '#263746', [0, -0.63, 0.02]));
    group.add(monitor);
  }

  group.add(box(0.44, 0.045, 0.9, '#e8dcc2', [-deskSide * 0.25, 0.885, 0]));
  for (let i = 0; i < 4; i += 1) {
    group.add(box(0.34, 0.012, 0.035, '#9aa79d', [-deskSide * 0.25, 0.915, -0.3 + i * 0.2], {
      castShadow: false,
    }));
  }
  group.add(box(0.38, 0.025, 0.52, '#1B202B', [-deskSide * 0.18, 0.875, 0.78]));
  group.add(cylinder(0.09, 0.075, 0.18, employee.accent, [deskSide * 0.28, 0.95, -0.86]));
  group.add(cylinder(0.035, 0.05, 0.58, '#263746', [deskSide * 0.34, 1.12, 0.92]));
  const lampShade = cylinder(0.09, 0.2, 0.24, employee.color, [deskSide * 0.2, 1.43, 0.92]);
  lampShade.rotation.z = deskSide * 0.55;
  group.add(lampShade);

  if (employee.id === 'animator' || employee.id === 'long-form') {
    const tablet = box(0.52, 0.035, 0.72, '#263746', [-deskSide * 0.16, 0.9, -0.72]);
    tablet.rotation.z = deskSide * 0.06;
    group.add(tablet);
    group.add(box(0.44, 0.045, 0.62, '#d8e6df', [-deskSide * 0.16, 0.925, -0.72]));
  }
  if (employee.id === 'scheduler') {
    group.add(box(0.62, 0.42, 0.72, '#d8d2c4', [deskSide * 0.05, 1.08, 0.78]));
    group.add(box(0.48, 0.08, 0.54, '#40534d', [deskSide * 0.05, 1.33, 0.78]));
  }

  const chair = new THREE.Group();
  chair.position.set(desk.personX, 0, desk.personZ);
  chair.rotation.y = desk.facing;
  chair.add(box(0.62, 0.11, 0.62, employee.color, [0, 0.58, -0.05]));
  chair.add(box(0.62, 0.78, 0.11, employee.color, [0, 1.02, -0.38]));
  chair.add(cylinder(0.055, 0.055, 0.5, '#263746', [0, 0.3, -0.05]));
  for (let i = 0; i < 5; i += 1) {
    const angle = (i / 5) * Math.PI * 2;
    const foot = box(0.42, 0.055, 0.09, '#263746', [Math.cos(angle) * 0.2, 0.055, Math.sin(angle) * 0.2 - 0.05]);
    foot.rotation.y = -angle;
    chair.add(foot);
  }

  return { group, chair, screens };
}

function makeShelf(employee, layout) {
  const group = new THREE.Group();
  const { shelf, shelfSide } = layout;
  group.position.set(shelf.x, 0, shelf.z);
  group.add(box(0.16, 1.62, 2.08, '#5b4632', [shelfSide * 0.2, 0.81, 0]));
  for (const z of [-0.98, 0.98]) {
    group.add(box(0.52, 1.62, 0.12, '#6b4a2f', [0, 0.81, z]));
  }
  const bookColors = ['#145a52', '#d98a16', '#7d2d24', '#2d4d63', '#e8dcc2', '#4d3b5c'];
  for (let level = 0; level < 4; level += 1) {
    const y = 0.22 + level * 0.38;
    group.add(box(0.54, 0.08, 2.0, '#8a5a33', [0, y, 0]));
    let z = -0.92;
    let item = 0;
    while (z < 0.82) {
      const width = 0.13 + ((level * 7 + item * 3) % 4) * 0.035;
      const height = 0.3 + ((level + item) % 3) * 0.045;
      if ((level + item) % 6 === 5) {
        group.add(box(0.36, 0.3, 0.42, '#cbb98f', [-shelfSide * 0.02, y + 0.2, z + 0.18]));
        z += 0.52;
      } else {
        group.add(box(0.34, height, width, bookColors[(level + item) % bookColors.length], [
          -shelfSide * 0.02,
          y + 0.04 + height / 2,
          z + width / 2,
        ]));
        z += width + 0.035;
      }
      item += 1;
    }
  }
  group.add(box(0.58, 0.09, 2.14, '#5b4632', [0, 1.66, 0]));
  return group;
}


function makeRoleProps(employee, layout) {
  const group = new THREE.Group();
  const cx = layout.centerX;
  const backZ = layout.minZ + 0.16;
  const sideX = layout.deskSide < 0 ? layout.maxX - 0.75 : layout.minX + 0.75;
  const wallPanel = (w, h, color, x, y) => group.add(box(w, h, 0.06, color, [x, y, backZ]));
  if (employee.id === 'riset-naskah') {
    // Papan sticky-note riset + tumpukan buku + lampu baca
    wallPanel(1.5, 1.0, '#1B202B', cx + 1.15, 2.0);
    const notes = ['#5EEAD4', '#7DD3FC', '#F1F5F9', '#F9A8D4', '#FDE68A', '#A7F3D0'];
    notes.forEach((c, i) => group.add(box(0.34, 0.34, 0.03, c, [cx + 0.72 + (i % 3) * 0.44, 2.22 - Math.floor(i / 3) * 0.46, backZ + 0.05])));
    ['#0F766E', '#0369A1', '#BE185D'].forEach((c, i) => group.add(box(0.55, 0.11, 0.4, c, [sideX, 0.12 + i * 0.12, -0.4])));
  } else if (employee.id === 'animator') {
    // Swatch warna + poster frame animasi
    wallPanel(1.6, 1.05, '#12151C', cx - 1.1, 2.05);
    ['#5EEAD4', '#7DD3FC', '#F9A8D4', '#FDE68A'].forEach((c, i) => {
      group.add(box(0.3, 0.62, 0.03, c, [cx - 1.62 + i * 0.36, 2.05, backZ + 0.05]));
    });
    group.add(box(0.9, 0.08, 0.65, '#263746', [sideX, 0.75, -1.9]));
    group.add(box(0.8, 0.04, 0.55, '#7DD3FC', [sideX, 0.82, -1.9]));
  } else if (employee.id === 'qc') {
    // Checklist QC besar + stand headphone
    wallPanel(1.15, 1.45, '#F1F5F9', cx + 1.25, 1.95);
    for (let i = 0; i < 5; i += 1) {
      group.add(box(0.14, 0.14, 0.03, i < 4 ? '#15803D' : '#94A3B8', [cx + 0.92, 2.45 - i * 0.26, backZ + 0.05]));
      group.add(box(0.55, 0.05, 0.03, '#334155', [cx + 1.35, 2.45 - i * 0.26, backZ + 0.05]));
    }
    group.add(cylinder(0.04, 0.04, 0.85, '#263746', [sideX, 0.45, -0.5]));
    group.add(box(0.42, 0.3, 0.12, '#12151C', [sideX, 0.95, -0.5]));
  } else if (employee.id === 'scheduler') {
    // Kalender dinding + jam
    wallPanel(1.5, 1.1, '#F1F5F9', cx - 1.15, 2.05);
    for (let r = 0; r < 3; r += 1) for (let c = 0; c < 5; c += 1) {
      group.add(box(0.2, 0.2, 0.03, (r * 5 + c) % 4 === 0 ? '#2563EB' : '#CBD5E1', [cx - 1.68 + c * 0.27, 2.32 - r * 0.28, backZ + 0.05]));
    }
    const clock = cylinder(0.34, 0.34, 0.07, '#F1F5F9', [cx + 1.55, 2.5, backZ + 0.04]);
    clock.rotation.x = Math.PI / 2;
    group.add(clock);
    group.add(box(0.04, 0.24, 0.03, '#12151C', [cx + 1.55, 2.58, backZ + 0.1]));
    group.add(box(0.18, 0.04, 0.03, '#12151C', [cx + 1.63, 2.5, backZ + 0.1]));
  } else if (employee.id === 'monitor') {
    // Layar monitoring besar dengan grafik garis
    wallPanel(2.1, 1.25, '#12151C', cx, 2.1);
    const bars = [0.35, 0.55, 0.42, 0.75, 0.62, 0.9];
    bars.forEach((h, i) => group.add(box(0.2, h, 0.03, i % 2 ? '#7DD3FC' : '#5EEAD4', [cx - 0.78 + i * 0.32, 1.62 + h / 2, backZ + 0.05])));
    group.add(box(0.5, 0.5, 0.5, '#263746', [sideX, 0.28, -0.45]));
    group.add(sphere(0.09, '#F87171', [sideX, 0.62, -0.45], { emissive: new THREE.Color('#EF4444'), emissiveIntensity: 1.2, castShadow: false }));
  } else if (employee.id === 'analis') {
    // Papan grafik batang evaluasi
    wallPanel(1.7, 1.2, '#1B202B', cx + 1.05, 2.05);
    [0.4, 0.7, 0.52, 0.88].forEach((h, i) => group.add(box(0.26, h, 0.03, ['#5EEAD4', '#7DD3FC', '#F9A8D4', '#FDE68A'][i], [cx + 0.55 + i * 0.36, 1.58 + h / 2, backZ + 0.05])));
    group.add(box(0.75, 0.06, 0.55, '#334155', [sideX, 0.55, -1.8]));
    group.add(box(0.65, 0.35, 0.45, '#0D9488', [sideX, 0.32, -1.8]));
  } else if (employee.id === 'long-form') {
    // Storyboard panel + tripod kamera
    for (let i = 0; i < 3; i += 1) {
      wallPanel(0.62, 0.85, '#F1F5F9', cx - 1.35 + i * 0.75, 2.1);
      group.add(box(0.44, 0.3, 0.03, ['#F9A8D4', '#7DD3FC', '#5EEAD4'][i], [cx - 1.35 + i * 0.75, 2.28, backZ + 0.05]));
      group.add(box(0.44, 0.05, 0.03, '#94A3B8', [cx - 1.35 + i * 0.75, 1.92, backZ + 0.05]));
    }
    group.add(box(0.42, 0.3, 0.55, '#12151C', [sideX, 1.25, -0.6]));
    group.add(cylinder(0.11, 0.13, 0.22, '#263746', [sideX, 1.25, -0.22]));
    for (const dx of [-0.28, 0, 0.28]) {
      const leg = cylinder(0.025, 0.025, 1.25, '#334155', [sideX + dx * 0.6, 0.58, -0.6 + Math.abs(dx) * 0.4]);
      leg.rotation.z = dx * 0.7;
      group.add(leg);
    }
  }
  return group;
}

function makeRoom(employee, layout) {
  const group = new THREE.Group();
  const width = layout.maxX - layout.minX;
  const depth = layout.maxZ - layout.minZ;
  const floor = plane(width - 0.18, depth - 0.18, layout.floor, [layout.centerX, 0.018, layout.centerZ], {
    roughness: 0.9,
  });
  floor.rotation.x = -Math.PI / 2;
  group.add(floor);

  const rug = plane(2.85, 2.7, employee.color, [layout.centerX, 0.032, -1.85], {
    roughness: 0.96,
    transparent: true,
    opacity: 0.28,
  });
  rug.rotation.x = -Math.PI / 2;
  group.add(rug);

  const desk = makeDesk(employee, layout);
  group.add(desk.group, desk.chair);

  const board = makeBoard(employee);
  board.scale.setScalar(0.68);
  board.position.set(layout.board.x, 0, layout.board.z);
  board.rotation.y = layout.board.rotationY;
  group.add(board);

  group.add(makeShelf(employee, layout));
  group.add(makeRoleProps(employee, layout));

  const plantX = layout.deskSide < 0 ? layout.maxX - 0.55 : layout.minX + 0.55;
  const plantZ = layout.minZ + 0.58;
  group.add(makePlant(plantX, plantZ, 0.82));

  const sign = makeSign(employee.division, employee.role, employee.accent, 2.35);
  sign.position.set(layout.door.x, 1.98, layout.door.partitionZ);
  group.add(sign);
  for (const offset of [-1.08, 1.08]) {
    group.add(cylinder(0.035, 0.035, 0.48, '#263746', [
      layout.door.x + offset,
      1.72,
      layout.door.partitionZ,
    ], { segments: 12 }));
  }

  group.traverse((child) => {
    child.userData.employeeId = employee.id;
  });
  return { group, screens: desk.screens };
}

function makeLabel(employee) {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 176;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;

  function redraw(activity) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(33, 29, 25, 0.95)';
    ctx.beginPath();
    ctx.roundRect(28, 18, 584, 140, 10);
    ctx.fill();
    ctx.strokeStyle = employee.accent;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 58px "Comfortaa", Arial, sans-serif';
    ctx.fillText(employee.name, 320, 80);
    ctx.fillStyle = employee.accent;
    let size = 36;
    ctx.font = `650 ${size}px "Comfortaa", Arial, sans-serif`;
    while (ctx.measureText(activity).width > 540 && size > 24) {
      size -= 2;
      ctx.font = `650 ${size}px "Comfortaa", Arial, sans-serif`;
    }
    ctx.fillText(activity, 320, 126);
    texture.needsUpdate = true;
  }

  redraw(employee.role);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
  }));
  sprite.scale.set(1.82, 0.5, 1);
  sprite.position.y = 2.5;
  sprite.renderOrder = 10;
  return { sprite, redraw };
}

function makeArm(employee, appearance, side) {
  const shoulder = new THREE.Group();
  shoulder.position.set(side * 0.37, 1.36, 0.02);
  const upper = cylinder(0.078, 0.09, 0.5, employee.color, [side * 0.035, -0.24, 0]);
  upper.rotation.z = side * 0.12;
  shoulder.add(upper);

  const elbow = new THREE.Group();
  elbow.position.set(side * 0.07, -0.48, 0);
  const forearm = cylinder(0.065, 0.075, 0.44, appearance.skin, [0, -0.2, 0]);
  const hand = sphere(0.095, appearance.skin, [0, -0.46, 0.015]);
  elbow.add(forearm, hand);
  shoulder.add(elbow);
  return { shoulder, elbow };
}

function makeLeg(appearance, side) {
  const hip = new THREE.Group();
  hip.position.set(side * 0.17, 0.9, 0);
  hip.add(cylinder(0.105, 0.12, 0.48, appearance.pants, [0, -0.23, 0]));
  const knee = new THREE.Group();
  knee.position.y = -0.47;
  knee.add(cylinder(0.085, 0.095, 0.44, appearance.pants, [0, -0.21, 0]));
  knee.add(box(0.19, 0.1, 0.36, '#17201d', [0, -0.46, 0.08]));
  hip.add(knee);
  return { hip, knee };
}

function makePerson(employee) {
  const appearance = APPEARANCE[employee.id];
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const torso = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.34, 0.48, 8, 24),
    material(employee.color),
  );
  torso.position.y = 1.12;
  torso.scale.set(1.08, 1, 0.82);
  torso.castShadow = true;
  body.add(torso);
  body.add(cylinder(0.3, 0.34, 0.16, appearance.pants, [0, 0.83, 0], { segments: 24 }));
  body.add(box(0.34, 0.07, 0.04, employee.accent, [0, 1.31, 0.285]));

  const headGroup = new THREE.Group();
  headGroup.position.y = 1.62;
  body.add(headGroup);
  headGroup.add(cylinder(0.11, 0.13, 0.22, appearance.skin, [0, -0.18, 0]));
  const head = sphere(0.32, appearance.skin, [0, 0.08, 0]);
  head.scale.set(0.94, 1.04, 0.96);
  headGroup.add(head);

  const hair = sphere(0.335, appearance.hair, [0, 0.2, -0.035]);
  hair.scale.set(0.98, 0.72, 0.98);
  headGroup.add(hair);
  if (appearance.hairStyle === 'long') {
    const backHair = box(0.48, 0.72, 0.16, appearance.hair, [0, -0.18, -0.27]);
    backHair.rotation.x = 0.05;
    headGroup.add(backHair);
  }
  if (appearance.hairStyle === 'bun') {
    headGroup.add(sphere(0.17, appearance.hair, [0, 0.39, -0.24]));
  }
  if (appearance.hairStyle === 'cap') {
    const cap = sphere(0.345, employee.color, [0, 0.24, -0.015]);
    cap.scale.set(1, 0.58, 1);
    headGroup.add(cap);
    headGroup.add(box(0.48, 0.045, 0.34, employee.accent, [0, 0.23, 0.38]));
  }

  for (const side of [-1, 1]) {
    headGroup.add(sphere(0.032, '#111827', [side * 0.105, 0.1, 0.3], { castShadow: false }));
    const brow = box(0.11, 0.022, 0.025, appearance.hair, [side * 0.105, 0.19, 0.305], {
      castShadow: false,
    });
    brow.rotation.z = side * -0.08;
    headGroup.add(brow);
  }
  headGroup.add(sphere(0.045, appearance.skin, [0, 0.015, 0.325], { castShadow: false }));
  const mouth = new THREE.Mesh(
    new THREE.TorusGeometry(0.075, 0.014, 8, 20, Math.PI),
    material('#7c3f35'),
  );
  mouth.position.set(0, -0.055, 0.305);
  mouth.rotation.z = Math.PI;
  headGroup.add(mouth);

  if (appearance.glasses) {
    for (const side of [-1, 1]) {
      const lens = new THREE.Mesh(
        new THREE.TorusGeometry(0.085, 0.014, 8, 28),
        material('#263746', { roughness: 0.35 }),
      );
      lens.position.set(side * 0.11, 0.1, 0.325);
      headGroup.add(lens);
    }
    headGroup.add(box(0.08, 0.025, 0.025, '#263746', [0, 0.11, 0.33]));
  }
  if (appearance.headphones) {
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.34, 0.035, 10, 32, Math.PI),
      material('#263746'),
    );
    band.position.set(0, 0.16, 0);
    band.rotation.z = 0;
    headGroup.add(band);
    for (const side of [-1, 1]) {
      headGroup.add(cylinder(0.13, 0.13, 0.09, '#263746', [side * 0.34, 0.08, 0], {
        segments: 24,
      }));
      const cup = headGroup.children[headGroup.children.length - 1];
      cup.rotation.z = Math.PI / 2;
    }
  }

  const arms = [makeArm(employee, appearance, -1), makeArm(employee, appearance, 1)];
  const legs = [makeLeg(appearance, -1), makeLeg(appearance, 1)];
  arms.forEach((arm) => body.add(arm.shoulder));
  legs.forEach((leg) => body.add(leg.hip));

  const tablet = new THREE.Group();
  tablet.position.set(-0.34, 0.92, 0.43);
  tablet.rotation.set(-0.48, 0.18, 0.05);
  tablet.add(box(0.42, 0.56, 0.035, '#263746', [0, 0, 0]));
  tablet.add(plane(0.35, 0.48, '#e8f0e9', [0, 0, 0.022]));
  tablet.visible = false;
  body.add(tablet);

  const cup = new THREE.Group();
  cup.position.set(0.42, 0.94, 0.42);
  cup.add(cylinder(0.085, 0.065, 0.2, '#1B202B', [0, 0, 0]));
  cup.add(cylinder(0.088, 0.088, 0.035, employee.accent, [0, 0.11, 0]));
  cup.visible = false;
  body.add(cup);

  const label = makeLabel(employee);
  root.add(label.sprite);

  const statusRing = new THREE.Mesh(
    new THREE.RingGeometry(0.46, 0.56, 48),
    new THREE.MeshBasicMaterial({
      color: STATUS_COLORS.siap,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    }),
  );
  statusRing.rotation.x = -Math.PI / 2;
  statusRing.position.y = 0.04;
  root.add(statusRing);

  root.traverse((child) => {
    child.userData.employeeId = employee.id;
  });

  return {
    root,
    body,
    headGroup,
    arms,
    legs,
    tablet,
    cup,
    label,
    statusRing,
  };
}

function partitionSegmentX(scene, z, x1, x2) {
  const length = x2 - x1;
  if (length <= 0.05) return;
  const center = (x1 + x2) / 2;
  scene.add(box(length, 0.86, 0.15, '#334155', [center, 0.43, z]));
  scene.add(box(length, 0.58, 0.055, '#7DD3FC', [center, 1.15, z], {
    transparent: true,
    opacity: 0.32,
    roughness: 0.18,
    castShadow: false,
  }));
  scene.add(box(length, 0.09, 0.2, '#2A3140', [center, 1.49, z]));
  const posts = Math.max(2, Math.round(length / 1.55) + 1);
  for (let i = 0; i < posts; i += 1) {
    const x = x1 + (length * i) / (posts - 1);
    scene.add(box(0.13, 1.54, 0.2, '#12151C', [x, 0.77, z]));
  }
}

function partitionX(scene, z, doors = []) {
  let start = -12.95;
  const sorted = [...doors].sort((a, b) => a - b);
  for (const door of sorted) {
    partitionSegmentX(scene, z, start, door - 0.62);
    for (const offset of [-0.66, 0.66]) {
      scene.add(box(0.15, 1.82, 0.24, '#F1F5F9', [door + offset, 0.91, z]));
    }
    scene.add(box(1.46, 0.14, 0.26, '#F1F5F9', [door, 1.86, z]));
    start = door + 0.62;
  }
  partitionSegmentX(scene, z, start, 12.95);
}

function partitionZ(scene, x, z1, z2) {
  const length = z2 - z1;
  const center = (z1 + z2) / 2;
  scene.add(box(0.15, 0.86, length, '#2E3A4D', [x, 0.43, center]));
  scene.add(box(0.055, 0.58, length, '#7DD3FC', [x, 1.15, center], {
    transparent: true,
    opacity: 0.32,
    roughness: 0.18,
    castShadow: false,
  }));
  scene.add(box(0.2, 0.09, length, '#2A3140', [x, 1.49, center]));
  const posts = Math.max(2, Math.round(length / 1.55) + 1);
  for (let i = 0; i < posts; i += 1) {
    const z = z1 + (length * i) / (posts - 1);
    scene.add(box(0.2, 1.54, 0.13, '#12151C', [x, 0.77, z]));
  }
}

function makeWindow(width = 2.2, height = 1.65) {
  const group = new THREE.Group();
  group.add(box(width, height, 0.09, '#12151C', [0, 0, 0]));
  group.add(plane(width - 0.18, height - 0.18, '#c7d2bd', [0, 0, 0.055], {
    emissive: new THREE.Color('#8fa58b'),
    emissiveIntensity: 0.32,
    roughness: 0.22,
  }));
  group.add(box(0.07, height - 0.12, 0.11, '#12151C', [0, 0, 0.065]));
  group.add(box(width - 0.12, 0.07, 0.11, '#12151C', [0, 0, 0.065]));
  return group;
}

function makeChair(x, z, rotationY, color = '#4a4238') {
  const chair = new THREE.Group();
  chair.position.set(x, 0, z);
  chair.rotation.y = rotationY;
  chair.add(box(0.58, 0.1, 0.58, color, [0, 0.55, 0]));
  chair.add(box(0.58, 0.72, 0.1, color, [0, 0.98, -0.32]));
  chair.add(cylinder(0.045, 0.045, 0.48, '#263746', [0, 0.28, 0]));
  chair.add(cylinder(0.32, 0.36, 0.06, '#263746', [0, 0.04, 0]));
  return chair;
}

function makeMeetingArea(scene) {
  const rug = plane(6.4, 2.55, '#123B3A', [0, 0.03, 4.55], {
    transparent: true,
    opacity: 0.34,
    roughness: 0.96,
  });
  rug.rotation.x = -Math.PI / 2;
  scene.add(rug);

  const table = new THREE.Group();
  table.position.set(0, 0, 4.55);
  table.add(box(4.15, 0.16, 1.35, '#7c5636', [0, 0.82, 0]));
  table.add(box(3.85, 0.1, 1.08, '#96683f', [0, 0.7, 0]));
  for (const x of [-1.78, 1.78]) {
    for (const z of [-0.48, 0.48]) {
      table.add(box(0.12, 0.76, 0.12, '#12151C', [x, 0.38, z]));
    }
  }
  for (const x of [-1.35, 0, 1.35]) {
    table.add(box(0.52, 0.035, 0.38, '#fbf4e4', [x, 0.925, x === 0 ? 0.14 : -0.14]));
    table.add(cylinder(0.075, 0.06, 0.16, '#c96f3b', [x + 0.38, 0.98, 0.34]));
  }
  scene.add(table);
  scene.add(
    makeChair(-1.35, 3.72, 0, '#9a3f2c'),
    makeChair(0, 3.72, 0, '#173A4A'),
    makeChair(1.35, 3.72, 0, '#6f7d3a'),
    makeChair(-2.45, 4.55, Math.PI / 2, '#1D3348'),
    makeChair(2.45, 4.55, -Math.PI / 2, '#6b4a63'),
    makeChair(-1.35, 5.38, Math.PI, '#2f6f6a'),
    makeChair(1.35, 5.38, Math.PI, '#123B3A'),
  );
}

function makePantry(scene) {
  const rug = plane(4.2, 2.55, '#173A4A', [13.6, 0.03, 4.55], {
    transparent: true,
    opacity: 0.28,
    roughness: 0.96,
  });
  rug.rotation.x = -Math.PI / 2;
  scene.add(rug);

  const counter = new THREE.Group();
  counter.position.set(12.15, 0, 4.55);
  counter.add(box(1.15, 0.95, 3.15, '#4a4238', [0, 0.48, 0]));
  counter.add(box(1.3, 0.12, 3.35, '#1B202B', [0, 1.0, 0]));
  for (const z of [-1.0, 0, 1.0]) {
    counter.add(box(0.06, 0.62, 0.72, '#12151C', [-0.6, 0.48, z]));
    counter.add(sphere(0.045, '#5EEAD4', [-0.65, 0.52, z + 0.24]));
  }
  counter.add(box(0.68, 0.72, 0.72, '#F1F5F9', [0.05, 1.43, -0.95]));
  counter.add(box(0.08, 0.34, 0.42, '#100e0c', [-0.32, 1.48, -0.95]));
  counter.add(cylinder(0.11, 0.09, 0.24, '#fbf4e4', [-0.3, 1.18, -0.45]));
  counter.add(cylinder(0.16, 0.2, 0.42, '#d8cbb2', [0, 1.28, 0.25]));
  for (const z of [0.72, 1.08, 1.38]) {
    counter.add(cylinder(0.085, 0.07, 0.18, '#c96f3b', [-0.28, 1.16, z]));
  }
  scene.add(counter);
  scene.add(box(1.05, 2.0, 0.95, '#d8d2c2', [15.6, 1.0, 6.15]));
  scene.add(makePlant(8.9, 5.75, 0.9));
}

function makeLounge(scene) {
  const rug = plane(4.2, 2.55, '#1D3348', [-13.6, 0.03, 4.55], {
    transparent: true,
    opacity: 0.3,
    roughness: 0.96,
  });
  rug.rotation.x = -Math.PI / 2;
  scene.add(rug);
  const sofa = new THREE.Group();
  sofa.position.set(-14.0, 0, 5.25);
  sofa.add(box(3.0, 0.55, 0.95, '#1D3348', [0, 0.48, 0]));
  sofa.add(box(3.0, 0.85, 0.28, '#294b63', [0, 0.92, 0.42]));
  for (const x of [-1.42, 1.42]) sofa.add(box(0.34, 0.72, 0.95, '#294b63', [x, 0.68, 0]));
  for (const x of [-0.7, 0.7]) sofa.add(box(1.18, 0.18, 0.72, '#416f8f', [x, 0.8, -0.03]));
  scene.add(sofa);
  scene.add(box(1.65, 0.12, 0.72, '#7c5636', [-14.0, 0.48, 4.15]));
  for (const x of [-14.65, -13.35]) scene.add(box(0.09, 0.44, 0.09, '#12151C', [x, 0.22, 4.15]));
  scene.add(makePlant(-11.6, 5.75, 0.9));
}

function buildOfficeShell(scene) {
  const platform = box(34.6, 0.38, 13.6, '#F1F5F9', [0, -0.2, 0.65]);
  scene.add(platform);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(33.9, 12.9),
    new THREE.MeshStandardMaterial({ map: makeFloorTexture(), roughness: 0.88 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0.005, 0.65);
  floor.receiveShadow = true;
  scene.add(floor);

  const runner = plane(33.0, 1.25, '#123B3A', [0, 0.026, 1.72], { roughness: 0.96 });
  runner.rotation.x = -Math.PI / 2;
  scene.add(runner);
  const stripe = plane(33.0, 0.07, '#5EEAD4', [0, 0.034, 1.72], { roughness: 0.9 });
  stripe.rotation.x = -Math.PI / 2;
  scene.add(stripe);

  scene.add(box(34.2, 4.1, 0.2, '#334155', [0, 2.05, -5.82]));
  scene.add(box(0.2, 4.1, 12.9, '#2E3A4D', [-16.95, 2.05, 0.35]));
  scene.add(box(0.2, 4.1, 12.9, '#2E3A4D', [16.95, 2.05, 0.35]));
  scene.add(box(34.2, 0.55, 0.2, '#2E3A4D', [0, 0.27, 6.85]));

  for (const x of ROOM_CENTERS) {
    const window = makeWindow(2.25, 1.25);
    window.position.set(x, 2.38, -5.69);
    scene.add(window);
  }

  partitionX(scene, 0.7, ROOM_CENTERS);
  for (let i = 0; i <= ROOM_CENTERS.length; i += 1) {
    partitionZ(scene, -16.45 + i * ROOM_WIDTH, -5.6, 0.7);
  }

  scene.add(makePendant(0, 4.55), makePendant(-13.6, 4.55), makePendant(13.6, 4.55));
  scene.add(
    makePlant(-15.9, 1.72, 0.82),
    makePlant(15.9, 1.72, 0.82),
    makePlant(-5.55, 5.9, 0.82),
    makePlant(5.55, 5.9, 0.82),
  );

  const bench = new THREE.Group();
  bench.position.set(-5.55, 0, 4.55);
  bench.add(box(2.6, 0.16, 0.58, '#7c5636', [0, 0.58, 0]));
  bench.add(box(2.6, 0.58, 0.13, '#5f4128', [0, 0.96, 0.28]));
  for (const x of [-1.08, 1.08]) bench.add(box(0.11, 0.54, 0.48, '#12151C', [x, 0.27, 0]));
  scene.add(bench);

  const dispenser = new THREE.Group();
  dispenser.position.set(5.55, 0, 4.55);
  dispenser.add(box(0.62, 1.08, 0.62, '#e8e2d2', [0, 0.54, 0]));
  dispenser.add(cylinder(0.24, 0.28, 0.58, '#a9bda8', [0, 1.38, 0], {
    transparent: true,
    opacity: 0.72,
  }));
  scene.add(dispenser);
}

function angleDelta(from, to) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

function turnToward(current, target, amount) {
  const delta = angleDelta(current, target);
  if (Math.abs(delta) <= amount) return target;
  return current + Math.sign(delta) * amount;
}

function stopFor(employee, layout, type, index) {
  if (type === 'desk') {
    return {
      type,
      zone: employee.id,
      x: layout.desk.personX,
      z: layout.desk.personZ,
      facing: layout.desk.facing,
      destination: 'meja kerja',
    };
  }
  if (type === 'board') {
    return {
      type,
      zone: employee.id,
      x: layout.board.personX,
      z: layout.board.personZ,
      facing: layout.board.facing,
      destination: 'papan divisi',
    };
  }
  if (type === 'shelf') {
    return {
      type,
      zone: employee.id,
      x: layout.shelf.personX,
      z: layout.shelf.personZ,
      facing: layout.shelf.facing,
      destination: 'rak arsip',
    };
  }
  if (type === 'meeting') {
    const point = MEETING_POINTS[index % MEETING_POINTS.length];
    return { type, zone: 'common', ...point, destination: 'meja rapat' };
  }
  const point = PANTRY_POINTS[index % PANTRY_POINTS.length];
  return { type, zone: 'pantry', ...point, destination: 'pantry' };
}

function routeTo(view, stop) {
  const points = [];
  const add = (x, z) => {
    const last = points[points.length - 1];
    if (!last || Math.hypot(last.x - x, last.z - z) > 0.08) points.push({ x, z });
  };
  const layout = view.layout;
  const corridorZ = 1.72;

  if (view.zone === stop.zone) {
    if (view.zone === view.employee.id) add(layout.waypoint.x, layout.waypoint.z);
    if (view.zone === 'common') add(stop.x, 3.35);
    if (view.zone === 'pantry') add(9.65, stop.z);
    add(stop.x, stop.z);
    return points;
  }

  if (view.zone === view.employee.id) {
    add(layout.waypoint.x, layout.waypoint.z);
    add(layout.door.x, layout.door.insideZ);
    add(layout.door.x, layout.door.outsideZ);
    add(layout.door.x, corridorZ);
  } else if (view.zone === 'common') {
    add(view.person.root.position.x, 3.35);
    add(0, corridorZ);
  } else if (view.zone === 'pantry') {
    add(9.65, view.person.root.position.z);
    add(13.6, corridorZ);
  }

  if (stop.zone === 'common') {
    add(0, corridorZ);
    add(0, 3.35);
    add(stop.x, 3.35);
  } else if (stop.zone === 'pantry') {
    add(13.6, corridorZ);
    add(9.65, 4.55);
    add(9.65, stop.z);
  } else if (stop.zone === view.employee.id) {
    add(layout.door.x, corridorZ);
    add(layout.door.x, layout.door.outsideZ);
    add(layout.door.x, layout.door.insideZ);
    add(layout.waypoint.x, layout.waypoint.z);
  }

  add(stop.x, stop.z);
  return points;
}

function setArm(arm, shoulderX, shoulderZ, elbowX) {
  arm.shoulder.rotation.set(shoulderX, 0, shoulderZ);
  arm.elbow.rotation.set(elbowX, 0, 0);
}

function setLeg(leg, hipX, kneeX) {
  leg.hip.rotation.set(hipX, 0, 0);
  leg.knee.rotation.set(kneeX, 0, 0);
}

function posePerson(view, elapsed, delta) {
  const { person } = view;
  const walking = view.walking && !view.focused;
  const activity = view.activity;
  const t = elapsed + view.phase;
  const targetPose = !view.focused && !walking && activity === 'desk' ? 1 : 0;
  view.poseBlend += (targetPose - view.poseBlend) * Math.min(1, delta * 5.5);
  const seated = view.poseBlend;

  person.tablet.visible = !view.focused && !walking && ['board', 'meeting', 'shelf'].includes(activity);
  person.cup.visible = !view.focused && !walking && activity === 'pantry';

  let bob = Math.sin(t * 1.7) * 0.012;
  let lean = 0.015 + seated * 0.06;
  let headX = 0.03;
  let headY = Math.sin(t * 0.55) * 0.06;

  setArm(person.arms[0], -0.08, -0.13, -0.2);
  setArm(person.arms[1], -0.08, 0.13, -0.2);
  setLeg(person.legs[0], -1.32 * seated, 1.32 * seated);
  setLeg(person.legs[1], -1.32 * seated, 1.32 * seated);

  if (view.focused) {
    headX = 0;
    headY = 0;
    setArm(person.arms[0], -0.08, -0.16, -0.18);
    setArm(person.arms[1], -2.55 + Math.sin(t * 5) * 0.18, 0.42, -0.35);
  } else if (walking) {
    const swing = Math.sin(view.walkPhase);
    const opposite = Math.sin(view.walkPhase + Math.PI);
    bob = Math.abs(Math.cos(view.walkPhase)) * 0.055;
    lean = 0.075;
    headX = 0.02;
    headY = Math.sin(view.walkPhase * 0.5) * 0.035;
    setLeg(person.legs[0], swing * 0.62, Math.max(0, -Math.cos(view.walkPhase)) * 0.72);
    setLeg(person.legs[1], opposite * 0.62, Math.max(0, Math.cos(view.walkPhase)) * 0.72);
    setArm(person.arms[0], opposite * 0.52 - 0.08, -0.14, -0.34 - Math.max(0, opposite) * 0.22);
    setArm(person.arms[1], swing * 0.52 - 0.08, 0.14, -0.34 - Math.max(0, swing) * 0.22);
  } else if (activity === 'desk') {
    const typingSpeed = view.status === 'dikerjakan' ? 11 : 7.5;
    headX = 0.16 + Math.sin(t * 0.8) * 0.025;
    headY = Math.sin(t * 0.45) * 0.08;
    setArm(person.arms[0], -0.88 + Math.sin(t * typingSpeed) * 0.055, -0.2, -0.48 + Math.cos(t * typingSpeed) * 0.08);
    setArm(person.arms[1], -0.88 + Math.cos(t * typingSpeed) * 0.055, 0.2, -0.48 + Math.sin(t * typingSpeed) * 0.08);
    if (view.status === 'gagal' && Math.sin(t * 0.9) > 0.58) {
      setArm(person.arms[1], -2.25, 0.72, -1.15 + Math.sin(t * 9) * 0.16);
      headX = 0.05;
      headY = 0.22;
    }
  } else if (activity === 'board') {
    headX = -0.04;
    headY = Math.sin(t * 0.7) * 0.08;
    setArm(person.arms[0], -0.58, -0.24, -0.92);
    setArm(
      person.arms[1],
      -1.28 + Math.sin(t * 2.6) * 0.12,
      0.18 + Math.cos(t * 3.4) * 0.1,
      -0.28 + Math.sin(t * 5.2) * 0.14,
    );
  } else if (activity === 'shelf') {
    headX = -0.13;
    lean = -0.025;
    setArm(person.arms[0], -0.32, -0.18, -0.55);
    setArm(person.arms[1], -2.28 + Math.sin(t * 1.8) * 0.12, 0.28, -0.22 + Math.cos(t * 2.2) * 0.12);
  } else if (activity === 'meeting') {
    headX = 0.04 + Math.sin(t * 1.5) * 0.035;
    headY = Math.sin(t * 0.75) * 0.16;
    setArm(person.arms[0], -0.72 + Math.sin(t * 2.4) * 0.16, -0.34, -0.72);
    setArm(person.arms[1], -0.78 + Math.cos(t * 2.1) * 0.18, 0.36, -0.64);
  } else if (activity === 'pantry') {
    const sip = Math.max(0, Math.sin(t * 0.72)) ** 3;
    headX = 0.05 - sip * 0.13;
    setArm(person.arms[0], -0.18, -0.16, -0.34);
    setArm(person.arms[1], -0.72 - sip * 0.42, 0.24, -1.02 - sip * 0.48);
  }

  person.body.position.y = bob - seated * 0.34;
  person.body.rotation.x = lean;
  person.body.rotation.z = walking ? Math.sin(view.walkPhase) * 0.025 : Math.sin(t * 0.8) * 0.008;
  person.headGroup.rotation.x = headX;
  person.headGroup.rotation.y = headY;
}

export function createOffice(container, employees, onSelect) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#2B3342');
  scene.fog = new THREE.Fog('#2B3342', 42, 78);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);
  const cameraTarget = new THREE.Vector3(0, 0.78, 0.15);
  const cameraDirection = new THREE.Vector3(0, 0.31, 0.95).normalize();
  camera.position.copy(cameraTarget).addScaledVector(cameraDirection, 27);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(cameraTarget);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.minDistance = 5;
  controls.maxDistance = 46;
  controls.maxPolarAngle = Math.PI * 0.52;
  controls.minPolarAngle = Math.PI * 0.18;
  controls.zoomToCursor = false;
  controls.screenSpacePanning = false;
  controls.rotateSpeed = 0.72;
  controls.panSpeed = 0.9;
  controls.zoomSpeed = 0.9;
  let userMovedCamera = false;
  let savedCamera = null;
  let cameraGoal = null;
  let cinematic = null;
  controls.addEventListener('start', () => {
    userMovedCamera = true;
    cinematic = null;
  });

  scene.add(new THREE.HemisphereLight('#fff1d6', '#4a3a2c', 2.2));
  const sun = new THREE.DirectionalLight('#ffe0b3', 3.05);
  sun.position.set(9, 14, 11);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -19;
  sun.shadow.camera.right = 19;
  sun.shadow.camera.top = 13;
  sun.shadow.camera.bottom = -13;
  sun.shadow.camera.far = 44;
  scene.add(sun);
  const fill = new THREE.DirectionalLight('#d8e2d2', 0.72);
  fill.position.set(-8, 8, -4);
  scene.add(fill);

  buildOfficeShell(scene);
  makeMeetingArea(scene);
  makePantry(scene);
  makeLounge(scene);

  let motionEnabled = true;
  const employeeViews = new Map();
  const clickTargets = [];
  const initialActivities = ['desk', 'board', 'desk', 'shelf', 'desk', 'board', 'desk'];
  const startWalking = new Set([1, 3, 4, 5]);

  employees.forEach((employee, index) => {
    const layout = roomLayout(employee);
    const room = makeRoom(employee, layout);
    scene.add(room.group);
    clickTargets.push(room.group);

    const person = makePerson(employee);
    scene.add(person.root);
    clickTargets.push(person.root);

    const baseSequence = ['desk', 'board', 'desk', 'shelf', 'meeting', 'desk', 'pantry', 'board', 'desk', 'shelf'];
    const sequence = baseSequence.map((_, offset) => baseSequence[(offset + index * 2) % baseSequence.length]);
    const initialType = initialActivities[index % initialActivities.length];
    const initialStop = stopFor(employee, layout, initialType, index);
    person.root.position.set(initialStop.x, 0, initialStop.z);
    person.root.rotation.y = initialStop.facing;

    const view = {
      employee,
      layout,
      person,
      screens: room.screens,
      index,
      zone: initialStop.zone,
      activity: initialType,
      destination: initialStop.destination,
      route: [],
      walking: false,
      activityRemaining: 1.1 + index * 0.55,
      sequence,
      sequenceIndex: 1,
      speed: 1.18 + (index % 4) * 0.09,
      phase: index * 1.37,
      walkPhase: index * 0.9,
      poseBlend: initialType === 'desk' ? 1 : 0,
      status: 'siap',
      activityLabel: '',
      facing: initialStop.facing,
    };
    redrawLabel(view);
    employeeViews.set(employee.id, view);
  });

  // Label karakter: status singkat log proses yang sedang dikerjakan
  // menang atas teks animasi; tanpa proses aktif kembali ke peran.
  function redrawLabel(view) {
    view.person.label.redraw(view.activityLabel || view.employee.role);
  }

  function chooseNextType(view) {
    let type = view.sequence[view.sequenceIndex % view.sequence.length];
    view.sequenceIndex += 1;
    if ((view.status === 'dikerjakan' || view.status === 'revisi') && (type === 'pantry' || type === 'meeting')) type = 'desk';
    if (view.status === 'persetujuan' && type === 'shelf') type = 'meeting';
    if (view.status === 'gagal' && type === 'pantry') type = 'board';
    if (view.status === 'menunggu' && type === 'desk' && view.sequenceIndex % 3 === 0) type = 'pantry';
    if (type === view.activity && type !== 'desk') {
      type = view.sequence[view.sequenceIndex % view.sequence.length];
      view.sequenceIndex += 1;
    }
    return type;
  }

  function startNextActivity(view) {
    const type = chooseNextType(view);
    const stop = stopFor(view.employee, view.layout, type, view.index);
    view.route = routeTo(view, stop);
    view.nextStop = stop;
    view.walking = view.route.length > 0;
    view.destination = stop.destination;
    redrawLabel(view);
    if (!view.walking) arrive(view);
  }

  function arrive(view) {
    const stop = view.nextStop;
    if (!stop) return;
    view.zone = stop.zone;
    view.activity = stop.type;
    view.facing = stop.facing;
    view.walking = false;
    const jitter = ((view.index * 37 + view.sequenceIndex * 13) % 5) - 2;
    let duration = ACTIVITY_DURATIONS[stop.type] + jitter * 0.55;
    if (view.status === 'dikerjakan' && stop.type === 'desk') duration *= 1.65;
    if (view.status === 'persetujuan' && stop.type === 'meeting') duration *= 1.45;
    if (view.status === 'menunggu' && stop.type === 'pantry') duration *= 1.35;
    view.activityRemaining = Math.max(3.5, duration);
    if (stop.type === 'desk') view.returningToSeat = false;
    redrawLabel(view);
  }

  for (const view of employeeViews.values()) {
    if (startWalking.has(view.index)) startNextActivity(view);
  }

  const selectionRing = new THREE.Mesh(
    new THREE.RingGeometry(0.68, 0.8, 64),
    new THREE.MeshBasicMaterial({
      color: '#5EEAD4',
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
    }),
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.055;
  scene.add(selectionRing);
  let selectedEmployeeId = employees[0]?.id;

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downPosition = null;

  function pickEmployee(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(clickTargets, true);
    return hits.find((hit) => hit.object.userData.employeeId)?.object.userData.employeeId;
  }

  function onPointerDown(event) {
    downPosition = [event.clientX, event.clientY];
  }

  function onPointerUp(event) {
    if (!downPosition) return;
    const moved = Math.hypot(event.clientX - downPosition[0], event.clientY - downPosition[1]);
    downPosition = null;
    if (moved > 6) return;
    const employeeId = pickEmployee(event);
    if (employeeId) onSelect(employeeId);
  }

  function onPointerMove(event) {
    if (event.pointerType !== 'mouse') return;
    renderer.domElement.style.cursor = pickEmployee(event) ? 'pointer' : 'grab';
  }

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('pointermove', onPointerMove);

  function fitViewPose(aspect = camera.aspect || 1.6) {
    const height = aspect < 1 ? 42 : 31;
    return {
      position: new THREE.Vector3(0, height, aspect < 1 ? 16 : 11.5),
      target: new THREE.Vector3(0, 0, 0.7),
    };
  }

  function resize() {
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 420);
    const aspect = width / height;
    camera.aspect = aspect;
    camera.fov = aspect < 1 ? 54 : 42;
    if (!userMovedCamera && !cameraGoal && !cinematic) {
      const fit = fitViewPose(aspect);
      camera.position.copy(fit.position);
      controls.target.copy(fit.target);
    }
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  resize();

  const timer = new THREE.Timer();
  timer.connect(document);
  let frameId = 0;

  function updateAgent(view, delta) {
    if (view.focused) {
      view.person.root.rotation.y = turnToward(view.person.root.rotation.y, 0, delta * 6);
      return;
    }
    if (!motionEnabled && !view.returningToSeat) return;
    if (view.walking) {
      const target = view.route[0];
      if (!target) {
        arrive(view);
        return;
      }
      const dx = target.x - view.person.root.position.x;
      const dz = target.z - view.person.root.position.z;
      const distance = Math.hypot(dx, dz);
      const desiredFacing = Math.atan2(dx, dz);
      const facingDelta = Math.abs(angleDelta(view.person.root.rotation.y, desiredFacing));
      view.person.root.rotation.y = turnToward(
        view.person.root.rotation.y,
        desiredFacing,
        delta * 5.2,
      );
      const speedFactor = facingDelta > 0.55 ? 0.42 : 1;
      const step = Math.min(distance, view.speed * speedFactor * delta);
      if (distance > 0.001) {
        view.person.root.position.x += (dx / distance) * step;
        view.person.root.position.z += (dz / distance) * step;
        view.walkPhase += delta * view.speed * 5.4 * speedFactor;
      }
      if (distance <= 0.055) {
        view.route.shift();
        if (view.route.length === 0) arrive(view);
      }
      return;
    }

    view.person.root.rotation.y = turnToward(view.person.root.rotation.y, view.facing, delta * 4.2);
    if (!motionEnabled) return;
    view.activityRemaining -= delta;
    if (view.activityRemaining <= 0) startNextActivity(view);
  }

  function animate() {
    frameId = requestAnimationFrame(animate);
    timer.update();
    const delta = Math.min(timer.getDelta(), 0.05);
    const elapsed = timer.getElapsed();

    for (const view of employeeViews.values()) {
      updateAgent(view, delta);
      posePerson(view, elapsed, delta);
      const pulse = view.status === 'dikerjakan' ? 0.78 : 0.52;
      view.screens.forEach((screen, screenIndex) => {
        screen.material.emissiveIntensity = pulse + Math.sin(elapsed * 2.2 + view.index + screenIndex) * 0.12;
      });
      view.person.statusRing.scale.setScalar(1 + Math.sin(elapsed * 2.6 + view.index) * 0.035);
    }

    const selected = employeeViews.get(selectedEmployeeId);
    if (selected) {
      selectionRing.position.x = selected.person.root.position.x;
      selectionRing.position.z = selected.person.root.position.z;
      selectionRing.scale.setScalar(1 + Math.sin(elapsed * 3.2) * 0.04);
    }

    if (cinematic) {
      cinematic.t += delta;
      const seg = 4.6;
      const idx = Math.floor(cinematic.t / seg) % ROOM_CENTERS.length;
      const local = (cinematic.t % seg) / seg;
      const cx = ROOM_CENTERS[idx];
      const side = idx % 2 === 0 ? 1 : -1;
      // Angle sweep: enter from one side high, push in low across the room, pull out the other side.
      const angle = side * THREE.MathUtils.lerp(0.85, -0.85, local);
      const push = Math.sin(local * Math.PI);
      const dist = THREE.MathUtils.lerp(10.5, 6.2, push);
      const height = THREE.MathUtils.lerp(7.2, 3.4, push);
      const desired = new THREE.Vector3(
        cx + Math.sin(angle) * dist * 0.62,
        height,
        -2.4 + Math.cos(angle) * dist,
      );
      const look = new THREE.Vector3(cx, 0.85, -2.6);
      const blend = 1 - Math.exp(-delta * 2.6);
      camera.position.lerp(desired, blend);
      controls.target.lerp(look, blend);
      cameraGoal = null;
    }
    if (cameraGoal) {
      const blend = 1 - Math.exp(-delta * 3.2);
      camera.position.lerp(cameraGoal.position, blend);
      controls.target.lerp(cameraGoal.target, blend);
      if (camera.position.distanceTo(cameraGoal.position) < 0.03 && !cameraGoal.hold) {
        cameraGoal = null;
        controls.enabled = true;
      }
    }
    controls.target.x = THREE.MathUtils.clamp(controls.target.x, -15.8, 15.8);
    controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0, 3.2);
    controls.target.z = THREE.MathUtils.clamp(controls.target.z, -4.2, 5.8);
    controls.update();
    renderer.render(scene, camera);
  }
  animate();

  return {
    select(employeeId) {
      if (employeeViews.has(employeeId)) selectedEmployeeId = employeeId;
    },
    setFocused(employeeId) {
      cinematic = null;
      if (employeeId && !savedCamera) {
        savedCamera = { position: camera.position.clone(), target: controls.target.clone() };
      }
      if (!employeeId && savedCamera) {
        cameraGoal = { position: savedCamera.position, target: savedCamera.target, hold: false };
        savedCamera = null;
        controls.enabled = false;
      }
      for (const view of employeeViews.values()) {
        const focused = view.employee.id === employeeId;
        if (focused && !view.focused) { view.walking = false; view.route = []; }
        if (!focused && view.focused) view.activityRemaining = Math.min(view.activityRemaining, 1.2);
        view.focused = focused;
      }
      if (employeeId && employeeViews.has(employeeId)) {
        selectedEmployeeId = employeeId;
        const view = employeeViews.get(employeeId);
        const pos = view.person.root.position;
        cameraGoal = {
          position: new THREE.Vector3(pos.x + 1.15, 1.85, pos.z + 4.6),
          target: new THREE.Vector3(pos.x + 0.95, 1.05, pos.z),
          hold: true,
        };
        controls.enabled = false;
      }
    },
    setMotionEnabled(enabled) {
      motionEnabled = Boolean(enabled);
      if (!motionEnabled) {
        for (const view of employeeViews.values()) {
          if (view.focused) continue;
          const stop = stopFor(view.employee, view.layout, 'desk', view.index);
          view.nextStop = stop;
          view.route = routeTo(view, stop);
          view.walking = view.route.length > 0;
          view.returningToSeat = true;
          view.destination = stop.destination;
          redrawLabel(view);
          if (!view.walking) { arrive(view); view.returningToSeat = false; }
        }
        return;
      }
      for (const view of employeeViews.values()) view.returningToSeat = false;
      const anyoneMoving = [...employeeViews.values()].some((view) => view.walking || view.activity !== 'desk');
      if (!anyoneMoving) {
        for (const view of employeeViews.values()) {
          if (startWalking.has(view.index)) startNextActivity(view);
        }
      }
    },
    setActivityLabels(labelByEmployee) {
      for (const [employeeId, view] of employeeViews) {
        const label = labelByEmployee?.[employeeId] || '';
        if (label === view.activityLabel) continue;
        view.activityLabel = label;
        redrawLabel(view);
      }
    },
    setStatuses(statusByEmployee) {
      for (const [employeeId, view] of employeeViews) {
        const status = statusByEmployee[employeeId] ?? 'siap';
        view.status = status;
        view.person.statusRing.material.color.set(STATUS_COLORS[status] ?? STATUS_COLORS.siap);
      }
    },
    zoomBy(factor) {
      cinematic = null;
      const offset = camera.position.clone().sub(controls.target);
      // Jarak tujuan tidak boleh di bawah minDistance OrbitControls:
      // controls.update() akan menarik kamera balik dan zoom terasa terkunci.
      const distance = THREE.MathUtils.clamp(
        offset.length() * factor, controls.minDistance, controls.maxDistance,
      );
      cameraGoal = {
        position: controls.target.clone().add(offset.normalize().multiplyScalar(distance)),
        target: controls.target.clone(),
        hold: false,
      };
      controls.enabled = false;
      userMovedCamera = true;
    },
    fitView() {
      cinematic = null;
      const fit = fitViewPose();
      cameraGoal = { position: fit.position, target: fit.target, hold: false };
      controls.enabled = false;
      userMovedCamera = true;
    },
    toggleCinematic() {
      if (cinematic) {
        cinematic = null;
        cameraGoal = null;
        controls.enabled = true;
        return false;
      }
      cinematic = { t: 0 };
      controls.enabled = false;
      userMovedCamera = true;
      return true;
    },
    stopCinematic() {
      cinematic = null;
      if (cameraGoal?.hold) cameraGoal = null;
      controls.enabled = true;
    },
    destroy() {
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      controls.dispose();
      timer.dispose();
      scene.traverse((child) => {
        child.geometry?.dispose?.();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((item) => {
          item?.map?.dispose?.();
          item?.dispose?.();
        });
      });
      renderer.dispose();
      container.replaceChildren();
    },
  };
}
