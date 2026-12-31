"use client"

import { useRef, useState, type PointerEvent, type KeyboardEvent } from "react"
import { MoveDiagonal2 } from "lucide-react"
import { remoteIcons } from "@/lib/remote-icons"
import { buttonColors, type ButtonLayout, type RemoteButton, type RemoteShape } from "@/lib/demo-data"

export const shapes: { value: RemoteShape; label: string }[] = [
  { value: "square", label: "Vuông" },
  { value: "circle", label: "Tròn" },
  { value: "arc", label: "Vòng cung" },
]

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

export function defaultLayout(index: number, count: number): ButtonLayout {
  const cols = Math.max(1, Math.ceil(Math.sqrt(count)))
  const rows = Math.max(1, Math.ceil(count / cols))
  const cellW = 84 / cols
  const cellH = 84 / rows
  const size = Math.min(cellW, cellH) * 0.8
  return {
    x: 8 + (index % cols) * cellW + (cellW - size) / 2,
    y: 8 + Math.floor(index / cols) * cellH + (cellH - size) / 2,
    width: size, height: size, shape: "square",
  }
}

export function buttonLayouts(buttons: RemoteButton[]): ButtonLayout[] {
  const occupied = buttons.flatMap(button => button.layout ? [button.layout] : [])
  return buttons.map((button, index) => {
    if (button.layout) return button.layout
    let layout = defaultLayout(index, buttons.length)
    const overlaps = (candidate: ButtonLayout) => occupied.some(other =>
      candidate.x < other.x + other.width + 1 && candidate.x + candidate.width + 1 > other.x &&
      candidate.y < other.y + other.height + 1 && candidate.y + candidate.height + 1 > other.y)
    if (overlaps(layout)) {
      search: for (const size of [20, 15, 10]) {
        for (let y = 5; y + size <= 95; y += 5) {
          for (let x = 5; x + size <= 95; x += 5) {
            const candidate: ButtonLayout = { x, y, width: size, height: size, shape: "square" }
            if (!overlaps(candidate)) { layout = candidate; break search }
          }
        }
      }
    }
    occupied.push(layout)
    return layout
  })
}

export function ShapeOutline({ shape, frame = false }: { shape: RemoteShape; frame?: boolean }) {
  return <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible"
    viewBox="0 0 100 100" preserveAspectRatio="none">
    {shape === "circle" ? <ellipse cx="50" cy="50" rx="48" ry="48" /> :
      shape === "arc" ? <path d={frame
        ? "M 3 94 L 3 48 Q 3 3 50 3 Q 97 3 97 48 L 97 94 Q 50 100 3 94 Z"
        : "M 3 74 Q 50 -22 97 74 L 82 92 Q 50 36 18 92 Z"} /> :
        <rect x="2" y="2" width="96" height="96" rx="5" />}
    <style>{`svg > ellipse, svg > path, svg > rect { vector-effect: non-scaling-stroke; }`}</style>
  </svg>
}

type Drag = { id: string; pointer: number; startX: number; startY: number; layout: ButtonLayout; mode: "move" | "resize" }

export function RemoteCanvas({ buttons, frame, editing, selected, onSelect, onChange, onPress }: {
  buttons: RemoteButton[]
  frame: RemoteShape
  editing: boolean
  selected: string | null
  onSelect: (id: string) => void
  onChange: (id: string, layout: ButtonLayout) => void
  onPress: (button: RemoteButton) => void
}) {
  const canvas = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const latest = useRef<ButtonLayout | null>(null)
  const [preview, setPreview] = useState<{ id: string; layout: ButtonLayout } | null>(null)

  function begin(event: PointerEvent<HTMLElement>, id: string, layout: ButtonLayout, mode: Drag["mode"]) {
    if (!editing || event.button !== 0 || drag.current) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    onSelect(id)
    drag.current = { id, pointer: event.pointerId, startX: event.clientX, startY: event.clientY, layout, mode }
    latest.current = layout
  }

  function move(event: PointerEvent<HTMLElement>) {
    const current = drag.current
    const rect = canvas.current?.getBoundingClientRect()
    if (!current || current.pointer !== event.pointerId || !rect) return
    const dx = (event.clientX - current.startX) / rect.width * 100
    const dy = (event.clientY - current.startY) / rect.height * 100
    const original = current.layout
    let layout: ButtonLayout
    if (current.mode === "move") {
      layout = { ...original, x: clamp(original.x + dx, 0, 100 - original.width), y: clamp(original.y + dy, 0, 100 - original.height) }
    } else if (original.shape !== "arc") {
      const size = clamp(original.width + (dx + dy) / 2, 10, Math.min(100 - original.x, 100 - original.y))
      layout = { ...original, width: size, height: size }
    } else {
      layout = { ...original, width: clamp(original.width + dx, 12, 100 - original.x), height: clamp(original.height + dy, 10, 100 - original.y) }
    }
    latest.current = layout
    setPreview({ id: current.id, layout })
  }

  function finish(event: PointerEvent<HTMLElement>, cancel = false) {
    const current = drag.current
    if (!current || current.pointer !== event.pointerId) return
    if (!cancel && latest.current) onChange(current.id, latest.current)
    drag.current = null
    latest.current = null
    setPreview(null)
  }

  function keyboard(event: KeyboardEvent<HTMLButtonElement>, id: string, layout: ButtonLayout) {
    if (!editing) return
    const directions: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const direction = directions[event.key]
    if (!direction) return
    event.preventDefault()
    onSelect(id)
    const step = event.shiftKey ? 5 : 1
    onChange(id, { ...layout, x: clamp(layout.x + direction[0] * step, 0, 100 - layout.width), y: clamp(layout.y + direction[1] * step, 0, 100 - layout.height) })
  }

  const layouts = buttonLayouts(buttons)
  return <div ref={canvas} className="relative mx-auto aspect-square w-full max-w-[520px] rounded-xl bg-muted/30">
    <div className="pointer-events-none absolute inset-0 text-border [&_ellipse]:fill-transparent [&_path]:fill-transparent [&_rect]:fill-transparent [&_ellipse]:stroke-current [&_path]:stroke-current [&_rect]:stroke-current [&_svg]:stroke-[3]">
      <ShapeOutline shape={frame} frame />
    </div>
    {buttons.map((button, index) => {
      const stored = layouts[index]
      const layout = preview?.id === button.id ? preview.layout : stored
      const Icon = remoteIcons[button.icon]
      const color = buttonColors.find(item => item.value === button.color)?.className ?? buttonColors[0].className
      const isSelected = editing && selected === button.id
      return <div key={button.id} className="absolute" style={{ left: `${layout.x}%`, top: `${layout.y}%`, width: `${layout.width}%`, height: `${layout.height}%`, zIndex: isSelected ? 3 : 1 }}>
        <button type="button" aria-label={editing ? `Chọn và di chuyển ${button.name}` : button.name}
          aria-pressed={editing ? isSelected : undefined}
          className={`relative flex size-full flex-col items-center justify-center gap-1 overflow-hidden text-center font-medium ${color} ${layout.shape === "square" ? "rounded-lg border" : ""} ${layout.shape === "circle" ? "rounded-full border" : ""} ${editing ? "touch-none cursor-move" : "cursor-pointer"} ${isSelected ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""} ${layout.shape === "arc" ? "border-transparent bg-transparent" : ""}`}
          onPointerDown={event => begin(event, button.id, stored, "move")}
          onPointerMove={move} onPointerUp={event => finish(event)} onPointerCancel={event => finish(event, true)}
          onKeyDown={event => keyboard(event, button.id, stored)}
          onClick={() => { if (editing) onSelect(button.id); else onPress(button) }}>
          {layout.shape === "arc" && <span className="pointer-events-none absolute inset-0 [&_path]:fill-current [&_path]:fill-opacity-15 [&_path]:stroke-current [&_path]:stroke-[2]"><ShapeOutline shape="arc" /></span>}
          <Icon className="relative size-5 shrink-0 sm:size-6" />
          <span className="relative max-w-full break-words px-1 text-xs sm:text-sm">{button.name}</span>
        </button>
        {isSelected && <button type="button" aria-label={`Đổi kích thước ${button.name}`}
          className="absolute -right-2 -bottom-2 flex size-6 touch-none cursor-nwse-resize items-center justify-center rounded-full border bg-background text-foreground shadow"
          onPointerDown={event => begin(event, button.id, stored, "resize")}
          onPointerMove={move} onPointerUp={event => finish(event)} onPointerCancel={event => finish(event, true)}>
          <MoveDiagonal2 className="size-3.5" />
        </button>}
      </div>
    })}
  </div>
}
