import { useEffect, useState } from "react"
import { hubAPI } from "@food/api"
import { setOrdersOutletFilter, useOrdersOutletFilter } from "@food/utils/ordersOutletFilter"

/**
 * "All branches | Main | Outlet 1 | Outlet 2" tabs on the Orders page.
 * Shown only to a main restaurant that has at least one outlet; a normal
 * restaurant or an outlet login renders nothing.
 */
export default function OrdersBranchTabs() {
  const selected = useOrdersOutletFilter()
  const [members, setMembers] = useState([])

  useEffect(() => {
    let cancelled = false
    hubAPI
      .getScope()
      .then((res) => {
        if (cancelled) return
        const data = res?.data?.data || res?.data || {}
        if (data.isHubOwner && data.hasOutlets) setMembers(data.members || [])
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  // A previously selected outlet may not exist for this account any more.
  useEffect(() => {
    if (members.length && selected !== "all" && selected !== "main" && !members.some((m) => m.restaurantId === selected)) {
      setOrdersOutletFilter("all")
    }
  }, [members, selected])

  if (members.length < 2) return null

  const tabs = [
    { id: "all", label: "All branches" },
    ...members.map((m) => ({
      id: m.isMain ? "main" : m.restaurantId,
      label: m.isMain ? `${m.name} (Main)` : m.name,
    })),
  ]

  return (
    <div
      className="flex gap-2 overflow-x-auto px-3 pt-2 pb-1"
      style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
    >
      {tabs.map((tab) => {
        const active = selected === tab.id
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => setOrdersOutletFilter(tab.id)}
            className={`shrink-0 rounded-full border px-3.5 py-1.5 text-[12px] font-bold transition ${
              active
                ? "border-[#7e3866] bg-[#7e3866] text-white"
                : "border-gray-300 bg-white text-gray-700"
            }`}
          >
            {tab.label}
          </button>
        )
      })}
    </div>
  )
}
