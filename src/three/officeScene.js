import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const STATUS_COLORS = {
  siap: '#22c55e',
  menunggu: '#f59e0b',
  dikerjakan: '#38bdf8',
  persetujuan: '#c084fc',
  gagal: '#ef4444',
};

function material(color, options = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.04, ...options });
}

function box(width, height, depth, color, position, options) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material(color, options));
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function cylinder(radiusTop, radiusBottom, height, color, position, segments = 24) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments),
    material(color),
  );
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function makeLabel(employee) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 140;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = 'rgba(18, 35, 31, 0.94)';
  ctx.beginPath();
  ctx.roundRect(36, 18, 440, 104, 6);
  ctx.fill();
  ctx.strokeStyle = employee.accent;
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 42px "Bricolage Grotesque", Arial, sans-serif';
  ctx.fillText(employee.name, 256, 66);
  ctx.fillStyle = employee.accent;
  ctx.font = '600 27px "Public Sans", Arial, sans-serif';
  ctx.fillText(employee.role, 256, 104);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(2.15, 0.59, 1);
  sprite.position.y = 2.62;
  return sprite;
}

function makeWallSign() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 220;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#12332f';
  ctx.beginPath();
  ctx.roundRect(12, 12, 1000, 196, 8);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 76px "Bricolage Grotesque", Arial, sans-serif';
  ctx.fillText('TAHUKAH PIKIRAN', 512, 102);
  ctx.fillStyle = '#e8b45a';
  ctx.font = '600 38px "Public Sans", Arial, sans-serif';
  ctx.fillText('Monitoring • Produksi • Evaluasi', 512, 164);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(6.4, 1.38),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true }),
  );
  sign.position.set(0, 3.65, -4.92);
  return sign;
}

function makeEmployee(employee) {
  const group = new THREE.Group();
  group.position.set(...employee.position);
  group.userData.employeeId = employee.id;

  const desk = new THREE.Group();
  desk.position.z = 0.62;
  desk.add(box(1.55, 0.13, 0.72, '#8a5a33', [0, 0.78, 0]));
  desk.add(box(0.09, 0.74, 0.09, '#475569', [-0.66, 0.39, -0.25]));
  desk.add(box(0.09, 0.74, 0.09, '#475569', [0.66, 0.39, -0.25]));
  desk.add(box(0.09, 0.74, 0.09, '#475569', [-0.66, 0.39, 0.25]));
  desk.add(box(0.09, 0.74, 0.09, '#475569', [0.66, 0.39, 0.25]));
  desk.add(box(0.78, 0.5, 0.06, '#0f172a', [0, 1.18, -0.14]));
  const screen = box(0.68, 0.4, 0.025, employee.color, [0, 1.18, -0.105], {
    emissive: new THREE.Color(employee.color),
    emissiveIntensity: 0.55,
  });
  desk.add(screen);
  desk.add(box(0.58, 0.035, 0.2, '#d8cdb4', [0, 0.87, 0.16]));
  group.add(desk);

  const person = new THREE.Group();
  person.position.z = -0.08;
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.31, 0.55, 8, 20), material(employee.color));
  body.position.y = 1.05;
  body.castShadow = true;
  person.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 32, 24), material('#f2c29b'));
  head.position.y = 1.82;
  head.castShadow = true;
  person.add(head);

  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.355, 32, 20), material('#292524'));
  hair.scale.set(1, 0.72, 1);
  hair.position.set(0, 1.98, -0.035);
  person.add(hair);

  for (const x of [-0.11, 0.11]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), material('#111827'));
    eye.position.set(x, 1.84, 0.325);
    person.add(eye);
  }

  const arms = [];
  for (const side of [-1, 1]) {
    const armPivot = new THREE.Group();
    armPivot.position.set(side * 0.34, 1.28, 0.05);
    const arm = cylinder(0.075, 0.085, 0.62, employee.color, [side * 0.08, -0.25, 0.13]);
    arm.rotation.z = side * -0.35;
    arm.rotation.x = -0.72;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.1, 18, 14), material('#f2c29b'));
    hand.position.set(side * 0.18, -0.48, 0.38);
    armPivot.add(arm, hand);
    person.add(armPivot);
    arms.push(armPivot);
  }

  for (const side of [-1, 1]) {
    const leg = cylinder(0.1, 0.11, 0.66, '#334155', [side * 0.16, 0.36, 0]);
    const shoe = box(0.2, 0.1, 0.34, '#111827', [side * 0.16, 0.05, 0.07]);
    person.add(leg, shoe);
  }

  group.add(person);
  group.add(makeLabel(employee));

  const statusRing = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.72, 48),
    new THREE.MeshBasicMaterial({ color: STATUS_COLORS.siap, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
  );
  statusRing.rotation.x = -Math.PI / 2;
  statusRing.position.y = 0.025;
  group.add(statusRing);

  group.traverse((child) => {
    child.userData.employeeId = employee.id;
  });

  return { group, person, arms, statusRing, screen };
}

function makePlant(x, z, scale = 1) {
  const plant = new THREE.Group();
  plant.position.set(x, 0, z);
  plant.scale.setScalar(scale);
  plant.add(cylinder(0.28, 0.36, 0.55, '#b45309', [0, 0.28, 0]));
  plant.add(cylinder(0.045, 0.06, 0.8, '#166534', [0, 0.85, 0]));
  for (let i = 0; i < 7; i += 1) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.28, 18, 12), material(i % 2 ? '#22c55e' : '#15803d'));
    const angle = (i / 7) * Math.PI * 2;
    leaf.scale.set(0.55, 1.25, 0.55);
    leaf.position.set(Math.cos(angle) * 0.24, 1.35 + (i % 3) * 0.13, Math.sin(angle) * 0.24);
    leaf.rotation.z = Math.cos(angle) * 0.45;
    leaf.rotation.x = Math.sin(angle) * -0.45;
    leaf.castShadow = true;
    plant.add(leaf);
  }
  return plant;
}

export function createOffice(container, employees, onSelect) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0c2421');
  scene.fog = new THREE.Fog('#0c2421', 17, 31);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(0, 6.6, 10.6);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.1, -0.4);
  controls.enableDamping = true;
  controls.minDistance = 6;
  controls.maxDistance = 18;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.minPolarAngle = Math.PI * 0.18;

  scene.add(new THREE.HemisphereLight('#fff4d6', '#29463f', 2.0));
  const sun = new THREE.DirectionalLight('#ffe2ad', 3.0);
  sun.position.set(5, 9, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -9;
  sun.shadow.camera.right = 9;
  sun.shadow.camera.top = 8;
  sun.shadow.camera.bottom = -8;
  scene.add(sun);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(15, 10), material('#29463f'));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const rug = new THREE.Mesh(new THREE.CircleGeometry(4.7, 64), material('#cbb98f'));
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0, 0.012, -0.25);
  rug.scale.set(1.28, 0.66, 1);
  rug.receiveShadow = true;
  scene.add(rug);

  const backWall = box(15, 5.2, 0.18, '#e9dfca', [0, 2.6, -5.05]);
  const leftWall = box(0.18, 5.2, 10, '#d9dfcf', [-7.5, 2.6, 0]);
  const rightWall = box(0.18, 5.2, 10, '#e3d3ae', [7.5, 2.6, 0]);
  scene.add(backWall, leftWall, rightWall, makeWallSign());

  for (const x of [-5.9, 5.9]) {
    const windowFrame = box(2.1, 2.2, 0.08, '#9db8ad', [x, 2.65, -4.92], {
      emissive: new THREE.Color('#6f9184'),
      emissiveIntensity: 0.25,
    });
    scene.add(windowFrame);
  }

  scene.add(makePlant(-6.6, 3.4, 1.15), makePlant(6.6, 3.4, 1.15), makePlant(-6.7, -3.9, 0.9), makePlant(6.7, -3.9, 0.9));

  const employeeViews = new Map();
  for (const employee of employees) {
    const view = makeEmployee(employee);
    employeeViews.set(employee.id, view);
    scene.add(view.group);
  }

  const selectionRing = new THREE.Mesh(
    new THREE.RingGeometry(0.82, 0.94, 64),
    new THREE.MeshBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.95, side: THREE.DoubleSide }),
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.04;
  scene.add(selectionRing);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downPosition = null;

  renderer.domElement.addEventListener('pointerdown', (event) => {
    downPosition = [event.clientX, event.clientY];
  });

  renderer.domElement.addEventListener('pointerup', (event) => {
    if (!downPosition) return;
    const moved = Math.hypot(event.clientX - downPosition[0], event.clientY - downPosition[1]);
    downPosition = null;
    if (moved > 6) return;

    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects([...employeeViews.values()].map((view) => view.group), true);
    const employeeId = hits[0]?.object.userData.employeeId;
    if (employeeId) onSelect(employeeId);
  });

  function resize() {
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 420);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  resize();

  const clock = new THREE.Clock();
  let frameId = 0;
  function animate() {
    frameId = requestAnimationFrame(animate);
    const elapsed = clock.getElapsedTime();
    let index = 0;
    for (const view of employeeViews.values()) {
      view.person.position.y = Math.sin(elapsed * 2 + index * 0.8) * 0.035;
      view.arms[0].rotation.x = Math.sin(elapsed * 5 + index) * 0.08;
      view.arms[1].rotation.x = Math.cos(elapsed * 5 + index) * 0.08;
      view.screen.material.emissiveIntensity = 0.45 + Math.sin(elapsed * 2.4 + index) * 0.14;
      index += 1;
    }
    selectionRing.scale.setScalar(1 + Math.sin(elapsed * 3) * 0.035);
    controls.update();
    renderer.render(scene, camera);
  }
  animate();

  return {
    select(employeeId) {
      const employee = employees.find((item) => item.id === employeeId);
      if (!employee) return;
      selectionRing.position.x = employee.position[0];
      selectionRing.position.z = employee.position[2];
    },
    setStatuses(statusByEmployee) {
      for (const [employeeId, view] of employeeViews) {
        const status = statusByEmployee[employeeId] ?? 'siap';
        view.statusRing.material.color.set(STATUS_COLORS[status] ?? STATUS_COLORS.siap);
      }
    },
    destroy() {
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.dispose();
      container.replaceChildren();
    },
  };
}
