import { useEffect, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import './courseForm.css'

export interface FormStep { id: string; label: string; done: boolean }

const sectionId = (id: string) => `course-step-${id}`

/** The step bar pinned above the course form: a click jumps to the section; it follows the scroll. */
export function StepNav({ steps }: { steps: FormStep[] }) {
  const [nav, setNav] = useState<HTMLElement | null>(null)
  const [active, setActive] = useState(steps[0].id)
  const ids = steps.map((s) => s.id).join()

  useEffect(() => {
    const body = nav?.closest<HTMLElement>('.ant-modal-body')
    if (!nav || !body) return
    const follow = () => {
      const line = nav.getBoundingClientRect().bottom + 80
      const list = ids.split(',')
      // at the very bottom the last section is the one being filled, however short it is
      const atEnd = body.scrollTop > 0 && body.scrollTop + body.clientHeight >= body.scrollHeight - 4
      const passed = list.filter((id) => (document.getElementById(sectionId(id))?.getBoundingClientRect().top ?? Infinity) <= line)
      setActive(atEnd ? list[list.length - 1] : passed[passed.length - 1] ?? list[0])
    }
    body.addEventListener('scroll', follow, { passive: true })
    return () => body.removeEventListener('scroll', follow)
  }, [nav, ids])

  return (
    <nav ref={setNav} className="cf-steps" aria-label="Course form steps">
      {steps.map((s, i) => (
        <button
          type="button"
          key={s.id}
          className={`cf-step${s.id === active ? ' is-active' : ''}${s.done ? ' is-done' : ''}`}
          aria-current={s.id === active ? 'step' : undefined}
          onClick={() => { setActive(s.id); document.getElementById(sectionId(s.id))?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }) }}
        >
          <span className="cf-step-num">{s.done ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : i + 1}</span>
          <span className="cf-step-label">{s.label}</span>
        </button>
      ))}
    </nav>
  )
}

/** One card of the course form: icon, heading, a line saying what it is for, then its fields. */
export function FormSection({ id, icon, title, note, children }: { id: string; icon: ReactNode; title: string; note: string; children: ReactNode }) {
  return (
    <section id={sectionId(id)} className="cf-section" aria-label={title}>
      <header className="cf-section-head">
        <span className="cf-section-icon" aria-hidden="true">{icon}</span>
        <div>
          <h3>{title}</h3>
          <p>{note}</p>
        </div>
      </header>
      <div className="d-flex flex-column gap-3">{children}</div>
    </section>
  )
}
