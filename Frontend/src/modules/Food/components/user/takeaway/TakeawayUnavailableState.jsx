import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeft, RefreshCw, Search } from "lucide-react";
import AnimatedPage from "@food/components/user/AnimatedPage";

/**
 * Clean vector storefront illustration styled after the pastel wave empty state.
 * Uses CSS colors that harmonize with the app's plum/berry light theme and orange dark theme.
 */
export function TakeawayEmptyIllustration({ className = "w-64 sm:w-72 h-auto" }) {
  return (
    <motion.svg
      initial={{ opacity: 0, scale: 0.92, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 240, damping: 22 }}
      viewBox="0 0 320 220"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Floating clouds */}
      <motion.path
        animate={{ x: [0, 4, 0] }}
        transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
        d="M58 68c0-9 7.5-16.5 16.5-16.5 3.3 0 6.4 1 9 2.7C86.7 45 95.3 39 105.5 39c13.3 0 24 10.7 24 24 0 .7 0 1.4-.1 2.1 5.6 1.5 9.6 6.6 9.6 12.6 0 7.2-5.8 13-13 13H69c-6.1 0-11-4.9-11-11 0-4.9 3.2-9 7.6-10.4-.4-0.4-.6-.8-.6-1.3z"
        className="fill-[#f9dce9] dark:fill-[#F76208]/12"
      />
      <motion.path
        animate={{ x: [0, -4, 0] }}
        transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
        d="M214 114c0-5.8 4.7-10.5 10.5-10.5 2 0 3.9.6 5.5 1.6 2.2-5.3 7.5-9.1 13.7-9.1 8.2 0 14.8 6.6 14.8 14.8 0 .5 0 1-.1 1.4 3.4 1 5.9 4.2 5.9 7.9 0 4.6-3.7 8.3-8.3 8.3h-35c-3.9 0-7-3.1-7-7 0-2.9 1.7-5.4 4.2-6.5-.2-.3-.2-.6-.2-.9z"
        className="fill-[#f9dce9] dark:fill-[#F76208]/10"
      />

      {/* Top-right accent rays */}
      <g className="stroke-[#c83276] dark:stroke-[#F76208]" strokeWidth="4.5" strokeLinecap="round">
        <line x1="226" y1="52" x2="233" y2="38" />
        <line x1="238" y1="62" x2="251" y2="54" />
        <line x1="242" y1="77" x2="256" y2="78" />
      </g>

      {/* Left & right bushes */}
      <path
        d="M42 184c-2-12 4-23 15-26 3 7 4 14 2 21 3-11 10-20 20-23 6 10 6 22 2 28H42z"
        className="fill-[#f4cde0] dark:fill-[#F76208]/18"
      />
      <path
        d="M238 184c-3-8-2-18 4-26 8 3 14 10 16 19 2-7 8-12 15-13 5 7 5 14 2 20h-37z"
        className="fill-[#f4cde0] dark:fill-[#F76208]/18"
      />

      {/* Storefront body */}
      <rect
        x="82"
        y="108"
        width="156"
        height="76"
        rx="8"
        className="fill-[#fbe4ef] dark:fill-[#261a14]"
      />
      {/* Inner shading */}
      <rect
        x="82"
        y="108"
        width="156"
        height="16"
        className="fill-[#f2b9d4]/70 dark:fill-[#F76208]/15"
      />

      {/* Door */}
      <rect
        x="104"
        y="134"
        width="36"
        height="50"
        rx="5"
        className="fill-[#d8508c] dark:fill-[#ea580c]"
      />
      <rect
        x="110"
        y="140"
        width="24"
        height="44"
        rx="3"
        className="fill-[#e67aaa]/55 dark:fill-[#fb923c]/30"
      />

      {/* Awning roof base */}
      <path
        d="M90 78h140c6 0 11 4 13 9l9 25H68l9-25c2-5 7-9 13-9z"
        className="fill-[#fce0ed] dark:fill-[#332018]"
      />

      {/* Alternating awning stripes */}
      <path d="M90 78h20l-9 34H68l9-25c2-5 7-9 13-9z" className="fill-[#d84083] dark:fill-[#F76208]" />
      <path d="M134 78h22l-4 34h-26l8-34z" className="fill-[#d84083] dark:fill-[#F76208]" />
      <path d="M178 78h22l8 34h-26l-4-34z" className="fill-[#d84083] dark:fill-[#F76208]" />
      <path d="M222 78h8c6 0 11 4 13 9l9 25h-21l-9-34z" className="fill-[#d84083] dark:fill-[#F76208]" />

      {/* Awning scalloped bottom */}
      <circle cx="81" cy="112" r="13" className="fill-[#d84083] dark:fill-[#F76208]" />
      <circle cx="107" cy="112" r="13" className="fill-[#fce0ed] dark:fill-[#332018]" />
      <circle cx="133" cy="112" r="13" className="fill-[#d84083] dark:fill-[#F76208]" />
      <circle cx="160" cy="112" r="13" className="fill-[#fce0ed] dark:fill-[#332018]" />
      <circle cx="187" cy="112" r="13" className="fill-[#d84083] dark:fill-[#F76208]" />
      <circle cx="213" cy="112" r="13" className="fill-[#fce0ed] dark:fill-[#332018]" />
      <circle cx="239" cy="112" r="13" className="fill-[#d84083] dark:fill-[#F76208]" />

      {/* Hanging fork & spoon sign */}
      <motion.g
        style={{ transformOrigin: "184px 128px" }}
        animate={{ rotate: [-2.5, 2.5, -2.5] }}
        transition={{ duration: 3.4, repeat: Infinity, ease: "easeInOut" }}
      >
        <path
          d="M167 136l17-12 17 12"
          className="stroke-[#b01d63] dark:stroke-[#fb923c]"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <g transform="rotate(-7 184 156)">
          <rect
            x="156"
            y="136"
            width="56"
            height="42"
            rx="7"
            className="fill-white dark:fill-[#1a1a1a]"
            style={{ filter: "drop-shadow(0px 6px 10px rgba(194,24,91,0.16))" }}
          />
          {/* Crossed fork & spoon */}
          <g className="stroke-[#c2185b] dark:stroke-[#F76208] fill-[#c2185b] dark:fill-[#F76208]">
            <line x1="173" y1="146" x2="195" y2="168" strokeWidth="3.2" strokeLinecap="round" />
            <line x1="170" y1="149" x2="175" y2="144" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="173" y1="152" x2="178" y2="147" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="194" y1="148" x2="173" y2="168" strokeWidth="3.2" strokeLinecap="round" />
            <ellipse cx="195" cy="147" rx="4.5" ry="6" transform="rotate(42 195 147)" stroke="none" />
          </g>
        </g>
      </motion.g>

      {/* Base plinth & ground shadow line */}
      <rect
        x="72"
        y="181"
        width="176"
        height="7"
        rx="3.5"
        className="fill-[#d14d88] dark:fill-[#ea580c]"
      />
      <line
        x1="40"
        y1="188"
        x2="280"
        y2="188"
        className="stroke-[#f2c9db] dark:stroke-zinc-800"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </motion.svg>
  );
}

/**
 * Pastel wave empty/unavailable page matching the clean mobile app design.
 */
export default function TakeawayUnavailableState({ error = "", onRetry }) {
  const navigate = useNavigate();
  const isUnavailable = !error || /not offering take away|not found/i.test(error);

  const handleRetry = () => {
    if (typeof onRetry === "function") onRetry();
    else window.location.reload();
  };

  return (
    <AnimatedPage className="relative min-h-screen overflow-hidden bg-[#fffafd] dark:bg-[#0a0a0a] flex flex-col">
      {/* Top soft decorative waves */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 240"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-x-0 top-0 h-44 sm:h-52 w-full"
      >
        <path
          d="M0,0 L1440,0 L1440,120 C1220,210 980,75 720,145 C460,215 210,120 0,185 Z"
          className="fill-[#fde8f1] dark:fill-[#F76208]/10"
        />
        <path
          d="M0,0 L1440,0 L1440,70 C1180,145 960,25 690,90 C420,155 180,70 0,130 Z"
          className="fill-[#fad4e5]/75 dark:fill-[#F76208]/8"
        />
      </svg>

      {/* Bottom soft decorative waves */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 200"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-32 sm:h-40 w-full"
      >
        <path
          d="M0,120 C280,45 580,190 920,105 C1150,45 1320,85 1440,65 L1440,200 L0,200 Z"
          className="fill-[#fde8f1] dark:fill-[#F76208]/10"
        />
        <path
          d="M0,155 C320,95 620,205 980,135 C1200,90 1350,115 1440,105 L1440,200 L0,200 Z"
          className="fill-[#fad4e5]/70 dark:fill-[#F76208]/8"
        />
      </svg>

      {/* Minimal Top Bar */}
      <header className="relative z-10 w-full max-w-5xl mx-auto px-4 pt-4 sm:pt-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => navigate("/food/user/takeaway", { replace: true })}
            aria-label="Back to Take Away"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/85 dark:bg-zinc-900/90 text-[#9c1c57] dark:text-[#F76208] shadow-[0_4px_14px_rgba(156,28,87,0.12)] backdrop-blur-sm transition hover:bg-white active:scale-90"
          >
            <ArrowLeft className="h-5 w-5" strokeWidth={2.4} />
          </button>
          <h1 className="truncate text-lg sm:text-xl font-extrabold tracking-tight text-[#1f1a24] dark:text-white">
            Take Away
          </h1>
        </div>

        <Link
          to="/food/user/takeaway"
          replace
          aria-label="Browse restaurants"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/85 dark:bg-zinc-900/90 text-[#9c1c57] dark:text-[#F76208] shadow-[0_4px_14px_rgba(156,28,87,0.12)] backdrop-blur-sm transition hover:bg-white active:scale-90"
        >
          <Search className="h-4.5 w-4.5" strokeWidth={2.4} />
        </Link>
      </header>

      {/* Centered Illustration + Heading + Action */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 py-10 text-center">
        <TakeawayEmptyIllustration className="w-60 sm:w-72 h-auto" />

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.08 }}
          className="mt-4 max-w-sm"
        >
          <h2 className="text-2xl sm:text-[28px] font-black tracking-tight text-[#1f1a24] dark:text-white leading-tight">
            {isUnavailable ? (
              <>
                No Restaurant{" "}
                <span className="text-[#c2185b] dark:text-[#F76208]">Available!</span>
              </>
            ) : (
              <>
                Couldn&apos;t Load{" "}
                <span className="text-[#c2185b] dark:text-[#F76208]">Menu!</span>
              </>
            )}
          </h2>

          <p className="mt-2.5 text-sm sm:text-[15px] leading-relaxed text-[#6b6572] dark:text-gray-400">
            {isUnavailable
              ? "This restaurant isn't open for self pickup right now. We're adding more spots near you soon."
              : error || "Something went wrong while loading this menu. Please try again."}
          </p>

          <button
            type="button"
            onClick={handleRetry}
            className="mt-7 inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#c2185b] to-[#a31452] dark:from-[#F76208] dark:to-[#ea580c] px-8 py-3.5 text-sm sm:text-[15px] font-bold text-white shadow-[0_10px_24px_-6px_rgba(194,24,91,0.48)] dark:shadow-[0_10px_24px_-6px_rgba(247,98,8,0.45)] transition hover:brightness-105 active:scale-95"
          >
            <RefreshCw className="h-4.5 w-4.5" strokeWidth={2.4} />
            Try Again
          </button>

          <div className="mt-4">
            <Link
              to="/food/user/takeaway"
              replace
              className="text-xs sm:text-sm font-bold text-[#a31452] dark:text-[#fb923c] hover:underline"
            >
              Browse Take Away Restaurants
            </Link>
          </div>
        </motion.div>
      </main>
    </AnimatedPage>
  );
}
