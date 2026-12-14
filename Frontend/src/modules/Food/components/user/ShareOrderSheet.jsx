import { useEffect, useState } from "react"
import { X, Phone, Link2, Share2, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { orderAPI } from "@food/api"

const cleanPhone = (v) => String(v || "").replace(/[^\d+]/g, "")
const isValidPhone = (v) => {
  const d = cleanPhone(v).replace(/\D/g, "")
  return d.length >= 10 && d.length <= 13
}

/**
 * Bottom sheet on the order-tracking screen:
 *  1) set/change the friend or relative the order is for (rider will call this number), and
 *  2) share a public tracking link so they can follow the order without logging in.
 */
export default function ShareOrderSheet({ open, onClose, order, status }) {
  const orderRef = order?.mongoId || order?._id || order?.id || order?.orderId
  const [name, setName] = useState("")
  const [phone, setPhone] = useState("")
  const [saving, setSaving] = useState(false)
  const [sharing, setSharing] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(order?.recipient?.name || "")
    setPhone(order?.recipient?.phone || "")
  }, [open, order?.recipient?.name, order?.recipient?.phone])

  if (!open) return null

  const closed = ["delivered", "cancelled"].includes(String(status || "").toLowerCase())

  const saveRecipient = async () => {
    if (!isValidPhone(phone)) {
      toast.error("Enter a valid 10 digit mobile number")
      return false
    }
    setSaving(true)
    try {
      await orderAPI.setOrderRecipient(orderRef, { name: name.trim(), phone: cleanPhone(phone) })
      toast.success("Delivery contact updated. Rider will call this number.")
      return true
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not save the number")
      return false
    } finally {
      setSaving(false)
    }
  }

  const shareLink = async () => {
    setSharing(true)
    try {
      // If a number was typed but not saved yet, save it first so the rider uses it.
      if (phone.trim() && cleanPhone(phone) !== cleanPhone(order?.recipient?.phone)) {
        const ok = await saveRecipient()
        if (!ok) return
      }
      const res = await orderAPI.shareOrder(orderRef)
      const path = res?.data?.data?.path
      if (!path) throw new Error("No link")
      const url = `${window.location.origin}${path}`
      const text = `Track my order from ${order?.restaurant || "the restaurant"} live: ${url}`
      if (navigator.share) {
        await navigator.share({ title: "Track my order", text, url })
      } else {
        await navigator.clipboard.writeText(url)
        toast.success("Tracking link copied!")
      }
    } catch (err) {
      if (err?.name !== "AbortError") toast.error(err?.response?.data?.message || "Could not create share link")
    } finally {
      setSharing(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-t-3xl bg-white p-5 pb-8 dark:bg-[#1a1a1a]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-bold text-gray-900 dark:text-white">Order for someone else?</h3>
          <button onClick={onClose} className="rounded-full p-1 text-gray-500" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
          Add your friend or relative's number. The delivery partner will call them when reaching the location, and you
          can share a link so they can track the order live.
        </p>

        <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">Receiver name</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          placeholder="e.g. Rahul"
          className="mb-3 w-full rounded-xl border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-primary dark:border-gray-700 dark:bg-transparent dark:text-white"
        />
        <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">Receiver mobile number</label>
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-gray-300 px-3 dark:border-gray-700">
          <Phone className="h-4 w-4 text-gray-400" />
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            inputMode="tel"
            maxLength={16}
            placeholder="10 digit number"
            className="w-full bg-transparent py-2.5 text-sm outline-none dark:text-white"
          />
        </div>

        <div className="flex gap-3">
          <button
            disabled={closed || saving || !phone.trim()}
            onClick={saveRecipient}
            className="flex-1 rounded-xl border border-primary py-3 text-sm font-semibold text-primary disabled:opacity-50"
          >
            {saving ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : "Save number"}
          </button>
          <button
            disabled={sharing || String(status || "").toLowerCase() === "cancelled"}
            onClick={shareLink}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-primary py-3 text-sm font-semibold text-white disabled:opacity-50"
          >
            {sharing ? <Loader2 className="h-4 w-4 animate-spin" /> : navigator.share ? <Share2 className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
            Share link
          </button>
        </div>
        {closed && <p className="mt-3 text-xs text-gray-500">This order is closed, so the number cannot be changed.</p>}
      </div>
    </div>
  )
}
