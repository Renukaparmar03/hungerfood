import { ArrowDown, ArrowUp, Trash2 } from "lucide-react"
import { Input } from "@food/components/ui/input"
import { Label } from "@food/components/ui/label"
import { Button } from "@food/components/ui/button"
import { FOOTER_SECTIONS } from "@/app/landing/landingDefaults"

const DISHES = ["Burger", "Paneer tikka", "Pizza", "Momos", "Biryani"]

/** Edits a list of small objects, e.g. [{ title, text }]. `fields` is [key, placeholder, multiline?]. */
function ListEditor({ items, fields, onChange, addLabel, blank }) {
  const replace = (index, patch) => onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)))
  const move = (index, by) => {
    const next = [...items]
    const [item] = next.splice(index, 1)
    next.splice(index + by, 0, item)
    onChange(next)
  }
  return (
    <div className="space-y-3">
      {items.map((item, index) => (
        <div key={index} className="flex items-start gap-2">
          <div className="grid flex-1 grid-cols-1 gap-2 md:grid-cols-2">
            {fields.map(([key, placeholder, multiline]) =>
              multiline ? (
                <textarea
                  key={key}
                  rows={2}
                  aria-label={placeholder}
                  placeholder={placeholder}
                  value={item[key] || ""}
                  onChange={(e) => replace(index, { [key]: e.target.value })}
                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                />
              ) : (
                <Input
                  key={key}
                  aria-label={placeholder}
                  placeholder={placeholder}
                  value={item[key] || ""}
                  onChange={(e) => replace(index, { [key]: e.target.value })}
                  className="bg-white"
                />
              ),
            )}
          </div>
          <div className="flex shrink-0">
            <Button type="button" variant="ghost" size="sm" className="px-2" aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)}>
              <ArrowUp className="h-4 w-4" />
            </Button>
            <Button type="button" variant="ghost" size="sm" className="px-2" aria-label="Move down" disabled={index === items.length - 1} onClick={() => move(index, 1)}>
              <ArrowDown className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Remove"
              onClick={() => onChange(items.filter((_, i) => i !== index))}
              className="px-2 text-red-500 hover:bg-red-50 hover:text-red-700"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...items, { ...blank }])} className="border-blue-200 text-blue-600 hover:bg-blue-50">
        {addLabel}
      </Button>
    </div>
  )
}

function Panel({ title, hint, children }) {
  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <div>
        <h4 className="font-medium text-slate-900">{title}</h4>
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      </div>
      {children}
    </div>
  )
}

const TEXT_FIELDS = [["title", "Heading"], ["text", "Text", true]]

/** Text of every landing page section. `content` always comes from landingContentOf(). */
export function LandingContentEditor({ content, onChange }) {
  const set = (patch) => onChange({ ...content, ...patch })
  const heading = (key, label) => (
    <div>
      <Label htmlFor={`landing-${key}`}>{label}</Label>
      <Input id={`landing-${key}`} className="bg-white" value={content[key]} onChange={(e) => set({ [key]: e.target.value })} />
    </div>
  )
  return (
    <div className="mb-6 space-y-4 border-t border-slate-200 pt-6">
      <div>
        <h3 className="text-md font-semibold text-slate-800">Page Sections</h3>
        <p className="mt-1 text-sm text-slate-500">In the same order as on the landing page. Remove every item of a list to hide that section.</p>
      </div>

      <Panel title="3D dishes" hint="Use {price} to show the “Under” price limit.">
        {content.chapters.map((chapter, i) => (
          <div key={DISHES[i]} className="grid grid-cols-1 gap-2 md:grid-cols-[7rem_1fr_1.5fr] md:items-center">
            <span className="text-sm font-medium text-slate-700">{DISHES[i]}</span>
            {["title", "text"].map((key) => {
              const Field = key === "title" ? Input : "textarea"
              return (
                <Field
                  key={key}
                  rows={key === "text" ? 3 : undefined}
                  className={key === "title" ? "bg-white" : "w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"}
                  aria-label={`${DISHES[i]} ${key === "title" ? "heading" : "text"}`}
                  value={chapter[key]}
                  onChange={(e) => set({ chapters: content.chapters.map((c, n) => (n === i ? { ...c, [key]: e.target.value } : c)) })}
                />
              )
            })}
          </div>
        ))}
      </Panel>

      <Panel title="Dish names" hint="The big moving words. Write one dish per line.">
        <textarea
          rows={6}
          aria-label="Dish names, one per line"
          value={content.dishes.join("\n")}
          onChange={(e) => set({ dishes: e.target.value ? e.target.value.split("\n") : [] })}
          className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
        />
      </Panel>

      <Panel title="How it works">
        {heading("stepsTitle", "Section heading")}
        <ListEditor items={content.steps} fields={TEXT_FIELDS} blank={{ title: "", text: "" }} addLabel="+ Add Step" onChange={(steps) => set({ steps })} />
      </Panel>

      <Panel title="App features">
        {heading("featuresTitle", "Section heading")}
        <ListEditor items={content.features} fields={TEXT_FIELDS} blank={{ title: "", text: "" }} addLabel="+ Add Feature" onChange={(features) => set({ features })} />
      </Panel>

      <Panel title="All dishes together">
        {heading("spreadTitle", "Heading")}
        {heading("spreadText", "Text")}
      </Panel>

      <Panel title="Other headings" hint="Restaurants come from the recommended restaurants you choose in this panel. The section hides when there are none.">
        {heading("appsTitle", "Apps section heading")}
        {heading("restaurantsTitle", "Restaurants section heading")}
      </Panel>

      <Panel title="Questions and answers">
        {heading("faqTitle", "Section heading")}
        <ListEditor
          items={content.faqs}
          fields={[["title", "Question"], ["text", "Answer", true]]}
          blank={{ title: "", text: "" }}
          addLabel="+ Add Question"
          onChange={(faqs) => set({ faqs })}
        />
      </Panel>
    </div>
  )
}

export function FooterEditor({ titles, links, disclaimer, onChange }) {
  return (
    <div className="mb-6 mt-8 space-y-4">
      <div>
        <h3 className="border-b pb-2 text-md font-semibold text-slate-800">Footer Menus</h3>
        <p className="mt-2 text-sm text-slate-500">
          Use a page of this site (/res/landingpage) or a full link (https://...). With # the name shows as plain text.
          /food/user opens the Play Store link.
        </p>
      </div>
      {FOOTER_SECTIONS.map((key) => (
        <Panel key={key} title={titles[key]}>
          <div>
            <Label htmlFor={`footer-${key}`}>Column heading</Label>
            <Input id={`footer-${key}`} className="bg-white" value={titles[key]} onChange={(e) => onChange({ footerTitles: { ...titles, [key]: e.target.value } })} />
          </div>
          <ListEditor
            items={links[key]}
            fields={[["label", "Name"], ["url", "Link"]]}
            blank={{ label: "New Link", url: "#" }}
            addLabel="+ Add Link"
            onChange={(next) => onChange({ footerLinks: { ...links, [key]: next } })}
          />
        </Panel>
      ))}
      <div>
        <Label htmlFor="footer-disclaimer">Footer note</Label>
        <textarea
          id="footer-disclaimer"
          rows={3}
          value={disclaimer}
          onChange={(e) => onChange({ footerDisclaimer: e.target.value })}
          className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
        />
      </div>
    </div>
  )
}
