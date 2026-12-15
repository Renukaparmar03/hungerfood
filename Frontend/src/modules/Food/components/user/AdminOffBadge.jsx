import { Tag } from "lucide-react"

/**
 * "X% OFF" pill for the admin-price discount. Shows only the percentage — never the admin price.
 * Renders nothing when there is no discount.
 */
export default function AdminOffBadge({ percent, className = "" }) {
  const value = Math.round(Number(percent) || 0)
  if (value <= 0) return null
  return (
    <span
      className={`inline-flex w-fit items-center gap-0.5 rounded border border-green-200 bg-green-50 px-1.5 py-[1px] text-[10px] font-bold uppercase text-green-700 dark:border-green-900/50 dark:bg-green-900/20 dark:text-green-400 ${className}`}
    >
      <Tag size={9} />
      {value}% OFF
    </span>
  )
}
