/** The 3D view: package, die with bond wires and signal pulses, and the register city. */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { hx } from './datasheet.ts';
import { esc, GN, RM, UH, UN } from './dom.ts';
import { BLK, PINS, blkOfPin, blkOfReg, byId, chanOfReg, litFor, pinName, regAt, regWho, type RegEntry } from './datasheet.ts';
import { selBlk, selPin, selReg, stopSeq } from './card.ts';
import { PL, hooks, st, type ChipKind, type Mode } from './state.ts';

type Vec3 = THREE.Vector3;
interface PinParts {
  m: THREE.MeshStandardMaterial;
  x: number;
  zs: number;
  top: Vec3;
}
interface BlockParts {
  m: THREE.Mesh;
  side: THREE.MeshStandardMaterial;
  topm: THREE.MeshStandardMaterial;
  cx: number;
  cz: number;
  w: number;
  d: number;
  edge: THREE.LineSegments;
  lift?: number;
}
/** [from, to, length, distance before] */
type Seg = [Vec3, Vec3, number, number];
interface SignalPath {
  a: string;
  b: string;
  seg: Seg[];
  len: number;
}
interface Wire {
  l: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  loc: Vec3;
  b: string | undefined;
}
/** One bit of the register city. */
interface Bit {
  bk: number;
  a: number;
  bit: number;
  /** Field index, -1 if unused. */
  fi: number;
  e: RegEntry;
}
interface Picked {
  reg?: Bit;
  blk?: string;
  pin?: number;
}
interface Tween {
  t: number;
  p0: Vec3;
  p1: Vec3;
  g0: Vec3;
  g1: Vec3;
}
interface ModeView {
  dieT: number;
  pkgA: number;
  regT: number;
  cam: [number, number, number];
  tg: [number, number, number];
  hw: number;
}

/** Handles for driving the scene from outside (the video renderer). */
export interface Scene3D {
  /** Orbit controls: autoRotate, autoRotateSpeed, target. */
  controls: OrbitControls;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  /** Stops the render loop and frees the WebGL context. */
  dispose(): void;
}

/** Builds the scene into `host` and starts its render loop. `tip` is the hover label. */
export function init3D(host: HTMLElement, tip: HTMLElement): Scene3D {
  const T = THREE;
  const R = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', stencil: false });
  // Sharp enough on dense screens without filling four times the pixels.
  const DPR_MAX = 1.5;
  let dpr = Math.min(devicePixelRatio || 1, DPR_MAX);
  R.setPixelRatio(dpr);
  R.shadowMap.enabled = true;
  R.shadowMap.type = T.PCFShadowMap;
  // Shadows are drawn again only when something that casts one has moved (see `shadowKick`).
  R.shadowMap.autoUpdate = false;
  /** Frames left in which shadows, wires and the picture are drawn whatever else happens. */
  let shadowKick = 4,
    drawKick = 4;
  host.prepend(R.domElement);
  const S = new T.Scene(),
    PCB = 0x03031a;
  S.background = new T.Color(PCB);
  S.fog = new T.Fog(PCB, 34, 80);
  const cam = new T.PerspectiveCamera(38, 1, 0.1, 200);
  cam.position.set(4, 15, 15);
  const ctl = new OrbitControls(cam, R.domElement);
  ctl.enableDamping = true;
  ctl.dampingFactor = 0.08;
  ctl.target.set(0, 2, 0);
  ctl.minDistance = 4;
  ctl.maxDistance = 44;
  ctl.maxPolarAngle = Math.PI * 0.48;
  ctl.autoRotate = !RM;
  ctl.autoRotateSpeed = 0.45;
  ctl.addEventListener('change', () => {
    drawKick = Math.max(drawKick, 1);
  });
  S.add(new T.HemisphereLight(0xe6ebff, 0x0a0a2c, 0.85));
  const sun = new T.DirectionalLight(0xffffff, 0.8);
  sun.position.set(-8, 20, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, near: 1, far: 60 });
  S.add(sun);
  const fill = new T.DirectionalLight(0x8fa6d8, 0.35);
  fill.position.set(10, 6, -8);
  S.add(fill);
  const ctex = (w: number, h: number, fn: (g: CanvasRenderingContext2D, w: number, h: number) => void) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    fn(c.getContext('2d')!, w, h);
    const t = new T.CanvasTexture(c);
    t.anisotropy = R.capabilities.getMaxAnisotropy();
    return t;
  };
  const css = (h: number) => '#' + h.toString(16).padStart(6, '0');

  const pcbT = ctex(256, 256, (g, w, h) => {
    g.fillStyle = '#070724';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#10103a';
    g.lineWidth = 2;
    for (let i = 0; i <= w; i += 64) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, h);
      g.moveTo(0, i);
      g.lineTo(w, i);
      g.stroke();
    }
    g.fillStyle = '#1d2473';
    for (let x = 32; x < w; x += 64)
      for (let y = 32; y < h; y += 64) {
        g.beginPath();
        g.arc(x, y, 5, 0, 7);
        g.fill();
      }
  });
  pcbT.wrapS = pcbT.wrapT = T.RepeatWrapping;
  pcbT.repeat.set(24, 24);
  const board = new T.Mesh(new T.PlaneGeometry(90, 90), new T.MeshStandardMaterial({ map: pcbT, roughness: 0.92 }));
  board.rotation.x = -Math.PI / 2;
  board.receiveShadow = true;
  S.add(board);

  const P = 0.3556,
    L = 11.75,
    BW = 3.4,
    BH = 0.62,
    BY = 0.42,
    ROW = 1.905;
  const pkg = new T.Group();
  S.add(pkg);
  const sh = new T.Shape();
  sh.moveTo(-L / 2, -BW / 2);
  sh.lineTo(L / 2, -BW / 2);
  sh.lineTo(L / 2, BW / 2);
  sh.lineTo(-L / 2, BW / 2);
  sh.lineTo(-L / 2, 0.36);
  sh.absarc(-L / 2, 0, 0.36, Math.PI / 2, -Math.PI / 2, true);
  sh.lineTo(-L / 2, -BW / 2);
  const bg = new T.ExtrudeGeometry(sh, {
    depth: BH,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 2,
    curveSegments: 16,
  });
  bg.rotateX(-Math.PI / 2);
  const bodyM = new T.MeshStandardMaterial({ color: 0x0a0a1e, roughness: 0.62, metalness: 0.05, transparent: true });
  const body = new T.Mesh(bg, bodyM);
  body.position.y = BY;
  body.castShadow = true;
  body.receiveShadow = true;
  pkg.add(body);
  const drawTop = (g: CanvasRenderingContext2D, w: number, h: number, part: string, family: string) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#e6ebff';
    g.font = '400 54px "DotGothic16",monospace';
    g.fillText('YAMAHA', 150, 92);
    g.font = '400 120px "DotGothic16",monospace';
    g.fillText(part, 150, 210);
    g.font = '400 44px "DotGothic16",monospace';
    g.fillText(family + '  JAPAN', 150, 272);
    g.beginPath();
    g.arc(70, 250, 18, 0, 7);
    g.fillStyle = '#1d2473';
    g.fill();
  };
  const topT = ctex(1024, 300, (g, w, h) => drawTop(g, w, h, 'YM2608', 'OPNA'));
  const topM = new T.MeshBasicMaterial({ map: topT, transparent: true, depthWrite: false });
  const top = new T.Mesh(new T.PlaneGeometry(L - 1, BW - 0.5), topM);
  top.rotation.x = -Math.PI / 2;
  top.position.set(0.3, BY + BH + 0.056, 0);
  pkg.add(top);
  const pins: PinParts[] = [],
    pickPins: THREE.Object3D[] = [],
    labM: THREE.MeshBasicMaterial[] = [];
  const shG = new T.BoxGeometry(0.24, 0.07, 0.44),
    legG = new T.BoxGeometry(0.12, 0.74, 0.07),
    padG = new T.CylinderGeometry(0.17, 0.17, 0.02, 18),
    labG = new T.PlaneGeometry(0.34, 2.1);
  for (let n = 1; n <= 64; n++) {
    const p = PINS[n],
      bot = n <= 32,
      x = bot ? (n - 1 - 15.5) * P : (64 - n - 15.5) * P,
      zs = bot ? 1 : -1;
    const m = new T.MeshStandardMaterial({ color: 0xaab8e8, metalness: 0.85, roughness: 0.32, transparent: true });
    const s1 = new T.Mesh(shG, m);
    s1.position.set(x, BY + 0.3, zs * (BW / 2 + 0.16));
    const s2 = new T.Mesh(legG, m);
    s2.position.set(x, 0.37, zs * ROW);
    s1.castShadow = s2.castShadow = true;
    const pad = new T.Mesh(padG, new T.MeshStandardMaterial({ color: UH[p.g], roughness: 0.5, metalness: 0.3 }));
    pad.position.set(x, 0.012, zs * ROW);
    const t = ctex(48, 320, (g, W, H) => {
      g.translate(W / 2 + 9, H);
      g.rotate(-Math.PI / 2);
      g.font = '400 25px "DotGothic16",monospace';
      g.fillStyle = '#e6ebff';
      const nm = p.name,
        str = bot ? nm + '  ' + n : n + '  ' + nm,
        tw = g.measureText(str).width,
        nw = g.measureText(nm).width;
      let x0;
      if (bot) {
        g.textAlign = 'right';
        g.fillText(str, H - 6, 0);
        x0 = H - 6 - tw;
      } else {
        g.textAlign = 'left';
        g.fillText(str, 6, 0);
        x0 = 6 + g.measureText(n + '  ').width;
      }
      if (p.low) {
        g.fillRect(x0, -22, nw, 2.5);
      }
    });
    const lm = new T.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false });
    labM.push(lm);
    const lab = new T.Mesh(labG, lm);
    lab.rotation.x = -Math.PI / 2;
    lab.position.set(x, 0.02, zs * (ROW + 1.38));
    [s1, s2, pad, lab].forEach((o) => {
      o.userData.pin = n;
      pkg.add(o);
      pickPins.push(o);
    });
    pins[n] = { m, x, zs, top: new T.Vector3(x, BY + 0.33, zs * (BW / 2 + 0.2)) };
  }

  const DW = 10,
    DD = (10 * 695) / 635;
  const dx = (x: number) => ((x - 255) / 635 - 0.5) * DW,
    dz = (y: number) => ((y - 145) / 695 - 0.5) * DD;
  const die = new T.Group();
  S.add(die);
  const subT = ctex(256, 256, (g, w, h) => {
    g.fillStyle = '#0a0a2c';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#1d2473';
    g.lineWidth = 1;
    for (let i = 0; i < w; i += 8) {
      g.beginPath();
      g.moveTo(i + 0.5, 0);
      g.lineTo(i + 0.5, h);
      g.stroke();
    }
  });
  subT.wrapS = subT.wrapT = T.RepeatWrapping;
  subT.repeat.set(6, 6);
  const sub = new T.Mesh(
    new T.BoxGeometry(DW + 0.8, 0.16, DD + 0.8),
    new T.MeshStandardMaterial({ map: subT, metalness: 0.55, roughness: 0.35 }),
  );
  sub.position.y = -0.08;
  sub.castShadow = true;
  die.add(sub);
  const gold = new T.MeshStandardMaterial({ color: 0x8fa6d8, metalness: 0.8, roughness: 0.3 });
  [
    [0, (DD + 0.6) / 2, DW + 0.6, 0.08],
    [0, -(DD + 0.6) / 2, DW + 0.6, 0.08],
    [(DW + 0.6) / 2, 0, 0.08, DD + 0.6],
    [-(DW + 0.6) / 2, 0, 0.08, DD + 0.6],
  ].forEach(([x, z, w, d]) => {
    const r = new T.Mesh(new T.BoxGeometry(w, 0.04, d), gold);
    r.position.set(x, 0.02, z);
    die.add(r);
  });
  const blocks: Record<string, BlockParts> = {},
    pickBlk: THREE.Mesh[] = [],
    selLM = new T.LineBasicMaterial({ color: 0xf5a623 }),
    UHc = Object.fromEntries(Object.entries(UH).map(([k, v]) => [k, new T.Color(v)]));
  BLK.forEach((b) => {
    const [x1, y1, x2, y2] = b.r,
      w = dx(x2) - dx(x1),
      d = dz(y2) - dz(y1),
      cx = (dx(x1) + dx(x2)) / 2,
      cz = (dz(y1) + dz(y2)) / 2,
      col = UH[b.u];
    const lines = b.n.split('\n'),
      W = 256,
      H = Math.max(48, Math.round((256 * d) / w));
    const tt = ctex(W, H, (g) => {
      g.fillStyle = css(col);
      g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(0,0,0,.25)';
      g.lineWidth = 6;
      g.strokeRect(3, 3, W - 6, H - 6);
      g.fillStyle = '#03031a';
      const mx = Math.max(...lines.map((l) => l.length));
      let fs = Math.min(H / (lines.length * 1.25), W / (mx * 0.62), 64);
      g.font = `400 ${fs}px "DotGothic16",monospace`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      lines.forEach((l, i) => g.fillText(l, W / 2, H / 2 + (i - (lines.length - 1) / 2) * fs * 1.12));
    });
    const side = new T.MeshStandardMaterial({
        color: new T.Color(col).multiplyScalar(0.55),
        roughness: 0.5,
        metalness: 0.15,
      }),
      topm = new T.MeshStandardMaterial({ map: tt, roughness: 0.55 });
    const m = new T.Mesh(new T.BoxGeometry(w, 0.32, d), [side, side, topm, side, side, side]);
    m.position.set(cx, 0.16, cz);
    m.castShadow = true;
    m.userData.blk = b.id;
    die.add(m);
    pickBlk.push(m);
    const edge = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(w + 0.08, 0.36, d + 0.08)), selLM);
    edge.visible = false;
    m.add(edge);
    blocks[b.id] = { m, side, topm, cx, cz, w, d, edge };
  });
  const PATHS: [string, string, [number, number][]][] = [
    [
      'bus',
      'reg',
      [
        [320, 280],
        [320, 350],
      ],
    ],
    [
      'reg',
      'ssg',
      [
        [352, 470],
        [372, 470],
        [372, 265],
        [640, 265],
        [640, 247],
      ],
    ],
    [
      'reg',
      'rhy',
      [
        [352, 470],
        [372, 470],
        [372, 368],
        [640, 368],
        [640, 350],
      ],
    ],
    [
      'reg',
      'pg',
      [
        [352, 470],
        [455, 470],
        [455, 452],
      ],
    ],
    [
      'reg',
      'tlfo',
      [
        [352, 470],
        [372, 470],
        [372, 572],
        [472, 572],
        [472, 552],
      ],
    ],
    [
      'reg',
      'eg',
      [
        [352, 470],
        [372, 470],
        [372, 572],
        [640, 572],
        [640, 552],
      ],
    ],
    [
      'reg',
      'tgen',
      [
        [352, 470],
        [372, 470],
        [372, 572],
        [810, 572],
        [810, 552],
      ],
    ],
    [
      'reg',
      'ioa',
      [
        [352, 470],
        [372, 470],
        [372, 705],
        [322, 705],
        [322, 672],
      ],
    ],
    [
      'reg',
      'iob',
      [
        [352, 470],
        [372, 470],
        [372, 705],
        [322, 705],
        [322, 742],
      ],
    ],
    [
      'reg',
      'tmr',
      [
        [352, 470],
        [372, 470],
        [372, 705],
        [458, 705],
        [458, 742],
      ],
    ],
    [
      'reg',
      'adpcm',
      [
        [352, 470],
        [372, 470],
        [372, 705],
        [556, 705],
        [556, 672],
      ],
    ],
    [
      'reg',
      'mem',
      [
        [352, 470],
        [372, 470],
        [372, 705],
        [556, 705],
        [556, 742],
      ],
    ],
    [
      'rrom',
      'rhy',
      [
        [538, 316],
        [590, 316],
      ],
    ],
    [
      'rhy',
      'acc',
      [
        [690, 300],
        [740, 300],
        [740, 400],
        [760, 400],
      ],
    ],
    [
      'pg',
      'op',
      [
        [522, 418],
        [590, 418],
      ],
    ],
    [
      'eg',
      'op',
      [
        [640, 486],
        [640, 452],
      ],
    ],
    [
      'tlfo',
      'eg',
      [
        [522, 519],
        [590, 519],
      ],
    ],
    [
      'tlfo',
      'pg',
      [
        [522, 519],
        [557, 519],
        [557, 470],
        [488, 470],
        [488, 452],
      ],
    ],
    [
      'op',
      'acc',
      [
        [690, 418],
        [760, 418],
      ],
    ],
    [
      'adpcm',
      'acc',
      [
        [692, 620],
        [745, 620],
        [745, 436],
        [760, 436],
      ],
    ],
    [
      'cmp',
      'adpcm',
      [
        [762, 655],
        [692, 655],
      ],
    ],
    [
      'mem',
      'adpcm',
      [
        [612, 742],
        [612, 672],
      ],
    ],
    [
      'adpcm',
      'mem',
      [
        [650, 672],
        [650, 742],
      ],
    ],
    [
      'ssg',
      'dac',
      [
        [688, 213],
        [760, 213],
      ],
    ],
  ];
  const trM = new T.MeshStandardMaterial({ color: 0x6f8fe0, metalness: 0.75, roughness: 0.35, emissive: 0x0a0a2c });
  const pathTraces: THREE.Mesh[][] = [];
  const paths = PATHS.map(([a, b, pts]): SignalPath => {
    const v = pts.map(([x, y]) => new T.Vector3(dx(x), 0.05, dz(y)));
    let len = 0;
    const seg: Seg[] = [],
      own: THREE.Mesh[] = [];
    for (let i = 1; i < v.length; i++) {
      const p0 = v[i - 1],
        p1 = v[i],
        l = p0.distanceTo(p1);
      seg.push([p0, p1, l, len]);
      len += l;
      const tr = new T.Mesh(new T.BoxGeometry(Math.abs(p1.x - p0.x) + 0.07, 0.03, Math.abs(p1.z - p0.z) + 0.07), trM);
      tr.position.set((p0.x + p1.x) / 2, 0.02, (p0.z + p1.z) / 2);
      die.add(tr);
      own.push(tr);
    }
    pathTraces.push(own);
    return { a, b, seg, len };
  });
  const NP = paths.length * 2,
    pul = new T.InstancedMesh(new T.SphereGeometry(0.085, 10, 8), new T.MeshBasicMaterial({ color: 0xf5a623 }), NP);
  die.add(pul);
  const tmpM = new T.Matrix4(),
    tmpV = new T.Vector3(),
    tmpQ = new T.Quaternion(),
    tmpS = new T.Vector3();
  const along = (p: SignalPath, t: number, out: Vec3) => {
    const d = t * p.len;
    for (const [p0, p1, l, s] of p.seg) {
      if (d <= s + l) {
        return out.copy(p0).lerp(p1, l ? (d - s) / l : 0);
      }
    }
    return out.copy(p.seg[p.seg.length - 1][1]);
  };

  const wires: Wire[] = [];
  const wM = (_n: number) => new T.LineBasicMaterial({ color: 0x8fa6d8, transparent: true, opacity: 0.16 });
  for (let n = 1; n <= 64; n++) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(24 * 3), 3));
    const l = new T.Line(g, wM(n));
    l.frustumCulled = false;
    S.add(l);
    const b = blkOfPin[n];
    let loc: Vec3;
    if (b) {
      const B = blocks[b];
      loc = new T.Vector3(B.cx, 0.33, B.cz);
    } else {
      const p = pins[n];
      loc = new T.Vector3(Math.max(-DW / 2, Math.min(DW / 2, p.x * 0.85)), 0.02, p.zs * (DD / 2 + 0.3));
    }
    wires[n] = { l, loc, b };
  }
  const curve = new T.QuadraticBezierCurve3(new T.Vector3(), new T.Vector3(), new T.Vector3()),
    cs = new T.Vector3(),
    ce = new T.Vector3(),
    cc = new T.Vector3();
  const updWires = () => {
    for (let n = 1; n <= 64; n++) {
      const w = wires[n];
      cs.copy(w.loc);
      die.localToWorld(cs);
      ce.copy(pins[n].top);
      cc.copy(cs).add(ce).multiplyScalar(0.5);
      cc.y = Math.max(cs.y, ce.y) + 1.2;
      curve.v0.copy(cs);
      curve.v1.copy(cc);
      curve.v2.copy(ce);
      const a = w.l.geometry.attributes.position;
      for (let i = 0; i < 24; i++) {
        curve.getPoint(i / 23, tmpV);
        a.setXYZ(i, tmpV.x, tmpV.y, tmpV.z);
      }
      a.needsUpdate = true;
    }
  };

  const reg = new T.Group(),
    regLM: THREE.MeshBasicMaterial[] = [];
  S.add(reg);
  const CELL = 0.42,
    BX = [-3.85, 3.85];
  const plM = new T.MeshStandardMaterial({ color: 0x070724, roughness: 0.8 });
  const lbl = (txt: string, w: number, h: number, px: number, col = '#8fa6d8', align: CanvasTextAlign = 'center') => {
    const t = ctex(Math.round(w * 128), Math.round(h * 128), (g, W, H) => {
      g.fillStyle = col;
      g.font = `400 ${px}px "DotGothic16",monospace`;
      g.textAlign = align;
      g.textBaseline = 'middle';
      g.fillText(txt, align === 'center' ? W / 2 : 4, H / 2);
    });
    const mt = new T.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false });
    regLM.push(mt);
    const m = new T.Mesh(new T.PlaneGeometry(w, h), mt);
    m.rotation.x = -Math.PI / 2;
    return m;
  };
  [0, 1].forEach((bk) => {
    const pl = new T.Mesh(new T.BoxGeometry(16 * CELL + 0.3, 0.1, 16 * CELL + 0.3), plM);
    pl.position.set(BX[bk], 0.05, 0);
    pl.receiveShadow = true;
    reg.add(pl);
    for (let i = 0; i < 16; i++) {
      const h = i.toString(16).toUpperCase();
      const r = lbl(h + '_', 0.5, 0.36, 34);
      r.position.set(BX[bk] + (bk ? 8 * CELL + 0.42 : -8 * CELL - 0.42), 0.11, (i - 7.5) * CELL);
      reg.add(r);
      const c = lbl('_' + h, 0.5, 0.36, 34);
      c.position.set(BX[bk] + (i - 7.5) * CELL, 0.11, 8 * CELL + 0.36);
      reg.add(c);
    }
    const tl = lbl(bk ? 'A1 = 1 · ADPCM · FM CH4–6' : 'A1 = 0 · SSG · rhythm · FM CH1–3', 6.6, 0.5, 40, '#e6ebff');
    tl.position.set(BX[bk], 0.11, 8 * CELL + 1.0);
    reg.add(tl);
  });
  const used: Bit[] = [],
    ghost: Bit[] = [];
  [0, 1].forEach((bk) =>
    Object.keys(regAt[bk]).forEach((k) => {
      const a = +k,
        e = regAt[bk][a];
      for (let bit = 0; bit < 8; bit++) {
        const fi = e.f.findIndex((f) => bit <= f[1] && bit >= f[2]);
        (fi < 0 ? ghost : used).push({ bk, a, bit, fi, e });
      }
    }),
  );
  const cubeG = new T.BoxGeometry(0.34, 0.115, 0.34);
  const uM = new T.InstancedMesh(cubeG, new T.MeshStandardMaterial({ roughness: 0.45, metalness: 0.05 }), used.length);
  uM.castShadow = true;
  const gM = new T.InstancedMesh(
    cubeG,
    new T.MeshStandardMaterial({ color: 0x8fa6d8, transparent: true, opacity: 0.13, depthWrite: false }),
    ghost.length,
  );
  const posOf = (bk: number, a: number, bit: number, o: Vec3) =>
    o.set(BX[bk] + ((a & 15) - 7.5) * CELL, 0.1 + 0.065 + bit * 0.135, ((a >> 4) - 7.5) * CELL);
  const white = new T.Color(0xffffff);
  const baseC = new Float32Array(used.length * 3),
    uKey = new Uint16Array(used.length),
    uBit = new Uint8Array(used.length),
    /** 1 for bits the YM2203 does not have: bank 1, rhythm and ADPCM. */
    uGone = new Uint8Array(used.length),
    tmpC = new T.Color();
  used.forEach((u, i) => {
    posOf(u.bk, u.a, u.bit, tmpV);
    tmpM.makeTranslation(tmpV.x, tmpV.y, tmpV.z);
    uM.setMatrixAt(i, tmpM);
    const c = new T.Color(UH[u.e.u]);
    if (u.fi % 2) c.lerp(white, 0.42);
    uM.setColorAt(i, c);
    c.toArray(baseC, i * 3);
    uKey[i] = u.bk * 256 + u.a;
    uGone[i] = u.bk === 1 || u.e.u === 'rhy' || u.e.u === 'adp' ? 1 : 0;
    uBit[i] = u.bit;
  });
  ghost.forEach((u, i) => {
    posOf(u.bk, u.a, u.bit, tmpV);
    tmpM.makeTranslation(tmpV.x, tmpV.y, tmpV.z);
    gM.setMatrixAt(i, tmpM);
  });
  uM.instanceColor!.needsUpdate = true;
  reg.add(uM, gM);
  const heat = new Float32Array(512),
    act: Record<string, number> = { fm: 0, ssg: 0, rhy: 0, adp: 0, any: 0 },
    actT: Record<string, number> = { fm: 0, ssg: 0, rhy: 0, adp: 0, any: 0 };
  /** Channel code of each bit's register, and the channel followed (-1 = none). */
  const uChan = Int16Array.from(used, (u) => chanOfReg(u.bk, u.a, u.e));
  let follow = -1;
  hooks.follow = (ch) => {
    follow = ch;
    liveCh = true;
    drawKick = 2;
  };
  let liveR: Uint8Array | null = null,
    liveCh = false,
    ptime = 0;
  const GLOW: Record<string, string> = {
    pg: 'fm',
    op: 'fm',
    eg: 'fm',
    tlfo: 'fm',
    acc: 'mix',
    tgen: 'mix',
    ssg: 'ssg',
    dac: 'ssg',
    rrom: 'rhy',
    rhy: 'rhy',
    adpcm: 'adp',
    mem: 'adp',
    bus: 'any',
    reg: 'any',
  };
  // Register writes: a pulse runs from a data pin down its bond wire, then over the bus and the
  // register block to the block that uses the value, in the colour of that unit.
  const NW = 48,
    WIRE_TIME = 0.24,
    ROUTE_SPEED = 7.5,
    ROUTE_Y = 0.13;
  const wpul = new T.InstancedMesh(new T.SphereGeometry(0.15, 12, 8), new T.MeshBasicMaterial({ color: 0xffffff }), NW);
  wpul.frustumCulled = false;
  // every instance gets its colour before the first draw, so the shader is built with them
  for (let i = 0; i < NW; i++) wpul.setColorAt(i, white);
  wpul.count = 0;
  die.add(wpul);
  interface Route {
    pts: Vec3[];
    len: number;
  }
  const routes: Record<string, Route> = {};
  /** The traces from the bus controller to a block, as one line. */
  const routeTo = (id: string): Route => {
    if (routes[id]) return routes[id];
    // breadth first over the directed traces
    const from: Record<string, number> = {},
      queue = ['bus'];
    for (let q = 0; q < queue.length && !(id in from); q++)
      paths.forEach((p, i) => {
        if (p.a !== queue[q] || p.b in from || p.b === 'bus') return;
        from[p.b] = i;
        queue.push(p.b);
      });
    const chain: number[] = [];
    for (let at = id; at in from; at = paths[from[at]].a) chain.unshift(from[at]);
    const B = blocks.bus,
      pts = [new T.Vector3(B.cx, ROUTE_Y, B.cz)];
    for (const i of chain)
      for (const [p0, p1] of paths[i].seg) {
        const last = pts[pts.length - 1];
        if (last.x !== p0.x || last.z !== p0.z) pts.push(new T.Vector3(p0.x, ROUTE_Y, p0.z));
        pts.push(new T.Vector3(p1.x, ROUTE_Y, p1.z));
      }
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += pts[i - 1].distanceTo(pts[i]);
    return (routes[id] = { pts, len });
  };
  const wAge = new Float32Array(NW).fill(-1),
    wPin = new Uint8Array(NW),
    wTo: string[] = Array.from({ length: NW }, () => 'reg'),
    wCol = new T.Color(),
    wireHot = new Float32Array(65),
    blkHit: Record<string, number> = {},
    lastWrite: Record<string, number> = {};
  let wLive = 0,
    hitOn = false,
    pinOn = false;
  const CS = 57,
    WR = 58,
    A0 = 60,
    A1 = 61;
  /** Pins lit by the last writes (1 fading to 0), and the pins lit now. */
  const pinHot = new Float32Array(65),
    pinLit = new Uint8Array(65);
  /** How busy a pin is from the sound it carries: SSG leaves by ANALOG OUT, the rest by the DAC serial pins. */
  const pinLevel = (n: number): number =>
    n === 27 ? act.ssg : n >= 29 && n <= 31 ? Math.max(act.fm, act.rhy, act.adp) : n >= 41 && n <= 55 ? act.adp : 0;
  const spawnWrite = (bk: number, value: number, to: string, colour: number) => {
    // the data bus carries the value: the pulse takes a pin whose bit is set
    let bit = 0;
    for (let b = 0; b < 8; b++) if ((value >> ((b + ((time * 60) | 0)) & 7)) & 1) bit = (b + ((time * 60) | 0)) & 7;
    const pin = 2 + bit;
    wireHot[WR] = wireHot[A0] = wireHot[pin] = 1;
    if (bk) wireHot[A1] = 1;
    if (RM) {
      blkHit[to] = 1;
      hitOn = true;
      return;
    }
    const i = wAge.indexOf(-1);
    if (i < 0) return;
    wAge[i] = 0;
    wPin[i] = pin;
    wTo[i] = to;
    wpul.setColorAt(i, wCol.set(colour).lerp(white, 0.15));
    wpul.instanceColor!.needsUpdate = true;
    wLive++;
  };
  const stepWrites = (dt: number) => {
    let top = 0;
    for (let i = 0; i < NW; i++) {
      if (wAge[i] < 0) continue;
      const age = (wAge[i] += dt),
        w = wires[wPin[i]],
        route = routeTo(wTo[i]);
      let size = 1;
      if (age < WIRE_TIME) {
        // down the bond wire, as `updWires` draws it
        cs.copy(w.loc);
        die.localToWorld(cs);
        ce.copy(pins[wPin[i]].top);
        cc.copy(cs).add(ce).multiplyScalar(0.5);
        cc.y = Math.max(cs.y, ce.y) + 1.2;
        curve.v0.copy(cs);
        curve.v1.copy(cc);
        curve.v2.copy(ce);
        curve.getPoint(1 - age / WIRE_TIME, tmpV);
        die.worldToLocal(tmpV);
      } else {
        // from the pad to the bus controller, then along the traces
        const hop = Math.hypot(w.loc.x - route.pts[0].x, w.loc.z - route.pts[0].z);
        let d = (age - WIRE_TIME) * ROUTE_SPEED;
        if (d >= hop + route.len) {
          blkHit[wTo[i]] = 1;
          hitOn = true;
          wAge[i] = -1;
          wLive--;
          size = 0;
        } else if (d < hop) tmpV.set(w.loc.x, ROUTE_Y, w.loc.z).lerp(route.pts[0], hop ? d / hop : 1);
        else {
          d -= hop;
          for (let k = 1; k < route.pts.length; k++) {
            const l = route.pts[k - 1].distanceTo(route.pts[k]);
            if (d <= l || k === route.pts.length - 1) {
              tmpV.copy(route.pts[k - 1]).lerp(route.pts[k], l ? Math.min(1, d / l) : 1);
              break;
            }
            d -= l;
          }
        }
      }
      tmpS.setScalar(size);
      tmpM.compose(tmpV, tmpQ, tmpS);
      wpul.setMatrixAt(i, tmpM);
      top = i + 1;
    }
    wpul.count = top;
    wpul.instanceMatrix.needsUpdate = true;
  };
  hooks.live = (s) => {
    if (!s) {
      drawKick = 2;
      liveR = null;
      heat.fill(0);
      liveCh = true;
      for (const k in actT) actT[k] = 0;
      wAge.fill(-1);
      wLive = 0;
      wpul.count = 0;
      return;
    }
    liveR = s.regs;
    liveCh = true;
    drawKick = 2;
    let any = 0;
    if (!s.full)
      for (let k = 0; k < 512; k++)
        if (s.dirty[k]) {
          heat[k] = 1;
          any = 1;
        }
    if (!s.full && s.playing) {
      // one pulse a block for each update: the eye cannot follow more
      const sent = new Set<string>(),
        dieOn = modeT.dieT > 0.5;
      for (let k = 0; k < 512; k++) {
        if (!s.dirty[k]) continue;
        const bk = k >> 8,
          e = regAt[bk][k & 255];
        if (!e || (opn && bk)) continue;
        if (follow >= 0) {
          // the key-on register is shared: its value names the channel
          const key = (k & 255) === 0x28 && !bk ? (s.regs[k] & 3) + (s.regs[k] & 4 ? 3 : 0) : -1;
          if (key >= 0 ? key !== follow : !litFor(follow, chanOfReg(bk, k & 255, e))) continue;
        }
        const to = blkOfReg(bk, k & 255, e);
        if (gone.has(to)) continue;
        // the pins of a write: chip select, write strobe, address, and the data bits that are 1
        pinHot[CS] = pinHot[WR] = pinHot[A0] = 1;
        if (bk) pinHot[A1] = 1;
        for (let b = 0; b < 8; b++) if ((s.regs[k] >> b) & 1) pinHot[2 + b] = 1;
        pinOn = true;
        if (!dieOn || sent.has(to) || time - (lastWrite[to] ?? -1) < 0.09) continue;
        sent.add(to);
        lastWrite[to] = time;
        spawnWrite(bk, s.regs[k], to, UH[e.u]);
      }
    }
    const p = s.pk;
    actT.fm = Math.max(p[0], p[1], p[2], p[3], p[4], p[5]);
    actT.ssg = Math.max(p[6], p[7], p[8]);
    actT.rhy = p[9];
    actT.adp = p[10];
    actT.any = any && s.playing ? 1 : 0;
  };
  const frame = new T.LineSegments(
    new T.EdgesGeometry(new T.BoxGeometry(0.42, 1.16, 0.42)),
    new T.LineBasicMaterial({ color: 0xf5a623 }),
  );
  reg.add(frame);
  const beam = new T.Mesh(
    new T.CylinderGeometry(0.045, 0.045, 5, 8),
    new T.MeshBasicMaterial({ color: 0xf5a623, transparent: true, opacity: 0 }),
  );
  reg.add(beam);
  let beamT = 0;

  const modeT: Record<string, number> = { dieT: 1, pkgA: 0.28, regT: 0 },
    tgt: Record<string, number> = { dieT: 1, pkgA: 0.28, regT: 0 };
  const MODES: Record<Mode, ModeView> = {
    pkg: { dieT: 0, pkgA: 1, regT: 0, cam: [0, 13.2, 8.8], tg: [0, 0.3, 0.5], hw: 6.6 },
    die: { dieT: 1, pkgA: 0.28, regT: 0, cam: [0, 14.5, 13.8], tg: [0, 1.9, 0.2], hw: 6.5 },
    reg: { dieT: 0, pkgA: 0, regT: 1, cam: [0, 14, 10.5], tg: [0, 0.5, 0.3], hw: 7.9 },
  };
  let tween: Tween | null = null;
  const camTo = (m: Mode) => {
    const M = MODES[m],
      g1 = new T.Vector3(...M.tg),
      off = new T.Vector3(...M.cam).sub(g1),
      k = Math.max(1, M.hw / (Math.tan((cam.fov * Math.PI) / 360) * cam.aspect * off.length()));
    tween = { t: 0, p0: cam.position.clone(), p1: g1.clone().add(off.multiplyScalar(k)), g0: ctl.target.clone(), g1 };
  };
  /** Blocks of the die the current chip does not have. */
  const gone = new Set<string>(),
    OPNA_ONLY = ['rrom', 'rhy', 'adpcm', 'cmp', 'mem'];
  let opn = false;
  hooks.chip = (kind: ChipKind) => {
    opn = kind === 'opn';
    gone.clear();
    if (opn) for (const id of OPNA_ONLY) gone.add(id);
    for (const b of BLK) blocks[b.id].m.visible = !gone.has(b.id);
    paths.forEach((p, i) => {
      for (const tr of pathTraces[i]) tr.visible = !(gone.has(p.a) || gone.has(p.b));
    });
    const c = topT.image as HTMLCanvasElement;
    drawTop(c.getContext('2d')!, c.width, c.height, opn ? 'YM2203' : 'YM2608', opn ? 'OPN' : 'OPNA');
    topT.needsUpdate = true;
    if (gone.has(st.blk)) selBlk('op');
    liveCh = true;
    shadowKick = drawKick = 4;
  };
  hooks.mode = (m) => {
    shadowKick = drawKick = 4;
    const M = MODES[m];
    Object.assign(tgt, { dieT: M.dieT, pkgA: M.pkgA, regT: M.regT });
    camTo(m);
    applySel();
  };
  const ACC = new T.Color(0xf5a623),
    BLACK = new T.Color(0);
  const applySel = () => {
    const pinSet = new Set(st.mode === 'die' ? byId[st.blk].pins : []);
    for (let n = 1; n <= 64; n++) {
      const on = (st.mode === 'pkg' && st.pin === n) || pinSet.has(n);
      pins[n].m.emissive.copy(on ? ACC : BLACK);
      pins[n].m.emissiveIntensity = on ? 0.9 : 0;
      const w = wires[n];
      w.l.material.color.set(w.b === st.blk ? 0xf5a623 : 0x8fa6d8);
      w.l.userData.base = w.b === st.blk ? 0.95 : 0.14;
    }
    BLK.forEach((b) => {
      const B = blocks[b.id],
        on = b.id === st.blk && st.mode === 'die';
      B.topm.emissive.set(on ? 0x2a2a2a : 0);
      B.side.emissive.set(on ? 0x2a2aa8 : 0);
      B.lift = on ? 0.14 : 0;
      B.edge.visible = on;
    });
    const [bk, a] = st.reg;
    posOf(bk, a, 0, tmpV);
    frame.position.set(tmpV.x, 0.1 + 0.54, tmpV.z);
    frame.visible = st.card === 'reg' || st.card === 'seq';
  };
  hooks.sel = () => {
    applySel();
    shadowKick = drawKick = 4;
  };
  hooks.flash = (r) => {
    if (r === 'status' || !r) {
      beamT = 0;
      beam.material.opacity = 0;
      return;
    }
    posOf(r[0], r[1], 0, tmpV);
    beam.position.set(tmpV.x, 3.6, tmpV.z);
    beamT = 1;
  };

  const ray = new T.Raycaster(),
    mouse = new T.Vector2();
  let hoverDirty = false,
    down: [number, number] | null = null,
    lastE: PointerEvent | null = null;
  const stopAuto = () => {
    ctl.autoRotate = false;
    tween = null;
  };
  R.domElement.addEventListener('pointerdown', (e) => {
    down = [e.clientX, e.clientY];
    stopAuto();
  });
  R.domElement.addEventListener('wheel', stopAuto, { passive: true });
  const pick = (): Picked | null => {
    if (!lastE) return null;
    const r = R.domElement.getBoundingClientRect();
    mouse.set(((lastE.clientX - r.left) / r.width) * 2 - 1, (-(lastE.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, cam);
    let list = st.mode === 'reg' ? [uM, gM] : st.mode === 'die' ? [...pickBlk.filter((m) => m.visible), ...pickPins] : pickPins;
    const h = ray.intersectObjects(list, false)[0];
    if (!h) return null;
    if (h.object === uM) return { reg: used[h.instanceId!] };
    if (h.object === gM) return { reg: ghost[h.instanceId!] };
    if (h.object.userData.blk) return { blk: h.object.userData.blk };
    if (h.object.userData.pin) return { pin: h.object.userData.pin };
    return null;
  };
  const tipText = (h: Picked) => {
    if (h.pin) {
      const p = PINS[h.pin];
      return `<b>${h.pin}</b> ${pinName(p)} · ${p.dir}<br>${esc(GN[p.g])}`;
    }
    if (h.blk) {
      const b = byId[h.blk];
      return `<b>${esc(b.n.replace('\n', ' '))}</b><br>${esc(UN[b.u])}`;
    }
    const u = h.reg!,
      f = u.fi >= 0 ? u.e.f[u.fi] : null,
      who = regWho(u.bk, u.a, u.e);
    return `<b>${hx(u.a)}</b> A1 = ${u.bk} · D${u.bit}<br>${f ? esc(f[0]) + (f[1] !== f[2] ? ` (D${f[1]}–D${f[2]})` : '') : 'unused'}<br>${esc(u.e.t)}${who ? '<br>' + esc(who) : ''}`;
  };
  R.domElement.addEventListener('pointermove', (e) => {
    lastE = e;
    hoverDirty = true;
  });
  R.domElement.addEventListener('pointerleave', () => {
    lastE = null;
    tip.style.display = 'none';
  });
  R.domElement.addEventListener('pointerup', (e) => {
    if (!down) return;
    const mv = Math.hypot(e.clientX - down[0], e.clientY - down[1]);
    down = null;
    if (mv > 6) return;
    lastE = e;
    const h = pick();
    if (!h) return;
    if (h.pin) selPin(h.pin);
    else if (h.blk) selBlk(h.blk);
    else if (h.reg) {
      if (st.seq) stopSeq();
      selReg(h.reg.bk, h.reg.a);
    }
  });

  const fit = () => {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h) return;
    R.setSize(w, h, false);
    drawKick = 2;
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  };
  fit();
  const ro3 = new ResizeObserver(fit);
  ro3.observe(host);
  applySel();
  camTo('die');
  cam.position.copy(tween!.p1);
  ctl.target.copy(tween!.g1);
  tween = null;
  let vis = true;
  const io3 = new IntersectionObserver((es) => {
    vis = es[0].isIntersecting;
  });
  io3.observe(host);
  const clock = new T.Clock();
  let time = 0,
    heatOn = false,
    shown = 0;
  let alive = true,
    raf = 0;
  const loop = () => {
    if (!alive) return;
    raf = requestAnimationFrame(loop);
    const dt = Math.min(clock.getDelta(), 0.05);
    if (!vis || document.hidden) return;
    time += dt;
    const k = 1 - Math.exp(-dt * 4.5);
    let moving = false;
    for (const key in tgt) {
      const d = tgt[key] - modeT[key];
      if (Math.abs(d) > 1e-3) {
        modeT[key] += d * k;
        moving = true;
      } else if (modeT[key] !== tgt[key]) {
        modeT[key] = tgt[key];
        moving = true;
      }
    }
    const D = modeT.dieT,
      e = D * D * (3 - 2 * D);
    die.visible = D > 0.01;
    die.position.y = 0.5 + 2.9 * e;
    die.scale.setScalar(0.22 + 0.78 * e);
    pkg.visible = modeT.pkgA > 0.01;
    bodyM.opacity = modeT.pkgA;
    topM.opacity = modeT.pkgA;
    bodyM.depthWrite = modeT.pkgA > 0.9;
    for (let n = 1; n <= 64; n++) pins[n].m.opacity = Math.min(1, modeT.pkgA * 1.6);
    labM.forEach((m) => (m.opacity = Math.min(1, modeT.pkgA * 2.6)));
    reg.visible = modeT.regT > 0.01;
    reg.scale.set(1, Math.max(0.001, modeT.regT), 1);
    regLM.forEach((m) => (m.opacity = modeT.regT));
    BLK.forEach((b) => {
      const B = blocks[b.id],
        y = 0.16 + (B.lift || 0);
      if (Math.abs(y - B.m.position.y) > 1e-4) {
        B.m.position.y += (y - B.m.position.y) * k;
        moving = true;
      }
    });
    const reshape = moving || shadowKick > 0;
    if (shadowKick > 0) shadowKick--;
    if (reshape) R.shadowMap.needsUpdate = true;
    if (die.visible) {
      if (reshape) updWires();
      for (let n = 1; n <= 64; n++) {
        const w = wires[n];
        w.l.visible = !(w.b && gone.has(w.b));
        const hotW = wireHot[n];
        if (hotW > 0) wireHot[n] = hotW < 0.02 ? 0 : hotW * Math.exp(-dt * 7);
        w.l.material.opacity = Math.min(1, (w.l.userData.base ?? 0.14) + hotW * 0.8) * D;
      }
      if (wLive > 0) stepWrites(dt);
    } else for (let n = 1; n <= 64; n++) wires[n].l.visible = false;
    for (const k in act) act[k] += (actT[k] - act[k]) * Math.min(1, dt * 8);
    ptime += dt * (1 + 2.5 * Math.min(1, act.any + act.fm));
    if (die.visible && PL.loaded)
      BLK.forEach((b) => {
        const B = blocks[b.id],
          key = GLOW[b.id],
          hit = blkHit[b.id] ?? 0,
          a = Math.min(1, Math.sqrt(key === 'mix' ? Math.max(act.fm, act.ssg, act.rhy, act.adp) : key ? act[key] : 0) + hit),
          base = b.id === st.blk && st.mode === 'die' ? 0.16 : 0,
          c = UHc[b.u];
        B.topm.emissive.setRGB(base + c.r * a * 0.18, base + c.g * a * 0.18, base + c.b * a * 0.18);
        if (!(b.id === st.blk && st.mode === 'die'))
          B.side.emissive.setRGB(c.r * a * 0.9, c.g * a * 0.9, c.b * a * 0.9);
      });
    if (pkg.visible && PL.loaded) {
      // pins in use glow in their group's colour; the selected pin keeps its own light
      let restore = false;
      pinOn = false;
      for (let n = 1; n <= 64; n++) {
        const h = pinHot[n];
        if (h > 0) pinHot[n] = h < 0.02 ? 0 : h * Math.exp(-dt * 6);
        if (pinHot[n] > 0) pinOn = true;
        const g = Math.max(h, Math.min(1, pinLevel(n)));
        if (g > 0.03) {
          pinLit[n] = 1;
          if (st.mode === 'pkg' && st.pin === n) continue;
          pins[n].m.emissive.copy(UHc[PINS[n].g]);
          pins[n].m.emissiveIntensity = 0.3 + g * 1.5;
        } else if (pinLit[n]) {
          pinLit[n] = 0;
          restore = true;
        }
      }
      if (restore) applySel();
    }
    if (hitOn) {
      hitOn = false;
      for (const id in blkHit) {
        const h = blkHit[id] * Math.exp(-dt * 6);
        blkHit[id] = h < 0.02 ? 0 : h;
        if (blkHit[id] > 0) hitOn = true;
      }
    }
    let hot = 0;
    if (reg.visible && (liveCh || heatOn)) {
      const dc = Math.exp(-dt * 5);
      for (let k = 0; k < 512; k++) {
        const h = heat[k] * dc;
        heat[k] = h < 0.01 ? 0 : h;
        hot += heat[k];
      }
      heatOn = hot > 0;
      for (let i = 0; i < used.length; i++) {
        const k = uKey[i],
          on = liveR ? (liveR[k] >> uBit[i]) & 1 : 1,
          f = (uGone[i] && opn ? 0.05 : on ? 1 : 0.26) * (litFor(follow, uChan[i]) ? 1 : 0.12),
          j = i * 3,
          h = heat[k];
        tmpC.setRGB(baseC[j] * f, baseC[j + 1] * f, baseC[j + 2] * f);
        if (h > 0.01 && !(uGone[i] && opn)) tmpC.lerp(white, h * 0.8);
        uM.setColorAt(i, tmpC);
      }
      uM.instanceColor!.needsUpdate = true;
      liveCh = false;
    }
    if (die.visible) {
      for (let i = 0; i < paths.length; i++) {
        const p = paths[i],
          hot = st.mode === 'die' && (p.a === st.blk || p.b === st.blk);
        for (let j = 0; j < 2; j++) {
          const t = RM ? j * 0.5 + 0.25 : ((ptime * 1.6) / p.len + j * 0.5 + i * 0.137) % 1;
          along(p, t, tmpV);
          tmpV.y = 0.09;
          tmpS.setScalar(gone.has(p.a) || gone.has(p.b) ? 0 : hot ? 1.5 : 0.85);
          tmpM.compose(tmpV, tmpQ, tmpS);
          pul.setMatrixAt(i * 2 + j, tmpM);
        }
      }
      pul.instanceMatrix.needsUpdate = true;
    }
    if (beamT > 0) {
      beamT = Math.max(0, beamT - dt * (RM ? 0.6 : 1.4));
      beam.material.opacity = beamT * 0.85;
      beam.scale.set(1 + 0.5 * (1 - beamT), 1, 1 + 0.5 * (1 - beamT));
    }
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / 1.1);
      const s = tween.t * tween.t * (3 - 2 * tween.t);
      cam.position.lerpVectors(tween.p0, tween.p1, s);
      ctl.target.lerpVectors(tween.g0, tween.g1, s);
      if (tween.t >= 1) tween = null;
    }
    ctl.update();
    const hovered = hoverDirty && !!lastE;
    if (hoverDirty && lastE) {
      hoverDirty = false;
      const h = pick();
      if (h) {
        tip.innerHTML = tipText(h);
        tip.style.display = 'block';
        const r = host.getBoundingClientRect();
        let x = lastE.clientX - r.left + 14,
          y = lastE.clientY - r.top + 14;
        x = Math.min(x, r.width - tip.offsetWidth - 6);
        y = Math.min(y, r.height - tip.offsetHeight - 6);
        tip.style.transform = `translate(${x}px,${y}px)`;
        R.domElement.style.cursor = 'pointer';
      } else {
        tip.style.display = 'none';
        R.domElement.style.cursor = '';
      }
    }
    // Screens change their pixel ratio when the window moves between them or is zoomed.
    const want = Math.min(devicePixelRatio || 1, DPR_MAX);
    if (want !== dpr) {
      dpr = want;
      R.setPixelRatio(dpr);
      fit();
    }
    // Nothing moved and nothing plays: the last picture still holds.
    const busy =
      reshape ||
      hovered ||
      heatOn ||
      !!tween ||
      beamT > 0 ||
      wLive > 0 ||
      hitOn ||
      pinOn ||
      ctl.autoRotate ||
      act.any + act.fm + act.ssg + act.rhy + act.adp > 0.004 ||
      actT.any + actT.fm + actT.ssg + actT.rhy + actT.adp > 0;
    if (!busy && drawKick <= 0 && shown > 2) return;
    if (drawKick > 0) drawKick--;
    shown++;
    R.render(S, cam);
  };
  loop();
  const dispose = () => {
    alive = false;
    cancelAnimationFrame(raf);
    ro3.disconnect();
    io3.disconnect();
    ctl.dispose();
    hooks.mode = hooks.sel = hooks.flash = hooks.live = hooks.chip = hooks.follow = () => {};
    S.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) {
        (mat as THREE.MeshStandardMaterial).map?.dispose();
        mat.dispose();
      }
    });
    R.dispose();
    R.forceContextLoss();
    R.domElement.remove();
  };
  return { controls: ctl, camera: cam, renderer: R, dispose };
}
