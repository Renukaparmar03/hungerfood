import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Path,
  PlaneGeometry,
  RepeatWrapping,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import { logoTexture, mesh } from "./foods"

/**
 * The delivery scooter, generated in code. It faces +x, z is its width; about 1.9 units are one metre.
 * Painted panels are smooth surfaces through a few measured points (`track` + `surface`), not extrusions.
 */
const { clamp, lerp, smoothstep } = MathUtils
const TAU = Math.PI * 2
const TYRE_R = 0.465
const REAR = [-1.12, -1]
const FRONT = [1.22, -1]

/** Smooth curve through [position, value] pairs */
function track(keys) {
  const slope = keys.map((_, i) => {
    const a = keys[Math.max(i - 1, 0)]
    const b = keys[Math.min(i + 1, keys.length - 1)]
    return (b[1] - a[1]) / (b[0] - a[0])
  })
  return (x) => {
    let i = 0
    while (i < keys.length - 2 && x > keys[i + 1][0]) i += 1
    const [x0, y0] = keys[i]
    const [x1, y1] = keys[i + 1]
    const d = x1 - x0
    const k = clamp((x - x0) / d, 0, 1)
    const k2 = k * k
    const k3 = k2 * k
    return (2 * k3 - 3 * k2 + 1) * y0 + (k3 - 2 * k2 + k) * d * slope[i] + (3 * k2 - 2 * k3) * y1 + (k3 - k2) * d * slope[i + 1]
  }
}

/** Rounded rectangle outline: n = 2 is an ellipse, higher is boxier */
function oval(v, n) {
  const c = Math.cos(v * TAU)
  const s = Math.sin(v * TAU)
  return [Math.sign(c) * Math.abs(c) ** (2 / n), Math.sign(s) * Math.abs(s) ** (2 / n)]
}

/** 1 in the middle, rounding to 0 at both ends */
const ends = (u, n = 9) => Math.max(1 - Math.abs(2 * u - 1) ** n, 0) ** (1 / 2.2)
/** Puts more vertices near the ends, where the surface curves the most */
const ease = (u) => (1 - Math.cos(u * Math.PI)) / 2

/** Mesh of point(u, v). `loop`: v = 0 and v = 1 are the same edge. */
function surface(point, nu, nv, material, loop = true) {
  const positions = []
  const uvs = []
  let index = []
  for (let i = 0; i <= nu; i += 1) {
    for (let j = 0; j <= nv; j += 1) {
      positions.push(...point(i / nu, loop && j === nv ? 0 : j / nv))
      uvs.push(i / nu, j / nv)
      if (i < nu && j < nv) {
        const a = i * (nv + 1) + j
        const b = a + nv + 1
        index.push(a, b, a + 1, b, b + 1, a + 1)
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()

  // Turn the faces outwards, whichever way the points ran
  geometry.computeBoundingBox()
  const centre = geometry.boundingBox.getCenter(new Vector3())
  const { position, normal } = geometry.attributes
  let facing = 0
  for (let i = 0; i < position.count; i += 1) {
    facing +=
      (position.getX(i) - centre.x) * normal.getX(i) +
      (position.getY(i) - centre.y) * normal.getY(i) +
      (position.getZ(i) - centre.z) * normal.getZ(i)
  }
  if (facing < 0) {
    index = index.map((_, i) => index[i - (i % 3) + 2 - (i % 3)])
    geometry.setIndex(index)
    geometry.computeVertexNormals()
  }
  if (loop) {
    const n = new Vector3()
    const m = new Vector3()
    for (let i = 0; i <= nu; i += 1) {
      const a = i * (nv + 1)
      n.fromBufferAttribute(geometry.attributes.normal, a).add(m.fromBufferAttribute(geometry.attributes.normal, a + nv)).normalize()
      geometry.attributes.normal.setXYZ(a, n.x, n.y, n.z)
      geometry.attributes.normal.setXYZ(a + nv, n.x, n.y, n.z)
    }
  }
  return mesh(geometry, material)
}

const tube = (points, radius, material, segments = 40) =>
  mesh(new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p))), segments, radius, 12), material)

/** Rod between two points */
function rod(from, to, r0, r1, material) {
  const a = new Vector3(...from)
  const b = new Vector3(...to)
  const m = mesh(new CylinderGeometry(r1, r0, a.distanceTo(b), 24), material)
  m.position.copy(a).lerp(b, 0.5)
  m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.sub(a).normalize())
  return m
}

const rounded = (w, h, d, r, material, at) => {
  const m = mesh(new RoundedBoxGeometry(w, h, d, 4, r), material)
  m.position.set(...at)
  return m
}

function drawn(width, height, draw) {
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext("2d"), width, height)
  return new CanvasTexture(canvas)
}

/** Tread blocks on the crown, fine rings on the sidewalls. The crown is at a quarter of the height. */
function treadTexture() {
  const map = drawn(128, 512, (c, w, h) => {
    c.fillStyle = "#fff"
    c.fillRect(0, 0, w, h)
    c.strokeStyle = "#000"
    c.lineWidth = 11
    ;[-1, 1].forEach((side) => {
      c.beginPath()
      c.moveTo(w * 0.15, h * 0.75 + side * 10)
      c.lineTo(w * 0.55, h * 0.75 + side * 45)
      c.lineTo(w * 0.7, h * 0.75 + side * 92)
      c.stroke()
    })
    c.lineWidth = 7
    c.beginPath()
    c.moveTo(0, h * 0.75)
    c.lineTo(w, h * 0.75)
    c.stroke()
    c.lineWidth = 2
    ;[0.02, 0.05, 0.45, 0.48].forEach((y) => {
      c.beginPath()
      c.moveTo(0, h * y)
      c.lineTo(w, h * y)
      c.stroke()
    })
  })
  map.wrapS = RepeatWrapping
  map.repeat.set(26, 1)
  map.anisotropy = 8
  return map
}

function grainTexture() {
  const map = drawn(256, 256, (c, w, h) => {
    c.fillStyle = "#888"
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 5200; i += 1) {
      const shade = 90 + ((i * 47) % 100)
      c.fillStyle = `rgb(${shade},${shade},${shade})`
      c.beginPath()
      c.arc((i * 97.13) % w, (i * 61.7 + i / 9) % h, 1 + (i % 3) * 0.6, 0, TAU)
      c.fill()
    }
  })
  map.wrapS = RepeatWrapping
  map.wrapT = RepeatWrapping
  map.repeat.set(5, 5)
  return map
}

function materials() {
  const paint = (color) =>
    new MeshPhysicalMaterial({ color, metalness: 0.25, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.04, side: DoubleSide })
  const grain = grainTexture()
  return {
    pink: paint("#d00072"),
    chrome: new MeshStandardMaterial({ color: "#f1eef0", metalness: 1, roughness: 0.12 }),
    alloy: new MeshStandardMaterial({ color: "#b9b6ba", metalness: 0.9, roughness: 0.32, side: DoubleSide }),
    steel: new MeshStandardMaterial({ color: "#87848a", metalness: 0.9, roughness: 0.42 }),
    engine: new MeshStandardMaterial({ color: "#4a484c", metalness: 0.7, roughness: 0.55 }),
    plastic: new MeshStandardMaterial({ color: "#1d1a1c", roughness: 0.62, bumpMap: grain, bumpScale: 0.25 }),
    leather: new MeshStandardMaterial({ color: "#2b1a1c", roughness: 0.55, bumpMap: grain, bumpScale: 0.6 }),
    rubber: new MeshStandardMaterial({ color: "#1c1b1c", roughness: 0.88 }),
    tyre: new MeshStandardMaterial({ color: "#232223", roughness: 0.9, bumpMap: treadTexture(), bumpScale: 5 }),
    gap: new MeshStandardMaterial({ color: "#14040b", roughness: 0.9 }),
    amber: new MeshPhysicalMaterial({ color: "#ff8a00", emissive: "#ff6a00", emissiveIntensity: 0.25, roughness: 0.15, clearcoat: 1 }),
    red: new MeshPhysicalMaterial({ color: "#c40014", emissive: "#ff0a1c", emissiveIntensity: 0.45, roughness: 0.15, clearcoat: 1 }),
    glass: new MeshPhysicalMaterial({ color: "#ffffff", transparent: true, opacity: 0.22, roughness: 0.02, clearcoat: 1, depthWrite: false }),
    glow: new MeshStandardMaterial({ color: "#fff6dc", emissive: "#ffe9b0", emissiveIntensity: 1.6 }),
    shell: new MeshPhysicalMaterial({ color: "#f4eef1", roughness: 0.48, clearcoat: 0.35, clearcoatRoughness: 0.4 }),
  }
}

function wheel(m) {
  const group = new Group()
  group.add(
    surface(
      (u, v) => {
        const [c, s] = oval(v, 2.5)
        const r = 0.375 + 0.09 * s
        return [Math.cos(u * TAU) * r, Math.sin(u * TAU) * r, 0.115 * c]
      },
      120, 40, m.tyre,
    ),
  )
  const barrel = [
    [0.315, -0.1], [0.325, -0.092], [0.3, -0.078], [0.262, -0.05], [0.262, 0.05], [0.3, 0.078], [0.325, 0.092], [0.315, 0.1], [0.295, 0.094],
  ].map(([r, y]) => new Vector2(r, y))
  group.add(mesh(new LatheGeometry(barrel, 72).rotateX(Math.PI / 2), m.alloy))

  // Five split spokes
  const arm = new Shape()
  arm.moveTo(-0.03, 0.04)
  arm.quadraticCurveTo(-0.02, 0.16, -0.062, 0.285)
  arm.lineTo(-0.03, 0.292)
  arm.quadraticCurveTo(-0.004, 0.2, 0, 0.13)
  arm.quadraticCurveTo(0.004, 0.2, 0.03, 0.292)
  arm.lineTo(0.062, 0.285)
  arm.quadraticCurveTo(0.02, 0.16, 0.03, 0.04)
  const spoke = new ExtrudeGeometry(arm, { depth: 0.035, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.012, bevelSegments: 3, curveSegments: 10 })
  spoke.translate(0, 0, 0.012)
  for (let i = 0; i < 5; i += 1) {
    const part = mesh(spoke, m.alloy)
    part.rotation.z = (i / 5) * TAU
    group.add(part)
  }
  group.add(mesh(new CylinderGeometry(0.075, 0.09, 0.17, 32).rotateX(Math.PI / 2), m.alloy))
  group.add(mesh(new CylinderGeometry(0.035, 0.035, 0.2, 6).rotateX(Math.PI / 2), m.steel))
  return group
}

function brakeDisc(m) {
  const ring = new Shape().absarc(0, 0, 0.205, 0, TAU)
  ring.holes.push(new Path().absarc(0, 0, 0.13, 0, TAU, true))
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * TAU
    ring.holes.push(new Path().absarc(Math.cos(a) * (i % 2 ? 0.155 : 0.182), Math.sin(a) * (i % 2 ? 0.155 : 0.182), 0.008, 0, TAU, true))
  }
  const disc = mesh(new ExtrudeGeometry(ring, { depth: 0.01, bevelEnabled: false, curveSegments: 48 }), m.chrome)
  disc.position.z = 0.118
  return disc
}

export function scooter() {
  const group = new Group()
  const body = new Group()
  group.add(body)
  const m = materials()

  const wheels = [REAR, FRONT].map(([x, y]) => {
    const w = wheel(m)
    w.position.set(x, y, 0)
    group.add(w)
    return w
  })
  wheels[1].add(brakeDisc(m))

  // ---- Rear body: tapers to the tail, with an arch over the wheel
  const top = track([[-1.84, -0.1], [-1.6, 0.04], [-1.15, 0.1], [-0.6, 0.06], [-0.3, 0], [-0.1, -0.12]])
  const base = track([[-1.84, -0.3], [-1.55, -0.45], [-1.12, -0.6], [-0.7, -0.86], [-0.1, -0.9]])
  const half = track([[-1.84, 0.13], [-1.55, 0.3], [-1.1, 0.4], [-0.6, 0.36], [-0.1, 0.2]])
  const cowl = (u, v) => {
    const x = lerp(-1.86, -0.08, ease(u))
    const dx = x - REAR[0]
    const arch = Math.abs(dx) < 0.55 ? REAR[1] + Math.sqrt(0.55 ** 2 - dx * dx) : -9
    const [lo, hi] = [base(x), top(x)]
    const [c, s] = oval(v, 2.7)
    const e = ends(u, 14)
    return [x, Math.max((hi + lo) / 2 + ((hi - lo) / 2) * e * s, arch), half(x) * e * c * (1 - 0.13 * s)]
  }
  body.add(surface(cowl, 130, 120, m.pink))
  /** Point on the side of the body at x, y */
  const flank = (x, y, side, grow) => {
    const [lo, hi] = [base(x), top(x)]
    const e = ends(Math.acos(1 - 2 * ((x + 1.86) / 1.78)) / Math.PI, 14)
    const s = clamp((y - (hi + lo) / 2) / (((hi - lo) / 2) * e), -1, 1)
    return [x, y, side * (half(x) * e * (1 - Math.abs(s) ** 2.7) ** (1 / 2.7) * (1 - 0.13 * s) + grow)]
  }
  const stroke = (keys, side, grow) => {
    const y = track(keys)
    const [from, to] = [keys[0][0], keys[keys.length - 1][0]]
    return Array.from({ length: 24 }, (_, i) => flank(lerp(from, to, i / 23), y(lerp(from, to, i / 23)), side, grow))
  }
  // Shut lines and a chrome strip that follow the curve of the panel
  ;[1, -1].forEach((side) => {
    body.add(tube(stroke([[-1.74, -0.12], [-1.4, -0.06], [-0.9, -0.07], [-0.42, -0.16]], side, -0.002), 0.006, m.gap, 80))
    body.add(tube(stroke([[-1.7, -0.23], [-1.3, -0.28], [-0.9, -0.33], [-0.5, -0.36]], side, 0.003), 0.011, m.chrome, 80))
    const seam = Array.from({ length: 18 }, (_, i) => flank(lerp(-0.42, -0.36, i / 17), lerp(-0.16, -0.8, i / 17), side, -0.002))
    body.add(tube(seam, 0.006, m.gap))
  })

  // Dark liner, engine and swing arm under the body
  body.add(rounded(0.62, 0.34, 0.34, 0.09, m.engine, [-0.62, -0.95, 0.02]))
  const fan = mesh(new CylinderGeometry(0.17, 0.19, 0.1, 40).rotateX(Math.PI / 2), m.engine)
  fan.position.set(-0.6, -0.95, 0.2)
  body.add(fan)
  for (let i = 0; i < 9; i += 1) {
    const slot = rounded(0.012, 0.11, 0.02, 0.005, m.gap, [-0.6 + Math.sin((i / 9) * TAU) * 0.1, -0.95 + Math.cos((i / 9) * TAU) * 0.1, 0.248])
    slot.rotation.z = -(i / 9) * TAU
    body.add(slot)
  }
  body.add(rod([-0.7, -0.98, 0.17], [REAR[0], REAR[1], 0.16], 0.06, 0.045, m.engine))
  body.add(rod([-0.7, -0.98, -0.18], [REAR[0], REAR[1], -0.17], 0.1, 0.09, m.engine))

  // Exhaust with a heat shield
  body.add(tube([[-0.5, -1.02, 0.16], [-0.62, -1.17, 0.24], [-0.85, -1.17, 0.27], [-1.05, -1.12, 0.28]], 0.032, m.steel))
  const silencer = new Group()
  silencer.add(
    surface((u, v) => {
      const [c, s] = oval(v, 2.3)
      const e = ends(u, 10)
      return [lerp(-0.4, 0.38, ease(u)), 0.092 * e * s, 0.078 * e * c]
    }, 40, 32, m.engine),
  )
  const guard = mesh(new CylinderGeometry(0.105, 0.105, 0.46, 32, 1, true, -0.95, 1.9).rotateZ(Math.PI / 2), m.chrome)
  guard.material = m.alloy
  guard.rotation.x = 0
  silencer.add(guard, rod([-0.38, 0.01, 0], [-0.48, 0.02, 0], 0.03, 0.034, m.chrome))
  silencer.position.set(-1.36, -1.03, 0.29)
  silencer.rotation.z = -0.16
  body.add(silencer)

  // ---- Floor with a ribbed rubber mat
  body.add(
    surface((u, v) => {
      const [c, s] = oval(v, 4)
      const e = ends(u, 16)
      return [lerp(-0.42, 0.74, ease(u)), -0.86 + 0.075 * e * s, 0.35 * e * c]
    }, 40, 40, m.pink),
    rounded(0.72, 0.03, 0.54, 0.012, m.rubber, [0.2, -0.783, 0]),
  )
  for (let i = 0; i < 9; i += 1) body.add(rounded(0.66, 0.018, 0.022, 0.008, m.rubber, [0.2, -0.765, -0.22 + i * 0.055]))
  body.add(rounded(0.9, 0.1, 0.4, 0.04, m.engine, [0.12, -0.95, 0]))
  body.add(tube([[-0.28, -1, 0.2], [-0.4, -1.12, 0.24], [-0.62, -1.24, 0.25]], 0.022, m.steel))

  // ---- Leg shield: a thin curved sheet, narrower at the top
  const line = track([[-0.92, 0.5], [-0.8, 0.64], [-0.55, 0.76], [-0.2, 0.8], [0.2, 0.75], [0.6, 0.63]])
  const span = track([[-0.92, 0.33], [-0.6, 0.4], [-0.2, 0.44], [0.15, 0.4], [0.4, 0.28], [0.6, 0.15]])
  const shieldX = (y, k) => line(y) - 0.17 * k * k
  body.add(
    surface((u, v) => {
      const y = lerp(-0.92, 0.62, ease(u))
      const [c, s] = oval(v, 2.6)
      const e = ends(u, 18)
      return [shieldX(y, c * e) + 0.035 * s * e, y, span(y) * c * e]
    }, 70, 64, m.pink),
  )
  const rim = []
  for (let i = 0; i <= 16; i += 1) rim.push(lerp(-0.72, 0.5, i / 16))
  ;[1, -1].forEach((side) => {
    body.add(tube(rim.map((y) => [shieldX(y, 1), y, side * (span(y) + 0.004)]), 0.016, m.chrome, 60))
  })
  // Horn cover on the front, inner panel with glove box behind
  body.add(
    surface((u, v) => {
      const y = lerp(-0.42, 0.62, ease(u))
      const [c, s] = oval(v, 2.4)
      const e = ends(u, 5)
      return [line(y) + 0.02 + 0.095 * s * e, y, lerp(0.1, 0.14, u) * c * e]
    }, 50, 40, m.pink),
    surface((u, v) => {
      const y = lerp(-0.62, 0.52, ease(u))
      const [c, s] = oval(v, 3.4)
      const e = ends(u, 8)
      return [shieldX(y, c * 0.75 * e) - 0.05 + 0.06 * s * e, y, span(y) * 0.78 * c * e]
    }, 44, 44, m.plastic),
  )
  for (let i = 0; i < 4; i += 1) {
    const y = 0.02 + i * 0.055
    body.add(rounded(0.02, 0.018, 0.15, 0.008, m.chrome, [line(y) + 0.113, y, 0]))
  }
  ;[1, -1].forEach((side) => {
    const lamp = mesh(new SphereGeometry(0.06, 24, 16).scale(0.55, 0.75, 1.25), m.amber)
    lamp.position.set(shieldX(0.24, 0.72) + 0.05, 0.24, side * 0.27)
    body.add(lamp)
  })

  // ---- Fork and front mudguard
  ;[1, -1].forEach((side) => {
    body.add(rod([FRONT[0], FRONT[1], side * 0.165], [1.08, -0.62, side * 0.165], 0.03, 0.034, m.engine))
    body.add(rod([1.13, -0.76, side * 0.165], [1.02, -0.46, side * 0.15], 0.042, 0.042, m.alloy))
  })
  body.add(rod([1.08, -0.52, 0], [0.74, 0.02, 0], 0.06, 0.05, m.engine))
  body.add(rod([FRONT[0], FRONT[1], -0.21], [FRONT[0], FRONT[1], 0.21], 0.03, 0.03, m.steel))
  body.add(rounded(0.09, 0.15, 0.07, 0.025, m.engine, [1.06, -0.9, 0.135]))
  body.add(tube([[1.04, -0.84, 0.17], [0.98, -0.62, 0.2], [0.9, -0.35, 0.12]], 0.01, m.rubber))
  body.add(
    surface((u, v) => {
      const a = lerp(0.12, 3.0, u)
      const k = v * 2 - 1
      const taper = Math.min(1, 0.45 + 1.6 * Math.sin(u * Math.PI))
      const w = k * 1.75
      const r = 0.5 + 0.085 * Math.cos(w) * taper
      return [FRONT[0] + Math.cos(a) * r, FRONT[1] + Math.sin(a) * r, 0.185 * taper * Math.sin(w)]
    }, 60, 28, m.pink, false),
  )

  // ---- Handlebar cover, headlight, controls and mirrors
  const girth = track([[-0.5, 0.045], [-0.34, 0.06], [-0.18, 0.115], [0, 0.155], [0.18, 0.115], [0.34, 0.06], [0.5, 0.045]])
  const barAt = (z) => [0.58 - 0.34 * z * z, 0.76 + 0.16 * z * z]
  body.add(
    surface((u, v) => {
      const z = lerp(-0.5, 0.5, u)
      const [c, s] = oval(v, 2.2)
      const [x, y] = barAt(z)
      const r = girth(z) * ends(u, 30)
      return [x + r * 1.12 * c, y + r * s, z]
    }, 70, 36, m.pink),
    rod([0.63, 0.5, 0], [0.585, 0.7, 0], 0.1, 0.1, m.pink),
  )
  const lamp = new Group()
  const bucket = Array.from({ length: 24 }, (_, i) => new Vector2(0.172 * Math.sin((i / 23) * (Math.PI / 2)) ** 0.8 + 0.0001, -0.26 * Math.cos((i / 23) * (Math.PI / 2))))
  const bowl = [[0.02, -0.09], [0.08, -0.07], [0.13, -0.035], [0.158, 0.005]].map(([r, y]) => new Vector2(r, y))
  const lens = [[0.158, 0.005], [0.135, 0.032], [0.08, 0.052], [0.0001, 0.06]].map(([r, y]) => new Vector2(r, y))
  const bulb = mesh(new SphereGeometry(0.04, 20, 14), m.glow)
  bulb.position.y = -0.045
  const glass = new Mesh(new LatheGeometry(lens, 48), m.glass)
  const bezel = mesh(new TorusGeometry(0.168, 0.019, 16, 64).rotateX(Math.PI / 2), m.chrome)
  lamp.add(mesh(new LatheGeometry(bucket, 48), m.pink), mesh(new LatheGeometry(bowl, 48), m.alloy), bulb, glass, bezel)
  lamp.rotation.z = -Math.PI / 2 - 0.06
  lamp.position.set(0.79, 0.78, 0)
  const dials = rounded(0.16, 0.05, 0.24, 0.024, m.plastic, [0.53, 0.91, 0])
  dials.rotation.z = 0.45
  body.add(lamp, dials)
  ;[1, -1].forEach((side) => {
    const [gx, gy] = barAt(0.47)
    body.add(rod([gx, gy, side * 0.44], [gx - 0.03, gy + 0.012, side * 0.72], 0.042, 0.042, m.rubber))
    body.add(rod([gx - 0.03, gy + 0.012, side * 0.715], [gx - 0.033, gy + 0.013, side * 0.745], 0.05, 0.046, m.chrome))
    for (let i = 0; i < 7; i += 1) {
      const rib = mesh(new TorusGeometry(0.042, 0.005, 8, 24), m.rubber)
      rib.position.set(gx - 0.012, gy + 0.005, side * (0.52 + i * 0.028))
      body.add(rib)
    }
    body.add(rounded(0.09, 0.09, 0.1, 0.028, m.plastic, [gx + 0.01, gy, side * 0.44]))
    body.add(tube([[gx + 0.05, gy, side * 0.42], [gx + 0.12, gy - 0.01, side * 0.5], [gx + 0.09, gy - 0.02, side * 0.62], [gx + 0.08, gy - 0.025, side * 0.72]], 0.012, m.chrome))
    body.add(tube([[gx + 0.03, gy + 0.03, side * 0.38], [gx + 0.02, gy + 0.18, side * 0.41], [gx - 0.02, gy + 0.32, side * 0.47], [gx - 0.03, gy + 0.36, side * 0.52]], 0.012, m.chrome))
    const mirror = mesh(new SphereGeometry(0.125, 32, 20).scale(0.26, 0.82, 1.08), m.plastic)
    mirror.position.set(gx - 0.03, gy + 0.42, side * 0.57)
    const face = mesh(new CylinderGeometry(0.1, 0.1, 0.01, 40).rotateZ(Math.PI / 2).scale(1, 0.82, 1.1), m.chrome)
    face.position.set(gx - 0.058, gy + 0.42, side * 0.57)
    body.add(mirror, face)
  })

  // ---- Seat: narrow nose, a dip for the rider, stitched edge
  const seatTop = track([[-1.04, 0.25], [-0.85, 0.23], [-0.6, 0.18], [-0.35, 0.17], [-0.12, 0.13]])
  const seatHalf = track([[-1.04, 0.27], [-0.8, 0.29], [-0.5, 0.26], [-0.12, 0.15]])
  const cushion = (u, v, grow = 0) => {
    const x = lerp(-1.04, -0.1, ease(u))
    const lo = top(x) - 0.03
    const [c, s] = oval(v, 3)
    const e = ends(u, 9)
    return [x, (seatTop(x) + lo) / 2 + ((seatTop(x) - lo) / 2) * e * s, (seatHalf(x) + grow) * e * c * (1 - 0.1 * s)]
  }
  body.add(surface(cushion, 60, 44, m.leather))
  ;[0.1, 0.4].forEach((v) => {
    body.add(tube(Array.from({ length: 22 }, (_, i) => cushion(lerp(0.08, 0.93, i / 21), v, 0.001)), 0.008, m.rubber, 60))
  })

  // ---- Tail: lamp, indicators, number plate bracket, mud flap
  const tail = mesh(new SphereGeometry(0.1, 28, 18).scale(0.5, 0.65, 1.2), m.red)
  tail.position.set(-1.84, -0.18, 0)
  const flap = tube([[-1.72, -0.34, 0], [-1.86, -0.5, 0], [-1.93, -0.72, 0]], 0.03, m.plastic)
  flap.scale.z = 3.2
  const plate = rounded(0.014, 0.17, 0.3, 0.006, m.shell, [-1.945, -0.58, 0])
  plate.rotation.z = 0.3
  body.add(tail, flap, plate)
  ;[1, -1].forEach((side) => {
    body.add(rod([-1.74, -0.26, side * 0.12], [-1.77, -0.26, side * 0.27], 0.014, 0.014, m.plastic))
    const blink = mesh(new SphereGeometry(0.05, 20, 14).scale(1.15, 0.75, 0.8), m.amber)
    blink.position.set(-1.77, -0.26, side * 0.29)
    body.add(blink)
  })

  // ---- Rack and delivery box
  ;[1, -1].forEach((side) => {
    body.add(tube([[-1.02, 0, side * 0.3], [-1.1, 0.15, side * 0.33], [-1.3, 0.2, side * 0.33], [-1.88, 0.2, side * 0.33], [-1.95, 0.2, side * 0.2], [-1.96, 0.2, 0]], 0.02, m.chrome, 60))
    body.add(rod([-1.58, -0.02, side * 0.24], [-1.7, 0.2, side * 0.33], 0.016, 0.016, m.chrome))
  })
  const box = new Group()
  box.add(rounded(0.94, 0.74, 0.96, 0.07, m.shell, [0, 0.37, 0]))
  box.add(rounded(0.9, 0.05, 0.92, 0.02, m.plastic, [0, -0.005, 0]))
  box.add(rounded(0.955, 0.022, 0.975, 0.01, m.gap, [0, 0.725, 0]))
  box.add(rounded(0.985, 0.16, 1.005, 0.065, m.pink, [0, 0.8, 0]))
  ;[-1, 1].forEach((x) =>
    [-1, 1].forEach((z) => box.add(rounded(0.1, 0.12, 0.1, 0.035, m.plastic, [x * 0.43, 0.07, z * 0.44]))),
  )
  ;[-0.22, 0.22].forEach((z) => {
    box.add(rounded(0.03, 0.13, 0.08, 0.012, m.chrome, [-0.487, 0.71, z]))
  })
  const print = new MeshStandardMaterial({ map: logoTexture(), transparent: true, roughness: 0.5 })
  ;[1, -1].forEach((side) => {
    const label = new Mesh(new PlaneGeometry(0.86, 0.43), print)
    label.position.set(0, 0.4, side * 0.4815)
    if (side < 0) label.rotation.y = Math.PI
    box.add(label)
  })
  box.position.set(-1.5, 0.25, 0)
  body.add(box)

  // ---- Soft shadow on the road
  const shade = drawn(256, 64, (c, w, h) => {
    c.scale(1, h / w)
    const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2)
    g.addColorStop(0, "rgba(0,0,0,0.75)")
    g.addColorStop(0.5, "rgba(0,0,0,0.4)")
    g.addColorStop(1, "rgba(0,0,0,0)")
    c.fillStyle = g
    c.fillRect(0, 0, w, w)
  })
  const ground = new Mesh(
    new PlaneGeometry(4.3, 1.5).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false }),
  )
  ground.position.set(0, REAR[1] - TYRE_R - 0.01, 0)
  group.add(ground)

  // ---- The three speed lines from the logo, as thin streaks of light that fade out
  const fade = drawn(256, 16, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, 0)
    g.addColorStop(0, "rgba(255,255,255,0)")
    g.addColorStop(1, "rgba(255,255,255,1)")
    c.fillStyle = g
    c.beginPath()
    c.moveTo(0, h / 2)
    c.lineTo(w, 1)
    c.lineTo(w, h - 1)
    c.fill()
  })
  const streaks = [[-2.05, 0.8, 1.2], [-2.1, -0.05, 1.5], [-1.75, -0.95, 1.1]].map(([x, y, length]) => {
    const streak = new Mesh(
      new PlaneGeometry(1, 0.035).translate(-0.5, 0, 0),
      new MeshBasicMaterial({ map: fade, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending }),
    )
    streak.position.set(x, y, 0.1)
    streak.userData.length = length
    group.add(streak)
    return streak
  })

  /** distance turns the wheels, speed (0-1) draws the streaks and leans the body back */
  const ride = (distance, speed, time) => {
    wheels.forEach((w) => {
      w.rotation.z = -distance / TYRE_R
    })
    body.rotation.z = speed * 0.022
    body.position.y = Math.sin(time * 9) * 0.006 * (0.4 + speed)
    streaks.forEach((streak, i) => {
      streak.visible = speed > 0.02
      streak.scale.x = Math.max(streak.userData.length * speed * (0.85 + 0.15 * Math.sin(time * 11 + i * 2)), 0.001)
      streak.material.opacity = 0.55 * smoothstep(speed, 0, 0.6)
    })
  }
  return { group, ride }
}
