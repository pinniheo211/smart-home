"use client"

import { useRef, useState, type PointerEvent, type KeyboardEvent } from "react"
import { GripHorizontal, MoveDiagonal2 } from "lucide-react"
import { remoteIcons } from "@/lib/remote-icons"
import {
  buttonColors,
  type ButtonLayout,
  type RemoteButton,
  type RemoteShape,
} from "@/lib/demo-data"

export const shapes: { value: RemoteShape; label: string }[] = [
  { value: "square", label: "Vuông" },
  { value: "circle", label: "Tròn" },
  { value: "arc", label: "Vòng cung" },
]

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function gridColsForCount(count: number) {
  if (count <= 2) return Math.max(1, count)
  return 4
}

export const COMPACT_BUTTON_WIDTH_PCT = 19
export const COMPACT_BUTTON_HEIGHT_PX = 76
export const COMPACT_GAP_X_PCT = 4
export const COMPACT_GAP_Y_PX = 16
export const COMPACT_PAD_X_PCT = 6
export const COMPACT_PAD_Y_PX = 28

export function defaultLayout(
  index: number,
  count: number,
  canvasHeightPx = 560
): ButtonLayout {
  const cols = gridColsForCount(count)
  const col = index % cols
  const row = Math.floor(index / cols)
  const w = COMPACT_BUTTON_WIDTH_PCT
  const totalGridW = cols * w + (cols - 1) * COMPACT_GAP_X_PCT
  const startX = Math.max(COMPACT_PAD_X_PCT, (100 - totalGridW) / 2)
  const h = clamp((COMPACT_BUTTON_HEIGHT_PX / canvasHeightPx) * 100, 4, 20)
  const gapY = (COMPACT_GAP_Y_PX / canvasHeightPx) * 100
  const startY = (COMPACT_PAD_Y_PX / canvasHeightPx) * 100
  return {
    x: clamp(startX + col * (w + COMPACT_GAP_X_PCT), 0, 100 - w),
    y: clamp(startY + row * (h + gapY), 0, 100 - h),
    width: w,
    height: h,
    shape: "square",
  }
}

export function buttonLayouts(
  buttons: RemoteButton[],
  canvasHeightPx = 560
): ButtonLayout[] {
  const occupied = buttons.flatMap(button =>
    button.layout ? [button.layout] : []
  )
  const compactW = COMPACT_BUTTON_WIDTH_PCT
  const compactH = clamp(
    (COMPACT_BUTTON_HEIGHT_PX / canvasHeightPx) * 100,
    4,
    20
  )
  return buttons.map((button, index) => {
    if (button.layout) return button.layout
    let layout = defaultLayout(index, buttons.length, canvasHeightPx)
    const overlaps = (candidate: ButtonLayout) =>
      occupied.some(
        other =>
          candidate.x < other.x + other.width + 0.5 &&
          candidate.x + candidate.width + 0.5 > other.x &&
          candidate.y < other.y + other.height + 0.5 &&
          candidate.y + candidate.height + 0.5 > other.y
      )
    if (overlaps(layout)) {
      search: for (const [w, h] of [
        [compactW, compactH],
        [15, compactH],
        [12, 10],
      ]) {
        for (let y = 4; y + h <= 97; y += 3) {
          for (let x = 4; x + w <= 96; x += 3) {
            const candidate: ButtonLayout = {
              x,
              y,
              width: w,
              height: h,
              shape: "square",
            }
            if (!overlaps(candidate)) {
              layout = candidate
              break search
            }
          }
        }
      }
    }
    occupied.push(layout)
    return layout
  })
}

export function ShapeOutline({
  shape,
  frame = false,
}: {
  shape: RemoteShape
  frame?: boolean
}) {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
    >
      {shape === "circle" ? (
        <ellipse cx="50" cy="50" rx="48" ry="48" />
      ) : shape === "arc" ? (
        <path
          d={
            frame
              ? "M 3 94 L 3 48 Q 3 3 50 3 Q 97 3 97 48 L 97 94 Q 50 100 3 94 Z"
              : "M 3 74 Q 50 -22 97 74 L 82 92 Q 50 36 18 92 Z"
          }
        />
      ) : (
        <rect x="2" y="2" width="96" height="96" rx="5" />
      )}
      <style>{`svg > ellipse, svg > path, svg > rect { vector-effect: non-scaling-stroke; }`}</style>
    </svg>
  )
}

type Drag = {
  id: string
  pointer: number
  startX: number
  startY: number
  layout: ButtonLayout
  mode: "move" | "resize"
}

export function computeDefaultCanvasHeight(
  buttonCount: number,
  frame: RemoteShape
) {
  const isRoundCompact = frame === "circle" && buttonCount <= 9
  if (isRoundCompact) return null
  const cols = gridColsForCount(buttonCount)
  const rows = Math.max(1, Math.ceil(buttonCount / cols))
  return Math.max(
    520,
    COMPACT_PAD_Y_PX * 2 +
      rows * COMPACT_BUTTON_HEIGHT_PX +
      Math.max(0, rows - 1) * COMPACT_GAP_Y_PX
  )
}

export function RemoteCanvas({
  buttons,
  frame,
  editing,
  selected,
  wide = false,
  extraHeight = 0,
  onSelect,
  onChange,
  onPress,
  onHeightChange,
}: {
  buttons: RemoteButton[]
  frame: RemoteShape
  editing: boolean
  selected: string | null
  wide?: boolean
  extraHeight?: number
  onSelect: (id: string) => void
  onChange: (id: string, layout: ButtonLayout) => void
  onPress: (button: RemoteButton) => void
  onHeightChange?: (nextExtraHeight: number, previousHeightPx: number) => void
}) {
  const canvas = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const heightDrag = useRef<{
    pointer: number
    startY: number
    startExtra: number
  } | null>(null)
  const latest = useRef<ButtonLayout | null>(null)
  const [preview, setPreview] = useState<{
    id: string
    layout: ButtonLayout
  } | null>(null)
  const [heightPreview, setHeightPreview] = useState<number | null>(null)

  const defaultHeight = computeDefaultCanvasHeight(buttons.length, frame)
  const committedHeight = Math.max(
    520,
    Math.min(2400, (defaultHeight ?? 620) + extraHeight)
  )
  const isCompactSquare = defaultHeight === null && extraHeight <= 0
  const canvasHeight =
    heightPreview !== null
      ? Math.max(520, Math.min(2400, (defaultHeight ?? 620) + heightPreview))
      : isCompactSquare
        ? null
        : committedHeight
  // Tỉ lệ giữ nguyên chiều cao pixel & vị trí Y của các nút ngay trong lúc đang kéo mép khung
  const yScale =
    heightPreview !== null && canvasHeight ? committedHeight / canvasHeight : 1

  function minExtraHeightForButtons(currentLayouts: ButtonLayout[]) {
    if (currentLayouts.length === 0) return -200
    const maxBottomRatio = Math.max(
      ...currentLayouts.map(item => (item.y + item.height) / 100)
    )
    const minNeededPx = Math.ceil(maxBottomRatio * committedHeight) + 20
    const minPx = Math.max(520, minNeededPx)
    return minPx - (defaultHeight ?? 620)
  }

  function begin(
    event: PointerEvent<HTMLElement>,
    id: string,
    layout: ButtonLayout,
    mode: Drag["mode"]
  ) {
    if (!editing || event.button !== 0 || drag.current) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    onSelect(id)
    drag.current = {
      id,
      pointer: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      layout,
      mode,
    }
    latest.current = layout
  }

  function move(event: PointerEvent<HTMLElement>) {
    const current = drag.current
    const rect = canvas.current?.getBoundingClientRect()
    if (!current || current.pointer !== event.pointerId || !rect) return
    const dx = ((event.clientX - current.startX) / rect.width) * 100
    const dy = ((event.clientY - current.startY) / rect.height) * 100
    const original = current.layout
    let layout: ButtonLayout
    if (current.mode === "move") {
      const nextY = original.y + dy
      layout = {
        ...original,
        x: clamp(original.x + dx, 0, 100 - original.width),
        y: clamp(nextY, 0, 100 - original.height),
      }
    } else if (original.shape === "circle") {
      const size = clamp(
        original.width + (dx + dy) / 2,
        6,
        Math.min(100 - original.x, 100 - original.y)
      )
      layout = { ...original, width: size, height: size }
    } else {
      layout = {
        ...original,
        width: clamp(original.width + dx, 8, 100 - original.x),
        height: clamp(original.height + dy, 6, 100 - original.y),
      }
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

  function keyboard(
    event: KeyboardEvent<HTMLButtonElement>,
    id: string,
    layout: ButtonLayout
  ) {
    if (!editing) return
    const directions: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }
    const direction = directions[event.key]
    if (!direction) return
    event.preventDefault()
    onSelect(id)
    const step = event.shiftKey ? 5 : 1
    onChange(id, {
      ...layout,
      x: clamp(layout.x + direction[0] * step, 0, 100 - layout.width),
      y: clamp(layout.y + direction[1] * step, 0, 100 - layout.height),
    })
  }

  function beginHeightDrag(event: PointerEvent<HTMLButtonElement>) {
    if (!editing || !onHeightChange || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    heightDrag.current = {
      pointer: event.pointerId,
      startY: event.clientY,
      startExtra: extraHeight,
    }
  }

  function moveHeightDrag(event: PointerEvent<HTMLButtonElement>) {
    const current = heightDrag.current
    if (!current || current.pointer !== event.pointerId) return
    const delta = event.clientY - current.startY
    const minExtra = minExtraHeightForButtons(
      buttonLayouts(buttons, committedHeight)
    )
    const nextExtra = clamp(current.startExtra + delta, minExtra, 1800)
    setHeightPreview(nextExtra)
  }

  function finishHeightDrag(
    event: PointerEvent<HTMLButtonElement>,
    cancel = false
  ) {
    const current = heightDrag.current
    if (!current || current.pointer !== event.pointerId) return
    if (!cancel && heightPreview !== null && onHeightChange) {
      onHeightChange(Math.round(heightPreview), committedHeight)
    }
    heightDrag.current = null
    setHeightPreview(null)
  }

  const layouts = buttonLayouts(buttons, committedHeight)

  return (
    <div
      className={`mx-auto w-full ${wide ? "max-w-[920px]" : "max-w-[680px]"}`}
    >
      <div
        ref={canvas}
        className={`relative w-full rounded-xl ${canvasHeight === null ? "aspect-square" : ""}`}
        style={canvasHeight ? { height: `${canvasHeight}px` } : undefined}
      >
        <div className="pointer-events-none absolute inset-0 text-border [&_ellipse]:fill-transparent [&_path]:fill-transparent [&_rect]:fill-transparent [&_ellipse]:stroke-current [&_path]:stroke-current [&_rect]:stroke-current [&_svg]:stroke-[3]">
          <ShapeOutline shape={frame} frame />
        </div>
        {buttons.map((button, index) => {
          const stored = layouts[index]
          const layout = preview?.id === button.id ? preview.layout : stored
          const Icon = remoteIcons[button.icon]
          const color =
            buttonColors.find(item => item.value === button.color)?.className ??
            buttonColors[0].className
          const isSelected = editing && selected === button.id
          return (
            <div
              key={button.id}
              className="absolute"
              style={{
                left: `${layout.x}%`,
                top: `${layout.y * yScale}%`,
                width: `${layout.width}%`,
                height: `${layout.height * yScale}%`,
                zIndex: isSelected ? 3 : 1,
              }}
            >
              <button
                type="button"
                aria-label={
                  editing ? `Chọn và di chuyển ${button.name}` : button.name
                }
                aria-pressed={editing ? isSelected : undefined}
                className={`relative flex size-full flex-col items-center justify-center gap-1 overflow-hidden px-1.5 text-center font-medium transition-transform ${color} ${layout.shape === "square" ? "rounded-xl border" : ""} ${layout.shape === "circle" ? "rounded-full border" : ""} ${editing ? "touch-none cursor-move" : "cursor-pointer active:scale-95"} ${isSelected ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""} ${layout.shape === "arc" ? "border-transparent bg-transparent" : ""}`}
                onPointerDown={event => begin(event, button.id, stored, "move")}
                onPointerMove={move}
                onPointerUp={event => finish(event)}
                onPointerCancel={event => finish(event, true)}
                onKeyDown={event => keyboard(event, button.id, stored)}
                onClick={() => {
                  if (editing) onSelect(button.id)
                  else onPress(button)
                }}
              >
                {layout.shape === "arc" && (
                  <span className="pointer-events-none absolute inset-0 [&_path]:fill-current [&_path]:fill-opacity-15 [&_path]:stroke-current [&_path]:stroke-[2]">
                    <ShapeOutline shape="arc" />
                  </span>
                )}
                <Icon className="relative size-5 shrink-0 sm:size-6" />
                <span className="relative line-clamp-2 max-w-full break-words text-xs leading-tight sm:text-sm">
                  {button.name}
                </span>
              </button>
              {isSelected && (
                <button
                  type="button"
                  aria-label={`Đổi kích thước ${button.name}`}
                  className="absolute -right-2 -bottom-2 flex size-6 touch-none cursor-nwse-resize items-center justify-center rounded-full border bg-background text-foreground shadow"
                  onPointerDown={event =>
                    begin(event, button.id, stored, "resize")
                  }
                  onPointerMove={move}
                  onPointerUp={event => finish(event)}
                  onPointerCancel={event => finish(event, true)}
                >
                  <MoveDiagonal2 className="size-3.5" />
                </button>
              )}
            </div>
          )
        })}
      </div>
      {editing && onHeightChange && (
        <div className="mt-3 flex flex-col items-center pb-32">
          <button
            type="button"
            aria-label="Kéo xuống để mở rộng chiều cao khung remote"
            title="Kéo lên/xuống để thu gọn hoặc mở rộng khung"
            className="flex h-7 w-44 touch-none cursor-ns-resize items-center justify-center gap-1.5 rounded-full border bg-muted/60 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            onPointerDown={beginHeightDrag}
            onPointerMove={moveHeightDrag}
            onPointerUp={event => finishHeightDrag(event)}
            onPointerCancel={event => finishHeightDrag(event, true)}
          >
            <GripHorizontal className="size-4" />
            <span>Kéo mở rộng khung</span>
          </button>
        </div>
      )}
    </div>
  )
}
