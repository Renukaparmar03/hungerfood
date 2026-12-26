import {
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  MathUtils,
  MeshPhysicalMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector2,
} from "three"
import { burger, donut, drink, fries, mesh, tikka } from "./foods"
import { scooter } from "./scooter"
import { createStage } from "./stage"

/** 3D scenes for the two partner pages. Stops: 0 hero, 1 benefits, 2 form. */
const { clamp, lerp, smoothstep } = MathUtils
const PINK = "#f00078"

const gloss = (color, extra) => new MeshPhysicalMaterial({ color, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.12, ...extra })

/** The cloche from the Hunger logo. `open` is 0 for closed, 1 for lifted. */
function cloche() {
  const group = new Group()
  const plateProfile = [
    [0, -0.12], [1.3, -0.12], [1.7, -0.04], [2.05, 0.12], [2.1, 0.17], [2.04, 0.2], [1.68, 0.05], [1.3, 0], [0, 0],
  ].map(([x, y]) => new Vector2(x, y))
  const plate = mesh(new LatheGeometry(plateProfile, 96), gloss("#ffffff", { side: DoubleSide }))
  group.add(plate)

  const dome = new Group()
  const shell = []
  for (let i = 0; i <= 40; i += 1) {
    const a = (i / 40) * (Math.PI / 2)
    shell.push(new Vector2(Math.max(1.62 * Math.cos(a), 0.0001), 1.5 * Math.pow(Math.sin(a), 0.92)))
  }
  const pink = gloss(PINK, { side: DoubleSide })
  dome.add(mesh(new LatheGeometry(shell, 96), pink))
  const rim = mesh(new TorusGeometry(1.66, 0.075, 16, 96).rotateX(Math.PI / 2), pink)
  dome.add(rim)
  const neck = mesh(new CylinderGeometry(0.09, 0.13, 0.2, 24), pink)
  neck.position.y = 1.55
  const knob = mesh(new SphereGeometry(0.24, 32, 20).scale(1.15, 0.72, 1.15), pink)
  knob.position.y = 1.74
  dome.add(neck, knob)
  group.add(dome)

  const meal = [
    { ...burger(), at: [-0.35, 0.62, 0.2], size: 0.56, turn: 0.4, lift: 0.35 },
    { ...fries(), at: [0.72, 0.6, 0.12], size: 0.55, turn: -0.3, lift: 0.55 },
    { ...tikka(), at: [0.1, 0.3, 1.05], size: 0.36, turn: 0.15, lift: 0.1 },
    { ...drink(), at: [0.5, 0.62, -0.62], size: 0.55, turn: 0, lift: 0.75 },
    { ...donut(), at: [-0.75, 0.5, -0.65], size: 0.42, turn: 0.4, lift: 0.95 },
  ]
  meal.forEach(({ group: food }) => group.add(food))

  const open = (amount, time = 0) => {
    dome.position.set(0.55 * amount, 0.08 + 1.7 * amount, -0.5 * amount)
    dome.rotation.set(-0.12 * amount, 0, -0.42 * amount)
    meal.forEach(({ group: food, at, size, turn, lift }, i) => {
      food.visible = amount > 0.02
      const float = lift * amount * 0.5
      food.position.set(at[0] * lerp(0.7, 1.08, amount), at[1] + float + Math.sin(time * 1.2 + i * 1.7) * 0.035 * amount, at[2] * lerp(0.7, 1.05, amount))
      food.rotation.y = turn + (1 - amount) * 1.4
      food.scale.setScalar(size * lerp(0.7, 1, amount))
    })
  }
  return { group, open }
}

const place = (stops, t) => {
  const from = Math.min(Math.floor(t), stops.length - 2)
  const k = smoothstep(t - from, 0.12, 0.88)
  return stops[from].map((value, i) => lerp(value, stops[from + 1][i], k))
}

// [x, y, size, tilt, turn]; x / y are fractions of the screen. On phones the model leaves after the hero.
const CLOCHE = {
  wide: [[0.22, -0.2, 0.9, 0.3, -0.2], [-0.25, -0.18, 0.92, 0.34, 0.5], [0.25, -0.12, 0.9, 0.34, -0.3]],
  tall: [[-0.03, 0.03, 0.68, 0.3, -0.2], [0, 1.1, 0.74, 0.34, 0.5], [0, 1.1, 0.74, 0.34, 0.5]],
}
const SCOOTER = {
  wide: [[0.21, -0.02, 1.08, 0.1, -0.42], [-0.24, -0.02, 1.02, 0.12, 0.35], [0.25, -0.04, 0.95, 0.1, -0.55]],
  tall: [[0.03, 0.15, 0.74, 0.1, -0.42], [0, 1.1, 0.74, 0.1, 0.3], [0, 1.1, 0.74, 0.1, 0.3]],
}

export function createRestaurantScene(canvas, options) {
  return createStage(canvas, { ...options, lastStop: 2, introLength: 2.2, studio: 0.5 }, (root) => {
    const model = cloche()
    root.add(model.group)
    return ({ t, time, intro, tall, viewW, viewH, fit, calm }) => {
      const [x, y, size, tilt, turn] = place(CLOCHE[tall ? "tall" : "wide"], t)
      const pop = clamp(intro / 0.5, 0, 1)
      // The lid lifts right after loading and comes down again next to the form
      const lifted = smoothstep(intro, 0.7, 2) * (1 - smoothstep(t, 1.35, 1.85))
      model.open(lifted, time * calm)
      model.group.position.set(x * viewW, y * viewH + Math.sin(time * 0.9) * 0.04 * calm, 0)
      model.group.rotation.set(tilt, turn + Math.sin(time * 0.4) * 0.12 * calm, 0)
      model.group.scale.setScalar(size * fit * (1 - Math.pow(1 - pop, 3)))
    }
  })
}

export function createDeliveryScene(canvas, options) {
  return createStage(canvas, { ...options, lastStop: 2, introLength: 2, studio: 1 }, (root) => {
    const model = scooter()
    root.add(model.group)
    return ({ t, time, intro, tall, viewW, viewH, fit, calm }) => {
      const [x, y, size, tilt, turn] = place(SCOOTER[tall ? "tall" : "wide"], t)
      // Rides in from the left, brakes at its place, then rides on with the scroll
      const arrive = 1 - Math.pow(1 - clamp(intro / 1.7, 0, 1), 3)
      const between = Math.sin(clamp(t % 1, 0, 1) * Math.PI)
      const speed = clamp(Math.max(1 - arrive, between, 0.55 * calm), 0, 1)
      const px = x * viewW - (1 - arrive) * viewW * 1.1
      model.ride(px + t * 6 + time * 1.6 * calm, speed, time * (calm || between ? 1 : 0))
      model.group.position.set(px, y * viewH, 0)
      model.group.rotation.set(tilt, turn, 0)
      model.group.scale.setScalar(size * fit)
    }
  })
}
