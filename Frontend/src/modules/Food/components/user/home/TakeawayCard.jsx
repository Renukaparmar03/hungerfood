import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, ShoppingBag, Zap } from "lucide-react";

/**
 * Zomato-style Take Away (self pickup) promo card for Home.
 * Adapts automatically to the user app's light (#7e3866 plum) and dark (#F76208 orange) themes.
 */
export default function TakeawayCard({ className = "mx-4 my-3" }) {
  const reduceMotion = useReducedMotion();

  return (
    <div className={className}>
      <style>{`
        .takeaway-card-shine::after {
          content: "";
          position: absolute;
          inset: 0;
          background: linear-gradient(
            115deg,
            transparent 28%,
            rgba(255, 255, 255, 0.45) 48%,
            transparent 68%
          );
          transform: translateX(-130%);
          animation: takeaway-card-shine 4.2s ease-in-out infinite;
          pointer-events: none;
        }
        .dark .takeaway-card-shine::after {
          background: linear-gradient(
            115deg,
            transparent 28%,
            rgba(255, 255, 255, 0.14) 48%,
            transparent 68%
          );
        }
        @keyframes takeaway-card-shine {
          0%, 58% { transform: translateX(-130%); }
          100% { transform: translateX(130%); }
        }
        .takeaway-cta-shine::after {
          content: "";
          position: absolute;
          inset: 0;
          background: linear-gradient(
            110deg,
            transparent 25%,
            rgba(255, 255, 255, 0.4) 50%,
            transparent 75%
          );
          transform: translateX(-120%);
          animation: takeaway-cta-shine 3.2s ease-in-out infinite;
          pointer-events: none;
        }
        @keyframes takeaway-cta-shine {
          0%, 52% { transform: translateX(-120%); }
          100% { transform: translateX(120%); }
        }
        @media (prefers-reduced-motion: reduce) {
          .takeaway-card-shine::after,
          .takeaway-cta-shine::after {
            animation: none;
          }
        }
      `}</style>

      <motion.div
        initial={reduceMotion ? false : { opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 280, damping: 24 }}
        whileHover={reduceMotion ? undefined : { y: -2, scale: 1.005 }}
        whileTap={reduceMotion ? undefined : { scale: 0.975 }}
        className="group relative"
      >
        <Link
          to="/food/user/takeaway"
          className="takeaway-card-shine relative flex items-center gap-3.5 overflow-hidden rounded-[22px] border border-[#7e3866]/18 bg-gradient-to-br from-[#fdf2f7] via-white to-[#f6e8f0] p-3.5 sm:p-4 shadow-[0_10px_28px_-12px_rgba(126,56,102,0.28)] transition-shadow duration-300 hover:shadow-[0_16px_34px_-10px_rgba(126,56,102,0.38)] dark:border-[#F76208]/30 dark:from-[#21130b] dark:via-[#171412] dark:to-[#1d1108] dark:shadow-[0_12px_32px_-12px_rgba(247,98,8,0.28)] dark:hover:shadow-[0_18px_38px_-10px_rgba(247,98,8,0.42)]"
        >
          {/* Ambient radial glow orbs */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-[#7e3866]/12 blur-2xl transition-opacity duration-500 group-hover:opacity-100 dark:bg-[#F76208]/20"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-12 left-8 h-28 w-28 rounded-full bg-[#a4508a]/10 blur-2xl transition-opacity duration-500 group-hover:opacity-100 dark:bg-[#fb923c]/14"
          />

          {/* Subtle top highlight hairline */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-white/90 to-transparent dark:via-white/20"
          />

          {/* Icon badge with pulse halo */}
          <div className="relative z-10 flex h-12 w-12 sm:h-13 sm:w-13 shrink-0 items-center justify-center">
            {!reduceMotion && (
              <motion.span
                aria-hidden="true"
                animate={{ scale: [1, 1.24, 1], opacity: [0.4, 0, 0.4] }}
                transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
                className="absolute inset-0 rounded-2xl bg-[#7e3866]/35 dark:bg-[#F76208]/40"
              />
            )}
            <motion.span
              animate={reduceMotion ? undefined : { y: [0, -2, 0] }}
              transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
              className="relative flex h-full w-full items-center justify-center rounded-2xl bg-gradient-to-br from-[#7e3866] via-[#6e2f59] to-[#55254b] text-white shadow-[0_8px_18px_-6px_rgba(126,56,102,0.55)] ring-2 ring-white/80 transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-105 dark:from-[#F76208] dark:via-[#f97316] dark:to-[#ea580c] dark:shadow-[0_8px_20px_-6px_rgba(247,98,8,0.65)] dark:ring-[#F76208]/25"
            >
              <ShoppingBag className="h-6 w-6" strokeWidth={2.2} />
            </motion.span>
          </div>

          {/* Text content */}
          <div className="relative z-10 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#7e3866]/10 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-[0.08em] text-[#7e3866] dark:bg-[#F76208]/18 dark:text-[#fb923c]">
                Self Pickup
              </span>
              <span className="inline-flex items-center gap-0.5 rounded-full border border-emerald-200/90 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-400">
                <Zap className="h-2.5 w-2.5 fill-current" />
                No Fee
              </span>
            </div>
            <h3 className="mt-1 truncate text-[16px] sm:text-[17px] font-black leading-tight tracking-tight text-[#2a0e29] dark:text-white">
              Take Away
            </h3>
            <p className="mt-0.5 line-clamp-1 text-[11px] sm:text-xs font-medium text-[#5c3d59] dark:text-gray-300/85">
              Order ahead &amp; pick up fresh from the counter
            </p>
          </div>

          {/* Glossy animated pill CTA */}
          <span className="takeaway-cta-shine relative z-10 inline-flex shrink-0 items-center gap-1 overflow-hidden rounded-full bg-gradient-to-r from-[#7e3866] to-[#55254b] px-3.5 py-2 text-xs font-extrabold text-white shadow-[0_6px_16px_-4px_rgba(126,56,102,0.5)] transition-all duration-300 group-hover:shadow-[0_10px_22px_-4px_rgba(126,56,102,0.65)] dark:from-[#F76208] dark:to-[#ea580c] dark:shadow-[0_6px_18px_-4px_rgba(247,98,8,0.55)] dark:group-hover:shadow-[0_10px_24px_-4px_rgba(247,98,8,0.7)]">
            <span>Order</span>
            <motion.span
              animate={reduceMotion ? undefined : { x: [0, 3, 0] }}
              transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
              className="inline-flex transition-transform duration-300 group-hover:translate-x-0.5"
            >
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.8} />
            </motion.span>
          </span>
        </Link>
      </motion.div>
    </div>
  );
}
