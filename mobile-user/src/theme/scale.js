// Size helpers so cards keep the same proportions on small (320-360 dp) and large (420+ dp) phones.
// Sizes are designed for a 390 dp wide screen.
//   s(n)  - layout sizes (image heights, card widths, paddings): scales with the screen width
//   fs(n) - font sizes: scales at half the rate, so text never gets tiny or huge
// Read once at startup; the app is portrait-only, so the width does not change.
import { Dimensions } from "react-native";

const BASE = 390;
const { width } = Dimensions.get("window");
const ratio = Math.min(1.12, Math.max(0.82, width / BASE));

export const s = (n) => Math.round(n * ratio);
export const fs = (n) => Math.round(n * (1 + (ratio - 1) * 0.5) * 2) / 2;
export const screenWidth = width;
