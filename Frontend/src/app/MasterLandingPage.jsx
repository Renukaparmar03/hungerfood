import React, { useCallback, useEffect, useRef, useState } from "react"
import { motion, useMotionValueEvent, useScroll, useTransform } from "framer-motion"
import { QRCodeSVG } from "qrcode.react"
import { Link } from "react-router-dom"
import api from "@food/api"
import { getMediaUrl } from "@/shared/utils/media"
import { FOOTER_SECTIONS, footerDisclaimerOf, footerLinksOf, footerTitlesOf, landingContentOf } from "./landing/landingDefaults"
import { colorSteps, useScrollScene } from "./landing/useScrollScene"
import "./landing/landing.css"

/**
 * Public landing page. The 3D dishes (landing/foodScene.js) sit behind the content and follow the
 * scroll: one dish per section, then all of them together, packed in a box. Every section marked with
 * data-stop is one position of that animation, so keep their order in sync with the scene.
 *
 * "Order now" goes to the Play Store link set in Admin > Hero Banner Management > Brand Landing Page.
 */
const APP_ICON_FALLBACK = "/hunger-icon.png"

// The 3D dishes, in the order of the scene. Their text comes from the admin panel.
const DISHES = [
  { dish: "Burger", color: "#f5b45c" },
  { dish: "Paneer tikka", color: "#e07a1f", dark: true },
  { dish: "Pizza", color: "#ea4a2c" },
  { dish: "Momos", color: "#ffe9c7", dark: true },
  { dish: "Biryani", color: "#ff4fa3" },
]

// Page colour at each stop, all taken from the logo: hero, five dishes, all of them together, box, download
const [COLOR_AT, COLORS] = colorSteps([
  "#e4006e", "#ffd3e8", "#22000f", "#ff9ccb", "#7a0040", "#ffe8f3", "#22000f", "#ffd3e8", "#e4006e",
])
const loadScene = () => import("./landing/foodScene").then((m) => m.createFoodScene)

const isWebLink = (url) => /^https?:\/\//i.test(url || "")

function SmartLink({ to, children, ...rest }) {
  if (isWebLink(to)) {
    return (
      <a href={to} target="_blank" rel="noopener noreferrer" {...rest}>
        {children}
      </a>
    )
  }
  return (
    <Link to={to} {...rest}>
      {children}
    </Link>
  )
}

/** Goes to the Play Store. Without a link in the admin panel it scrolls to the download section. */
function OrderLink({ url, onMissing, className = "", children }) {
  if (url) {
    return (
      <SmartLink to={url} className={className}>
        {children}
      </SmartLink>
    )
  }
  return (
    <button type="button" onClick={onMissing} className={`cursor-pointer ${className}`}>
      {children}
    </button>
  )
}

function readContent(s) {
  const text = landingContentOf(s?.landingContent)
  const filled = (list) => list.filter((item) => item?.title?.trim())
  const footerTitles = footerTitlesOf(s?.footerTitles)
  const footerLinks = footerLinksOf(s?.footerLinks)
  const storeUrl = (url) => (isWebLink(url?.trim()) ? url.trim() : "")
  return {
    ...text,
    chapters: DISHES.map((dish, i) => ({
      ...dish,
      title: text.chapters[i].title.replace("{price}", s?.under250PriceLimit || 250),
      text: text.chapters[i].text.replace("{price}", s?.under250PriceLimit || 250),
    })),
    dishes: text.dishes.filter((dish) => dish?.trim()),
    steps: filled(text.steps),
    features: filled(text.features),
    faqs: filled(text.faqs),
    restaurants: (s?.recommendedRestaurants || []).filter((r) => r?.restaurantName),
    footer: FOOTER_SECTIONS.map((key) => ({
      key,
      title: footerTitles[key],
      links: footerLinks[key].filter((link) => link?.label?.trim()),
    })).filter((column) => column.links.length > 0),
    disclaimer: footerDisclaimerOf(s?.footerDisclaimer),
    headline: s?.heroHeadline || "Food delivery, made simple",
    subtitle: s?.heroSubtitle || "Experience fast & easy online ordering on the Hunger app",
    playUrl: storeUrl(s?.appLinks?.playStore),
    appStoreUrl: storeUrl(s?.appLinks?.appStore),
    stats: [
      { label: "restaurants", value: s?.stats?.restaurants },
      { label: "cities", value: s?.stats?.cities },
      { label: "orders delivered", value: s?.stats?.orders },
    ].filter((stat) => stat.value),
    apps: [
      {
        title: s?.userAppTitle || "hunger user",
        text: s?.userAppDesc || "Get the app now to start ordering your favorite food & groceries!",
        icon: s?.userAppIcon,
        // Only a real link typed by the admin counts, the old default opened the web app
        to: isWebLink(s?.userAppLink) ? s.userAppLink : "",
      },
      {
        title: s?.restaurantAppTitle || "hunger restaurant",
        text: s?.restaurantAppDesc || "Partner with us to grow your restaurant business & manage orders!",
        icon: s?.restaurantAppIcon,
        to: s?.restaurantAppLink || "/res/landingpage",
      },
      {
        title: s?.deliveryAppTitle || "hunger delivery",
        text: s?.deliveryAppDesc || "Deliver with Hunger & earn flexible daily income with zero hassle!",
        icon: s?.deliveryAppIcon,
        to: s?.deliveryAppLink || "/deli/landingpage",
      },
    ],
    qrHeadline: s?.qrCodeHeadline || "Download the app now!",
    qrSubtitle: s?.qrCodeSubtitle || "Experience seamless online ordering only on the Hunger app",
    qrText: s?.qrCodeText || "Scan the QR code to download the app",
    qrImage: s?.qrCodeImage || "",
    social: [
      ["Instagram", s?.socialLinks?.instagram],
      ["YouTube", s?.socialLinks?.youtube],
      ["Facebook", s?.socialLinks?.facebook],
      ["X", s?.socialLinks?.twitter],
      ["LinkedIn", s?.socialLinks?.linkedin],
    ],
    copyright: s?.copyrightText || "© 2026 Hunger™ Ltd. All rights reserved.",
  }
}

/** A footer name. Without a link it stays plain text, and the web app address opens the Play Store. */
function FooterLink({ label, url, playUrl, onMissing }) {
  const to = (url || "").trim()
  if (to.startsWith("/food/user")) {
    return (
      <OrderLink url={playUrl} onMissing={onMissing}>
        {label}
      </OrderLink>
    )
  }
  if (isWebLink(to) || to.startsWith("/")) return <SmartLink to={to}>{label}</SmartLink>
  return <span>{label}</span>
}

const imageOf = (restaurant) => {
  const pick = [restaurant.coverImages?.[0], restaurant.profileImage, restaurant.menuImages?.[0]]
    .map((image) => (typeof image === "string" ? image : image?.url))
    .find(Boolean)
  return pick ? getMediaUrl(pick) || pick : ""
}

/** Two lines of dish names that slide sideways as the page scrolls */
function DishWords({ dishes, still }) {
  const ref = useRef(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] })
  const left = useTransform(scrollYProgress, [0, 1], ["0%", "-35%"])
  const right = useTransform(scrollYProgress, [0, 1], ["-35%", "0%"])
  const half = Math.ceil(dishes.length / 2)
  const rows = dishes.length > 3 ? [dishes.slice(0, half), dishes.slice(half)] : [dishes]
  return (
    <div ref={ref} className="hl-words">
      {rows.map((row, i) => (
        <motion.p key={i} style={still ? undefined : { x: i % 2 ? right : left }}>
          {[0, 1].map((copy) => (
            <span key={copy} aria-hidden={copy === 1}>
              {row.map((dish, n) => (
                <span key={n}>{dish} </span>
              ))}
            </span>
          ))}
        </motion.p>
      ))}
    </div>
  )
}

function StoreButtons({ content }) {
  return (
    <div className="hl-actions">
      {content.playUrl && (
        <SmartLink to={content.playUrl} className="hl-btn">
          Get it on Google Play
        </SmartLink>
      )}
      {content.appStoreUrl && (
        <SmartLink to={content.appStoreUrl} className="hl-btn hl-btn-line">
          Get it on the App Store
        </SmartLink>
      )}
    </div>
  )
}

export default function MasterLandingPage() {
  const [settings, setSettings] = useState(null)
  const { mainRef, canvasRef, progress, stop, goTo, reduceMotion, noWebgl } = useScrollScene(loadScene)

  const content = readContent(settings)
  const { chapters } = content
  const [showDots, setShowDots] = useState(false)
  // Hidden while the sections without 3D dishes cover the scene
  useMotionValueEvent(progress, "change", (t) => setShowDots(t > 0.5 && t < 5.2))
  const hasApp = Boolean(content.playUrl || content.appStoreUrl || content.qrImage)

  useEffect(() => {
    let active = true
    api
      .get("/food/landing/settings/public")
      .then((res) => {
        const data = res?.data?.data || res?.data
        if (active && data) setSettings(data.landingPage || data)
      })
      .catch((err) => console.error("Failed to load landing settings:", err))
    return () => {
      active = false
    }
  }, [])

  const backgroundColor = useTransform(progress, COLOR_AT, COLORS)
  // The wordmark is squeezed flat as the dishes fly past it
  const wordWidth = useTransform(progress, [0, 0.6], [100, 50])
  const wordSettings = useTransform(wordWidth, (w) => `"wdth" ${w}`)
  const wordScale = useTransform(progress, [0, 0.6], [1, 1.9])
  const wordOpacity = useTransform(progress, [0.2, 0.42], [1, 0])

  const toDownload = useCallback(() => goTo(8), [goTo])

  return (
    <div className="hl">
      <motion.div className="hl-backdrop" style={{ backgroundColor }} aria-hidden="true">
        <motion.div
          className="hl-wordmark"
          style={{
            opacity: wordOpacity,
            fontVariationSettings: reduceMotion ? '"wdth" 100' : wordSettings,
            scaleY: reduceMotion ? 1 : wordScale,
          }}
        >
          Hunger
        </motion.div>
      </motion.div>
      {!noWebgl && <canvas ref={canvasRef} className="hl-canvas" aria-hidden="true" />}

      <header className="hl-header">
        <Link to="/" aria-label="Hunger home">
          <img src="/logo.png" alt="" className="hl-logo" />
        </Link>
        <nav aria-label="Partner with Hunger">
          <Link to="/res/landingpage">Restaurants</Link>
          <Link to="/deli/landingpage">Riders</Link>
        </nav>
      </header>

      {stop >= 1 && stop <= 7 && (
        <div className="hl-order">
          <OrderLink url={content.playUrl} onMissing={toDownload} className="hl-btn">
            Order now
          </OrderLink>
        </div>
      )}

      <main ref={mainRef} className="hl-main">
        <section data-stop="0" className="hl-stop hl-hero hl-on-dark">
          <div>
            <h1>{content.headline}</h1>
            <p>{content.subtitle}</p>
          </div>
          <div className="hl-actions">
            <OrderLink url={content.playUrl} onMissing={toDownload} className="hl-btn">
              Order now
            </OrderLink>
            {hasApp && (
              <button type="button" onClick={toDownload} className="hl-btn hl-btn-line cursor-pointer">
                Get the app
              </button>
            )}
          </div>
        </section>

        {chapters.map((chapter, i) => (
          <section key={chapter.dish} data-stop={i + 1} className={`hl-stop ${chapter.dark ? "hl-on-dark" : ""}`}>
            <div className="hl-copy">
              <h2>{chapter.title}</h2>
              <p>{chapter.text}</p>
            </div>
          </section>
        ))}

        {/* These cover the 3D scene while it moves on to the next stop */}
        <div className="hl-sheet">
          {content.dishes.length > 0 && <DishWords dishes={content.dishes} still={reduceMotion} />}

          {content.steps.length > 0 && (
            <section className="hl-block">
              <h2>{content.stepsTitle}</h2>
              <ol className="hl-steps">
                {content.steps.map((step, i) => (
                  <li key={i}>
                    <span className="hl-step-number" aria-hidden="true">
                      {i + 1}
                    </span>
                    <h3>{step.title}</h3>
                    <p>{step.text}</p>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {content.features.length > 0 && (
            <section className="hl-block hl-split hl-wine hl-on-dark">
              <h2>{content.featuresTitle}</h2>
              <dl className="hl-features">
                {content.features.map((feature, i) => (
                  <div key={i}>
                    <dt>{feature.title}</dt>
                    <dd>{feature.text}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>

        <section data-stop="6" className="hl-stop hl-on-dark">
          <div className="hl-copy">
            <h2>{content.spreadTitle}</h2>
            {content.spreadText && <p>{content.spreadText}</p>}
            {content.stats.length > 0 && (
              <dl className="hl-stats">
                {content.stats.map((stat) => (
                  <div key={stat.label}>
                    <dt>{stat.label}</dt>
                    <dd>{stat.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </section>

        <section data-stop="7" className="hl-stop hl-stop-right">
          <div className="hl-copy">
            <h2>{content.appsTitle}</h2>
            <ul className="hl-apps">
              {content.apps.map((app) => {
                const body = (
                  <>
                    <img src={app.icon || APP_ICON_FALLBACK} alt="" loading="lazy" />
                    <span>
                      <strong>{app.title}</strong>
                      {app.text}
                    </span>
                  </>
                )
                return (
                  <li key={app.title}>
                    {app.to ? (
                      <SmartLink to={app.to} className="hl-app">
                        {body}
                      </SmartLink>
                    ) : (
                      <OrderLink url={content.playUrl} onMissing={toDownload} className="hl-app">
                        {body}
                      </OrderLink>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        </section>

        <div className="hl-sheet">
          {content.restaurants.length > 0 && (
            <section className="hl-block">
              <h2>{content.restaurantsTitle}</h2>
              <ul className="hl-places" data-lenis-prevent-horizontal>
                {content.restaurants.map((place) => {
                  const image = imageOf(place)
                  const cuisines = Array.isArray(place.cuisines) ? place.cuisines.slice(0, 3).join(", ") : ""
                  return (
                    <li key={place._id}>
                      <OrderLink url={content.playUrl} onMissing={toDownload} className="hl-place">
                        <img
                          src={image || APP_ICON_FALLBACK}
                          alt=""
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.onerror = null
                            e.currentTarget.src = APP_ICON_FALLBACK
                          }}
                        />
                        <strong>{place.restaurantName}</strong>
                        <span>{cuisines || place.area || place.city}</span>
                      </OrderLink>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          {content.faqs.length > 0 && (
            <section className="hl-block hl-split hl-pale">
              <h2>{content.faqTitle}</h2>
              <div className="hl-faqs">
                {content.faqs.map((faq, i) => (
                  <details key={i}>
                    <summary>{faq.title}</summary>
                    <p>{faq.text}</p>
                  </details>
                ))}
              </div>
            </section>
          )}
        </div>

        <section data-stop="8" id="get-app-section" className="hl-stop hl-get hl-on-dark">
          <div className="hl-copy">
            {hasApp ? (
              <>
                <h2>{content.qrHeadline}</h2>
                <p>{content.qrSubtitle}</p>
                {(content.qrImage || content.playUrl) && (
                  <div className="hl-scan">
                    <div className="hl-qr">
                      {content.qrImage ? (
                        <img src={content.qrImage} alt="QR code to download the app" />
                      ) : (
                        <QRCodeSVG value={content.playUrl} fgColor="#22000f" title="QR code to download the app" />
                      )}
                    </div>
                    <p>{content.qrText}</p>
                  </div>
                )}
                <StoreButtons content={content} />
              </>
            ) : (
              <>
                <h2>The app is on its way</h2>
                <p>The download link will show up here as soon as Hunger is on the Play Store.</p>
              </>
            )}
          </div>
        </section>
      </main>

      {showDots && (
        <nav className="hl-stack" aria-label="Dishes">
          {chapters.map((chapter, i) => (
            <button
              key={chapter.dish}
              type="button"
              aria-label={chapter.title}
              title={chapter.title}
              aria-current={stop === i + 1}
              onClick={() => goTo(i + 1)}
              style={{ "--dish": chapter.color }}
            >
              <span />
            </button>
          ))}
        </nav>
      )}

      <footer className="hl-footer">
        <p className="hl-footer-brand">Hunger</p>
        <div className="hl-footer-cols">
          {content.footer.map((column) => (
            <div key={column.key}>
              <h3>{column.title}</h3>
              <ul>
                {column.links.map((link, i) => (
                  <li key={i}>
                    <FooterLink {...link} playUrl={content.playUrl} onMissing={toDownload} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div>
            <h3>Social Links</h3>
            <ul>
              {content.social.map(([label, url]) => (
                <li key={label}>
                  <FooterLink label={label} url={url} />
                </li>
              ))}
            </ul>
          </div>
        </div>
        {(content.playUrl || content.appStoreUrl) && (
          <div className="hl-footer-stores hl-on-dark">
            <StoreButtons content={content} />
          </div>
        )}
        <p className="hl-legal">
          {content.disclaimer}
          <br />
          {content.copyright}
        </p>
      </footer>
    </div>
  )
}
