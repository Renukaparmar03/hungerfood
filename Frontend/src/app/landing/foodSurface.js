import { BufferAttribute, BufferGeometry, Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping, Vector3 } from "three"

/** Surface detail for the generated food: fine bumps, uneven colour and shine, specks of spice. */

const SIZE = 256
let grain

/** Tileable cloud noise, made once and shared by every dish */
function grainTexture() {
  if (grain) return grain
  const height = new Float32Array(SIZE * SIZE)
  let seed = 7
  const random = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  for (let cells = 8, weight = 1; cells <= 128; cells *= 2, weight *= 0.58) {
    const grid = Float32Array.from({ length: cells * cells }, random)
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const gx = (x / SIZE) * cells
        const gy = (y / SIZE) * cells
        const x0 = Math.floor(gx)
        const y0 = Math.floor(gy)
        const fx = (gx - x0) ** 2 * (3 - 2 * (gx - x0))
        const fy = (gy - y0) ** 2 * (3 - 2 * (gy - y0))
        const x1 = (x0 + 1) % cells
        const y1 = (y0 + 1) % cells
        const top = grid[y0 * cells + x0] * (1 - fx) + grid[y0 * cells + x1] * fx
        const low = grid[y1 * cells + x0] * (1 - fx) + grid[y1 * cells + x1] * fx
        height[y * SIZE + x] += (top * (1 - fy) + low * fy) * weight
      }
    }
  }
  let min = Infinity
  let max = -Infinity
  height.forEach((h) => {
    min = Math.min(min, h)
    max = Math.max(max, h)
  })
  grain = new DataTexture(Uint8Array.from(height, (h) => ((h - min) / (max - min)) * 255), SIZE, SIZE, RedFormat)
  grain.wrapS = RepeatWrapping
  grain.wrapT = RepeatWrapping
  grain.minFilter = LinearMipmapLinearFilter
  grain.magFilter = LinearFilter
  grain.generateMipmaps = true
  grain.needsUpdate = true
  return grain
}

const HEAD = `
varying vec3 vFoodP;
varying vec3 vFoodN;
uniform sampler2D foodGrain;
uniform vec3 foodScale;
uniform vec4 foodLook; // bump, tint, gloss, speck amount
uniform vec3 foodSpeck;
float foodNoise(vec3 p, vec3 w) {
  return texture2D(foodGrain, p.zy).r * w.x + texture2D(foodGrain, p.xz).r * w.y + texture2D(foodGrain, p.xy).r * w.z;
}
float foodHeight(vec3 p, vec3 w) {
  return foodNoise(p, w) * 0.68 + foodNoise(p * 3.3 + 0.37, w) * 0.32;
}
`

/**
 * Adds detail to a standard / physical material. It is projected from the shape itself, so no UVs are needed.
 * scale: size of the pattern (number or [x, y, z]), bump: depth, tint: uneven colour, gloss: uneven shine,
 * speck / specks: colour and amount (0-1) of small spots.
 */
export function detail(material, { scale = 0.5, bump = 0.03, tint = 0.25, gloss = 0.3, speck = "#000000", specks = 0 } = {}) {
  const size = Array.isArray(scale) ? scale : [scale, scale, scale]
  const uniforms = {
    foodGrain: { value: grainTexture() },
    foodScale: { value: new Vector3(...size) },
    foodLook: { value: [bump, tint, gloss, specks] },
    foodSpeck: { value: new Color(speck) },
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFoodP;\nvarying vec3 vFoodN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFoodP = position;\nvFoodN = normal;")
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${HEAD}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 foodW = pow(abs(normalize(vFoodN)), vec3(4.0));
        foodW /= foodW.x + foodW.y + foodW.z;
        vec3 foodP = vFoodP * foodScale;
        float foodH = foodHeight(foodP, foodW);
        diffuseColor.rgb *= max(1.0 + (foodH - 0.5) * 2.0 * foodLook.y, 0.0);
        if (foodLook.w > 0.0) {
          float spot = foodNoise(foodP * 2.3 + 0.71, foodW);
          diffuseColor.rgb = mix(diffuseColor.rgb, foodSpeck, smoothstep(0.0, 0.05, spot - 1.0 + foodLook.w * 0.5) * 0.85);
        }`,
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (0.5 - foodH) * foodLook.z, 0.08, 1.0);")
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        {
          vec3 sx = dFdx(-vViewPosition);
          vec3 sy = dFdy(-vViewPosition);
          float hx = foodHeight(foodP + dFdx(foodP), foodW) - foodH;
          float hy = foodHeight(foodP + dFdy(foodP), foodW) - foodH;
          vec3 r1 = cross(sy, normal);
          vec3 r2 = cross(normal, sx);
          float area = dot(sx, r1) * faceDirection;
          normal = normalize(abs(area) * normal - sign(area) * (hx * r1 + hy * r2) * foodLook.x);
        }`,
      )
      // The glossy layer follows the bumps too, otherwise food looks like it is wrapped in plastic
      .replace("#include <clearcoat_normal_fragment_maps>", "#include <clearcoat_normal_fragment_maps>\n#ifdef USE_CLEARCOAT\nclearcoatNormal = normal;\n#endif")
  }
  material.customProgramCacheKey = () => "food-detail"
  return material
}

/** A herb leaf along +x: folded at the vein, curled at the tip. `teeth` makes the edge serrated. */
export function leafGeometry({ length = 0.36, width = 0.11, curl = 0.25, teeth = 0, colors = ["#1f6a14", "#4c9a2c", "#9cc46a"] } = {}) {
  const nu = 28
  const nv = 14
  const positions = []
  const tones = []
  const index = []
  const [dark, mid, vein] = colors.map((c) => new Color(c))
  const color = new Color()
  for (let i = 0; i <= nu; i += 1) {
    const u = i / nu
    const edge = Math.sin(Math.PI * u ** 0.75) ** 0.85 * width * (1 + teeth * Math.abs(Math.sin(u * Math.PI * 8)))
    for (let j = 0; j <= nv; j += 1) {
      const v = (j / nv) * 2 - 1
      const side = Math.abs(v)
      const ribs = Math.sin((u * 9 - side * 1.6) * Math.PI * 2)
      positions.push(
        u * length,
        side * edge * 0.5 - curl * length * u * u + ribs * 0.006 * side + 0.02 * Math.sin(u * 7 + v * 2) * side,
        v * edge,
      )
      color.copy(dark).lerp(mid, 0.35 + 0.35 * ribs * side + 0.2 * u).lerp(vein, Math.max(0, 1 - side * 7) * 0.8)
      tones.push(color.r, color.g, color.b)
      if (i < nu && j < nv) {
        const a = i * (nv + 1) + j
        const b = a + nv + 1
        index.push(a, a + 1, b, b, a + 1, b + 1)
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(tones), 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}
