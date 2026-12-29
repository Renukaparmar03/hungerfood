import React, { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { motion, useTransform } from "framer-motion"
import { toast } from "sonner"
import api from "@food/api"
import { colorSteps, useScrollScene } from "./landing/useScrollScene"
import "./landing/landing.css"

/**
 * Public "partner with us" pages: /res/landingpage, /deli/landingpage.
 * Hero, benefits and the inquiry form (it lands in Admin > Manage Inquiry), with a 3D model
 * (landing/partnerScene.js) that follows the scroll. Same look as the main landing page.
 */
const PAGES = {
  restaurant: {
    loadScene: () => import("./landing/partnerScene").then((m) => m.createRestaurantScene),
    colors: ["#ffd3e8", "#22000f", "#e4006e"],
    darkStops: [false, true, true],
    title: "Grow your restaurant",
    intro: "List your restaurant on Hunger and start receiving online orders from customers near you, with easy menu control and timely payouts.",
    action: "Add your restaurant",
    benefitsTitle: "More orders, less running around",
    benefits: [
      ["Reach new customers", "Get discovered by food lovers in your area who order online every day."],
      ["Live menu control", "Switch items on or off, change prices and run offers whenever you want."],
      ["Timely payouts", "Your earnings are settled to your bank account, with a clear statement for every order."],
      ["Dedicated support", "A partner team that helps you with onboarding, menu setup and anything you need later."],
    ],
    formTitle: "Become a restaurant partner",
    formText: "Send us your details and our onboarding team will call you to set up your restaurant on Hunger.",
    fields: "restaurant",
    other: { label: "Become a rider", to: "/deli/landingpage" },
  },
  delivery: {
    loadScene: () => import("./landing/partnerScene").then((m) => m.createDeliveryScene),
    colors: ["#22000f", "#ff9ccb", "#e4006e"],
    darkStops: [true, false, true],
    title: "Ride on your terms",
    intro: "Join the Hunger delivery crew. Choose your own hours, earn for every delivery and get regular payouts straight to your account.",
    action: "Start riding",
    benefitsTitle: "Your hours, your earnings",
    benefits: [
      ["Flexible timing", "Go online when you want and take a break when you need. No fixed shifts."],
      ["Earn per delivery", "Clear distance-based earnings for every order you deliver, visible in your app."],
      ["Regular payouts", "Withdraw your earnings to your bank account easily from the rider app."],
      ["Rider support", "Help over chat and phone whenever you are on the road."],
    ],
    formTitle: "Start earning with Hunger",
    formText: "Send us your details and our team will call you to complete your onboarding.",
    fields: "delivery",
    other: { label: "Add your restaurant", to: "/res/landingpage" },
  },
}

const VEHICLES = [
  { value: "bike", label: "Bike" },
  { value: "scooter", label: "Scooter" },
  { value: "electric", label: "Electric Vehicle" },
  { value: "bicycle", label: "Bicycle" },
]

const EMPTY = { fullName: "", phone: "", city: "", restaurantName: "", vehicleType: "" }

/** Returns the first problem as { field, message }, or null when the form is fine. */
function validate(form, kind) {
  if (form.fullName.trim().length < 2) return { field: "fullName", message: "Enter your full name" }
  if (!/^[6-9]\d{9}$/.test(form.phone)) return { field: "phone", message: "Enter a valid 10-digit mobile number" }
  if (form.city.trim().length < 2) return { field: "city", message: "Enter your city" }
  if (kind === "delivery" && !form.vehicleType) return { field: "vehicleType", message: "Select your vehicle type" }
  if (kind === "restaurant" && form.restaurantName.trim().length < 2) return { field: "restaurantName", message: "Enter the restaurant name" }
  return null
}

export default function PartnerLandingPage({ type = "restaurant" }) {
  const page = PAGES[type] || PAGES.restaurant
  const { mainRef, canvasRef, progress, goTo, noWebgl } = useScrollScene(page.loadScene)
  const [form, setForm] = useState(EMPTY)
  const [problem, setProblem] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [colorAt, colors] = colorSteps(page.colors)
  const backgroundColor = useTransform(progress, colorAt, colors)
  const tone = (stop) => (page.darkStops[stop] ? "hl-on-dark" : "")

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [type])

  const field = (key) => ({
    name: key,
    value: form[key],
    "aria-invalid": problem?.field === key,
    onChange: (e) => {
      const value = key === "phone" ? e.target.value.replace(/\D/g, "").slice(0, 10) : e.target.value
      setForm((f) => ({ ...f, [key]: value }))
      if (problem?.field === key) setProblem(null)
    },
  })

  const submit = async (e) => {
    e.preventDefault()
    const found = validate(form, page.fields)
    setProblem(found)
    if (found) {
      e.currentTarget.elements[found.field]?.focus()
      return
    }
    setSubmitting(true)
    try {
      const body = { type, fullName: form.fullName, phone: form.phone, city: form.city }
      if (page.fields === "delivery") body.vehicleType = form.vehicleType
      else body.restaurantName = form.restaurantName
      await api.post("/food/inquiries", body)
      setSubmitted(true)
      setForm(EMPTY)
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not send your request. Please try again.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="hl">
      <motion.div className="hl-backdrop" style={{ backgroundColor }} aria-hidden="true" />
      {!noWebgl && <canvas ref={canvasRef} className="hl-canvas" aria-hidden="true" />}

      <header className={`hl-header ${tone(0)}`} style={page.darkStops[0] ? undefined : { color: "var(--ink)" }}>
        <Link to="/" aria-label="Hunger home">
          <img src="/logo.png" alt="" className="hl-logo" />
        </Link>
        <nav aria-label="Hunger">
          <Link to="/">Home</Link>
          <Link to={page.other.to}>{page.other.label}</Link>
        </nav>
      </header>

      <main ref={mainRef} className="hl-main">
        <section data-stop="0" className={`hl-stop hl-pitch ${tone(0)}`}>
          <div className="hl-copy">
            <h1>{page.title}</h1>
            <p>{page.intro}</p>
            <button type="button" onClick={() => goTo(2)} className="hl-btn cursor-pointer">
              {page.action}
            </button>
          </div>
        </section>

        <section data-stop="1" className={`hl-stop hl-stop-right hl-plain ${tone(1)}`}>
          <div className="hl-copy">
            <h2>{page.benefitsTitle}</h2>
            <dl className="hl-benefits">
              {page.benefits.map(([title, text]) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section data-stop="2" id="partner-form" className={`hl-stop hl-get hl-plain ${tone(2)}`}>
          <div className="hl-copy">
            {submitted ? (
              <div role="status">
                <h2>Request received</h2>
                <p>Thank you. Our team will call you on your mobile number soon.</p>
                <div className="hl-actions">
                  <Link to="/" className="hl-btn">
                    Back to home
                  </Link>
                  <button type="button" onClick={() => setSubmitted(false)} className="hl-btn hl-btn-line cursor-pointer">
                    Send another request
                  </button>
                </div>
              </div>
            ) : (
              <>
                <h2>{page.formTitle}</h2>
                <p>{page.formText}</p>
                <form className="hl-form" onSubmit={submit} noValidate>
                  <label>
                    <span>Full name</span>
                    <input {...field("fullName")} placeholder="Rahul Sharma" autoComplete="name" maxLength={80} />
                  </label>
                  <label>
                    <span>Mobile number</span>
                    <input {...field("phone")} type="tel" placeholder="9876543210" inputMode="numeric" autoComplete="tel-national" />
                  </label>
                  <label>
                    <span>City</span>
                    <input {...field("city")} placeholder="Indore" autoComplete="address-level2" maxLength={80} />
                  </label>
                  {page.fields === "delivery" ? (
                    <label>
                      <span>Vehicle type</span>
                      <select {...field("vehicleType")}>
                        <option value="">Select your vehicle</option>
                        {VEHICLES.map((v) => (
                          <option key={v.value} value={v.value}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <label>
                      <span>Restaurant name</span>
                      <input {...field("restaurantName")} placeholder="The Spice Kitchen" autoComplete="organization" maxLength={120} />
                    </label>
                  )}
                  <p className="hl-form-error" role="alert">
                    {problem?.message}
                  </p>
                  <button type="submit" disabled={submitting} className="hl-btn">
                    {submitting ? "Sending…" : "Send request"}
                  </button>
                </form>
              </>
            )}
          </div>
        </section>
      </main>

      <footer className="hl-footer hl-partner-footer">
        <div className="hl-footer-line">
          <span>© {new Date().getFullYear()} Hunger. All rights reserved.</span>
          <nav aria-label="Legal">
            <Link to="/profile/support">Help and support</Link>
            <Link to="/profile/privacy">Privacy policy</Link>
            <Link to="/profile/terms">Terms of service</Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}
