"use client"

import { useState } from "react"
import {
  ArrowLeft,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  Radio,
  RotateCcw,
  Trash2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  RemoteCanvas,
  buttonLayouts,
  computeDefaultCanvasHeight,
  defaultLayout,
  shapes,
} from "@/components/remote-canvas"
import {
  type ButtonLayout,
  type Device,
  type RemoteButton,
  type RemoteShape,
} from "@/lib/demo-data"

type CanvasPrefs = { extraHeight: number; wide: boolean }

function prefsKey(deviceId: string) {
  return `smart-ir-hub.canvas.${deviceId}`
}

function readCanvasPrefs(deviceId: string): CanvasPrefs {
  if (typeof window === "undefined") return { extraHeight: 0, wide: false }
  try {
    const raw = window.localStorage.getItem(prefsKey(deviceId))
    if (!raw) return { extraHeight: 0, wide: false }
    const parsed = JSON.parse(raw) as Partial<CanvasPrefs>
    return {
      extraHeight:
        typeof parsed.extraHeight === "number" ? parsed.extraHeight : 0,
      wide: Boolean(parsed.wide),
    }
  } catch {
    return { extraHeight: 0, wide: false }
  }
}

function writeCanvasPrefs(deviceId: string, prefs: CanvasPrefs) {
  try {
    window.localStorage.setItem(prefsKey(deviceId), JSON.stringify(prefs))
  } catch {
    // Bỏ qua nếu trình duyệt chặn localStorage
  }
}

export function RemotePanel({
  device,
  editing = false,
  onBack,
  onAdd,
  onEdit,
  onRelearn,
  onDelete,
  onReorder,
  onFrame,
  onPress,
}: {
  device: Device
  editing?: boolean
  onBack: () => void
  onAdd: () => void
  onEdit: (button: RemoteButton) => void
  onRelearn: (button: RemoteButton) => void
  onDelete: (button: RemoteButton) => void
  onReorder: (buttons: RemoteButton[]) => void
  onFrame: (frame: RemoteShape) => void
  onPress: (
    button: RemoteButton,
    onProgress: (message: string) => void
  ) => Promise<string>
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const [feedback, setFeedback] = useState("")
  const [inFlight, setInFlight] = useState(0)
  const [canvasPrefs, setCanvasPrefs] = useState<CanvasPrefs>(() =>
    readCanvasPrefs(device.id)
  )

  const frame = device.frame ?? "square"
  const baseHeight = computeDefaultCanvasHeight(device.buttons.length, frame)
  const displayHeight =
    baseHeight === null && canvasPrefs.extraHeight <= 0
      ? null
      : Math.max(
          520,
          Math.min(2400, (baseHeight ?? 620) + canvasPrefs.extraHeight)
        )
  const effectiveHeightPx = displayHeight ?? 620
  const layouts = buttonLayouts(device.buttons, effectiveHeightPx)
  const selectedIndex = device.buttons.findIndex(
    button => button.id === selected
  )
  const current = device.buttons[selectedIndex]
  const layout = layouts[selectedIndex]

  function updateCanvasPrefs(next: CanvasPrefs) {
    const clamped: CanvasPrefs = {
      extraHeight: Math.max(-200, Math.min(1800, next.extraHeight)),
      wide: next.wide,
    }
    setCanvasPrefs(clamped)
    writeCanvasPrefs(device.id, clamped)
  }

  // Đổi chiều cao khung nhưng giữ NGUYÊN kích thước pixel và vị trí Y của tất cả nút bên trong
  function changeCanvasHeight(nextExtraHeight: number, previousHeightPx?: number) {
    const basePx = baseHeight ?? 620
    const oldHeightPx =
      previousHeightPx ??
      Math.max(520, Math.min(2400, basePx + canvasPrefs.extraHeight))

    // Không cho thu gọn làm cắt ngang nút nằm thấp nhất
    const maxBottomRatio =
      layouts.length > 0
        ? Math.max(...layouts.map(item => (item.y + item.height) / 100))
        : 0
    const minNeededHeightPx = Math.max(
      520,
      Math.ceil(maxBottomRatio * oldHeightPx) + 20
    )

    const targetHeightPx = Math.max(
      minNeededHeightPx,
      Math.min(2400, basePx + nextExtraHeight)
    )
    const finalExtra = Math.round(targetHeightPx - basePx)

    if (targetHeightPx !== oldHeightPx && device.buttons.length > 0) {
      const ratio = oldHeightPx / targetHeightPx
      onReorder(
        device.buttons.map((button, index) => {
          const item = layouts[index]
          return {
            ...button,
            layout: {
              ...item,
              y: item.y * ratio,
              height: item.height * ratio,
            },
          }
        })
      )
    }

    updateCanvasPrefs({
      ...canvasPrefs,
      extraHeight: finalExtra,
    })
  }

  function change(id: string, next: ButtonLayout) {
    onReorder(
      device.buttons.map((button, index) => ({
        ...button,
        layout: button.id === id ? next : layouts[index],
      }))
    )
  }

  function changeShape(shape: RemoteShape) {
    if (!current || !layout) return
    if (shape === "arc") {
      change(current.id, { ...layout, shape })
    } else if (shape === "circle") {
      const size = Math.min(layout.width, layout.height)
      change(current.id, { ...layout, shape, width: size, height: size })
    } else {
      change(current.id, { ...layout, shape })
    }
  }

  function resize(delta: number) {
    if (!current || !layout) return
    const maxW = 100 - layout.x
    const maxH = 100 - layout.y
    if (layout.shape === "circle") {
      const size = Math.max(6, Math.min(Math.min(maxW, maxH), layout.width + delta))
      change(current.id, { ...layout, width: size, height: size })
    } else {
      change(current.id, {
        ...layout,
        width: Math.max(8, Math.min(maxW, layout.width + delta)),
        height: Math.max(6, Math.min(maxH, layout.height + delta)),
      })
    }
  }

  function autoArrange() {
    const count = device.buttons.length
    onReorder(
      device.buttons.map((button, index) => ({
        ...button,
        layout: {
          ...defaultLayout(index, count, effectiveHeightPx),
          shape: button.layout?.shape ?? "square",
        },
      }))
    )
  }

  function send(button: RemoteButton) {
    // Không khóa nút bấm để người dùng bấm liên tiếp (Vol+, Xuống, OK...) mượt như remote thật
    setInFlight(count => count + 1)
    setFeedback("Đang gửi " + button.name + "…")
    void onPress(button, msg => setFeedback(msg))
      .then(resultMessage => setFeedback(resultMessage))
      .catch(error =>
        setFeedback(
          error instanceof Error ? error.message : "Không gửi được lệnh."
        )
      )
      .finally(() => setInFlight(count => Math.max(0, count - 1)))
  }

  return (
    <div className="flex flex-col gap-5">
      <Button variant="ghost" className="self-start" onClick={onBack}>
        <ArrowLeft /> {editing ? "Về trang Thiết bị" : "Về Tổng quan"}
      </Button>
      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="text-2xl font-semibold tracking-tight">
              {device.name}
            </CardTitle>
            <CardDescription className="mt-1">
              {device.room} · {device.buttons.length} nút điều khiển
            </CardDescription>
            <Badge variant="outline" className="mt-3">
              <Radio size={13} /> {editing ? "Chỉnh sửa remote" : "Remote IR"}
            </Badge>
          </div>
          {editing && (
            <Button onClick={onAdd}>
              <Plus /> Thêm nút
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-5">
          {editing && (
            <div className="space-y-4 rounded-xl border bg-muted/20 p-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <p className="mb-2 text-sm font-medium">Khung remote</p>
                  <div className="flex flex-wrap gap-2">
                    {shapes.map(shape => (
                      <Button
                        key={shape.value}
                        size="sm"
                        variant={frame === shape.value ? "default" : "outline"}
                        aria-pressed={frame === shape.value}
                        onClick={() => onFrame(shape.value)}
                      >
                        {shape.label}
                      </Button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="mb-2 text-sm font-medium">
                    Không gian kéo thả
                    {displayHeight ? ` (${displayHeight}px)` : ""}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        changeCanvasHeight(canvasPrefs.extraHeight - 140)
                      }
                    >
                      − Thu gọn
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        changeCanvasHeight(canvasPrefs.extraHeight + 140)
                      }
                    >
                      + Mở rộng khung
                    </Button>
                    <Button
                      size="sm"
                      variant={canvasPrefs.wide ? "default" : "outline"}
                      aria-pressed={canvasPrefs.wide}
                      onClick={() =>
                        updateCanvasPrefs({
                          ...canvasPrefs,
                          wide: !canvasPrefs.wide,
                        })
                      }
                    >
                      {canvasPrefs.wide ? <Minimize2 /> : <Maximize2 />}
                      {canvasPrefs.wide ? "Vừa" : "Rộng"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={autoArrange}
                      disabled={device.buttons.length === 0}
                    >
                      <LayoutGrid /> Tự xếp lại
                    </Button>
                  </div>
                </div>
              </div>

              <div>
                <label
                  className="mb-2 block text-sm font-medium"
                  htmlFor="selected-remote-button"
                >
                  Nút đang chỉnh
                </label>
                <select
                  id="selected-remote-button"
                  value={current?.id ?? ""}
                  onChange={event => setSelected(event.target.value || null)}
                  className="h-9 w-full max-w-xs rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">Chọn nút trên khung</option>
                  {device.buttons.map(button => (
                    <option key={button.id} value={button.id}>
                      {button.name}
                    </option>
                  ))}
                </select>
              </div>
              {current && layout && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {shapes.map(shape => (
                      <Button
                        key={shape.value}
                        size="sm"
                        variant={
                          layout.shape === shape.value ? "default" : "outline"
                        }
                        aria-pressed={layout.shape === shape.value}
                        onClick={() => changeShape(shape.value)}
                      >
                        {shape.label}
                      </Button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm">Kích thước</span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => resize(-2)}
                    >
                      −
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => resize(2)}
                    >
                      +
                    </Button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onEdit(current)}
                    >
                      <Pencil /> Sửa nút
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onRelearn(current)}
                    >
                      <RotateCcw /> Học lại
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onDelete(current)}
                    >
                      <Trash2 /> Xóa
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {device.buttons.length ? (
            <RemoteCanvas
              buttons={device.buttons}
              frame={frame}
              editing={editing}
              selected={selected}
              wide={canvasPrefs.wide}
              extraHeight={canvasPrefs.extraHeight}
              onSelect={setSelected}
              onChange={change}
              onHeightChange={(nextExtra, prevHeightPx) =>
                changeCanvasHeight(nextExtra, prevHeightPx)
              }
              onPress={button => {
                void send(button)
              }}
            />
          ) : (
            <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              Remote chưa có nút. Chọn “Thêm nút” để bắt đầu.
            </div>
          )}
          {!editing && (
            <p role="status" className="min-h-5 text-sm text-muted-foreground">
              {feedback}
              {inFlight > 1 ? ` (${inFlight} lệnh đang xử lý)` : ""}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
