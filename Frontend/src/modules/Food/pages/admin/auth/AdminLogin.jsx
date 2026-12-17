import { useState, useRef } from "react"
import { useNavigate, Link } from "react-router-dom"
import { motion } from "framer-motion"
import { adminAPI } from "@food/api"
import { setAuthData } from "@food/utils/auth"
import { ShieldCheck, Network, ArrowRight, Loader2, Mail, Lock, Eye, EyeOff, ShieldQuestion } from "lucide-react"
import logoNew from "@/assets/hunger-logo.png"
import { toast } from "sonner"

const fieldClass =
  "block w-full h-14 pl-13 pr-5 bg-pink-50/60 text-slate-900 border border-pink-200 rounded-xl outline-none transition " +
  "placeholder:text-slate-400 focus:bg-white focus:border-pink-500 focus:ring-4 focus:ring-pink-500/20"

export default function AdminLogin() {
  const navigate = useNavigate()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const submitting = useRef(false)

  const handleLogin = async (e) => {
    e.preventDefault()
    if (!email || !password) {
      toast.error("Please fill in all fields")
      return
    }
    if (submitting.current) return
    submitting.current = true
    setLoading(true)

    try {
      const response = await adminAPI.login(email.trim(), password)
      const data = response?.data?.data || response?.data || {}

      const accessToken = data.accessToken
      const adminUser = data.user || data.admin
      const refreshToken = data.refreshToken ?? null

      if (!accessToken || !adminUser || !refreshToken) {
        throw new Error("Invalid response from server")
      }

      setAuthData("admin", accessToken, adminUser, refreshToken)
      toast.success("Welcome, Administrator")
      navigate("/admin/food", { replace: true })
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || "Login failed. Check your credentials."
      toast.error(msg)
    } finally {
      setLoading(false)
      submitting.current = false
    }
  }

  return (
    <div className="min-h-dvh relative flex flex-col overflow-hidden bg-linear-to-br from-white via-pink-50 to-pink-100 font-['Poppins']">
      {/* Background glows */}
      <div className="pointer-events-none absolute -top-40 -left-40 w-[520px] h-[520px] rounded-full bg-pink-400/30 blur-[140px]" />
      <div className="pointer-events-none absolute -bottom-48 -right-32 w-[560px] h-[560px] rounded-full bg-rose-300/40 blur-[150px]" />
      <div className="pointer-events-none absolute inset-0 opacity-[0.12] [background-image:radial-gradient(#ec4899_1px,transparent_1px)] [background-size:26px_26px]" />

      <div className="absolute top-5 right-5 z-20">
        <Link
          to="/user/auth/support"
          className="flex items-center gap-2 px-4 py-2 rounded-full bg-white border border-pink-200 shadow-sm text-sm font-semibold text-pink-700 hover:bg-pink-50 hover:text-pink-800 transition"
        >
          <ShieldQuestion className="w-4 h-4" />
          Support
        </Link>
      </div>

      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 py-10 [@media(max-height:860px)]:py-5">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="w-full max-w-130 lg:max-w-6xl flex flex-col lg:flex-row items-center lg:gap-16 xl:gap-24"
        >
          {/* Left: logo */}
          <div className="flex flex-col items-center lg:flex-1">
            <img
              src={logoNew}
              alt="Hunger"
              className="w-36 h-36 sm:w-44 sm:h-44 lg:w-80 lg:h-80 xl:w-104 xl:h-104 [@media(max-height:860px)]:w-28 [@media(max-height:860px)]:h-28 lg:[@media(max-height:860px)]:w-72 lg:[@media(max-height:860px)]:h-72 rounded-[28px] lg:rounded-[44px] object-cover select-none shadow-[0_0_80px_-8px_rgba(236,72,153,0.7)]"
            />
            <p className="mt-4 mb-5 lg:mt-8 lg:mb-0 [@media(max-height:860px)]:mb-3 text-[12px] sm:text-sm lg:text-base font-semibold text-pink-700/80 uppercase tracking-[0.55em] pl-[0.55em]">
              Admin Panel
            </p>
          </div>

          {/* Right: form */}
          <div className="w-full max-w-130 flex flex-col items-center lg:flex-1">
          {/* Login card */}
          <div className="w-full bg-white rounded-[28px] px-6 py-8 sm:px-12 sm:py-10 [@media(max-height:860px)]:py-7 border border-pink-100 shadow-[0_30px_80px_-20px_rgba(236,72,153,0.3)]">
            <h1 className="text-3xl sm:text-[34px] font-extrabold tracking-tight text-slate-900 leading-tight">Admin Entry</h1>
            <div className="h-1 w-14 bg-linear-to-r from-pink-500 to-fuchsia-600 rounded-full mt-3 mb-4" />
            <p className="text-base text-slate-500 leading-relaxed">
              Authorized access only. Please sign in to continue.
            </p>

            <form onSubmit={handleLogin} className="mt-8 space-y-6 [@media(max-height:860px)]:mt-5 [@media(max-height:860px)]:space-y-4">
              <div>
                <label htmlFor="admin-email" className="block mb-2.5 text-xs sm:text-[13px] font-bold text-pink-700 uppercase tracking-[0.18em]">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-pink-400" />
                  <input
                    id="admin-email"
                    type="email"
                    required
                    autoFocus
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={fieldClass}
                    placeholder="admin@hunger.com"
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center mb-2.5">
                  <label htmlFor="admin-password" className="text-xs sm:text-[13px] font-bold text-pink-700 uppercase tracking-[0.18em]">
                    Password
                  </label>
                  <Link to="/admin/forgot-password" className="text-xs sm:text-[13px] font-bold text-pink-600 hover:text-pink-700 uppercase tracking-[0.12em]">
                    Forgot?
                  </Link>
                </div>
                <div className="relative">
                  <Lock className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-pink-400" />
                  <input
                    id="admin-password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={`${fieldClass} pr-14`}
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-4 top-1/2 -translate-y-1/2 p-1 text-pink-400 hover:text-pink-700 transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="group w-full h-16 mt-2 flex items-center justify-center gap-3 rounded-xl bg-linear-to-r from-pink-600 to-fuchsia-700 text-white text-lg sm:text-xl font-bold shadow-[0_14px_36px_-10px_rgba(236,72,153,0.8)] hover:brightness-110 active:scale-[0.99] transition disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="w-6 h-6 animate-spin" />
                ) : (
                  <>
                    <span>Enter Dashboard</span>
                    <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Footer badges */}
          <div className="mt-8 [@media(max-height:860px)]:mt-5 flex items-center justify-center gap-5 sm:gap-9 text-pink-700/70">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5" />
              <span className="text-xs sm:text-[13px] font-medium uppercase tracking-[0.15em]">Secure Access</span>
            </div>
            <div className="h-7 w-px bg-pink-300" />
            <div className="flex items-center gap-2.5">
              <Network className="w-5 h-5" />
              <span className="text-xs sm:text-[13px] font-medium uppercase tracking-[0.15em]">Admin Control</span>
            </div>
          </div>
          </div>
        </motion.div>
      </div>
    </div>
  )
}
