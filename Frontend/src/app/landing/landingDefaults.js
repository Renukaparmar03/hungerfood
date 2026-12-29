/**
 * Starting content of the landing page. The page and the admin form (Hero Banner Management >
 * Brand Landing Page) both read it from here, so the admin always sees what the page shows.
 */
const DEFAULT_CONTENT = {
  // One per dish, in this order: burger, paneer tikka, pizza, momos, biryani. {price} is the budget limit.
  chapters: [
    { title: "Every kitchen near you", text: "Browse the restaurants that deliver to your address, or search for the exact dish you want. Open any menu to see photos, prices and ratings before you decide, then add everything to one cart and order in a few taps." },
    { title: "Go veg with one switch", text: "Turn on Veg Mode and the app shows you vegetarian food only. You can see veg dishes from every restaurant, or keep it strict and see pure veg restaurants alone. Switch it off whenever you like." },
    { title: "Watch it on its way", text: "Follow your rider on the live map, and share the tracking link with whoever is opening the door. You can see when the restaurant accepts your order, when the food is picked up and how close it is, so there is no need to keep calling." },
    { title: "Good food under ₹{price}", text: "A full section of dishes that stay inside a small budget. Snacks, quick lunches and late cravings are all in one place, so you can eat well without checking every menu for the price." },
    { title: "Eat out or pick it up", text: "Not a delivery day? Book a table at a restaurant, or order ahead and collect it yourself. Pick the date, time and number of guests for your table, or choose takeaway and skip the wait at the counter." },
  ],
  dishes: ["Biryani", "Momos", "Pizza", "Dosa", "Paneer tikka", "Burger", "Chole bhature", "Rolls", "Thali", "Noodles", "Gulab jamun", "Cold coffee"],
  stepsTitle: "From craving to doorstep",
  steps: [
    { title: "Set your address", text: "Tell the app where you are, and it lists the restaurants that deliver there." },
    { title: "Pick your food", text: "Open a menu, add what you like and apply a coupon if you have one." },
    { title: "Pay your way", text: "Pay online, from your Hunger wallet, or in cash when the food arrives." },
    { title: "Track and eat", text: "Follow the rider on the map until your order is at the door." },
  ],
  featuresTitle: "Small things that make it easier",
  features: [
    { title: "Schedule an order", text: "Choose a date and time, and the food is prepared for then." },
    { title: "Hunger wallet", text: "Keep a balance in the app and pay for your next order in one tap." },
    { title: "Coupons and offers", text: "See the coupons that work on your cart before you pay." },
    { title: "Refer and earn", text: "Invite your friends and earn when they join." },
    { title: "Collections and favourites", text: "Save the restaurants and dishes you go back to." },
    { title: "Help on every order", text: "Something missing or wrong? Report it from the order itself." },
  ],
  spreadTitle: "Whatever you’re hungry for",
  spreadText: "Burgers, biryani, momos, pizza and more, all in one app. Order for yourself, for the family or for the whole office, from the places you already love and a few you have not tried yet.",
  appsTitle: "Ordered, cooked, delivered",
  restaurantsTitle: "Popular on Hunger",
  faqTitle: "Questions people ask",
  faqs: [
    { title: "How do I place an order?", text: "Download the app, set your address, pick a restaurant and add dishes to your cart. Then choose how to pay and confirm." },
    { title: "How can I pay?", text: "You can pay online, from your Hunger wallet, or in cash on delivery. The cart shows the options available for your order." },
    { title: "Can I order for later?", text: "Yes. Choose a date and time in the cart, and the restaurant prepares your order for that slot." },
    { title: "Can I see where my order is?", text: "Yes. Every delivery has a live map, and you can share the tracking link with someone else." },
    { title: "What if something is wrong with my order?", text: "Open the order in the app and report the problem. Our support team looks into it." },
    { title: "How do I add my restaurant?", text: "Send us your details from the “Add your restaurant” page. Our onboarding team calls you to set it up." },
    { title: "How do I deliver with Hunger?", text: "Fill in the form on the rider page. Our team calls you to complete your onboarding." },
  ],
}

/** Saved content on top of the defaults. An empty list is a choice: it hides that section. */
export function landingContentOf(saved) {
  const content = {}
  Object.entries(DEFAULT_CONTENT).forEach(([key, fallback]) => {
    const value = saved?.[key]
    if (Array.isArray(fallback)) content[key] = Array.isArray(value) ? value : fallback
    else content[key] = typeof value === "string" ? value : fallback
  })
  // The five dishes are fixed, only their text changes
  content.chapters = DEFAULT_CONTENT.chapters.map((chapter, i) => ({ ...chapter, ...content.chapters[i] }))
  return content
}

export const FOOTER_SECTIONS = ["about", "forRestaurants", "forDelivery", "learnMore"]

const DEFAULT_FOOTER_TITLES = {
  about: "Hunger",
  forRestaurants: "For Restaurants",
  forDelivery: "For Delivery Partners",
  learnMore: "Learn More",
}

const DEFAULT_FOOTER_LINKS = {
  about: [
    { label: "Hunger User", url: "/food/user" },
    { label: "Quick Delivery", url: "/deli/landingpage" },
    { label: "Restaurant Onboarding", url: "/res/landingpage" },
    { label: "Feeding India", url: "#" },
    { label: "Investor Relations", url: "#" },
  ],
  forRestaurants: [
    { label: "Partner With Us", url: "/res/landingpage" },
    { label: "Apps For You", url: "/restaurant/login" },
    { label: "Restaurant Consulting", url: "/res/landingpage" },
  ],
  forDelivery: [
    { label: "Partner With Us", url: "/deli/landingpage" },
    { label: "Apps For You", url: "/deli/landingpage" },
  ],
  learnMore: [
    { label: "Privacy", url: "/profile/privacy" },
    { label: "Security", url: "/profile/terms" },
    { label: "Terms of Service", url: "/profile/terms" },
    { label: "Help & Support", url: "/profile/support" },
    { label: "Report a Fraud", url: "#" },
  ],
}

// What the backend used to store before anyone had edited the footer. The page never showed these.
const OLD_SEED = {
  about: "Who We Are|Blog|Work With Us|Investor Relations|Report Fraud",
  forRestaurants: "Partner With Us|Apps For You",
  learnMore: "Privacy|Security|Terms|Sitemap",
}
const isOldSeed = (key, links) =>
  links.every((link) => link?.url === "#") && links.map((link) => link?.label).join("|") === OLD_SEED[key]

export function footerLinksOf(saved) {
  return Object.fromEntries(
    FOOTER_SECTIONS.map((key) => {
      const links = saved?.[key]
      return [key, Array.isArray(links) && !isOldSeed(key, links) ? links : DEFAULT_FOOTER_LINKS[key]]
    }),
  )
}

export const footerTitlesOf = (saved) =>
  Object.fromEntries(FOOTER_SECTIONS.map((key) => [key, saved?.[key] || DEFAULT_FOOTER_TITLES[key]]))

export const footerDisclaimerOf = (saved) =>
  typeof saved === "string"
    ? saved
    : "By continuing past this page, you agree to our Terms of Service, Cookie Policy, Privacy Policy and Content Policies. All trademarks are properties of their respective owners."
