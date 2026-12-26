import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  MathUtils,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  RingGeometry,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  Vector3,
} from "three"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import { detail, leafGeometry } from "./foodSurface"

/** The 3D dishes on the landing page. All of them are generated in code, there are no model files. */
const { clamp, smoothstep } = MathUtils

const wobble = (x, y, z) =>
  Math.sin(x * 5.1 + z * 2.3) * 0.5 +
  Math.sin(y * 7.7 - x * 3.9) * 0.3 +
  Math.sin(z * 9.3 + y * 4.1 + x * 1.7) * 0.35 +
  Math.sin(x * 17 + z * 13) * 0.16 +
  Math.sin(z * 23 - x * 19 + y * 11) * 0.12

function paint(geometry, pick) {
  const pos = geometry.attributes.position
  const colors = new Float32Array(pos.count * 3)
  const color = new Color()
  for (let i = 0; i < pos.count; i += 1) {
    pick(color, pos.getX(i), pos.getY(i), pos.getZ(i))
    color.toArray(colors, i * 3)
  }
  geometry.setAttribute("color", new BufferAttribute(colors, 3))
}

function seededRandom(seed) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

/** Pushes the surface in and out a little, so no two pieces are the same machine-made shape */
function roughen(geometry, amount, scale = 1, seed = 0) {
  const pos = geometry.attributes.position
  for (let i = 0; i < pos.count; i += 1) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)]
    const length = Math.hypot(x, y, z) || 1
    const n = wobble(x * scale + seed, y * scale + seed * 1.7, z * scale - seed) * amount
    pos.setXYZ(i, x + (x / length) * n, y + (y / length) * n, z + (z / length) * n)
  }
  geometry.computeVertexNormals()
  return geometry
}

/** Rounded box whose faces share their vertices: fewer points to shape, and smooth shading afterwards */
function softBox(width, height, depth, segments, radius) {
  const geometry = new RoundedBoxGeometry(width, height, depth, segments, radius)
  geometry.deleteAttribute("normal")
  geometry.deleteAttribute("uv")
  return mergeVertices(geometry, 1e-4)
}

export const mesh = (geometry, material) => {
  const m = new Mesh(geometry, material)
  m.castShadow = true
  m.receiveShadow = true
  return m
}

const BUN_R = 1.5
const BUN_H = 0.98
// Dome height at radius r
const domeY = (r) => BUN_H * Math.pow(Math.max(0, 1 - Math.pow(r / BUN_R, 2.5)), 0.52)

const bunMaterial = () =>
  detail(new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.42 }), {
    scale: 0.55, bump: 0.035, tint: 0.2, gloss: 0.4,
  })

/** Sesame seed: a flat drop, pointed at one end */
function seedGeometry() {
  const geometry = new SphereGeometry(0.052, 12, 10)
  const pos = geometry.attributes.position
  for (let i = 0; i < pos.count; i += 1) pos.setX(i, pos.getX(i) * (1 - pos.getZ(i) * 9))
  geometry.computeVertexNormals()
  return geometry
}

function topBun() {
  const group = new Group()
  const points = [new Vector2(0, -0.1), new Vector2(1.3, -0.1), new Vector2(1.42, -0.07), new Vector2(1.49, 0)]
  for (let i = 1; i <= 40; i += 1) {
    const r = BUN_R * Math.cos((i / 40) * (Math.PI / 2))
    points.push(new Vector2(Math.max(r, 0), domeY(r)))
  }
  const geometry = new LatheGeometry(points, 96)
  // Hand-shaped: a little lopsided, with shallow dents
  const shape = geometry.attributes.position
  for (let i = 0; i < shape.count; i += 1) {
    const [x, y, z] = [shape.getX(i), shape.getY(i), shape.getZ(i)]
    const n = wobble(x * 0.35, y * 0.3, z * 0.35) * 0.022
    shape.setXYZ(i, x * (1 + n), y > 0 ? y * (1 + n * 1.6) : y, z * (1 + n))
  }
  geometry.computeVertexNormals()
  const crust = new Color("#a35410")
  const deep = new Color("#6e2703")
  const pale = new Color("#e8b066")
  paint(geometry, (c, x, y, z) => {
    if (y < -0.08) c.set("#f7dcab")
    else c.copy(pale).lerp(crust, smoothstep(y + wobble(x * 0.8, 0, z * 0.8) * 0.05, -0.02, 0.36)).lerp(deep, smoothstep(y + wobble(x * 0.5, 1, z * 0.5) * 0.14, 0.55, 1.05) * 0.75)
  })
  group.add(mesh(geometry, bunMaterial()))

  const random = seededRandom(77)
  const count = 150
  const seeds = new InstancedMesh(
    seedGeometry(),
    new MeshPhysicalMaterial({ color: "#f3dca6", roughness: 0.42, clearcoat: 0.3 }),
    count,
  )
  const dummy = new Object3D()
  const normal = new Vector3()
  const up = new Vector3(0, 1, 0)
  for (let i = 0; i < count; i += 1) {
    // Golden-angle spiral keeps seeds apart, the jitter keeps them from looking printed
    const r = Math.sqrt((i + 0.6) / count) * 1.2
    const a = i * 2.39996 + random() * 0.5
    const slope = (domeY(r + 0.01) - domeY(Math.max(r - 0.01, 0))) / 0.02
    normal.set(-slope * Math.cos(a), 1, -slope * Math.sin(a)).normalize()
    dummy.position.set(r * Math.cos(a), domeY(r) + 0.012, r * Math.sin(a))
    dummy.quaternion.setFromUnitVectors(up, normal)
    dummy.rotateY(random() * Math.PI)
    dummy.scale.set(0.62 + random() * 0.14, 0.42, 1.05 + random() * 0.3)
    dummy.updateMatrix()
    seeds.setMatrixAt(i, dummy.matrix)
  }
  seeds.castShadow = true
  group.add(seeds)
  return group
}

function bottomBun() {
  const pts = [
    [0, -0.24], [1.2, -0.24], [1.38, -0.2], [1.48, -0.08], [1.5, 0.06], [1.46, 0.18], [1.38, 0.22], [0, 0.22],
  ].map(([x, y]) => new Vector2(x, y))
  const geometry = new LatheGeometry(pts, 96)
  const pale = new Color("#ecc283")
  const crust = new Color("#b05c17")
  paint(geometry, (c, x, y) => {
    if (y > 0.2) c.set("#f9e0b0")
    else c.copy(crust).lerp(pale, smoothstep(y, -0.1, 0.2))
  })
  return mesh(geometry, bunMaterial())
}

function lettuceLeaf(seed) {
  const rings = 26
  const segments = 320
  const positions = []
  const colors = []
  const index = []
  const color = new Color()
  const pale = new Color("#c3d97a")
  const mid = new Color("#5f9d22")
  const edge = new Color("#2f6d10")
  for (let i = 0; i <= rings; i += 1) {
    const f = 1 - (1 - i / rings) ** 1.5
    for (let j = 0; j <= segments; j += 1) {
      const a = (j / segments) * Math.PI * 2
      // Folds get tighter and deeper towards the edge, and wander so they never repeat evenly
      const ruffle = Math.pow(f, 4.5)
      const frill = Math.pow(f, 14)
      const drift = a + 0.12 * Math.sin(a * 3 + seed) + 0.05 * Math.sin(a * 7 + seed * 2)
      const rim = 1.6 + 0.09 * Math.sin(a * 5 + seed) + 0.045 * Math.sin(a * 11 + seed * 2)
      const r = f * rim + ruffle * 0.05 * Math.cos(drift * 12 + seed) + frill * 0.02 * Math.cos(drift * 34)
      const y =
        ruffle * (0.1 * Math.sin(drift * 12 + seed) - 0.1) +
        frill * 0.03 * Math.sin(drift * 31 + seed * 3) +
        0.014 * Math.sin(a * 9 + f * 14)
      positions.push(r * Math.cos(a), y, r * Math.sin(a))
      const vein = Math.pow(Math.abs(Math.cos(a * 7 + seed + f)), 18) * (1 - f) * 0.7
      color.copy(pale).lerp(mid, smoothstep(f, 0.15, 0.8)).lerp(edge, smoothstep(f, 0.82, 1) * 0.75).lerp(pale, vein)
      colors.push(color.r, color.g, color.b)
      if (i < rings && j < segments) {
        const p = i * (segments + 1) + j
        const q = p + segments + 1
        index.push(p, p + 1, q, q, p + 1, q + 1)
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return mesh(
    geometry,
    detail(new MeshPhysicalMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.42, clearcoat: 0.25, clearcoatRoughness: 0.3, emissive: "#28480a", emissiveIntensity: 0.3 }), {
      scale: 0.7, bump: 0.05, tint: 0.28, gloss: 0.3,
    }),
  )
}

function lettuce() {
  const group = new Group()
  const under = lettuceLeaf(1.3)
  under.position.y = -0.05
  const over = lettuceLeaf(4.1)
  over.scale.set(0.95, 1, 0.95)
  over.position.y = 0.03
  group.add(under, over)
  return group
}

function tomatoTexture() {
  const size = 512
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const g = canvas.getContext("2d")
  const c = size / 2
  g.fillStyle = "#d3240f"
  g.fillRect(0, 0, size, size)
  g.fillStyle = "#e23415"
  g.beginPath()
  g.arc(c, c, c * 0.93, 0, Math.PI * 2)
  g.fill()
  const chambers = 6
  for (let i = 0; i < chambers; i += 1) {
    g.save()
    g.translate(c, c)
    g.rotate((i / chambers) * Math.PI * 2)
    g.fillStyle = "#a81405"
    g.beginPath()
    g.moveTo(c * 0.2, 0)
    g.bezierCurveTo(c * 0.34, -c * 0.34, c * 0.76, -c * 0.4, c * 0.77, 0)
    g.bezierCurveTo(c * 0.76, c * 0.4, c * 0.34, c * 0.34, c * 0.2, 0)
    g.fill()
    g.fillStyle = "#f8cf72"
    for (let k = 0; k < 8; k += 1) {
      g.save()
      g.translate(c * (0.38 + (k % 4) * 0.1), (k < 4 ? -1 : 1) * c * (0.06 + ((k * 7) % 4) * 0.032))
      g.rotate(k * 1.3)
      g.beginPath()
      g.ellipse(0, 0, 9, 5, 0, 0, Math.PI * 2)
      g.fill()
      g.restore()
    }
    g.restore()
  }
  g.fillStyle = "#e88462"
  g.beginPath()
  g.arc(c, c, c * 0.13, 0, Math.PI * 2)
  g.fill()
  // Pale fibres running out from the core
  for (let i = 0; i < 150; i += 1) {
    const a = i * 2.39996
    const from = c * (0.16 + ((i * 37) % 50) / 100)
    g.strokeStyle = `rgba(255,${150 + (i % 60)},120,${0.08 + (i % 5) * 0.03})`
    g.lineWidth = 1 + (i % 3)
    g.beginPath()
    g.moveTo(c + Math.cos(a) * from, c + Math.sin(a) * from)
    g.lineTo(c + Math.cos(a + 0.03) * (from + c * 0.24), c + Math.sin(a + 0.03) * (from + c * 0.24))
    g.stroke()
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

function tomatoes() {
  const group = new Group()
  const face = detail(new MeshPhysicalMaterial({ map: tomatoTexture(), roughness: 0.55, clearcoat: 0.15, clearcoatRoughness: 0.3 }), { scale: 0.6, bump: 0.035, tint: 0.2, gloss: 0.3 })
  const skin = new MeshPhysicalMaterial({ color: "#b01608", roughness: 0.25, clearcoat: 0.8 })
  const geometry = new CylinderGeometry(0.84, 0.84, 0.08, 64)
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2 + 0.5
    const slice = mesh(geometry, [skin, face, face])
    slice.position.set(Math.cos(a) * 0.68, i * 0.083 - 0.08, Math.sin(a) * 0.68)
    slice.rotation.y = i * 1.1
    group.add(slice)
  }
  return group
}

function cheese() {
  const slabGeometry = new BoxGeometry(2.7, 0.075, 2.7, 72, 3, 72)
  const pos = slabGeometry.attributes.position
  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i)
    let z = pos.getZ(i)
    // Round the corners off, then let everything past the patty hang down
    const square = Math.max(Math.abs(x), Math.abs(z)) / 1.35
    const corner = Math.hypot(x, z) / 1.35 / Math.max(square, 0.001)
    const soft = 1 - Math.max(0, corner - 1.24) * 0.75 * square
    x *= soft
    z *= soft
    const reach = Math.hypot(x, z)
    const over = Math.max(0, reach - 1.47)
    const a = Math.atan2(z, x)
    const sag = over * (1.15 + 0.22 * Math.sin(a * 5 + 1) + 0.12 * Math.sin(a * 11))
    const edge = smoothstep(square, 0.9, 1)
    pos.setXYZ(
      i,
      x * (1 - over * 0.06),
      pos.getY(i) * (1 + edge * 0.35) - sag - over * over * 0.5 + 0.02 * wobble(x * 0.7, 0, z * 0.7) * (1 - edge * 0.5),
      z * (1 - over * 0.06),
    )
  }
  slabGeometry.computeVertexNormals()
  const slab = mesh(
    slabGeometry,
    detail(new MeshPhysicalMaterial({ color: "#f08a08", roughness: 0.5, clearcoat: 0.2, clearcoatRoughness: 0.35, emissive: "#6a2c00", emissiveIntensity: 0.2 }), {
      scale: 0.35, bump: 0.028, tint: 0.14, gloss: 0.35,
    }),
  )
  slab.rotation.y = Math.PI / 4 + 0.2
  const group = new Group()
  group.add(slab)
  return group
}

function patty() {
  const geometry = new SphereGeometry(1, 180, 90)
  const pos = geometry.attributes.position
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    // Squash the sphere into a thick disc, then rough it up
    const flat = Math.hypot(x, z)
    const bulge = flat > 0 ? Math.pow(flat, 0.35) / flat : 0
    const px = x * bulge * 1.5
    const py = Math.sign(y) * Math.pow(Math.abs(y), 0.55) * 0.23
    const pz = z * bulge * 1.5
    const n = wobble(px * 1.7, py * 2.4, pz * 1.7) * 0.03 + wobble(pz * 3.1, px * 2.9, py * 4) * 0.018
    pos.setXYZ(i, px * (1 + n), py + n * (py > 0 ? 0.7 : -0.7), pz * (1 + n))
  }
  geometry.computeVertexNormals()
  const dark = new Color("#241008")
  const seared = new Color("#74391b")
  paint(geometry, (c, x, y, z) => {
    c.copy(dark).lerp(seared, clamp(0.5 + wobble(x * 2.6, y * 4, z * 2.6) * 0.5, 0, 1))
  })
  return mesh(
    geometry,
    detail(new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, clearcoat: 0.45, clearcoatRoughness: 0.32 }), {
      scale: 0.95, bump: 0.13, tint: 0.6, gloss: 0.6, speck: "#120703", specks: 0.5,
    }),
  )
}

export function logoTexture() {
  const canvas = document.createElement("canvas")
  canvas.width = 1024
  canvas.height = 512
  const g = canvas.getContext("2d")
  const draw = () => {
    g.clearRect(0, 0, 1024, 512)
    g.fillStyle = "#e4006e"
    g.textAlign = "center"
    g.textBaseline = "middle"
    g.font = "900 230px Anybody, Arial Black, sans-serif"
    g.fillText("Hunger", 512, 268, 960)
  }
  draw()
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  // Redraw once the display font is in
  document.fonts?.load("900 100px Anybody", "Hunger").then(() => {
    draw()
    texture.needsUpdate = true
  }).catch(() => {})
  return texture
}

export function takeawayBox() {
  const group = new Group()
  const card = new MeshStandardMaterial({ color: "#fffaf0", emissive: "#fff0e4", emissiveIntensity: 0.3, roughness: 0.82, side: DoubleSide })
  const half = 2
  const base = 1.72
  const wallH = 1.25
  const tray = (height) => {
    // A 4-sided open cylinder turned 45 degrees is a tapered square tray
    const walls = mesh(new CylinderGeometry(half * Math.SQRT2, base * Math.SQRT2, height, 4, 1, true).toNonIndexed(), card)
    walls.geometry.computeVertexNormals()
    walls.geometry.rotateY(Math.PI / 4)
    walls.position.y = height / 2
    const floor = mesh(new PlaneGeometry(base * 2, base * 2).rotateX(-Math.PI / 2), card)
    const part = new Group()
    part.add(walls, floor)
    return part
  }
  const bottom = tray(wallH)
  bottom.position.y = -wallH

  const lid = new Group()
  lid.position.z = -half
  const top = tray(1.05)
  top.rotation.x = Math.PI
  top.position.set(0, 1.05, half)
  lid.add(top)

  const print = new MeshStandardMaterial({ map: logoTexture(), transparent: true, roughness: 0.8 })
  const onLid = new Mesh(new PlaneGeometry(3, 1.5), print)
  onLid.rotation.x = -Math.PI / 2
  onLid.position.set(0, 1.062, half)
  lid.add(onLid)
  const onFront = new Mesh(new PlaneGeometry(1.9, 0.95), print)
  onFront.position.set(0, -wallH / 2, (half + base) / 2 + 0.012)
  onFront.rotation.x = Math.atan2(half - base, wallH)
  group.add(bottom, lid, onFront)
  return { group, lid }
}

// Burger parts from top to bottom, with their height in the finished stack
const STACK = [
  { build: topBun, y: 0.36 },
  { build: lettuce, y: 0.22 },
  { build: tomatoes, y: 0.05 },
  { build: cheese, y: -0.1 },
  { build: patty, y: -0.45 },
  { build: bottomBun, y: -0.9 },
]

/** Each dish returns { group, open?(amount) }. `open` is what the dish does while it is in focus. */
export function burger() {
  const group = new Group()
  const parts = STACK.map(({ build }) => {
    const part = build()
    group.add(part)
    return part
  })
  const open = (amount) =>
    parts.forEach((part, i) => {
      part.position.y = STACK[i].y + (2.5 - i) * 0.62 * amount
      part.rotation.y = (i % 2 ? -0.5 : 0.5) * amount
    })
  open(0)
  return { group, open }
}

/** Pepperoni: cupped by the oven, darker at the rim */
function pepperoniGeometry(seed) {
  const profile = [[0, 0.012], [0.1, 0.014], [0.155, 0.024], [0.185, 0.052], [0.2, 0.058], [0.207, 0.04], [0.19, 0], [0, -0.01]]
  const geometry = new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), 48)
  const pos = geometry.attributes.position
  for (let i = 0; i < pos.count; i += 1) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)]
    const a = Math.atan2(z, x)
    const k = 1 + 0.035 * Math.sin(a * 3 + seed) + 0.02 * Math.sin(a * 7 + seed * 2)
    pos.setXYZ(i, x * k, y * (1 + 0.45 * Math.sin(a * 2 + seed * 3)), z * k)
  }
  geometry.computeVertexNormals()
  const meat = new Color("#a3200c")
  const burnt = new Color("#4a0c05")
  paint(geometry, (c, x, y, z) => c.copy(meat).lerp(burnt, smoothstep(Math.hypot(x, z), 0.13, 0.205) * 0.85))
  return geometry
}

export function pizza() {
  const group = new Group()
  const arc = Math.PI / 3
  const crumb = new Color("#e3b069")
  const baked = new Color("#b8661f")
  const burnt = new Color("#4b200a")
  const milk = new Color("#eab04a")
  const golden = new Color("#dc8a22")
  const blister = new Color("#7d330c")
  const sauce = new Color("#a52206")
  const crust = detail(new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.72, clearcoat: 0.08, clearcoatRoughness: 0.5 }), {
    scale: 0.75, bump: 0.075, tint: 0.35, gloss: 0.3,
  })
  const topping = detail(new MeshPhysicalMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.48, clearcoat: 0.3, clearcoatRoughness: 0.3 }), {
    scale: 0.6, bump: 0.06, tint: 0.25, gloss: 0.5, speck: "#3f5a14", specks: 0.44,
  })
  const pepper = detail(new MeshPhysicalMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.45, clearcoat: 0.35, clearcoatRoughness: 0.3 }), {
    scale: 1.7, bump: 0.02, tint: 0.4, gloss: 0.4, speck: "#d98a62", specks: 0.56,
  })
  const olive = detail(new MeshPhysicalMaterial({ color: "#2a211c", roughness: 0.35, clearcoat: 0.4 }), { scale: 1.2, bump: 0.02, tint: 0.4 })
  const leaf = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.45, clearcoat: 0.25, side: DoubleSide })
  const pepperGeometries = [1, 2.3, 4.1].map(pepperoniGeometry)
  const oliveGeometry = roughen(new TorusGeometry(0.07, 0.032, 12, 28).scale(1, 1, 0.8), 0.006, 9)
  const leafShape = leafGeometry({ length: 0.36, width: 0.1, curl: 0.22 })
  const random = seededRandom(52)

  const slices = []
  for (let i = 0; i < 6; i += 1) {
    const slice = new Group()
    const [cos, sin] = [Math.cos(i * arc), Math.sin(i * arc)]
    // Noise is read at the place in the whole pizza, so the cheese runs on from slice to slice
    const whole = (x, z) => [x * cos + z * sin, z * cos - x * sin]
    const melt = (x, z) => {
      const [wx, wz] = whole(x, z)
      return wobble(wx * 0.75, 0.4, wz * 0.75)
    }
    // Built around +x, then turned into place
    const top = new RingGeometry(0.001, 1.47, 36, 36, -arc / 2, arc).rotateX(-Math.PI / 2)
    const pos = top.attributes.position
    for (let p = 0; p < pos.count; p += 1) {
      const [x, z] = [pos.getX(p), pos.getZ(p)]
      const [wx, wz] = whole(x, z)
      pos.setY(p, 0.1 + melt(x, z) * 0.022 + wobble(wx * 2.1, 2, wz * 2.1) * 0.01 - smoothstep(Math.hypot(x, z), 1.3, 1.45) * 0.03)
    }
    paint(top, (c, x, y, z) => {
      const [wx, wz] = whole(x, z)
      const spots = wobble(wx * 1.9 + 3, 1, wz * 1.9)
      const edge = smoothstep(Math.hypot(x, z) + melt(x, z) * 0.05, 1.27, 1.4)
      c.copy(milk).lerp(golden, clamp(0.35 + melt(x, z) * 0.6, 0, 1))
      c.lerp(sauce, smoothstep(-melt(x, z), 0.55, 0.95) * 0.75)
      c.lerp(blister, smoothstep(spots, 0.72, 1.05) * 0.7)
      c.lerp(sauce, edge * 0.9)
    })
    top.computeVertexNormals()
    slice.add(mesh(top, topping))

    const shape = new Shape()
    shape.moveTo(0, 0)
    shape.absarc(0, 0, 1.5, -arc / 2, arc / 2, false)
    shape.lineTo(0, 0)
    const base = new ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false, curveSegments: 20 }).rotateX(-Math.PI / 2)
    paint(base, (c) => c.copy(crumb))
    slice.add(mesh(base, crust))

    // Puffy edge with air bubbles and scorched spots
    const rim = new TorusGeometry(1.54, 0.155, 18, 44, arc).rotateX(-Math.PI / 2).rotateY(-arc / 2)
    const rp = rim.attributes.position
    const puff = (x, z) => {
      const [wx, wz] = whole(x, z)
      return wobble(wx * 0.55, 0.2, wz * 0.55) * 0.13 + Math.max(0, wobble(wx * 1.6, 3, wz * 1.6) - 0.45) * 0.3
    }
    for (let p = 0; p < rp.count; p += 1) {
      const [x, y, z] = [rp.getX(p), rp.getY(p), rp.getZ(p)]
      const a = Math.atan2(z, x)
      const swell = 1 + puff(Math.cos(a) * 1.54, Math.sin(a) * 1.54)
      const r = 1.54 + (Math.hypot(x, z) - 1.54) * swell
      rp.setXYZ(p, Math.cos(a) * r, y * swell * 0.95 + 0.08, Math.sin(a) * r)
    }
    rim.computeVertexNormals()
    paint(rim, (c, x, y, z) => {
      const [wx, wz] = whole(x, z)
      const heat = wobble(wx * 1.1, y * 1.5, wz * 1.1)
      c.copy(crumb).lerp(baked, smoothstep(y + heat * 0.05, 0.02, 0.17))
      c.lerp(burnt, smoothstep(heat + (y - 0.1) * 2, 0.6, 1.15) * 0.8)
    })
    slice.add(mesh(rim, crust))

    ;[[1.1, 0.25], [1, -0.28], [0.58, 0.02]].forEach(([r, a], k) => {
      const m = mesh(pepperGeometries[(i + k) % 3], pepper)
      const [pr, pa] = [r + (random() - 0.5) * 0.12, a + (random() - 0.5) * 0.07]
      m.position.set(pr * Math.cos(pa), 0.125, pr * Math.sin(pa))
      m.rotation.set((random() - 0.5) * 0.16, random() * 6, (random() - 0.5) * 0.16)
      m.scale.setScalar(0.92 + random() * 0.18)
      slice.add(m)
    })
    ;[[1.27, -0.02], [0.8, 0.28], [0.76, -0.2]].forEach(([r, a]) => {
      const m = mesh(oliveGeometry, olive)
      const pr = r + (random() - 0.5) * 0.08
      m.position.set(pr * Math.cos(a), 0.14, pr * Math.sin(a))
      m.rotation.set(Math.PI / 2 + (random() - 0.5) * 0.5, (random() - 0.5) * 0.4, random() * 3)
      m.scale.set(0.9 + random() * 0.25, 0.9 + random() * 0.2, 1)
      slice.add(m)
    })
    ;[0, 1].forEach((n) => {
      if (n && i % 2) return
      const basil = mesh(leafShape, leaf)
      basil.position.set(0.86 + (i % 2) * 0.12 + n * 0.03, 0.17, 0.03)
      basil.rotation.set((random() - 0.5) * 0.4, i * 1.9 + n * 2.2, 0.16)
      basil.scale.setScalar(0.85 + random() * 0.3)
      slice.add(basil)
    })

    slice.rotation.y = i * arc
    group.add(slice)
    slices.push(slice)
  }
  const pulled = slices[4]
  const open = (amount) => {
    const a = pulled.rotation.y
    pulled.position.set(Math.cos(a) * 0.75 * amount, 0.32 * amount, -Math.sin(a) * 0.75 * amount)
  }
  return { group, open }
}

function dumplingGeometry(seed) {
  const rows = 44
  const cols = 150
  const positions = []
  const index = []
  for (let i = 0; i <= rows; i += 1) {
    const f = i / rows
    for (let j = 0; j <= cols; j += 1) {
      const a = (j / cols) * Math.PI * 2
      // A plump base that gathers into a twisted top
      const body = f < 0.1 ? Math.sqrt(f / 0.1) * 0.46 : 0.46 + 0.1 * Math.sin(((f - 0.1) / 0.9) * Math.PI) - 0.42 * Math.pow((f - 0.1) / 0.9, 2.2)
      // Folded pleats: a sharp crease and a soft back, pinched together in a small knot
      const pleat = smoothstep(f, 0.26, 0.75) * (0.12 + 0.05 * Math.sin(a * 2 + seed))
      const phase = (((a * 15) / (Math.PI * 2) + 0.25 * Math.sin(a * 3 + seed)) % 1 + 1) % 1
      const fold = Math.pow(phase, 0.55) * (1 - smoothstep(phase, 0.74, 1)) * 2 - 1
      const knot = smoothstep(f, 0.86, 0.94) * (1 - smoothstep(f, 0.95, 1)) * 0.055
      const lump = 1 + 0.045 * Math.sin(a * 2 + seed * 2) + 0.025 * Math.sin(a * 5 + f * 6 + seed)
      const r = Math.max(body * lump * (1 + pleat * fold) + knot - smoothstep(f, 0.95, 1) * 0.05, 0.0001)
      const twist = a + f * f * 1.1
      positions.push(r * Math.cos(twist) + 0.02 * f * Math.sin(seed), Math.pow(f, 1.1) * 0.66, r * Math.sin(twist))
      if (i < rows && j < cols) {
        const p = i * (cols + 1) + j
        const q = p + cols + 1
        index.push(p, q, p + 1, q, q + 1, p + 1)
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

export function momos() {
  const group = new Group()
  // Stretched noise reads as wood grain
  const bamboo = detail(new MeshStandardMaterial({ color: "#b98347", roughness: 0.62, side: DoubleSide }), { scale: [0.25, 3, 0.25], bump: 0.05, tint: 0.55, gloss: 0.3 })
  const slats = detail(new MeshStandardMaterial({ color: "#c2935a", roughness: 0.65 }), { scale: [0.12, 1, 2.6], bump: 0.05, tint: 0.55, gloss: 0.3 })
  const band = detail(new MeshStandardMaterial({ color: "#7c4c22", roughness: 0.6 }), { scale: [0.4, 4, 0.4], bump: 0.04, tint: 0.5 })
  const dough = detail(new MeshPhysicalMaterial({ color: "#ecd3a8", roughness: 0.42, clearcoat: 0.45, clearcoatRoughness: 0.3, emissive: "#5a3413", emissiveIntensity: 0.16 }), {
    scale: 0.5, bump: 0.026, tint: 0.14, gloss: 0.4,
  })
  const wall = [[1.42, -0.42], [1.55, -0.42], [1.55, 0.2], [1.42, 0.2], [1.42, -0.42]].map(([x, y]) => new Vector2(x, y))
  group.add(mesh(new LatheGeometry(wall, 72), bamboo))
  ;[-0.34, 0.12].forEach((y) => {
    const ring = mesh(new TorusGeometry(1.555, 0.045, 10, 72).rotateX(Math.PI / 2), band)
    ring.position.y = y
    group.add(ring)
  })
  const slat = new RoundedBoxGeometry(1, 0.05, 0.2, 2, 0.02)
  for (let i = -5; i <= 5; i += 1) {
    const z = i * 0.25
    const m = mesh(slat, slats)
    m.scale.x = 2 * Math.sqrt(1.42 * 1.42 - z * z)
    m.position.set(0, -0.2, z)
    group.add(m)
  }
  const shapes = [0.6, 2.9, 5.2].map(dumplingGeometry)
  const pieces = []
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2
    const m = mesh(shapes[i % 3], dough)
    m.position.set(Math.cos(a) * 0.9, -0.17, Math.sin(a) * 0.9)
    m.rotation.y = i * 1.7
    m.scale.set(0.88, 0.8 + (i % 3) * 0.06, 0.88)
    group.add(m)
    pieces.push(m)
  }
  const bowl = [[0, -0.17], [0.24, -0.17], [0.36, 0.12], [0.31, 0.12], [0.22, -0.08], [0, -0.08]].map(([x, y]) => new Vector2(x, y))
  group.add(mesh(new LatheGeometry(bowl, 40), new MeshPhysicalMaterial({ color: "#fdfaf2", roughness: 0.25, clearcoat: 0.6, side: DoubleSide })))
  const chutney = mesh(
    new CylinderGeometry(0.31, 0.28, 0.05, 36),
    detail(new MeshPhysicalMaterial({ color: "#a01a06", roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.12 }), {
      scale: 1.3, bump: 0.05, tint: 0.5, speck: "#e8b45a", specks: 0.54,
    }),
  )
  chutney.position.y = 0.06
  group.add(chutney)
  const open = (amount) =>
    pieces.forEach((m, i) => {
      m.position.y = -0.17 + amount * (i % 2 ? 0.5 : 0.22)
    })
  return { group, open }
}

export function tikka() {
  const group = new Group()
  const marinade = new Color("#c9500c")
  const char = new Color("#2a0f06")
  const cream = new Color("#eda24c")
  // Hand-cut cubes: no two alike, scorched along the edges that touched the grill
  const cubes = [0.4, 2.2, 3.7, 5.9].map((seed) => {
    const geometry = softBox(0.62 + 0.05 * Math.sin(seed * 3), 0.62 + 0.05 * Math.cos(seed * 5), 0.5, 8, 0.085)
    const pos = geometry.attributes.position
    for (let i = 0; i < pos.count; i += 1) {
      const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)]
      const n = wobble(x * 1.1 + seed, y * 1.1, z * 1.1 - seed) * 0.045 + wobble(x * 3 - seed, y * 3, z * 3) * 0.012
      pos.setXYZ(i, x * (1 + n + z * 0.12 * Math.sin(seed)), y * (1 + n + x * 0.14 * Math.cos(seed)), z * (1 + n))
    }
    geometry.computeVertexNormals()
    paint(geometry, (c, x, y, z) => {
      const corner = (Math.abs(x) + Math.abs(y) + Math.abs(z)) / 0.87
      const patch = wobble(x * 2.2 + seed, y * 2.2, z * 2.2)
      const grill = smoothstep(Math.sin((x * 0.8 + y) * 15 + seed), 0.55, 0.95) * smoothstep(patch, -0.5, 0.4)
      c.copy(marinade).lerp(cream, clamp(0.25 - wobble(x * 1.6, y * 1.6 + seed, z * 1.6) * 0.5, 0, 0.7))
      c.lerp(char, clamp(grill * 0.7 + smoothstep(corner + patch * 0.16, 0.86, 1.12) * 0.75, 0, 0.88))
    })
    return geometry
  })
  const paneer = detail(new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, clearcoat: 0.45, clearcoatRoughness: 0.35 }), {
    scale: 0.8, bump: 0.07, tint: 0.4, gloss: 0.5, speck: "#5c1405", specks: 0.5,
  })
  // Cut squares of pepper and onion, still curved from the vegetable
  const chunk = (size, thick, bend, seed, tint) => {
    const geometry = softBox(thick, size, size, 6, thick * 0.45)
    const pos = geometry.attributes.position
    for (let i = 0; i < pos.count; i += 1) {
      const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)]
      const skew = 1 + 0.12 * Math.sin(seed + y * 4)
      pos.setXYZ(i, x - bend * (y * y * 1.3 + z * z * 0.6) + 0.015 * Math.sin(z * 9 + seed), y * (1 + 0.1 * Math.sin(seed * 2 + z * 5)), z * skew)
    }
    geometry.computeVertexNormals()
    const [skin, flesh, burnt] = tint.map((t) => new Color(t))
    paint(geometry, (c, x, y, z) => {
      const rim = Math.max(Math.abs(y), Math.abs(z)) / (size / 2)
      c.copy(skin).lerp(flesh, clamp(0.4 + wobble(0, y * 2 + seed, z * 2) * 0.45, 0, 1))
      c.lerp(burnt, smoothstep(rim + wobble(1, y * 3, z * 3 + seed) * 0.12, 0.88, 1.08) * 0.8)
    })
    return geometry
  }
  const shapes = {
    g: chunk(0.62, 0.075, 0.45, 1, ["#2c6d12", "#4f8f22", "#1c1c08"]),
    r: chunk(0.6, 0.075, 0.45, 2.4, ["#9c1408", "#c22a10", "#2a0804"]),
    o: chunk(0.58, 0.05, 0.6, 3.8, ["#a8256a", "#e6a3c2", "#3c1620"]),
  }
  const veg = detail(new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.34, clearcoat: 0.55, clearcoatRoughness: 0.22, side: DoubleSide }), {
    scale: 0.6, bump: 0.03, tint: 0.25, gloss: 0.4,
  })
  const wood = detail(new MeshStandardMaterial({ color: "#c08d4c", roughness: 0.75 }), { scale: [0.15, 3, 3], bump: 0.02, tint: 0.5 })

  const sticks = [0, 1].map((n) => {
    const stick = new Group()
    stick.add(mesh(new CylinderGeometry(0.04, 0.03, 4.5, 10).rotateZ(Math.PI / 2), wood))
    const order = ["p", "g", "o", "p", "r", "o", "p", "g", "o", "p"]
    let x = -1.62
    order.forEach((kind, i) => {
      const half = kind === "p" ? 0.27 : 0.06
      x += half
      const m =
        kind === "p"
          ? mesh(cubes[(i + n * 2) % 4], paneer)
          : mesh(shapes[kind], veg)
      if (kind === "p") m.rotation.set(i * 0.35 + n, Math.PI / 2, 0)
      else m.rotation.set(i * 1.3 + n, 0, 0.08 * Math.sin(i * 5 + n))
      m.position.x = x
      x += half + 0.03
      stick.add(m)
    })
    stick.position.set(n * 0.2 - 0.1, n * 0.12, n * 0.85 - 0.42)
    stick.rotation.y = n ? 0.1 : -0.06
    group.add(stick)
    return stick
  })
  const open = (amount) => {
    sticks[0].position.z = -0.42 - amount * 0.18
    sticks[1].position.z = 0.43 + amount * 0.18
    sticks.forEach((stick, n) => {
      stick.rotation.x = (n ? -1 : 1) * amount * 0.7
    })
  }
  return { group, open }
}

/** Long basmati grain: slim, slightly bent, pointed ends */
function grainGeometry() {
  const geometry = new SphereGeometry(0.0245, 6, 6).rotateX(Math.PI / 2).scale(1, 1, 5.6)
  const pos = geometry.attributes.position
  for (let i = 0; i < pos.count; i += 1) pos.setY(i, pos.getY(i) - pos.getZ(i) ** 2 * 1.1)
  geometry.computeVertexNormals()
  return geometry
}

export function biryani() {
  const group = new Group()
  const profile = [
    [0, -0.95], [0.6, -0.95], [0.64, -0.84], [1.05, -0.62], [1.42, -0.2], [1.58, 0.2], [1.6, 0.26], [1.52, 0.26], [1.36, -0.1], [0, -0.3],
  ].map(([x, y]) => new Vector2(x, y))
  const glaze = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.22, clearcoat: 0.8, side: DoubleSide })
  const bowl = new LatheGeometry(profile, 96)
  paint(bowl, (c, x, y) => c.set(y > 0.22 ? "#fff4dc" : "#8a0048"))
  group.add(mesh(bowl, glaze))

  const moundY = (r) => 0.1 + 0.52 * Math.cos((r / 1.5) * (Math.PI / 2))
  const mound = new SphereGeometry(1.46, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2)
  const mp = mound.attributes.position
  for (let i = 0; i < mp.count; i += 1) mp.setY(i, moundY(Math.hypot(mp.getX(i), mp.getZ(i))) - 0.05)
  mound.computeVertexNormals()
  group.add(mesh(mound, new MeshStandardMaterial({ color: "#9a5a18", roughness: 0.85 })))

  const random = seededRandom(41)
  const count = 2600
  const rice = new InstancedMesh(
    grainGeometry(),
    new MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.35 }),
    count,
  )
  const dummy = new Object3D()
  const tones = ["#ecd9ae", "#eac878", "#e8a838", "#c9661a"].map((c) => new Color(c))
  for (let i = 0; i < count; i += 1) {
    const r = Math.sqrt(random()) * 1.4
    const a = random() * Math.PI * 2
    dummy.position.set(r * Math.cos(a), moundY(r) - 0.03 + random() * 0.07, r * Math.sin(a))
    dummy.rotation.set((random() - 0.5) * 1.3, random() * Math.PI * 2, random() * 6, "YXZ")
    dummy.scale.setScalar(0.85 + random() * 0.3)
    dummy.updateMatrix()
    rice.setMatrixAt(i, dummy.matrix)
    // Saffron falls in patches, not evenly
    const patch = wobble(Math.cos(a) * r * 0.9, 0, Math.sin(a) * r * 0.9) + random() * 0.9
    rice.setColorAt(i, tones[clamp(Math.floor(patch * 2.4 + 0.6), 0, 3)])
  }
  rice.castShadow = true
  rice.receiveShadow = true
  group.add(rice)

  const garnish = new Group()
  const white = detail(new MeshPhysicalMaterial({ color: "#f4eee0", roughness: 0.36, clearcoat: 0.4, clearcoatRoughness: 0.3 }), {
    scale: 0.4, bump: 0.025, tint: 0.1, gloss: 0.3, speck: "#c8641c", specks: 0.4,
  })
  const yolk = detail(new MeshPhysicalMaterial({ color: "#e88a0a", roughness: 0.7 }), { scale: 1.5, bump: 0.06, tint: 0.35 })
  ;[[-0.72, 0.12, 0.5], [-0.28, 0.78, -0.35]].forEach(([x, z, turn]) => {
    const egg = new Group()
    egg.add(mesh(new SphereGeometry(0.34, 32, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1.25, 0.8, 1), white))
    egg.add(mesh(new CircleGeometry(0.34, 40).rotateX(-Math.PI / 2).scale(1.25, 1, 1), white))
    const y = mesh(roughen(new SphereGeometry(0.18, 32, 16), 0.01, 5).scale(1, 0.26, 1), yolk)
    egg.add(y)
    egg.position.set(x, moundY(Math.hypot(x, z)) + 0.13, z)
    egg.rotation.set(z * 0.4, turn, -x * 0.35)
    garnish.add(egg)
  })
  // Sprig of mint: big leaves below, small ones on top
  const mint = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.48, clearcoat: 0.2, side: DoubleSide })
  const mintGeometry = leafGeometry({ length: 0.42, width: 0.13, curl: 0.3, teeth: 0.12 })
  for (let i = 0; i < 9; i += 1) {
    const leaf = mesh(mintGeometry, mint)
    leaf.position.set(0, moundY(0) + 0.08 + i * 0.012, -0.12)
    leaf.rotation.set(0, i * 2.4, 0.25 + i * 0.09, "YXZ")
    leaf.scale.setScalar(1.05 - i * 0.075)
    garnish.add(leaf)
  }
  const fried = detail(new MeshPhysicalMaterial({ color: "#6b2c0a", roughness: 0.45, clearcoat: 0.4 }), { scale: 0.8, bump: 0.03, tint: 0.6 })
  for (let i = 0; i < 34; i += 1) {
    const r = 0.45 + random() * 0.75
    const a = random() * Math.PI * 2
    const curl = mesh(roughen(new TorusGeometry(0.09 + random() * 0.08, 0.015, 6, 22, 2 + random() * 2.4).scale(1, 0.55 + random() * 0.4, 1.4), 0.018, 4, i), fried)
    curl.position.set(r * Math.cos(a), moundY(r) + 0.04, r * Math.sin(a))
    curl.rotation.set(Math.PI / 2 + (random() - 0.5) * 0.9, random(), random() * 3)
    garnish.add(curl)
  }
  group.add(garnish)
  const open = (amount) => {
    garnish.position.y = amount * 0.12
  }
  return { group, open }
}

export function fries() {
  const group = new Group()
  const carton = new MeshStandardMaterial({ color: "#fff5fa", roughness: 0.6, side: DoubleSide })
  const walls = mesh(new CylinderGeometry(0.78, 0.58, 1.3, 4, 1, true).toNonIndexed().rotateY(Math.PI / 4), carton)
  walls.geometry.scale(1.35, 1, 0.8)
  walls.geometry.computeVertexNormals()
  walls.position.y = -0.45
  group.add(walls)
  const label = mesh(new CircleGeometry(0.3, 40), new MeshStandardMaterial({ color: "#f00078", roughness: 0.6 }))
  label.position.set(0, -0.42, 0.395)
  label.rotation.x = 0.09
  group.add(label)
  // Bent, uneven sticks with browned ends
  const sticks = [0.7, 2.1, 3.9, 5.5].map((seed) => {
    const geometry = new CylinderGeometry(0.098, 0.098, 1.3, 4, 14).rotateY(Math.PI / 4)
    const pos = geometry.attributes.position
    for (let i = 0; i < pos.count; i += 1) {
      const y = pos.getY(i)
      const k = 1 + 0.04 * Math.sin(y * 5 + seed) + 0.015 * Math.sin(y * 13 + seed * 2)
      pos.setXYZ(i, pos.getX(i) * k + 0.05 * Math.sin(seed) * y * y, y, pos.getZ(i) * k)
    }
    const flat = geometry.toNonIndexed()
    flat.computeVertexNormals()
    const gold = new Color("#f0b23c")
    const brown = new Color("#b0651a")
    paint(flat, (c, x, y, z) => c.copy(gold).lerp(brown, clamp(smoothstep(Math.abs(y), 0.5, 0.67) * 0.6 + wobble(x * 0.8 + seed, y * 0.7, z * 0.8) * 0.12, 0, 0.9)))
    return flat
  })
  const random = seededRandom(9)
  const potato = detail(new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.4 }), { scale: 0.7, bump: 0.02, tint: 0.16, gloss: 0.3 })
  for (let i = 0; i < 26; i += 1) {
    const x = ((i % 7) - 3) * 0.17 + (random() - 0.5) * 0.06
    const z = (Math.floor(i / 7) - 1.5) * 0.17
    const m = mesh(sticks[i % 4], potato)
    m.position.set(x * 1.12, 0.28 + random() * 0.36, z * 0.75)
    m.rotation.set((random() - 0.5) * 0.1, random(), -x * 0.32 + (random() - 0.5) * 0.12)
    group.add(m)
  }
  return { group }
}

export function donut() {
  const group = new Group()
  const dough = mesh(new TorusGeometry(0.85, 0.42, 28, 80).rotateX(Math.PI / 2), detail(new MeshStandardMaterial({ color: "#b56a26", roughness: 0.7 }), { scale: 0.7, bump: 0.05, tint: 0.35 }))
  dough.scale.y = 0.85
  const icing = new TorusGeometry(0.85, 0.445, 36, 120).rotateX(Math.PI / 2)
  const pos = icing.attributes.position
  for (let i = 0; i < pos.count; i += 1) {
    const a = Math.atan2(pos.getZ(i), pos.getX(i))
    // Everything under the wavy drip line is tucked inside the dough
    const drip = -0.02 + 0.07 * Math.sin(a * 7) + 0.05 * Math.sin(a * 11 + 1)
    if (pos.getY(i) < drip) {
      const r = Math.hypot(pos.getX(i), pos.getZ(i))
      const inward = (0.85 + (r - 0.85) * 0.86) / r
      pos.setXYZ(i, pos.getX(i) * inward, Math.max(pos.getY(i), drip - 0.06), pos.getZ(i) * inward)
    }
  }
  icing.computeVertexNormals()
  const top = mesh(icing, detail(new MeshPhysicalMaterial({ color: "#35120a", roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 }), { scale: 0.3, bump: 0.03, tint: 0.2, gloss: 0.3 }))
  top.scale.y = 0.88
  group.add(dough, top)
  const random = seededRandom(23)
  const colors = ["#ffffff", "#ff4fa3", "#ffc12e", "#ffb3d6"].map((c) => new Color(c))
  const sprinkles = new InstancedMesh(new CapsuleGeometry(0.024, 0.1, 3, 8), new MeshStandardMaterial({ roughness: 0.4 }), 80)
  const dummy = new Object3D()
  for (let i = 0; i < 80; i += 1) {
    const a = i * 2.39996
    const b = (random() - 0.5) * 2
    const r = 0.85 + Math.sin(b) * 0.45
    dummy.position.set(r * Math.cos(a), Math.cos(b) * 0.4, r * Math.sin(a))
    dummy.rotation.set(Math.PI / 2, 0, random() * Math.PI)
    dummy.updateMatrix()
    sprinkles.setMatrixAt(i, dummy.matrix)
    sprinkles.setColorAt(i, colors[i % 4])
  }
  group.add(sprinkles)
  return { group }
}

export function drink() {
  const group = new Group()
  const cup = new CylinderGeometry(0.68, 0.5, 1.75, 56, 12)
  paint(cup, (c, x, y) => c.set(y > -0.36 && y < 0.36 ? "#f00078" : "#fff5fa"))
  group.add(mesh(cup, new MeshStandardMaterial({ vertexColors: true, roughness: 0.55 })))
  const lidProfile = [[0, 1.02], [0.56, 1.02], [0.62, 0.92], [0.74, 0.92], [0.74, 0.84], [0, 0.84]].map(([x, y]) => new Vector2(x, y)).reverse()
  group.add(mesh(new LatheGeometry(lidProfile, 56), new MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.25, clearcoat: 0.5, side: DoubleSide })))
  const straw = mesh(new CylinderGeometry(0.06, 0.06, 1.3, 16), new MeshStandardMaterial({ color: "#f00078", roughness: 0.4 }))
  straw.position.set(0.14, 1.45, 0)
  straw.rotation.z = -0.16
  group.add(straw)
  return { group }
}
