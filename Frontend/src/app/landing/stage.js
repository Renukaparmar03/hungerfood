import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  WebGLRenderer,
} from "three"
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js"

const { clamp, damp, lerp } = MathUtils
const CAMERA_Z = 11
const FOV = 32
const VIEW_H = 2 * CAMERA_Z * Math.tan((FOV * Math.PI) / 360)

/** Dark room with soft boxes: gives paint and chrome the long, sharp-edged highlights of a vehicle photo */
function photoStudio() {
  const room = new Scene()
  const add = (geometry, light, at) => {
    const panel = new Mesh(geometry, new MeshBasicMaterial({ color: new Color(light, light, light), side: DoubleSide }))
    panel.position.set(...at)
    panel.lookAt(0, 0, 0)
    room.add(panel)
  }
  add(new SphereGeometry(20, 24, 16), 0.09, [0, 0, 0.001])
  add(new PlaneGeometry(14, 3.5), 7, [0, 9, 4])
  add(new PlaneGeometry(12, 1.2), 4, [-2, 3, 11])
  add(new PlaneGeometry(2.5, 8), 5, [11, 2, 3])
  add(new PlaneGeometry(2.5, 8), 3.5, [-11, 2, 2])
  add(new PlaneGeometry(12, 3), 2, [0, 4, -11])
  add(new PlaneGeometry(18, 8), 0.22, [0, -8, 3])
  return room
}

/**
 * Renderer, light and scroll loop shared by the landing pages.
 * `setup(root)` adds the models and returns `pose(state)`, which is called for every frame with
 * { t, time, intro, tall, viewW, viewH, fit, calm }: t is the scroll position in stops, intro counts the
 * seconds since loading (up to introLength). `studio` (0-1) swaps the soft
 * room light for soft boxes: 1 for paint and chrome, about half for food.
 */
export function createStage(canvas, { still = false, lastStop, introLength = 2, studio = 0 }, setup) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" })
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFSoftShadowMap

  const scene = new Scene()
  const pmrem = new PMREMGenerator(renderer)
  const room = studio ? photoStudio() : new RoomEnvironment()
  const environment = pmrem.fromScene(room, studio ? 0.015 : 0.04)
  scene.environment = environment.texture
  scene.environmentIntensity = studio || 0.36
  room.traverse((o) => {
    o.geometry?.dispose()
    o.material?.dispose()
  })
  pmrem.dispose()

  const camera = new PerspectiveCamera(FOV, 1, 0.1, 40)
  camera.position.z = CAMERA_Z

  const sun = new DirectionalLight("#fff1d6", 2.5)
  sun.position.set(-3.5, 7, 6)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 6, bottom: -6, near: 1, far: 22 })
  sun.shadow.normalBias = 0.03
  sun.shadow.radius = 4
  scene.add(sun, new HemisphereLight("#ffffff", studio ? "#4a2030" : "#b5653a", studio ? lerp(0.9, 0.3, studio) : 0.7))

  const root = new Group()
  scene.add(root)
  const pose = setup(root)

  let width = 1
  let height = 1
  let target = 0
  let current = 0
  let intro = still ? introLength : 0
  let frame = 0
  let last = 0
  let visible = true
  let disposed = false
  const pointer = { x: 0, y: 0, dx: 0, dy: 0 }

  function render(now) {
    frame = 0
    if (disposed || !visible) return
    const dt = Math.min((now - (last || now)) / 1000, 0.05)
    last = now
    current = still ? target : damp(current, target, 9, dt)
    if (Math.abs(current - target) < 0.0005) current = target
    intro = Math.min(introLength, intro + dt)
    pointer.x = damp(pointer.x, pointer.dx, 5, dt)
    pointer.y = damp(pointer.y, pointer.dy, 5, dt)

    const viewW = VIEW_H * (width / height)
    const tall = width / height < 0.9
    const t = clamp(current, 0, lastStop)
    pose({
      t,
      time: now / 1000,
      intro,
      tall,
      viewW,
      viewH: VIEW_H,
      fit: tall
        ? Math.min(1, viewW / 4) * clamp(height / width / 2, 0.76, 1) // shorter phones need smaller models
        : Math.min(1, viewW / 8.4),
      calm: still ? 0 : 1 - MathUtils.smoothstep(t, 0, 0.6), // idle floating, only near the top
    })
    root.rotation.set(pointer.y * 0.05, pointer.x * 0.07, 0)
    renderer.render(scene, camera)

    // Only keep drawing while something is actually moving
    const moving =
      current !== target ||
      (!still && (current < 0.6 || intro < introLength)) ||
      Math.abs(pointer.x - pointer.dx) + Math.abs(pointer.y - pointer.dy) > 0.002
    if (moving) wake()
    else last = 0
  }

  function wake() {
    if (!frame && !disposed && visible) frame = requestAnimationFrame(render)
  }

  function resize() {
    width = canvas.clientWidth || 1
    height = canvas.clientHeight || 1
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, width < 768 ? 1.5 : 1.75))
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    wake()
  }

  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  document.fonts?.ready.then(wake)
  resize()

  return {
    setProgress(t) {
      if (t === target) return
      target = t
      wake()
    },
    setPointer(x, y) {
      if (still) return
      pointer.dx = x
      pointer.dy = y
      wake()
    },
    setVisible(next) {
      visible = next
      last = 0
      if (next) wake()
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      scene.traverse((o) => {
        o.geometry?.dispose()
        const list = Array.isArray(o.material) ? o.material : [o.material]
        list.forEach((m) => {
          m?.map?.dispose()
          m?.dispose()
        })
      })
      environment.dispose()
      renderer.dispose()
    },
  }
}
