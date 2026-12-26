import { useCallback, useEffect, useRef, useState } from "react"
import { useMotionValue, useMotionValueEvent, useReducedMotion } from "framer-motion"
import Lenis from "lenis"

/**
 * Connects a 3D scene to the scroll position. Sections marked with data-stop="0", "1"... are the stops:
 * `progress` is 0 when the first one is centred, 1 for the second, and so on.
 * `load` imports the scene (so three.js never delays the text) and must be a stable function.
 */
export function useScrollScene(load) {
  const mainRef = useRef(null)
  const canvasRef = useRef(null)
  const sceneRef = useRef(null)
  const lenisRef = useRef(null)
  const [stop, setStop] = useState(0)
  const [noWebgl, setNoWebgl] = useState(false)
  const reduceMotion = useReducedMotion()
  const progress = useMotionValue(0)

  useEffect(() => {
    const sections = [...mainRef.current.querySelectorAll("[data-stop]")]
    let centers = []
    const update = () => {
      const middle = window.scrollY + window.innerHeight / 2
      let i = 0
      while (i < centers.length - 2 && middle > centers[i + 1]) i += 1
      const t = i + (middle - centers[i]) / (centers[i + 1] - centers[i])
      progress.set(Math.min(Math.max(t, 0), centers.length - 1))
    }
    const measure = () => {
      centers = sections.map((el) => {
        const box = el.getBoundingClientRect()
        return box.top + window.scrollY + box.height / 2
      })
      centers[0] = Math.min(centers[0], window.innerHeight / 2)
      update()
    }
    const observer = new ResizeObserver(measure)
    observer.observe(mainRef.current)
    measure()
    window.addEventListener("scroll", update, { passive: true })
    window.addEventListener("resize", measure)
    return () => {
      observer.disconnect()
      window.removeEventListener("scroll", update)
      window.removeEventListener("resize", measure)
    }
  }, [progress])

  useEffect(() => {
    if (reduceMotion) return undefined
    const lenis = new Lenis({ autoRaf: true })
    lenisRef.current = lenis
    return () => {
      lenis.destroy()
      lenisRef.current = null
    }
  }, [reduceMotion])

  // The next page should not open half-way down
  useEffect(() => () => window.scrollTo(0, 0), [])

  useEffect(() => {
    let active = true
    let scene
    const onPointer = (e) => {
      if (e.pointerType !== "mouse") return
      scene?.setPointer((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1)
    }
    const onVisibility = () => scene?.setVisible(!document.hidden)
    load()
      .then((create) => {
        if (!active) return
        scene = create(canvasRef.current, { still: Boolean(reduceMotion) })
        scene.setProgress(progress.get())
        sceneRef.current = scene
        window.addEventListener("pointermove", onPointer, { passive: true })
        document.addEventListener("visibilitychange", onVisibility)
      })
      .catch((err) => {
        console.error("3D scene could not start:", err)
        if (active) setNoWebgl(true)
      })
    return () => {
      active = false
      window.removeEventListener("pointermove", onPointer)
      document.removeEventListener("visibilitychange", onVisibility)
      scene?.dispose()
      sceneRef.current = null
    }
  }, [load, progress, reduceMotion])

  useMotionValueEvent(progress, "change", (t) => {
    sceneRef.current?.setProgress(reduceMotion ? Math.round(t) : t)
    setStop(Math.round(t))
  })

  const goTo = useCallback((index) => {
    const el = mainRef.current?.querySelector(`[data-stop="${index}"]`)
    if (!el) return
    const { top: boxTop, height } = el.getBoundingClientRect()
    const start = boxTop + window.scrollY
    // Centre the section, unless its content is taller than the screen: then begin at the top
    const content = el.firstElementChild?.offsetHeight || 0
    const top = content > window.innerHeight ? start : start + height / 2 - window.innerHeight / 2
    if (lenisRef.current) lenisRef.current.scrollTo(top)
    else window.scrollTo(0, top)
  }, [])

  return { mainRef, canvasRef, progress, stop, goTo, reduceMotion, noWebgl }
}

/** Input and output ranges for a page colour that rests at every stop and changes quickly in between. */
export function colorSteps(colors) {
  const steps = colors.flatMap((color, i) => [
    ...(i > 0 ? [[i - 0.36, color]] : []),
    ...(i < colors.length - 1 ? [[i + 0.36, color]] : []),
  ])
  return [steps.map(([at]) => at), steps.map(([, color]) => color)]
}
