import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Exercise } from '../types';
import { demoFor, type Demo, type Pose } from './poses';

const DEG = Math.PI / 180;

// Body proportions in metres, roughly an average adult.
const L = {
  hipW: 0.1, thigh: 0.44, shin: 0.43, foot: 0.19,
  abdomen: 0.24, chest: 0.24, shoulderW: 0.19, upperArm: 0.29, forearm: 0.26, head: 0.11,
};

interface Rig {
  root: THREE.Group;
  spine: THREE.Group;
  chest: THREE.Group;
  neck: THREE.Group;
  sh: [THREE.Group, THREE.Group];
  elb: [THREE.Group, THREE.Group];
  hand: [THREE.Object3D, THREE.Object3D];
  hip: [THREE.Group, THREE.Group];
  knee: [THREE.Group, THREE.Group];
  ankle: [THREE.Group, THREE.Group];
  /** Points that can touch the floor, with their radius. */
  contacts: { o: THREE.Object3D; r: number }[];
  backContacts: THREE.Object3D[];
}

function capsule(len: number, r: number, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.001, len - 2 * r), 6, 14), mat);
  m.position.y = -len / 2;
  return m;
}

function marker(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Object3D {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

function buildRig(skin: THREE.Material, shirt: THREE.Material, shorts: THREE.Material, shoe: THREE.Material): Rig {
  const root = new THREE.Group();
  const contacts: Rig['contacts'] = [];
  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.12, 6, 14), shorts);
  pelvis.rotation.z = Math.PI / 2;
  pelvis.scale.set(1, 1, 0.8);
  root.add(pelvis);

  const spine = new THREE.Group();
  spine.position.y = 0.03;
  root.add(spine);
  const abdomen = capsule(L.abdomen, 0.115, shirt);
  abdomen.position.y = L.abdomen / 2;
  abdomen.scale.set(1.15, 1, 0.8);
  spine.add(abdomen);
  const chest = new THREE.Group();
  chest.position.y = L.abdomen;
  spine.add(chest);
  const torso = capsule(L.chest, 0.15, shirt);
  torso.position.y = L.chest / 2;
  torso.scale.set(1.15, 1, 0.75);
  chest.add(torso);
  const neck = new THREE.Group();
  neck.position.y = L.chest + 0.02;
  chest.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(L.head, 20, 16), skin);
  head.position.y = 0.13;
  head.scale.set(0.9, 1.05, 1);
  neck.add(head);
  const neckMesh = capsule(0.1, 0.045, skin);
  neckMesh.position.y = 0.04;
  neck.add(neckMesh);
  contacts.push({ o: marker(neck, 0, 0.13, 0), r: L.head });

  const backContacts = [marker(spine, 0, 0.05, -0.1), marker(chest, 0, 0.15, -0.11), marker(root, 0, -0.03, -0.1)];
  for (const b of backContacts) contacts.push({ o: b, r: 0.01 });
  contacts.push({ o: marker(chest, 0, 0.15, 0.12), r: 0.01 });
  contacts.push({ o: marker(root, 0, 0, 0.1), r: 0.01 });

  const sh: Rig['sh'] = [new THREE.Group(), new THREE.Group()];
  const elb: Rig['elb'] = [new THREE.Group(), new THREE.Group()];
  const hand: Rig['hand'] = [new THREE.Object3D(), new THREE.Object3D()];
  const hip: Rig['hip'] = [new THREE.Group(), new THREE.Group()];
  const knee: Rig['knee'] = [new THREE.Group(), new THREE.Group()];
  const ankle: Rig['ankle'] = [new THREE.Group(), new THREE.Group()];
  for (const [i, side] of [
    [0, 1],
    [1, -1],
  ] as const) {
    // Arms (index 0 = left, on +x because the figure faces +z).
    sh[i].position.set(side * L.shoulderW, L.chest - 0.03, 0);
    sh[i].rotation.order = 'XZY';
    chest.add(sh[i]);
    sh[i].add(capsule(L.upperArm, 0.05, shirt));
    elb[i].position.y = -L.upperArm;
    sh[i].add(elb[i]);
    elb[i].add(capsule(L.forearm, 0.042, skin));
    hand[i].position.y = -L.forearm - 0.04;
    elb[i].add(hand[i]);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), skin);
    palm.scale.set(0.8, 1.2, 0.6);
    hand[i].add(palm);
    contacts.push({ o: hand[i], r: 0.04 }, { o: elb[i], r: 0.045 });

    // Legs.
    hip[i].position.set(side * L.hipW, -0.07, 0);
    hip[i].rotation.order = 'XZY';
    root.add(hip[i]);
    hip[i].add(capsule(L.thigh, 0.075, shorts));
    knee[i].position.y = -L.thigh;
    hip[i].add(knee[i]);
    knee[i].add(capsule(L.shin, 0.058, skin));
    ankle[i].position.y = -L.shin;
    knee[i].add(ankle[i]);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, L.foot), shoe);
    foot.position.set(0, -0.035, L.foot / 2 - 0.05);
    ankle[i].add(foot);
    contacts.push({ o: marker(ankle[i], 0, -0.07, L.foot - 0.05), r: 0 }, { o: marker(ankle[i], 0, -0.07, -0.05), r: 0 }, { o: knee[i], r: 0.06 });
  }
  return { root, spine, chest, neck, sh, elb, hand, hip, knee, ankle, contacts, backContacts };
}

function applyPose(rig: Rig, p: Pose) {
  rig.root.rotation.order = 'YXZ';
  rig.root.rotation.set(p.lean * DEG, p.yaw * DEG, p.roll * DEG);
  rig.spine.rotation.set(p.spine * DEG * 0.5, p.twist * DEG * 0.5, 0);
  rig.chest.rotation.set(p.spine * DEG * 0.5, p.twist * DEG * 0.5, 0);
  rig.neck.rotation.set(p.neck * DEG, 0, 0);
  const side = [
    [p.shL, p.shAbdL, p.shRotL, p.elbL, p.hipL, p.hipAbdL, p.kneeL, p.ankleL, 1],
    [p.shR, p.shAbdR, p.shRotR, p.elbR, p.hipR, p.hipAbdR, p.kneeR, p.ankleR, -1],
  ];
  side.forEach(([sh, abd, rot, elb, hip, hipAbd, knee, ankle, s], i) => {
    rig.sh[i].rotation.set(-sh * DEG, rot * s * DEG, abd * s * DEG);
    rig.elb[i].rotation.set(-elb * DEG, 0, 0);
    rig.hip[i].rotation.set(-hip * DEG, 0, hipAbd * s * DEG);
    rig.knee[i].rotation.set(knee * DEG, 0, 0);
    rig.ankle[i].rotation.set(-ankle * DEG, 0, 0);
  });
}

const tmp = new THREE.Vector3();

/** Sets the body height so it stands on the floor (or hangs from the bar), then adds any jump height. */
function place(rig: Rig, demo: Demo, p: Pose, barY: number) {
  rig.root.position.set(p.shift, 0, 0);
  rig.root.updateMatrixWorld(true);
  if (demo.seated) {
    rig.root.position.y = 0.53 + p.air;
    return;
  }
  if (demo.anchor === 'hands') {
    const y = Math.max(...rig.hand.map((h) => h.getWorldPosition(tmp).y));
    rig.root.position.y = barY - y - 0.02;
    return;
  }
  let min = Infinity;
  for (const c of rig.contacts) min = Math.min(min, c.o.getWorldPosition(tmp).y - c.r);
  rig.root.position.y = -min + p.air;
}

function lerpPose(a: Pose, b: Pose, t: number): Pose {
  const out = { ...a };
  for (const k of Object.keys(a) as (keyof Pose)[]) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

/** Where in the rep we are: walks through the key poses and back, easing in and out of each. */
export function poseAt(demo: Demo, time: number): Pose {
  const f = demo.frames;
  const loop = f.length > 2 ? [...f, f[0]] : [f[0], f[1], f[0]];
  const segs = loop.length - 1;
  const u = ((((time / demo.seconds) % 1) + 1) % 1) * segs;
  const i = Math.max(0, Math.min(segs - 1, Math.floor(u)));
  let t = u - i;
  t = t * t * (3 - 2 * t);
  if (demo.hold) t = 0.5 - 0.5 * Math.cos(Math.PI * (u - i));
  return lerpPose(loop[i], loop[i + 1], t);
}

function css(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export default function Demo3D({ ex }: { ex: Exercise }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(true);
  const playRef = useRef(true);
  playRef.current = playing;

  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setFailed(true);
      return;
    }
    const demo = demoFor(ex);
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    el.appendChild(renderer.domElement);
    renderer.domElement.setAttribute('aria-hidden', 'true');

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xe8fff1, 0x0b1a10, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(2, 4, 3);
    scene.add(sun);
    const rim = new THREE.DirectionalLight(css('--emerald', '#34d399'), 1.1);
    rim.position.set(-3, 2, -3);
    scene.add(rim);

    const skin = new THREE.MeshStandardMaterial({ color: css('--mint', '#a8f0c6'), roughness: 0.55 });
    const shirt = new THREE.MeshStandardMaterial({ color: css('--emerald', '#34d399'), roughness: 0.6 });
    const shorts = new THREE.MeshStandardMaterial({ color: '#1f6b4a', roughness: 0.7 });
    const shoe = new THREE.MeshStandardMaterial({ color: css('--accent', '#c2f24e'), roughness: 0.5 });
    const metal = new THREE.MeshStandardMaterial({ color: '#c9d6cf', roughness: 0.35, metalness: 0.6 });
    const plate = new THREE.MeshStandardMaterial({ color: '#2b3a31', roughness: 0.8 });
    const wood = new THREE.MeshStandardMaterial({ color: '#3b5244', roughness: 0.9 });

    const turntable = new THREE.Group();
    scene.add(turntable);
    const rig = buildRig(skin, shirt, shorts, shoe);
    turntable.add(rig.root);

    // Floor: a soft disc so the figure has something to stand on.
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.3, 48), new THREE.MeshBasicMaterial({ color: css('--track', '#223529'), transparent: true, opacity: 0.85 }));
    floor.rotation.x = -Math.PI / 2;
    turntable.add(floor);

    // Work out how big the movement is across all its poses, to frame the camera.
    const barY = demo.barY ?? 2.25;
    const box = new THREE.Box3();
    for (let k = 0; k <= 24; k++) {
      const p = poseAt(demo, (k / 24) * demo.seconds);
      applyPose(rig, p);
      place(rig, demo, p, barY);
      rig.root.updateMatrixWorld(true);
      for (const c of rig.contacts) box.expandByPoint(c.o.getWorldPosition(tmp));
      for (const h of rig.hand) box.expandByPoint(h.getWorldPosition(tmp));
    }
    box.expandByPoint(new THREE.Vector3(0, 0, 0));

    // Props.
    const bar = () => {
      const g = new THREE.Group();
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.7, 10), metal);
      shaft.rotation.z = Math.PI / 2;
      g.add(shaft);
      for (const x of [-0.68, 0.68]) {
        const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 24), plate);
        pl.rotation.z = Math.PI / 2;
        pl.position.x = x;
        g.add(pl);
      }
      return g;
    };
    const dumbbell = () => {
      const g = new THREE.Group();
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.2, 8), metal);
      h.rotation.z = Math.PI / 2;
      g.add(h);
      for (const x of [-0.1, 0.1]) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.06, 14), plate);
        b.rotation.z = Math.PI / 2;
        b.position.x = x;
        g.add(b);
      }
      return g;
    };
    let handBar: THREE.Group | null = null;
    let bell: THREE.Mesh | null = null;
    for (const prop of demo.props) {
      if (prop === 'barBack') {
        const b = bar();
        b.position.set(0, L.chest - 0.02, -0.1);
        rig.chest.add(b);
      } else if (prop === 'barHands') {
        handBar = bar();
        turntable.add(handBar);
      } else if (prop === 'dumbbells') {
        for (const h of rig.hand) {
          const db = dumbbell();
          db.position.y = -0.01;
          h.add(db);
        }
      } else if (prop === 'kettlebell') {
        bell = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), plate);
        turntable.add(bell);
      } else if (prop === 'pullBar') {
        const pb = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.4, 10), metal);
        pb.rotation.z = Math.PI / 2;
        pb.position.y = barY;
        turntable.add(pb);
      } else if (prop === 'bench') {
        const first = poseAt(demo, 0);
        applyPose(rig, first);
        place(rig, demo, first, barY);
        rig.root.updateMatrixWorld(true);
        const lying = Math.abs(first.lean) > 45;
        const top = demo.seated ? 0.45 : Math.max(0.2, Math.min(...rig.backContacts.map((b) => b.getWorldPosition(tmp).y)) - 0.01);
        const len = lying ? 1.1 : 0.45;
        const bench = new THREE.Mesh(new THREE.BoxGeometry(0.32, top, len), wood);
        const at = rig.root.getWorldPosition(new THREE.Vector3());
        bench.position.set(at.x, top / 2, lying ? (first.lean < 0 ? at.z - 0.25 : at.z + 0.25) : at.z - 0.05);
        turntable.add(bench);
      } else if (prop === 'box') {
        const bx = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.45), wood);
        const id = ex.id;
        bx.position.set(0, 0.2, id === 'drop-landing' ? -0.55 : 0.55);
        if (id === 'step-up' || id === 'db-step-up') bx.position.set(L.hipW, 0.2, 0.4);
        turntable.add(bx);
      }
    }

    if (demo.barY && demo.anchor === 'hands') {
      // Dip bars: a rail under each hand, running front to back.
      for (const x of [-0.27, 0.27]) {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 10), metal);
        rail.rotation.x = Math.PI / 2;
        rail.position.set(x, demo.barY - 0.04, 0.05);
        turntable.add(rail);
      }
    }

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    const center = box.getCenter(new THREE.Vector3());
    // Fit a sphere around every pose, so the whole movement stays in view however the figure is turned.
    const radius = Math.max(0.6, box.getSize(new THREE.Vector3()).length() / 2);
    let angle = demo.view * DEG;
    const fit = () => {
      const w = el.clientWidth || 300;
      const h = el.clientHeight || 260;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const halfV = (camera.fov * DEG) / 2;
      const halfH = Math.atan(Math.tan(halfV) * camera.aspect);
      const d = (radius * 1.02) / Math.sin(Math.min(halfV, halfH));
      camera.position.set(0, center.y + d * 0.12, d);
      camera.lookAt(0, center.y, 0);
      camera.updateProjectionMatrix();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);

    // Drag to turn the figure.
    let dragX: number | null = null;
    const down = (e: PointerEvent) => {
      dragX = e.clientX;
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (dragX == null) return;
      angle += (e.clientX - dragX) * 0.012;
      dragX = e.clientX;
    };
    const up = () => (dragX = null);
    renderer.domElement.addEventListener('pointerdown', down);
    renderer.domElement.addEventListener('pointermove', move);
    renderer.domElement.addEventListener('pointerup', up);
    renderer.domElement.addEventListener('pointercancel', up);

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let time = 0;
    let last = performance.now();
    let raf = 0;
    const frame = (now: number) => {
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
      last = now;
      if (playRef.current) time += dt * (reduce ? 0.5 : 1);
      const p = poseAt(demo, time);
      applyPose(rig, p);
      place(rig, demo, p, barY);
      turntable.rotation.y = -angle;
      rig.root.updateMatrixWorld(true);
      if (handBar) {
        const a = rig.hand[0].getWorldPosition(new THREE.Vector3());
        const b = rig.hand[1].getWorldPosition(new THREE.Vector3());
        turntable.worldToLocal(a);
        turntable.worldToLocal(b);
        handBar.position.copy(a.add(b).multiplyScalar(0.5));
      }
      if (bell) {
        const a = rig.hand[0].getWorldPosition(new THREE.Vector3());
        const b = rig.hand[1].getWorldPosition(new THREE.Vector3());
        turntable.worldToLocal(a);
        turntable.worldToLocal(b);
        bell.position.copy(a.add(b).multiplyScalar(0.5));
        bell.position.y -= 0.08;
      }
      renderer.render(scene, camera);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    // Pause drawing while the demo is scrolled out of view, to save battery.
    const io = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(raf);
      if (entry.isIntersecting) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    });
    io.observe(el);

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
      for (const m of [skin, shirt, shorts, shoe, metal, plate, wood]) m.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [ex]);

  if (failed) return <p className="muted small">This phone could not show the 3D demo, so follow the steps below.</p>;
  return (
    <div className="demo3d">
      <div ref={host} className="demo3d-canvas" role="img" aria-label={`3D figure showing how to do ${ex.name}`} />
      <div className="demo3d-bar">
        <span className="muted small">Drag to turn</span>
        <button className="btn small ghost" onClick={() => setPlaying(!playing)} aria-pressed={!playing}>
          {playing ? 'Pause' : 'Play'}
        </button>
      </div>
    </div>
  );
}
