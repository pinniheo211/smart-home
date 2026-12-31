"use client"

import { useState } from "react"
import { ArrowLeft, Pencil, Plus, Radio, RotateCcw, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { RemoteCanvas, buttonLayouts, shapes } from "@/components/remote-canvas"
import {
  type ButtonLayout,
  type Device,
  type RemoteButton,
  type RemoteShape,
} from "@/lib/demo-data"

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
  const [sending, setSending] = useState(false)
  const layouts = buttonLayouts(device.buttons)
  const selectedIndex = device.buttons.findIndex(
    button => button.id === selected
  )
  const current = device.buttons[selectedIndex]
  const layout = layouts[selectedIndex]
  const frame = device.frame ?? "square"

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
    } else {
      const size = Math.min(layout.width, layout.height)
      change(current.id, { ...layout, shape, width: size, height: size })
    }
  }

  function resize(delta: number) {
    if (!current || !layout) return
    const max = Math.min(100 - layout.x, 100 - layout.y)
    const size = Math.max(10, Math.min(max, layout.width + delta))
    change(current.id, { ...layout, width: size, height: size })
  }

  async function send(button: RemoteButton) {
    if (sending) return
    setSending(true)
    setFeedback("Đang gửi " + button.name + "…")
    try {
      const resultMessage = await onPress(button, msg => setFeedback(msg))
      setFeedback(resultMessage)
    } catch (error) {
      setFeedback(
        error instanceof Error ? error.message : "Không gửi được lệnh."
      )
    } finally {
      setSending(false)
    }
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
              <Radio size={13} />{" "}
              {editing ? "Chỉnh sửa remote" : "Remote IR"}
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
                  {layout.shape !== "arc" && (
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
                  )}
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
          <p className="text-sm text-muted-foreground">
            {editing
              ? "Kéo nút đến vị trí bất kỳ trong khung. Chọn nút rồi kéo tay nắm góc để đổi kích thước. Bố cục tự lưu lên Supabase."
              : "Chạm vào nút để tạo lệnh điều khiển trên Supabase gửi tới ESP32-S3."}
          </p>
          {device.buttons.length ? (
            <RemoteCanvas
              buttons={device.buttons}
              frame={frame}
              editing={editing}
              selected={selected}
              onSelect={setSelected}
              onChange={change}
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
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
