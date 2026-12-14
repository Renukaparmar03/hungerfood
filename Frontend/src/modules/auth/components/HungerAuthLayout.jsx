
/**
 * Shared "Hunger" login shell used by the User, Delivery and Restaurant login pages.
 * Everything (logo, hero art, footer art) is drawn with CSS / inline SVG - no image files.
 */

const VARIANTS = {
  user: {
    line1: "Delicious Food",
    line2: "Delivered Fast",
    sub: "Order from your favorite restaurants anytime!",
  },
  delivery: {
    line1: "Deliver Food",
    line2: "Earn More",
    sub: "Join Hunger and be a delivery partner!",
  },
  restaurant: {
    line1: "Grow Your",
    line2: "Restaurant",
    sub: "Get more orders with Hunger",
  },
}

/* ---------------------------------- Logo ---------------------------------- */
function HungerLogo() {
  return (
    <div className="select-none leading-none">
      <svg width="46" height="34" viewBox="0 0 46 34" className="ml-7 -mb-1">
        <path
          d="M8 28 C2 26 1 17 9 15 C8 7 17 3 23 7 C28 1 40 5 38 14 C45 16 43 27 37 28 Z"
          fill="#fff"
        />
        <rect x="10" y="26" width="26" height="6" rx="2" fill="#fff" />
        <path d="M10 28h26" stroke="#E8408A" strokeWidth="1.2" />
        <path d="M28 12l4-5 2 3" stroke="#E8408A" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      </svg>
      <div
        className="text-white font-black italic text-[34px] tracking-tight"
        style={{ fontFamily: "'Poppins','Outfit',sans-serif", textShadow: "0 2px 0 rgba(0,0,0,0.12)" }}
      >
        Hunger
      </div>
      <svg width="104" height="9" viewBox="0 0 104 9" className="-mt-0.5">
        <path d="M2 6 C30 0 70 0 102 5" stroke="#FF6FB0" strokeWidth="3.5" fill="none" strokeLinecap="round" />
      </svg>
    </div>
  )
}

/* -------------------------------- Hero art -------------------------------- */
function BurgerArt() {
  return (
    <svg viewBox="0 0 200 190" className="w-full h-full">
      <ellipse cx="100" cy="176" rx="80" ry="8" fill="#000" opacity="0.18" />
      {/* bottom bun */}
      <path d="M28 138 H172 C172 160 156 168 138 168 H62 C44 168 28 160 28 138Z" fill="#D9892B" />
      {/* patty */}
      <rect x="20" y="112" width="160" height="30" rx="15" fill="#5A2A17" />
      <rect x="26" y="116" width="148" height="8" rx="4" fill="#7A3B22" opacity="0.7" />
      {/* cheese */}
      <path d="M22 104 H178 L160 128 L142 108 L118 130 L100 108 L78 128 L58 108 L40 126Z" fill="#FFC72C" />
      {/* tomato */}
      <rect x="24" y="92" width="152" height="14" rx="7" fill="#E5322D" />
      {/* lettuce */}
      <path
        d="M16 92 q10 -14 20 0 q10 -14 20 0 q10 -14 20 0 q10 -14 20 0 q10 -14 20 0 q10 -14 20 0 q10 -14 20 0 q10 -14 20 0 q10 -14 14 0 V98 H16Z"
        fill="#5DB33A"
      />
      {/* top bun */}
      <path d="M22 90 C22 42 60 22 100 22 C140 22 178 42 178 90Z" fill="#E8A33D" />
      <path d="M40 80 C46 52 70 38 100 36" stroke="#F6C46A" strokeWidth="6" strokeLinecap="round" fill="none" opacity="0.7" />
      {[[70, 50], [100, 42], [130, 52], [85, 68], [118, 70], [58, 72], [145, 72]].map(([x, y], i) => (
        <ellipse key={i} cx={x} cy={y} rx="6" ry="3.2" fill="#FFF1C7" transform={`rotate(${i * 25} ${x} ${y})`} />
      ))}
    </svg>
  )
}

function RiderArt() {
  return (
    <svg viewBox="0 0 200 230" className="w-full h-full">
      {/* delivery bag */}
      <rect x="86" y="92" width="104" height="112" rx="16" fill="#C9185F" />
      <rect x="86" y="92" width="104" height="28" rx="14" fill="#A80F4E" />
      <rect x="98" y="132" width="80" height="58" rx="10" fill="#E0357A" />
      <text x="138" y="158" textAnchor="middle" fontSize="19" fontWeight="900" fontStyle="italic" fill="#fff">Hunger</text>
      <path d="M110 166 q28 -8 56 0" stroke="#FF9CC7" strokeWidth="3" fill="none" strokeLinecap="round" />
      {/* body */}
      <path d="M12 232 C6 150 24 104 66 94 L96 98 C110 130 106 190 102 232Z" fill="#E0357A" />
      <path d="M38 232 C34 170 42 130 66 112" stroke="#B80E4C" strokeWidth="3" fill="none" opacity="0.5" />
      {/* neck + head */}
      <rect x="52" y="70" width="22" height="30" rx="8" fill="#B8754B" />
      <ellipse cx="64" cy="56" rx="26" ry="28" fill="#C8845A" />
      {/* cap */}
      <path d="M36 50 C36 22 54 12 70 14 C88 16 96 30 94 48 Z" fill="#E0357A" />
      <path d="M30 52 q28 -10 66 2 q-4 10 -20 8 q-26 -6 -46 -10Z" fill="#B80E4C" />
      {/* hat logo */}
      <circle cx="68" cy="32" r="6" fill="#fff" />
    </svg>
  )
}

function StoreArt() {
  return (
    <svg viewBox="0 0 220 200" className="w-full h-full">
      {/* sign */}
      <g transform="rotate(-6 110 30)">
        <rect x="30" y="12" width="168" height="34" rx="6" fill="#3A0A20" stroke="#C98A3E" strokeWidth="3" />
        <text x="114" y="36" textAnchor="middle" fontSize="19" fontStyle="italic" fontWeight="700" fill="#FFC773">Restaurant</text>
      </g>
      {/* building */}
      <rect x="34" y="70" width="156" height="120" rx="4" fill="#5A1233" />
      {/* awning */}
      <path d="M26 72 H198 L206 112 H18Z" fill="#E0357A" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <path key={i} d={`M${26 + i * 21.5} 72 h10.75 l-1.5 40 h-10.75Z`} fill="#FFD3E6" opacity="0.85" />
      ))}
      <path d="M18 112 q10 12 20 0 q10 12 20 0 q10 12 20 0 q10 12 20 0 q10 12 20 0 q10 12 20 0 q10 12 20 0 q10 12 20 0 l0 -2 H18Z" fill="#E0357A" />
      {/* windows */}
      <rect x="50" y="128" width="46" height="48" rx="4" fill="#FFB74A" />
      <rect x="128" y="128" width="46" height="48" rx="4" fill="#FFB74A" />
      <path d="M73 128v48M50 152h46M151 128v48M128 152h46" stroke="#5A1233" strokeWidth="3" />
      {/* plant */}
      <rect x="14" y="170" width="22" height="22" rx="3" fill="#7A3A1F" />
      <path d="M25 170 q-16 -18 -8 -32 q10 8 8 32 q4 -24 16 -28 q4 14 -16 28Z" fill="#3F9D4A" />
    </svg>
  )
}

/* -------------------------------- Footer art ------------------------------- */
function Skyline({ fill }) {
  return (
    <g fill={fill}>
      <rect x="20" y="96" width="26" height="54" />
      <rect x="50" y="78" width="22" height="72" />
      <rect x="76" y="100" width="30" height="50" />
      <rect x="110" y="86" width="18" height="64" />
      <path d="M270 150 V84 L286 70 L302 84 V150Z" />
      <rect x="306" y="98" width="26" height="52" />
      <rect x="336" y="82" width="24" height="68" />
    </g>
  )
}

function FooterArt({ role }) {
  return (
    <svg viewBox="0 0 400 150" preserveAspectRatio="xMidYMax slice" className="w-full h-full block">
      <defs>
        <linearGradient id="hfBg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F26AA5" />
          <stop offset="1" stopColor="#B80E4C" />
        </linearGradient>
      </defs>
      <path d="M0 40 C90 10 160 70 250 40 C320 18 370 30 400 44 V150 H0Z" fill="#F8A6C8" opacity="0.7" />
      <path d="M0 70 C80 40 170 100 260 66 C330 42 370 56 400 64 V150 H0Z" fill="url(#hfBg)" />
      {role !== "restaurant" && <Skyline fill="#8E0B3C" />}

      {role === "user" && (
        <g>
          <ellipse cx="205" cy="148" rx="60" ry="5" fill="#000" opacity="0.2" />
          <path d="M160 72 H250 L254 148 H156Z" fill="#D49A5E" />
          <path d="M160 72 H250 L254 86 H156Z" fill="#B97F45" />
          <path d="M185 72 q0 -22 20 -22 q20 0 20 22" stroke="#8A5A2B" strokeWidth="4" fill="none" />
          <rect x="182" y="96" width="46" height="34" rx="6" fill="#C9185F" />
          <text x="205" y="118" textAnchor="middle" fontSize="12" fontWeight="900" fontStyle="italic" fill="#fff">Hunger</text>
          {/* food bowl */}
          <path d="M44 130 h70 c-2 16 -14 20 -35 20 s-33 -4 -35 -20Z" fill="#FFF3F8" />
          <path d="M50 130 q10 -18 28 -12 q18 -10 32 12Z" fill="#F0A93B" />
          <circle cx="64" cy="124" r="5" fill="#D6402B" />
          <circle cx="92" cy="122" r="5" fill="#5DB33A" />
          {/* pin */}
          <path d="M352 96 a14 14 0 1 1 28 0 c0 14 -14 28 -14 28 s-14 -14 -14 -28Z" fill="#E0357A" />
          <circle cx="366" cy="96" r="5" fill="#fff" />
        </g>
      )}

      {role === "delivery" && (
        <g>
          <path d="M60 128 H150 M84 138 H170 M40 118 H110" stroke="#fff" strokeOpacity="0.35" strokeWidth="3" strokeLinecap="round" />
          <circle cx="232" cy="136" r="15" fill="#3A0A20" />
          <circle cx="232" cy="136" r="6" fill="#B80E4C" />
          <circle cx="318" cy="136" r="15" fill="#3A0A20" />
          <circle cx="318" cy="136" r="6" fill="#B80E4C" />
          <path d="M232 136 L262 108 H300 L318 136" stroke="#E0357A" strokeWidth="7" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="236" y="84" width="34" height="30" rx="5" fill="#E0357A" />
          <rect x="236" y="84" width="34" height="8" rx="4" fill="#A80F4E" />
          <circle cx="288" cy="78" r="8" fill="#C8845A" />
          <path d="M282 72 q6 -10 14 -2" fill="#E0357A" />
          <path d="M282 88 l10 22 h-22Z" fill="#E0357A" />
          <path d="M296 108 l14 0" stroke="#3A0A20" strokeWidth="5" strokeLinecap="round" />
        </g>
      )}

      {role === "restaurant" && (
        <g>
          {/* plants */}
          <path d="M16 150 q-6 -40 10 -62 q16 22 8 62Z" fill="#2E7D3A" />
          <path d="M376 150 q-8 -34 6 -56 q14 24 8 56Z" fill="#2E7D3A" />
          {/* table */}
          <path d="M70 108 H330 L346 126 H54Z" fill="#7A1740" />
          <rect x="80" y="126" width="10" height="24" fill="#5A1233" />
          <rect x="310" y="126" width="10" height="24" fill="#5A1233" />
          {/* plates */}
          <ellipse cx="140" cy="106" rx="30" ry="6" fill="#FFF3F8" />
          <ellipse cx="270" cy="106" rx="30" ry="6" fill="#FFF3F8" />
          {/* glasses */}
          <g fill="none" stroke="#fff" strokeWidth="2">
            <path d="M184 62 h22 q0 24 -11 26 q-11 -2 -11 -26Z" />
            <path d="M195 88 v16 M187 104 h16" />
            <path d="M216 62 h22 q0 24 -11 26 q-11 -2 -11 -26Z" />
            <path d="M227 88 v16 M219 104 h16" />
          </g>
          <path d="M186 72 h18 q-1 14 -9 15 q-8 -1 -9 -15Z" fill="#F2B8D2" opacity="0.8" />
          {/* chairs */}
          <rect x="40" y="70" width="34" height="46" rx="8" fill="#9B1B4B" />
          <rect x="326" y="70" width="34" height="46" rx="8" fill="#9B1B4B" />
        </g>
      )}
    </svg>
  )
}

/* -------------------------------- Layout ---------------------------------- */
export default function HungerAuthLayout({ role = "user", title, subtitle, children, below, headerImage, footerImage }) {
  const v = VARIANTS[role]
  const Hero = role === "user" ? BurgerArt : role === "delivery" ? RiderArt : StoreArt
  const heroBox =
    role === "user"
      ? "right-1 top-[96px] w-[190px] h-[180px]"
      : role === "delivery"
        ? "right-0 top-[74px] w-[180px] h-[215px]"
        : "right-1 top-[84px] w-[200px] h-[185px]"

  return (
    <div className="min-h-screen bg-[#FBE4EE] flex justify-center font-['Poppins',sans-serif]">
      <div className="w-full max-w-[430px] min-h-screen relative flex flex-col overflow-hidden bg-[#FDEFF4] sm:shadow-[0_20px_60px_rgba(122,15,58,0.25)]">
        {/* Header (photo header when provided) */}
        {headerImage ? (
          <div className="relative w-full shrink-0">
            <img src={headerImage} alt="Hunger" className="w-full h-auto block select-none pointer-events-none" />
          </div>
        ) : (
        <div
          className="relative h-[300px] shrink-0"
          style={{ background: "linear-gradient(155deg,#6E0C35 0%,#A8104F 50%,#E8408A 100%)" }}
        >
          <div className="absolute -top-16 -left-10 w-56 h-56 rounded-full bg-white/5" />
          <div className="absolute top-24 -right-16 w-64 h-64 rounded-full bg-white/10" />
          <div className="absolute top-5 left-5 z-20">
            <HungerLogo />
          </div>
          <div className={`absolute ${heroBox} pointer-events-none`}>
            <Hero />
          </div>
          <div className="absolute left-6 top-[128px] z-10 max-w-[200px] text-white">
            <h1 className="text-[27px] font-extrabold leading-[1.12] tracking-tight">{v.line1}</h1>
            <h1 className="text-[27px] font-extrabold leading-[1.12] tracking-tight text-[#FF7DB5]">{v.line2}</h1>
            <p className="text-[13px] font-medium leading-snug mt-2 text-white/90 max-w-[170px]">{v.sub}</p>
          </div>
        </div>

        )}

        {/* Card */}
        <div className={`relative z-10 ${headerImage ? "-mt-6" : "-mt-14"} mx-0 rounded-t-[36px] bg-gradient-to-b from-white to-[#FDEFF4] px-6 pt-7 pb-6 shadow-[0_-10px_30px_rgba(122,15,58,0.12)]`}>
          <div className="text-center mb-5">
            <h2 className="text-[21px] font-extrabold text-[#5B0F2E] leading-tight">{title}</h2>
            <p className="text-[13.5px] text-[#6B5A63] font-medium mt-1">{subtitle}</p>
          </div>
          {children}
          {below}
        </div>

        {/* Footer art */}
        {footerImage ? (
          <img src={footerImage} alt="" className="mt-auto w-full h-auto block pointer-events-none select-none" />
        ) : (
          <div className="mt-auto h-[130px] w-full pointer-events-none select-none -mt-1">
            <FooterArt role={role} />
          </div>
        )}
      </div>
    </div>
  )
}

/* Shared pieces so every login page has an identical form look */
export const hungerInputWrap =
  "w-full h-[54px] bg-white rounded-full shadow-[0_4px_20px_rgba(201,24,95,0.10)] border border-pink-100 px-4 flex items-center transition-all focus-within:border-[#C9185F]/60"
export const hungerButton =
  "w-full h-[54px] rounded-full bg-gradient-to-r from-[#D01257] to-[#A80F4E] text-white font-bold text-[16px] shadow-[0_12px_26px_rgba(168,15,78,0.35)] hover:brightness-105 active:scale-[0.98] disabled:opacity-60 disabled:shadow-none transition-all flex items-center justify-center gap-2 mt-4 cursor-pointer"
