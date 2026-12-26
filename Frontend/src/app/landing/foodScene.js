import { Euler, MathUtils, Vector3 } from "three"
import { biryani, burger, donut, drink, fries, momos, pizza, takeawayBox, tikka } from "./foods"
import { createStage } from "./stage"

/**
 * Moves the dishes along with the page. `setProgress(t)` takes the scroll position in "stops":
 * 0 is the hero, 1-5 show one dish each, 6 is the full spread, 7 the open box, 8 the closed box.
 */
const { clamp, lerp, smoothstep } = MathUtils
const LAST_STOP = 8

/**
 * home: the stop where the dish is in focus. focus: size, tilt and turn there.
 * hero / spread: [x, y, size, tilt, turn, roll] on wide and tall screens (x / y are fractions of the
 * screen, null keeps the dish out). packed: [x, y, z, size, tilt, turn, roll] inside the box.
 */
const DISHES = [
  {
    build: burger, home: 1, focus: { size: 0.86, tilt: 0.16, turn: 0.4 },
    hero: { wide: [0, -0.13, 1.02, 0.2, 0, -0.07], tall: [0, 0.03, 0.78, 0.22, 0, -0.07] },
    spread: { wide: [0.2, 0.02, 0.62, 0.3, 0.5, 0], tall: [0, 0.2, 0.52, 0.3, 0.5, 0] },
    packed: [-0.75, -0.42, 0.55, 0.55, 0, 0.5, 0],
  },
  {
    build: tikka, home: 2, focus: { size: 1.05, tilt: 0.75, turn: 0.45 },
    hero: { wide: [0.26, -0.24, 0.5, 0.7, 0.5, 0], tall: [0.27, -0.13, 0.36, 0.7, 0.75, 0] },
    spread: { wide: [0.36, -0.22, 0.46, 0.75, 0.5, 0], tall: [0.24, 0.05, 0.34, 0.75, 0.5, 0] },
    packed: [0.1, 0.12, -1.1, 0.62, 0.3, 0.1, 0],
  },
  {
    build: pizza, home: 3, focus: { size: 1.1, tilt: 0.95, turn: 0.2 },
    hero: { wide: [-0.27, -0.13, 0.56, 0.95, 0.3, 0.12], tall: [-0.29, 0.13, 0.42, 0.95, 0.3, 0.12] },
    spread: { wide: [0.06, 0.24, 0.56, 0.95, 0.4, 0.1], tall: [-0.28, 0.33, 0.44, 0.95, 0.4, 0.1] },
    packed: [0.8, -0.1, -0.75, 0.6, 0.35, 0.2, -0.15],
  },
  {
    build: momos, home: 4, focus: { size: 1.12, tilt: 0.62, turn: 0.2 },
    hero: { wide: [-0.4, -0.03, 0.4, 0.62, 0.2, 0.1], tall: [-0.27, -0.12, 0.36, 0.62, 0.2, 0.08] },
    spread: { wide: [0.06, -0.2, 0.52, 0.62, 0.2, 0], tall: [-0.27, 0.07, 0.42, 0.62, 0.2, 0] },
    packed: [0.85, -0.3, 0.75, 0.5, 0.1, 0.4, 0],
  },
  {
    build: biryani, home: 5, focus: { size: 1.12, tilt: 0.55, turn: 0.2 },
    hero: { wide: [0.4, -0.04, 0.42, 0.55, 0.3, -0.08], tall: [0.3, 0.14, 0.4, 0.55, 0.3, -0.08] },
    spread: { wide: [0.36, 0.21, 0.54, 0.55, 0.3, 0], tall: [0.27, 0.34, 0.44, 0.55, 0.3, 0] },
    packed: [-0.95, -0.12, -0.85, 0.5, 0.1, 0.4, 0],
  },
  {
    build: fries, hero: { wide: [-0.18, 0.02, 0.42, 0.1, 0.3, 0.3], tall: null },
    spread: { wide: [-0.05, 0.03, 0.42, 0.15, 0.4, 0.1], tall: null },
    packed: [0.05, 0.1, -0.2, 0.5, -0.1, 0.3, 0.2],
  },
  {
    build: donut, hero: { wide: [0.18, 0.04, 0.36, 0.9, 0, -0.3], tall: [0.02, -0.17, 0.27, 0.8, 0, 0] },
    spread: { wide: [0.21, -0.3, 0.38, 0.85, 0, 0], tall: null },
    packed: [0.05, -0.2, 1.2, 0.4, 0.5, 0, 0],
  },
  {
    build: drink, hero: { wide: [0.29, 0.02, 0.44, 0.12, 0, -0.22], tall: null },
    spread: { wide: [0.43, 0.0, 0.42, 0.15, 0, -0.08], tall: null },
    packed: [1.4, 0.3, 0.05, 0.45, 0, 0, -0.12],
  },
]

const BOX = {
  wide: { open: [-0.23, -0.14, 0.8], shut: [0.23, -0.04, 0.92] },
  tall: { open: [0.02, 0.2, 0.56], shut: [0, 0.24, 0.6] },
}

export function createFoodScene(canvas, options) {
  return createStage(canvas, { ...options, lastStop: LAST_STOP, studio: 0.5 }, (root) => {
    const dishes = DISHES.map((config) => {
      const dish = { ...config, ...config.build() }
      root.add(dish.group)
      return dish
    })
    const box = takeawayBox()
    root.add(box.group)
    const inBox = new Vector3()
    const boxTurn = new Euler()

    return ({ t, time, intro, tall, viewW, viewH, fit, calm }) => {
      const from = Math.min(Math.floor(t), LAST_STOP - 1)
      // Rest at every stop, travel in between
      const s = from + smoothstep(t - from, 0.12, 0.88)
      const mode = tall ? "tall" : "wide"
      const focusX = tall ? 0 : 0.2 * viewW
      const focusY = tall ? 0.17 * viewH : 0

      // Packing: the box rises, everything drops in, then the lid shuts
      const rise = smoothstep(s, 6, 6.6)
      const shut = smoothstep(s, 7.1, 7.95)
      const [ox, oy, os] = BOX[mode].open
      const [cx, cy, cs] = BOX[mode].shut
      const move = smoothstep(s, 7, 8)
      const boxSize = lerp(os, cs, move) * fit
      box.group.visible = rise > 0
      box.group.position.set(lerp(ox, cx, move) * viewW, lerp(-1.6, lerp(oy, cy, move), rise) * viewH, 0)
      box.group.scale.setScalar(boxSize)
      box.group.rotation.set(0.38 + move * 0.04, -0.5 - shut * 0.15, 0)
      box.lid.rotation.x = lerp(-1.95, 0, shut)
      boxTurn.copy(box.group.rotation)

      dishes.forEach((dish, i) => {
        const { group, home, focus } = dish
        const hero = dish.hero[mode]
        const spread = dish.spread[mode]
        let x = 0
        let y = 0
        let z = 0
        let size = 0
        let tilt = 0
        let turn = 0
        let roll = 0

        if (s < 1 && hero && !(home === 1)) {
          // Hero: float around the burger, then leave upwards, the small ones faster
          x = hero[0] * viewW * (1 + s * 0.35)
          y = hero[1] * viewH + s * viewH * (1.15 + (i % 3) * 0.25)
          z = -0.8
          size = hero[2] * fit
          tilt = hero[3]
          turn = hero[4] + s * 2.2
          roll = hero[5]
        } else if (home && s >= home - 1 && s < home + 1) {
          const near = 1 - Math.abs(s - home)
          const side = home - s // comes from below, leaves upwards
          x = focusX
          y = focusY - side * viewH * (tall ? 1.05 : 1.15)
          size = focus.size * fit * (tall ? 0.86 : 1)
          tilt = focus.tilt
          turn = focus.turn - side * 1.6
          if (home === 1 && s < 1) {
            x = lerp(hero[0] * viewW, x, s)
            y = lerp(hero[1] * viewH, focusY, s)
            size = lerp(hero[2] * fit, size, s)
            tilt = lerp(hero[3], tilt, s)
            turn = lerp(hero[4], turn, s)
            roll = lerp(hero[5], 0, s)
          }
          dish.open?.(smoothstep(near, 0.35, 1))
        } else if (s >= 5 && s <= LAST_STOP) {
          dish.open?.(0)
          const [bx, by, bz, bs, bt, bn, br] = dish.packed
          const arrive = smoothstep(s, 5.1 + (i % 4) * 0.12, 5.6 + (i % 4) * 0.12)
          const drop = smoothstep(s, 6.2 + i * 0.05, 6.6 + i * 0.05)
          const seat = spread || [0, 0.8, bs, 0.2, 0, 0]
          x = seat[0] * viewW
          y = lerp(0.95, seat[1], arrive) * viewH
          size = seat[2] * fit
          tilt = seat[3]
          turn = seat[4] + (1 - arrive) * 2
          roll = seat[5]
          if (drop > 0) {
            inBox.set(bx, by - 0.35, bz).applyEuler(boxTurn).multiplyScalar(boxSize).add(box.group.position)
            x = lerp(x, inBox.x, drop)
            y = lerp(y, inBox.y, drop) + Math.sin(drop * Math.PI) * 1.3
            z = inBox.z * drop
            size = lerp(size, bs * boxSize, drop)
            tilt = lerp(tilt, boxTurn.x + bt, drop)
            turn = lerp(turn, boxTurn.y + bn, drop)
            roll = lerp(roll, br, drop)
          }
          if (shut > 0.97) size = 0
        }

        // Load: the burger lands first, the rest pop in around it
        const enter = clamp((intro - (i === 0 ? 0 : 0.35 + i * 0.09)) / 0.5, 0, 1)
        if (enter < 1 && s < 1) {
          const back = enter - 1
          const pop = 1 + 2.4 * back * back * back + 1.4 * back * back
          size *= Math.max(pop, 0)
          turn -= (1 - enter) * 1.5
        }

        group.visible = size > 0.001 && Math.abs(y) < viewH * 1.2
        if (!group.visible) return
        const bob = calm * (i === 0 ? 0.05 : 0.09)
        group.position.set(x, y + Math.sin(time * (0.9 + (i % 3) * 0.17) + i * 1.9) * bob, z)
        group.rotation.set(tilt, turn + Math.sin(time * 0.5 + i) * 0.16 * calm, roll)
        group.scale.setScalar(size)
      })
    }
  })
}
