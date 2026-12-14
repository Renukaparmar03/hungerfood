import { useState, useRef, useEffect } from "react"
import { useNavigate, Link } from "react-router-dom"
import HungerAuthLayout, { hungerInputWrap, hungerButton } from "@/modules/auth/components/HungerAuthLayout"
import { motion } from "framer-motion"
import {
  Smartphone,
  ChevronDown,
  ArrowRight,
  Headphones,
  Loader2,
  CheckCircle2,
  X
} from "lucide-react"
import { toast } from "sonner"
import { deliveryAPI } from "@food/api"
import { clearModuleAuth } from "@food/utils/auth"
import { useAppLogo } from "@food/hooks/useAppLogo"
import logoNew from "@/assets/logo.png"

const DEFAULT_COUNTRY_CODE = "+91"

export default function DeliverySignIn() {
  const logoUrl = useAppLogo("delivery_app") || "/logo.png" || logoNew
  const navigate = useNavigate()
  const phoneInputRef = useRef(null)

  const [phone, setPhone] = useState(() => {
    const draft = localStorage.getItem("delivery_draft_phone")
    if (draft) return draft
    const stored = localStorage.getItem("deliveryAuthData")
    if (stored) {
      try {
        const data = JSON.parse(stored)
        return data.phone ? data.phone.replace("+91", "").trim() : ""
      } catch (e) {
        return ""
      }
    }
    return ""
  })
  const [loading, setLoading] = useState(false)
  const submitting = useRef(false)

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
    return digits.length === 10 && ["6", "7", "8", "9"].includes(digits[0])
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
      clearModuleAuth("delivery")
      await deliveryAPI.sendOTP(fullPhone, "login")

      const authData = {
        method: "phone",
        phone: fullPhone,
        isSignUp: false,
        purpose: "login",
        module: "delivery",
      }
      localStorage.setItem("deliveryAuthData", JSON.stringify(authData))
      toast.success("Verification code sent to your phone!")
      navigate("/food/delivery/otp")
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || "Failed to send OTP."
      toast.error(msg)
    } finally {
      setLoading(false)
      submitting.current = false
    }
  }

  return (
    <HungerAuthLayout role="delivery" headerImage="/auth-login/delivery-header.jpg?v=3" footerImage="/auth-login/delivery-footer.jpg?v=3" title="Login as Delivery Partner" subtitle="Enter your mobile number">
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
                type="tel"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={10}
                placeholder="98765 43210"
                value={phone}
                onChange={(e) => {
                const val = e.target.value.replace(/\D/g, "").slice(0, 10)
                setPhone(val)
                localStorage.setItem("delivery_draft_phone", val)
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
              <Link to="/food/delivery/profile/terms" className="text-[#C9185F] font-bold underline">Terms</Link>{" "}&{" "}
              <Link to="/food/delivery/profile/privacy" className="text-[#C9185F] font-bold underline">Privacy Policy</Link>
            </p>
            <Link to="/food/delivery/support" className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#C9185F]">
              <Headphones className="w-3.5 h-3.5" />
              <span>Need help? Support</span>
            </Link>
          </form>
    </HungerAuthLayout>
  )
}
