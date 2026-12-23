import React, { useEffect, useState, useRef } from "react"
import { motion, AnimatePresence } from "framer-motion"
import HungerAuthLayout, { hungerInputWrap, hungerButton } from "@/modules/auth/components/HungerAuthLayout"
import { Link, useNavigate } from "react-router-dom"
import {
  Smartphone,
  ArrowRight,
  Loader2,
  Headphones,
  ChevronDown,
  RotateCcw,
  Edit2,
  CheckCircle2
} from "lucide-react"
import { toast } from "sonner"
import { authAPI, userAPI } from "@food/api"
import { setAuthData } from "@food/utils/auth"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@food/components/ui/dialog"
import { Button } from "@food/components/ui/button"
import { Input } from "@food/components/ui/input"
import { Label } from "@food/components/ui/label"

// Beautiful Botanical Leaf Component
const BotanicalLeaf = ({ className = "w-8 h-8", rotate = 0, opacity = 0.85 }) => (
  <svg
    viewBox="0 0 64 64"
    className={className}
    style={{ transform: `rotate(${rotate}deg)`, opacity }}
  >
    <defs>
      <linearGradient id="leafGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#4ADE80" />
        <stop offset="50%" stopColor="#22C55E" />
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

export default function UnifiedOTPFastLogin() {
  const RESEND_COOLDOWN_SECONDS = 60
  // Only the number this visitor typed (until they sign in). The admin "default test phone" is NOT
  // pre-filled: it still gets the default OTP when typed, but customers should see an empty field.
  const [phoneNumber, setPhoneNumber] = useState(() => sessionStorage.getItem("draft_phone_login") || "")
  const [otp, setOtp] = useState("")
  const [step, setStep] = useState(1)
  const [loading, setLoading] = useState(false)
  const [resendTimer, setResendTimer] = useState(0)
  const [showNameModal, setShowNameModal] = useState(false)
  const [newName, setNewName] = useState("")
  const [isUpdatingName, setIsUpdatingName] = useState(false)
  const [tempAuth, setTempAuth] = useState(null)
  const [pendingVerify, setPendingVerify] = useState(null)
  const navigate = useNavigate()
  const submitting = useRef(false)
  const normalizedPhone = () => {
    const digits = String(phoneNumber).replace(/\D/g, "").slice(-15)
    return digits.length >= 8 ? digits : ""
  }

  const handleSendOTP = async (e) => {
    if (e && e.preventDefault) e.preventDefault()
    const phone = normalizedPhone()
    if (phone.length < 10) {
      toast.error("Please enter a valid 10-digit phone number")
      return
    }
    if (submitting.current) return
    submitting.current = true
    setLoading(true)
    try {
      await authAPI.sendOTP(phoneNumber, "login", null)
      setOtp("")
      setStep(2)
      setResendTimer(RESEND_COOLDOWN_SECONDS)
      toast.success("OTP sent successfully!")
    } catch (err) {
      const msg =
        err?.response?.data?.error ||
        err?.response?.data?.message ||
        err?.message ||
        "Failed to send OTP."
      toast.error(msg)
    } finally {
      setLoading(false)
      submitting.current = false
    }
  }

  const handleResendOTP = async () => {
    const phone = normalizedPhone()
    if (phone.length < 10) {
      toast.error("Please enter a valid phone number")
      return
    }
    if (resendTimer > 0 || submitting.current) return
    submitting.current = true
    setLoading(true)
    try {
      await authAPI.sendOTP(phoneNumber, "login", null)
      setOtp("")
      setResendTimer(RESEND_COOLDOWN_SECONDS)
      toast.success("OTP resent successfully.")
    } catch (err) {
      const msg =
        err?.response?.data?.error ||
        err?.response?.data?.message ||
        err?.message ||
        "Failed to resend OTP."
      toast.error(msg)
    } finally {
      setLoading(false)
      submitting.current = false
    }
  }

  const handleEditNumber = () => {
    setStep(1)
    setOtp("")
    setResendTimer(0)
    setPendingVerify(null)
    setShowNameModal(false)
    setNewName("")
  }

  const handleVerifyOTP = async (e) => {
    if (e && e.preventDefault) e.preventDefault()
    const otpDigits = String(otp).replace(/\D/g, "").slice(0, 4)
    if (otpDigits.length !== 4) {
      toast.error("Please enter the 4-digit OTP")
      return
    }
    if (submitting.current) return
    submitting.current = true
    setLoading(true)
    let fcmToken = null
    let platform = "web"
    try {
      try {
        if (typeof window !== "undefined") {
          if (window.flutter_inappwebview) {
            platform = "mobile"
            const handlerNames = ["getFcmToken", "getFCMToken", "getPushToken", "getFirebaseToken"]
            for (const handlerName of handlerNames) {
              try {
                const t = await window.flutter_inappwebview.callHandler(handlerName, { module: "user" })
                if (t && typeof t === "string" && t.length > 20) {
                  fcmToken = t.trim()
                  break
                }
              } catch (e) {}
            }
          } else {
            fcmToken = localStorage.getItem("fcm_web_registered_token_user") || null
          }
        }
      } catch (e) {
        console.warn("Failed to get FCM token during login", e)
      }

      const response = await authAPI.verifyOTP(phoneNumber, otpDigits, "login", null, null, "user", null, null, fcmToken, platform)
      const data = response?.data?.data || response?.data || {}
      const needsName = data.needsName === true || data.isNewUser === true || (data.user && (!data.user.name || String(data.user.name).trim().length === 0 || String(data.user.name).toLowerCase() === "null"))

      if (needsName) {
        setPendingVerify({ phone: phoneNumber, otp: otpDigits, fcmToken, platform })
        setShowNameModal(true)
        return
      }

      const accessToken = data.accessToken
      const refreshToken = data.refreshToken || null
      const user = data.user

      if (!accessToken || !user) {
        throw new Error("Invalid response from server")
      }

      setAuthData("user", accessToken, user, refreshToken)
      toast.success("Welcome back!")
      navigate("/food/user", { replace: true })
    } catch (err) {
      const status = err?.response?.status
      let msg = err?.response?.data?.message || err?.response?.data?.error || err?.message || "Invalid OTP. Please try again."
      const nameRequired = /name\s+is\s+required.*first[- ]?time|first[- ]?time.*name\s+is\s+required|first[- ]?time\s*sign\s*up/i.test(String(msg))
      if (nameRequired) {
        setPendingVerify({ phone: phoneNumber, otp: otpDigits, fcmToken, platform })
        setShowNameModal(true)
        return
      }
      if (status === 401) {
        if (/deactivat(ed|e)/i.test(String(msg))) {
          msg = "Your account is deactivated. Please contact support."
        } else {
          msg = "Invalid or expired code, or account not active."
        }
      }
      toast.error(msg)
    } finally {
      setLoading(false)
      submitting.current = false
    }
  }

  const handleNameSubmit = async (e) => {
    e.preventDefault()
    if (!newName.trim()) {
      toast.error("Please enter your name")
      return
    }

    try {
      setIsUpdatingName(true)
      if (pendingVerify) {
        const response = await authAPI.verifyOTP(
          pendingVerify.phone,
          pendingVerify.otp,
          "login",
          newName.trim(),
          null,
          "user",
          null,
          null,
          pendingVerify.fcmToken,
          pendingVerify.platform,
        )
        const data = response?.data?.data || response?.data || {}
        const accessToken = data.accessToken
        const refreshToken = data.refreshToken || null
        const user = data.user

        setAuthData("user", accessToken, user, refreshToken)
        setPendingVerify(null)
        toast.success(`Welcome, ${newName.trim()}!`)
        setShowNameModal(false)
        navigate("/food/user", { replace: true })
        return
      }

      await userAPI.updateProfile({ name: newName.trim() })
      const updatedUser = { ...tempAuth.user, name: newName.trim() }
      setAuthData("user", tempAuth.accessToken, updatedUser, tempAuth.refreshToken)

      toast.success(`Welcome, ${newName.trim()}!`)
      setShowNameModal(false)
      navigate("/food/user", { replace: true })
    } catch (err) {
      toast.error("Failed to update name. You can skip this for now or try again.")
      console.error(err)
    } finally {
      setIsUpdatingName(false)
    }
  }

  useEffect(() => {
    if (step !== 2 || resendTimer <= 0) return
    const intervalId = setInterval(() => {
      setResendTimer((prev) => (prev > 0 ? prev - 1 : 0))
    }, 1000)
    return () => clearInterval(intervalId)
  }, [step, resendTimer])

  const floatingAnimation = (delay = 0, duration = 4, yOffset = 8) => ({
    y: [-yOffset, yOffset],
    transition: {
      duration,
      repeat: Infinity,
      repeatType: "reverse",
      ease: "easeInOut",
      delay,
    },
  })

  const renderAuthForm = (isDesktop = false) => (
    <AnimatePresence mode="wait">
      {step === 1 ? (
        <motion.form
          key="step-1"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          onSubmit={handleSendOTP}
          className="w-full flex flex-col items-center"
        >
          {/* Phone Input Pill */}
          <div className="w-full h-[58px] bg-white rounded-full shadow-[0_4px_22px_rgba(0,0,0,0.06)] border border-gray-100/90 px-4 flex items-center transition-all focus-within:shadow-[0_8px_30px_rgba(229,46,46,0.12)] focus-within:border-red-300">
            {/* Country Selector IN ⌄ */}
            <div className="flex items-center gap-1 cursor-pointer select-none">
              <span className="font-bold text-[#111827] text-[15px] tracking-wide">IN</span>
              <ChevronDown className="w-4 h-4 text-gray-500 stroke-[2.2]" />
            </div>

            {/* Vertical Divider */}
            <div className="h-6 w-[1px] bg-gray-200 mx-3 shrink-0" />

            {/* Smartphone Outline Icon */}
            <Smartphone className="w-5 h-5 text-gray-400 mr-2.5 shrink-0 stroke-[1.8]" />

            {/* Prefix & Input */}
            <div className="flex items-center flex-1 min-w-0">
              <span className="font-semibold text-gray-700 text-[15px] mr-1.5 shrink-0">+91</span>
              <input
                type="tel"
                inputMode="numeric"
                pattern="[0-9]*"
                required
                autoFocus
                value={phoneNumber}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, "").slice(0, 10)
                  setPhoneNumber(val)
                  sessionStorage.setItem("draft_phone_login", val)
                }}
                maxLength={10}
                placeholder="9755633314"
                className="w-full bg-transparent border-none outline-none text-[#111827] font-semibold text-[16px] tracking-wider placeholder:text-gray-400 placeholder:font-normal p-0"
              />
            </div>
          </div>

          {/* Send OTP Button */}
          <button
            type="submit"
            disabled={loading}
            className="w-full h-[56px] rounded-full bg-[#E52E2E] hover:bg-[#D92323] text-white font-bold text-[17px] shadow-[0_12px_28px_rgba(229,46,46,0.36)] hover:shadow-[0_16px_34px_rgba(229,46,46,0.46)] hover:brightness-105 active:scale-[0.98] transition-all flex items-center justify-center gap-2 mt-4 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-6 h-6 animate-spin text-white" />
            ) : (
              <>
                <span>Send OTP</span>
                <ArrowRight className="w-5 h-5 stroke-[2.5]" />
              </>
            )}
          </button>

          {/* Terms & Privacy Policy */}
          <p className="text-[12px] sm:text-[13px] text-[#6B7280] font-normal text-center mt-4">
            By continuing, you agree to our{" "}
            <Link
              to="/profile/terms"
              className="text-[#0A4D27] font-bold underline decoration-[#0A4D27]/40 underline-offset-2 hover:text-[#064E3B] transition-colors"
            >
              Terms
            </Link>{" "}and{" "}
            <Link
              to="/profile/privacy"
              className="text-[#0A4D27] font-bold underline decoration-[#0A4D27]/40 underline-offset-2 hover:text-[#064E3B] transition-colors"
            >
              Privacy Policy
            </Link>
          </p>
        </motion.form>
      ) : (
        <motion.form
          key="step-2"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          onSubmit={handleVerifyOTP}
          className="w-full flex flex-col items-center"
        >
          {/* 4 Digit OTP Inputs */}
          <div className="flex justify-between gap-2.5 w-full mb-4">
            {[0, 1, 2, 3].map((index) => (
              <input
                key={index}
                id={`${isDesktop ? "desktop-" : ""}otp-${index}`}
                type="tel"
                inputMode="numeric"
                maxLength={1}
                required
                autoFocus={index === 0}
                value={otp[index] || ""}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, "").slice(-1)
                  const newOtp = otp.split("")
                  newOtp[index] = val || ""
                  const combined = newOtp.join("").slice(0, 4)
                  setOtp(combined)
                  if (index < 3 && val) {
                    document.getElementById(`${isDesktop ? "desktop-" : ""}otp-${index + 1}`)?.focus()
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Backspace") {
                    if (!otp[index] && index > 0) {
                      document.getElementById(`${isDesktop ? "desktop-" : ""}otp-${index - 1}`)?.focus()
                    } else {
                      const newOtp = otp.split("")
                      newOtp[index] = ""
                      setOtp(newOtp.join(""))
                    }
                  }
                }}
                className="w-12 h-14 text-center text-2xl font-bold bg-white border border-gray-200 rounded-2xl shadow-[0_2px_10px_rgba(0,0,0,0.04)] text-[#111827] focus:border-[#E52E2E] focus:ring-2 focus:ring-[#E52E2E]/20 outline-none transition-all"
              />
            ))}
          </div>

          {/* Resend Timer & Button */}
          <div className="flex items-center justify-between w-full text-xs text-gray-500 font-medium px-1 mb-2">
            {resendTimer > 0 ? (
              <span>Resend code in <strong className="text-gray-800">{resendTimer}s</strong></span>
            ) : (
              <button
                type="button"
                onClick={handleResendOTP}
                disabled={loading}
                className="text-[#E52E2E] font-bold hover:underline flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" /> Resend OTP
              </button>
            )}
            <button
              type="button"
              onClick={handleEditNumber}
              className="text-gray-600 hover:text-gray-900 font-medium cursor-pointer"
            >
              Change Number
            </button>
          </div>

          {/* Verify OTP Button */}
          <button
            type="submit"
            disabled={loading || otp.replace(/\D/g, "").length !== 4}
            className="w-full h-[56px] rounded-full bg-[#E52E2E] hover:bg-[#D92323] text-white font-bold text-[17px] shadow-[0_12px_28px_rgba(229,46,46,0.36)] hover:shadow-[0_16px_34px_rgba(229,46,46,0.46)] hover:brightness-105 active:scale-[0.98] transition-all flex items-center justify-center gap-2 mt-3 cursor-pointer disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="w-6 h-6 animate-spin text-white" />
            ) : (
              <>
                <span>Verify & Login</span>
                <CheckCircle2 className="w-5 h-5 stroke-[2.2]" />
              </>
            )}
          </button>
        </motion.form>
      )}
    </AnimatePresence>
  )

  return (
    <div>
      <HungerAuthLayout
        role="user"
        headerImage="/auth-login/user-header.jpg?v=3"
        footerImage="/auth-login/user-footer.jpg?v=3"
        title={step === 1 ? "Login to Hunger" : "Verify OTP"}
        subtitle={step === 1 ? "Continue with your mobile number" : `Code sent to +91 ${phoneNumber}`}
        below={(
          <div className="mt-4 flex justify-center">
            <Link
              to="/user/auth/support"
              className="inline-flex items-center gap-2 rounded-full border border-[#F4D8E1] bg-white px-4 py-2 text-[12px] font-bold text-[#E52E2E] transition-colors hover:bg-red-50"
            >
              <Headphones className="h-4 w-4" />
              Need help? Contact support
            </Link>
          </div>
        )}
      >
        {renderAuthForm(false)}
      </HungerAuthLayout>

      {/* --- New User Name Registration Modal (Shared) --- */}
      <Dialog open={showNameModal} onOpenChange={setShowNameModal}>
        <DialogContent className="sm:max-w-md bg-white rounded-3xl p-6 shadow-2xl border-0">
          <DialogTitle className="text-xl font-extrabold text-[#0A4D27] text-center">
            Welcome to Hunger! 🎉
          </DialogTitle>
          <DialogDescription className="text-center text-gray-600 text-sm mt-1">
            What should we call you? Please enter your name to complete your profile.
          </DialogDescription>
          <form onSubmit={handleNameSubmit} className="space-y-4 mt-4">
            <div className="space-y-1.5">
              <Label htmlFor="user-name" className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                Full Name
              </Label>
              <Input
                id="user-name"
                placeholder="e.g. John Doe"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="h-12 rounded-xl bg-gray-50 border-gray-200 text-gray-900 font-semibold focus:border-[#E52E2E] focus:ring-1 focus:ring-[#E52E2E]"
                autoFocus
                required
              />
            </div>
            <Button
              type="submit"
              disabled={isUpdatingName || !newName.trim()}
              className="w-full h-12 rounded-xl bg-[#E52E2E] hover:bg-[#D92323] text-white font-bold text-base shadow-lg shadow-red-500/30 hover:brightness-105"
            >
              {isUpdatingName ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                "Continue to Hunger"
              )}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
