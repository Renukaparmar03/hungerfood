import { useEffect, useRef, useState } from "react"
import { useNavigate, Link } from "react-router-dom"
import HungerAuthLayout, { hungerInputWrap, hungerButton } from "@/modules/auth/components/HungerAuthLayout"
import { motion } from "framer-motion"
import {
  Headphones,
  ShieldCheck,
  Heart,
  ArrowRight,
  Loader2,
  ChefHat,
  CheckCircle2,
  X,
  Phone,
  MessageCircle,
  HelpCircle,
  Sparkles,
  Smartphone,
  ChevronDown,
  Mail,
  Lock
} from "lucide-react"
import { Button } from "@food/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@food/components/ui/dialog"
import { toast } from "sonner"
import { restaurantAPI } from "@food/api"
import { setAuthData as setRestaurantAuthData } from "@food/utils/auth"
import { useAppLogo } from "@food/hooks/useAppLogo"
import { useCompanyName } from "@food/hooks/useCompanyName"
import logoNew from "@/assets/logo.png"

const DEFAULT_COUNTRY_CODE = "+91"
const DEMO_PHONE = "9876543210"

// Botanical Leaf Component (Matching realistic green basil leaves in reference image)
const BotanicalLeaf = ({ className = "w-8 h-8", rotate = 0, opacity = 0.9 }) => (
  <svg
    viewBox="0 0 64 64"
    className={className}
    style={{ transform: `rotate(${rotate}deg)`, opacity }}
  >
    <defs>
      <linearGradient id="leafGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#4ADE80" />
        <stop offset="45%" stopColor="#22C55E" />
        <stop offset="100%" stopColor="#15803D" />
      </linearGradient>
      <filter id="leafShadow" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="1" dy="3" stdDeviation="3" floodColor="#14532D" floodOpacity="0.25" />
      </filter>
    </defs>
    <path
      d="M12 52 C 16 32, 34 16, 56 10 C 52 30, 36 48, 12 52 Z"
      fill="url(#leafGrad)"
      filter="url(#leafShadow)"
    />
    <path
      d="M14 50 Q 32 30 52 14"
      stroke="#166534"
      strokeWidth="1.5"
      strokeLinecap="round"
      opacity="0.6"
      fill="none"
    />
    <path d="M26 38 Q 32 34 36 36" stroke="#166534" strokeWidth="1" strokeLinecap="round" opacity="0.4" fill="none" />
    <path d="M36 28 Q 42 24 46 26" stroke="#166534" strokeWidth="1" strokeLinecap="round" opacity="0.4" fill="none" />
  </svg>
)

export default function RestaurantLogin() {
  const logoUrl = useAppLogo("restaurant_app") || "/logo.png" || logoNew
  const companyName = useCompanyName() || "Hunger"
  const navigate = useNavigate()
  const phoneInputRef = useRef(null)

  const [phone, setPhone] = useState(() => sessionStorage.getItem("restaurantLoginPhone") || "")
  const [loading, setLoading] = useState(false)
  const [showSupportModal, setShowSupportModal] = useState(false)
  const submitting = useRef(false)

  // "restaurant" = main restaurant, mobile + OTP. "outlet" = outlet created by the
  // main restaurant, email + password.
  const [loginMode, setLoginMode] = useState("restaurant")
  const [outletForm, setOutletForm] = useState({ email: "", password: "" })
  const [outletLoading, setOutletLoading] = useState(false)

  const handleOutletLogin = async (e) => {
    if (e) e.preventDefault()
    const email = outletForm.email.trim()
    if (!email || !outletForm.password) {
      toast.error("Email and password are required")
      return
    }
    if (submitting.current) return
    submitting.current = true
    setOutletLoading(true)
    try {
      const response = await restaurantAPI.loginOutlet(email, outletForm.password)
      const data = response?.data?.data || response?.data
      const accessToken = data?.accessToken
      const restaurant = data?.user ?? data?.restaurant
      if (!accessToken || !restaurant) {
        toast.error("Login failed. Please try again.")
        return
      }
      setRestaurantAuthData("restaurant", accessToken, restaurant, data?.refreshToken)
      window.dispatchEvent(new Event("restaurantAuthChanged"))
      toast.success("Welcome back!")
      navigate("/food/restaurant", { replace: true })
    } catch (apiErr) {
      toast.error(apiErr?.response?.data?.message || apiErr?.message || "Login failed.")
    } finally {
      setOutletLoading(false)
      submitting.current = false
    }
  }

  // iOS Safari keyboard scroll fix
  useEffect(() => {
    const handleFocus = () => {
      if (
        typeof window !== "undefined" &&
        /iPad|iPhone|iPod/.test(navigator.userAgent) &&
        !window.MSStream
      ) {
        setTimeout(() => {
          window.scrollTo(0, 0)
        }, 50)
      }
    }
    const inputs = document.querySelectorAll('input[type="tel"], input[type="text"]')
    inputs.forEach((input) => input.addEventListener("focus", handleFocus))
    return () => {
      inputs.forEach((input) => input.removeEventListener("focus", handleFocus))
    }
  }, [])

  const validatePhone = (num) => {
    const digits = num.replace(/\D/g, "")
    if (digits.length !== 10) return false
    return ["6", "7", "8", "9"].includes(digits[0])
  }

  const isValidNumber = validatePhone(phone)

  const handleSendOTP = async (e) => {
    if (e) e.preventDefault()
    if (!validatePhone(phone)) {
      toast.error("Please enter a valid 10-digit mobile number")
      return
    }
    if (submitting.current) return
    submitting.current = true
    setLoading(true)

    const fullPhone = `${DEFAULT_COUNTRY_CODE} ${phone}`.trim()

    try {
      await restaurantAPI.sendOTP(fullPhone, "login")
      const authData = {
        method: "phone",
        phone: fullPhone,
        isSignUp: false,
        module: "restaurant",
      }
      sessionStorage.setItem("restaurantAuthData", JSON.stringify(authData))
      sessionStorage.setItem("restaurantLoginPhone", phone)
      toast.success("Verification code sent!")
      navigate("/food/restaurant/otp")
    } catch (apiErr) {
      const msg = apiErr?.response?.data?.message || apiErr?.message || "Failed to send OTP."
      toast.error(msg)
    } finally {
      setLoading(false)
      submitting.current = false
    }
  }

  return (
    <div>
      <HungerAuthLayout role="restaurant" headerImage="/auth-login/restaurant-header.jpg?v=3" footerImage="/auth-login/restaurant-footer.jpg?v=3" title={loginMode === "outlet" ? "Login as Outlet" : "Login as Restaurant Partner"} subtitle={loginMode === "outlet" ? "Enter your outlet email and password" : "Enter your mobile number"}>
          <div className="w-full flex bg-gray-100 rounded-full p-1 mb-4">
            <button
              type="button"
              onClick={() => setLoginMode("restaurant")}
              className={`flex-1 py-2 text-[13px] font-bold rounded-full transition ${loginMode === "restaurant" ? "bg-white shadow text-[#C9185F]" : "text-gray-500"}`}
            >
              Main Restaurant
            </button>
            <button
              type="button"
              onClick={() => setLoginMode("outlet")}
              className={`flex-1 py-2 text-[13px] font-bold rounded-full transition ${loginMode === "outlet" ? "bg-white shadow text-[#C9185F]" : "text-gray-500"}`}
            >
              Outlet
            </button>
          </div>
          {loginMode === "outlet" ? (
            <form onSubmit={handleOutletLogin} className="w-full flex flex-col items-center">
              <div className={hungerInputWrap}>
                <Mail className="w-5 h-5 text-gray-400 mr-2 shrink-0" />
                <input
                  type="email"
                  autoComplete="username"
                  placeholder="outlet@email.com"
                  value={outletForm.email}
                  onChange={(e) => setOutletForm((f) => ({ ...f, email: e.target.value }))}
                  style={{ outline: "none", boxShadow: "none", border: "none" }}
                  className="flex-1 min-w-0 bg-transparent text-[#111827] font-semibold text-[15px] placeholder:text-gray-300 placeholder:font-normal p-0"
                />
              </div>
              <div className={`${hungerInputWrap} mt-3`}>
                <Lock className="w-5 h-5 text-gray-400 mr-2 shrink-0" />
                <input
                  type="password"
                  autoComplete="current-password"
                  placeholder="Password"
                  value={outletForm.password}
                  onChange={(e) => setOutletForm((f) => ({ ...f, password: e.target.value }))}
                  style={{ outline: "none", boxShadow: "none", border: "none" }}
                  className="flex-1 min-w-0 bg-transparent text-[#111827] font-semibold text-[15px] placeholder:text-gray-300 placeholder:font-normal p-0"
                />
              </div>
              <button type="submit" disabled={outletLoading} className={hungerButton}>
                {outletLoading ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <>
                    <span>Login</span>
                    <ArrowRight className="w-5 h-5 stroke-[2.5]" />
                  </>
                )}
              </button>
              <p className="text-[12px] text-gray-500 text-center mt-4">
                Outlet login is created by your main restaurant.
              </p>
            </form>
          ) : (
          <form onSubmit={handleSendOTP} className="w-full flex flex-col items-center">
            <div className={hungerInputWrap}>
              <div className="flex items-center gap-1 select-none">
                <span className="font-bold text-[#111827] text-[15px]">IN</span>
                <ChevronDown className="w-4 h-4 text-gray-500" />
              </div>
              <div className="h-6 w-px bg-gray-200 mx-3 shrink-0" />
              <Smartphone className="w-5 h-5 text-gray-400 mr-2 shrink-0" />
              <span className="font-semibold text-gray-700 text-[15px] mr-1.5 shrink-0">+91</span>
              <input
                ref={phoneInputRef}
                autoFocus
                type="tel"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={10}
                placeholder="98765 43210"
                value={phone}
                onChange={(e) => {
                const val = e.target.value.replace(/\D/g, "").slice(0, 10)
                setPhone(val)
                sessionStorage.setItem("restaurantLoginPhone", val)
              }}
                autoComplete="tel-national"
                style={{ outline: "none", boxShadow: "none", border: "none" }}
                className="flex-1 min-w-0 bg-transparent text-[#111827] font-semibold text-[16px] tracking-wider placeholder:text-gray-300 placeholder:font-normal p-0"
              />
            </div>
            <button type="submit" disabled={loading || !isValidNumber} className={hungerButton}>
              {loading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Sending OTP...</span>
                </>
              ) : (
                <>
                  <span>Send OTP</span>
                  <ArrowRight className="w-5 h-5 stroke-[2.5]" />
                </>
              )}
            </button>
            <p className="text-[12px] text-gray-500 text-center mt-4">
              By continuing, you agree to our{" "}
              <Link to="/food/restaurant/profile/terms" className="text-[#C9185F] font-bold underline">Terms</Link>{" "}&{" "}
              <Link to="/food/restaurant/profile/privacy" className="text-[#C9185F] font-bold underline">Privacy Policy</Link>
            </p>
            <Link to="/food/restaurant/support" className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#C9185F]">
              <Headphones className="w-3.5 h-3.5" />
              <span>Need help? Support</span>
            </Link>
          </form>
          )}
      </HungerAuthLayout>

      {/* Built-in Help & Support Modal */}
      <Dialog open={showSupportModal} onOpenChange={setShowSupportModal}>
        <DialogContent className="w-[calc(100vw-32px)] max-w-md bg-white text-[#1e293b] rounded-3xl p-0 overflow-hidden border border-gray-100 shadow-2xl">
          <DialogHeader className="px-5 py-4 border-b border-gray-100 pr-12">
            <DialogTitle className="text-base sm:text-lg font-bold text-gray-900 flex items-center gap-2">
              <Headphones className="w-5 h-5 text-[#D3122A]" />
              <span>Restaurant Partner Support</span>
            </DialogTitle>
          </DialogHeader>

          <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
            {/* Direct Helpline Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <a
                href="tel:18008894567"
                className="p-3 rounded-2xl bg-gray-50 hover:bg-gray-100 border border-gray-100 transition-colors flex items-center gap-2.5"
              >
                <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0">
                  <Phone className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-bold text-gray-900 text-xs">Partner Helpline</p>
                  <p className="text-[11px] text-gray-500">1800-889-4567</p>
                </div>
              </a>

              <a
                href="https://wa.me/919876543210"
                target="_blank"
                rel="noreferrer"
                className="p-3 rounded-2xl bg-gray-50 hover:bg-gray-100 border border-gray-100 transition-colors flex items-center gap-2.5"
              >
                <div className="w-8 h-8 rounded-xl bg-[#25D366]/10 text-[#25D366] flex items-center justify-center shrink-0">
                  <MessageCircle className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-bold text-gray-900 text-xs">WhatsApp Help</p>
                  <p className="text-[11px] text-gray-500">Instant Chat</p>
                </div>
              </a>
            </div>

            {/* Quick Demo Credentials Info */}
            <div className="p-3 rounded-2xl bg-red-50/80 border border-red-100 space-y-1">
              <div className="flex items-center gap-1.5 text-[#D3122A] font-bold text-xs">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Testing & Demo Access</span>
              </div>
              <p className="text-gray-600 text-[11px] leading-relaxed">
                If you are testing the restaurant portal, use:
              </p>
              <div className="flex items-center gap-3 pt-1 font-mono text-[11px] text-gray-800">
                <span className="bg-white px-2 py-0.5 rounded border border-gray-200">Phone: 9876543210</span>
                <span className="bg-white px-2 py-0.5 rounded border border-gray-200">OTP: 1234 or 123456</span>
              </div>
            </div>

            {/* Frequently Asked Questions */}
            <div className="space-y-2 pt-1">
              <p className="font-bold text-gray-400 uppercase tracking-wider text-[10px]">
                Common Questions
              </p>

              <div className="p-2.5 rounded-xl bg-gray-50 border border-gray-100 space-y-1">
                <p className="font-semibold text-gray-900 text-xs">Not receiving the verification SMS?</p>
                <p className="text-gray-500 text-[11px] leading-relaxed">
                  Wait up to 30 seconds or check cellular reception. You can request a resend OTP after countdown on the next screen.
                </p>
              </div>

              <div className="p-2.5 rounded-xl bg-gray-50 border border-gray-100 space-y-1">
                <p className="font-semibold text-gray-900 text-xs">Changed your registered phone number?</p>
                <p className="text-gray-500 text-[11px] leading-relaxed">
                  Call our Partner Helpline with your Restaurant Outlet ID or FSSAI registration number to update your phone number securely.
                </p>
              </div>
            </div>
          </div>

          <div className="p-3 border-t border-gray-100 bg-gray-50/50">
            <Button
              type="button"
              onClick={() => setShowSupportModal(false)}
              className="w-full bg-[#111827] hover:bg-black text-white font-semibold h-9 rounded-xl text-xs transition-colors"
            >
              Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
