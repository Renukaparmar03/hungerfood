# Hunger Restaurant app: conversion checklist

This file tracks the conversion of the restaurant partner web panel to an Expo Android app. Each row ends with a status:

- **Verified**: run and seen working.
- **Built, not tested**: the code is written; it needs a device test.
- **Blocked**: can't be completed yet; the row says what is needed.
- **Pending**: not built yet.

Evidence:

- [docs/audit/routes-and-design.md](docs/audit/routes-and-design.md)
- [docs/audit/api-and-auth.md](docs/audit/api-and-auth.md)
- [docs/API_MAP.md](docs/API_MAP.md)

## Inputs found

| Item | Value | Source |
|---|---|---|
| Target app | Restaurant partner app | Stated by the user |
| Web source | `Frontend/src/modules/Food/pages/restaurant`, `components/restaurant` (about 31k lines) | Repo |
| Flutter wrapper | None exists | Same as the user app, confirmed by the user |
| App name | Hunger Restaurant | Chosen by the user |
| Package | `com.hunger.restaurant` | User's `google-services.json` (project `hunger-69559`) |
| Version | 1.0.0 (versionCode 1) | Fresh start |
| Icon and splash | Hunger logo (`Frontend/src/assets/logo.png`), the same logo the restaurant login uses | `pages/restaurant/auth/Login.jsx:29` |
| API | `https://cityfood.co.in/api/v1`; socket `https://cityfood.co.in` | Shared with the user app |
| Runtime theme | `GET /app-config/restaurant_app` returns 404 "Config not found", so the CSS defaults apply (`--rt-primary` `#B80B3D`) | Live API |
| Firebase | `google-services.json` includes `com.hunger.restaurant`. It's the same project as the backend's service account. | ~/Downloads (user) |
| Test login | Test restaurant "Hunger App Test Restaurant", id `6ad604330e0130a4445e707a`, owner phone **8624862400**, OTP **123456**. Registered via `POST /food/restaurant/register` on 2026-10-19 with the user's approval; status **pending** until an admin approves it. | `Backend/src/core/otp/otp.service.js:106` (test number, never sends SMS) |
| Expo account | Not logged in. Builds are local release APKs. | `npx eas-cli whoami` |

### Decisions and assumptions

1. **New-order ring on phones (the user's decision).** The web only loops the ringtone at 768px and wider. The app rings on phones: `restaurant-order-ring.wav` every 6 s for up to 120 s, plus vibration and a high-priority push on channel `default` with that sound.
2. **One socket and one notifications provider.** The web's `GlobalPickupOtpModal` opened a second socket.
3. **Polling.** The live API allows **3,500 requests per 15 minutes**: the `RateLimit-Policy: 3500;w=900` header, read on 2026-10-19. The code's default of 100 is not what production uses. The notifications provider relies on the socket and falls back to a 30 s poll only while disconnected. Screens keep the web's own polling.
4. **Navigation.** It follows the web at phone width: a floating bottom nav (Orders, Take Away, Inventory, Feedback, Explore), the hamburger drawer and the red header. Dashboard, Ratings & reviews and Withdrawal history stay reachable from the drawer only, as on the web.
5. **Light theme only.** The panel has no dark mode.
6. **Excel bulk upload (Inventory)** is on hold. The web loads SheetJS 0.19.3 from its CDN. The user's npm config refuses remote tarballs, and registry `xlsx@0.18.5` has CVE-2023-30533. This needs the user's decision.
7. **Pull to refresh on every logged-in screen (the user's request, 2026-12-21).** Native-only; the web reloads the page instead. Pulling remounts the screen (`components/shell/PageRefresh.js`), so it reloads exactly as on first open and drops unsaved form input, like a browser reload. Take Away and Hub outlets refetch in place instead.
8. **Outlet session switch.** The web does a full page reload when the main restaurant opens an outlet or goes "Back to Admin". The app changes `AuthContext.sessionKey`, which remounts the whole protected tree. The main restaurant's own tokens are stashed in SecureStore (`restaurant_hub_accessToken` / `restaurant_hub_refreshToken`) and cleared on logout.
9. **Take away type on every order tab.** The web marks only the All / New / Scheduled list (`transformOrderForList`) as "Take Away". The app also marks the Preparing / Ready / history lists, so a take away order never shows rider state there.
10. **Release signing.** Release APKs are signed with `credentials/hunger-restaurant-release.jks` (created 2026-12-21; key and passwords in the gitignored `credentials/keystore.properties`, applied by `plugins/withReleaseSigning.js`). Back the folder up: an update signed with any other key will not install over this one.

## Screens

Native paths are the web paths without `/food/restaurant`. PR means `ProtectedRoute`, then `RestaurantBlockGuard`, then `RestaurantLayout`.

| # | Web route | Component | Guard | Native route | Status |
|---|---|---|---|---|---|
| 1 | `welcome` | `auth/Welcome.jsx` | public | `/welcome` | Verified (emulator; matches the web, carousel images blank as on web) |
| 2 | `login` | `auth/Login.jsx` | public | `/login` | Verified (emulator) |
| 3 | `otp` | `auth/OTP.jsx` | public | `/otp` | Verified (emulator: fast entry, auto-verify) |
| 4 | `signup` | `auth/Signup.jsx` | public | `/signup` | Verified (renders; not submitted) |
| 5 | `pending-verification` | `auth/VerificationPending.jsx` | public | `/pending-verification` | Verified (test restaurant → "Under Review") |
| 6 | `onboarding?step=1..3` | `Onboarding.jsx` (3-step registration) | public (reads its own token or pending phone) | `/onboarding` | Verified (renders step 1; not submitted, test restaurant already registered) |
| 7 | `privacy`, `profile/privacy` | `PrivacyPolicyPage.jsx` | public | `/privacy` | Verified (renders) |
| 8 | `terms`, `profile/terms` | `TermsAndConditionsPage.jsx` | public | `/terms` | Verified (renders; CMS empty state) |
| 9 | `` (index) | `OrdersMain.jsx` | PR | `/` (Orders tab) | Built, not tested (needs approved test restaurant) |
| 10 | `dashboard` | `RestaurantDashboard.jsx` | PR | `/dashboard` | Built, not tested (needs approved test restaurant) |
| 11 | `orders/all` | `AllOrdersPage.jsx` | PR | `/orders/all` | Built, not tested (needs approved test restaurant) |
| 12 | `orders/:id` | `OrderDetails.jsx` | PR | `/orders/[id]` | Built, not tested (needs approved test restaurant) |
| 13 | `notifications` | `Notifications.jsx` | PR | `/notifications` | Built, not tested (needs approved test restaurant) |
| 14 | `delivery-settings` | `DeliverySettings.jsx` | PR | `/delivery-settings` | Built, not tested (needs approved test restaurant) |
| 15 | `menu-categories` | `MenuCategoriesPage.jsx` | PR | `/menu-categories` | Built, not tested (needs approved test restaurant) |
| 16 | `explore` | `ExploreMore.jsx` | PR | `/explore` (Explore tab) | Built, not tested (needs approved test restaurant) |
| 17 | `outlet-timings` | `OutletTimings.jsx` | PR | `/outlet-timings` | Built, not tested (needs approved test restaurant) |
| 18 | `outlet-info` | `OutletInfo.jsx` | PR | `/outlet-info` | Built, not tested (needs approved test restaurant) |
| 19 | `ratings-reviews` | `RatingsReviews.jsx` (static FAQ) | PR | `/ratings-reviews` | Built, not tested (needs approved test restaurant) |
| 20 | `edit-owner` | `EditOwner.jsx` | PR | `/edit-owner` | Built, not tested (needs approved test restaurant) |
| 21 | `inventory` | `Inventory.jsx` | PR | `/inventory` (Inventory tab) | Built, not tested (Excel import on hold) |
| 22 | `feedback?tab=` | `Feedback.jsx` | PR | `/feedback` (Feedback tab) | Built, not tested (needs approved test restaurant) |
| 23 | `share-feedback` | `ShareFeedback.jsx` | PR | `/share-feedback` | Built, not tested (needs approved test restaurant) |
| 24 | `help-centre/support` | `RestaurantSupport.jsx` | PR | `/help-centre/support` | Built, not tested (needs approved test restaurant) |
| 25 | `hub-menu/item/:id` | `ItemDetailsPage.jsx` (`new` = create) | PR | `/hub-menu/item/[id]` | Built, not tested (needs approved test restaurant) |
| 26 | `hub-finance?tab=` | `HubFinance.jsx` | PR | `/hub-finance` | Built, not tested (needs approved test restaurant) |
| 27 | `withdrawal-history` | `WithdrawalHistoryPage.jsx` | PR | `/withdrawal-history` | Built, not tested (needs approved test restaurant) |
| 28 | `promocodes` | `Promocodes.jsx` | PR | `/promocodes` | Built, not tested (needs approved test restaurant) |
| 29 | `update-bank-details` | `UpdateBankDetails.jsx` | PR | `/update-bank-details` | Built, not tested (needs approved test restaurant) |
| 30 | `zone-setup` | `ZoneSetup.jsx` (map, zones) | PR | `/zone-setup` | Built, not tested (needs approved test restaurant) |
| 31 | `takeaway` | `TakeawayOrders.jsx` (web sync 2026-12-21) | PR | `/takeaway` (Take Away tab) | Built, not tested (needs approved test restaurant with take away) |
| 32 | `hub-outlets` | `HubOutlets.jsx` + `OutletAddressPicker.jsx` (web sync 2026-12-21) | PR | `/hub-outlets` (Explore, main restaurant only) | Built, not tested (needs approved main restaurant) |
| — | (web sync 2026-12-21) | Outlet email + password login, "Admin" pill back to the main restaurant, "Outlet Deactivated" guard, Orders branch tabs + branch / TAKE AWAY badges + VERIFY OTP, take away notice in the new-order popup, payout branch switcher, Explore "Hub & franchise outlets" / "Copy menu from main" | n/a | shell + screens | Built, not tested (needs a main restaurant with an approved outlet) |
| — | (overlays) | New-order popup and ring, `GlobalPickupOtpModal`, block guard screen, dining "New Table Request" popup | n/a | shell | Built, not tested (needs approved test restaurant) |
| — | (shell) | `RestaurantLayout`: red navbar, hamburger drawer, `BottomNavOrders` | n/a | layout | Built, not tested (needs approved test restaurant) |

### Left out (please confirm)

| Screen | Reason |
|---|---|
| `forgot-password` | Legacy email/password reset; nothing links to it |
| `rush-hour` | Nothing links to it |
| `outlet-timings/:day` (`DaySlots`) | Nothing links to it, and it's broken |
| `edit-cuisines`, `edit-address` | Nothing links to them; `edit-address` only calls `alert()` |
| `dish-ratings` | Stub; nothing links to it |
| `fssai`, `fssai/update` | Placeholder and stub, reachable only from the unlinked ManageOutlets |
| `hyperpure` | Stub; nothing links to it |
| `finance-details` | Nothing calls its handler, and the page crashes |
| `phone` | Mock; nothing links to it |
| `download-report` | Fake: no API call, no file |
| `manage-outlets` | Legacy; nothing links to it |
| `reservations` | Only redirects to Explore |
| Admin, user and delivery routes | Other apps |

## Blocked

| Item | Why | What's needed |
|---|---|---|
| Welcome carousel images (`loginbanner1-4.png`, `loginbanner.png`) | Corrupted in git and on the live site; can't be repaired | The original images |
| Excel bulk upload | SheetJS can't be installed under the current npm setting | The user's decision (see Decisions 6) |
| Logged-in testing | The test restaurant is pending | Admin approves "Hunger App Test Restaurant" |

## Backend issues found (not fixed)

- **Registration:** anyone can register any phone, and re-registering deletes a `rejected` record, so blocked restaurants can come back.
- **Status not enforced:** the API never checks restaurant status, so a blocked restaurant that still has a token keeps full access.
- **Socket rooms:** any logged-in socket can join any restaurant room.
- **Pickup OTP exposure:** the pickup OTP appears in every order-list row and in push text.
- **Approval reset:** any profile edit or image upload sends an approved restaurant back to `pending` (hidden from customers until re-approved).

## Device test list

Web sync of 2026-12-21 (needs an approved main restaurant with one approved outlet):

1. Outlet tab on Login: email + password signs the outlet in.
2. Explore → Hub & franchise outlets: add an outlet (search + pin on map), edit, copy menu, deactivate, remove.
3. Open an outlet → its Orders load; the "Admin" pill returns to the main restaurant on /hub-outlets.
4. Deactivate an outlet while logged in as it → "Outlet Deactivated" screen within 30 s.
5. Orders: branch tabs filter; branch badges show; a take away order shows TAKE AWAY and, when ready, VERIFY OTP.
6. Take Away tab: toggle on/off; accept instant (no prep time) and pickup-later (prep time sheet); mark ready; verify OTP.
7. Payout: branch switcher loads each outlet; Withdraw hidden for an outlet.
8. Pull down on each screen → it reloads.
