"use client"

import { useEffect, useState } from "react"
import { Check, Radio } from "lucide-react"
import { createLocalId } from "@/lib/local-id"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { remoteIcons } from "@/lib/remote-icons"
import { necCodeSchema } from "@/lib/ir-signal"
import {
  buttonColors,
  type RemoteButton,
  type RemoteIcon,
} from "@/lib/demo-data"
import { useWorkspace } from "@/components/workspace-provider"

const iconLabels: Record<RemoteIcon, string> = {
  power: "Nguồn",
  up: "Lên",
  down: "Xuống",
  left: "Trái",
  right: "Phải",
  check: "Xác nhận",
  home: "Trang chủ",
  menu: "Menu",
  back: "Quay lại",
  plus: "Tăng",
  minus: "Giảm",
  volume: "Âm lượng",
}

export function ButtonEditor({
  mode,
  deviceId,
  button,
  onClose,
  onSave,
}: {
  mode: "add" | "edit" | "relearn"
  deviceId?: string
  button?: RemoteButton
  onClose: () => void
  onSave: (button: RemoteButton) => void
}) {
  const { isRealtimeReady, sendRealtimeLearn } = useWorkspace()
  const [name, setName] = useState(button?.name ?? "")
  const [icon, setIcon] = useState<RemoteIcon>(button?.icon ?? "power")
  const [color, setColor] = useState(button?.color ?? "slate")
  const [code, setCode] = useState(
    button?.signal.protocol === "NEC" ? button.signal.code : ""
  )
  const [step, setStep] = useState<"details" | "learning" | "captured">(
    "details"
  )
  const [commandId, setCommandId] = useState<string | null>(null)
  const [transport, setTransport] = useState<"realtime" | "http">("http")
  const [error, setError] = useState("")
  const [starting, setStarting] = useState(false)

  useEffect(() => {
    if (step !== "learning" || transport !== "http" || !commandId) return
    const activeCommandId = commandId
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const deadline = Date.now() + 38000

    async function poll() {
      if (!active) return
      if (Date.now() >= deadline) {
        setError("Đã hết thời gian chờ. Hãy bắt đầu học lại.")
        return
      }
      try {
        const response = await fetch(
          `/api/esp32/learn?commandId=${encodeURIComponent(activeCommandId)}`,
          { cache: "no-store" }
        )
        const data = await response.json()
        if (!active) return
        if (!response.ok) {
          setError(data.error ?? "Không đọc được trạng thái học.")
          return
        }
        if (
          data.state === "captured" &&
          necCodeSchema.safeParse(data.code).success
        ) {
          setCode(data.code)
          setStep("captured")
          return
        }
        if (data.state === "failed" || data.state === "expired") {
          setError(
            data.error ??
              (data.state === "expired"
                ? "Lệnh học đã hết hạn."
                : "Học tín hiệu thất bại.")
          )
          return
        }
      } catch {
        if (active) setError("Mất kết nối API. Hãy thử lại.")
        return
      }
      if (active) timer = setTimeout(poll, 1000)
    }

    void poll()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [step, transport, commandId])

  async function startLearning() {
    setError("")
    setStarting(true)
    try {
      // Ưu tiên gửi lệnh học qua Realtime WebSocket (tức thì, không chờ polling)
      if (isRealtimeReady()) {
        setTransport("realtime")
        setStep("learning")
        setStarting(false)
        const result = await sendRealtimeLearn(deviceId)
        if (result.ok && result.code && necCodeSchema.safeParse(result.code).success) {
          setCode(result.code)
          setStep("captured")
        } else {
          setError(result.error ?? "Học tín hiệu thất bại.")
        }
        return
      }

      // Dự phòng HTTP Supabase nếu ESP32 chưa kết nối WebSocket
      setTransport("http")
      const response = await fetch("/api/esp32/learn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(deviceId ? { deviceId } : {}),
      })
      const data = await response.json()
      if (!response.ok || !data.commandId) {
        throw new Error(data.error ?? "Không bắt đầu học được.")
      }
      setCommandId(data.commandId)
      setStep("learning")
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không bắt đầu học được. Kiểm tra kết nối ESP32."
      )
    } finally {
      setStarting(false)
    }
  }

  function save() {
    if (!name.trim() || !necCodeSchema.safeParse(code.trim()).success) return
    onSave({
      id: button?.id ?? createLocalId(),
      name: name.trim(),
      icon,
      color,
      signal: { protocol: "NEC", code: code.trim() },
    })
  }

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose()
      }}
    >
      <DialogContent>
        <DialogTitle>
          {mode === "add"
            ? "Thêm nút điều khiển"
            : mode === "relearn"
              ? "Học lại tín hiệu"
              : "Chỉnh sửa nút"}
        </DialogTitle>
        <DialogDescription>
          Học tín hiệu NEC từ remote gốc qua ESP32-S3 hoặc nhập mã đã biết.
        </DialogDescription>
        {step === "details" && (
          <div className="mt-5 space-y-4">
            <label className="flex flex-col gap-2 text-sm font-medium">
              Tên nút
              <Input
                value={name}
                onChange={e => setName(e.target.value)}
                maxLength={40}
              />
            </label>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Biểu tượng</legend>
              <div className="grid grid-cols-6 gap-2">
                {(Object.keys(remoteIcons) as RemoteIcon[]).map(key => {
                  const Icon = remoteIcons[key]
                  return (
                    <Button
                      key={key}
                      type="button"
                      variant={icon === key ? "default" : "outline"}
                      size="icon"
                      aria-label={iconLabels[key]}
                      aria-pressed={icon === key}
                      onClick={() => setIcon(key)}
                    >
                      <Icon />
                    </Button>
                  )
                })}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Màu nút</legend>
              <div className="flex flex-wrap gap-2">
                {buttonColors.map(item => (
                  <Button
                    key={item.value}
                    type="button"
                    size="sm"
                    variant="outline"
                    className={
                      item.className +
                      (color === item.value ? " ring-2 ring-foreground" : "")
                    }
                    aria-pressed={color === item.value}
                    onClick={() => setColor(item.value)}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
            </fieldset>
            <label className="flex flex-col gap-2 text-sm">
              Mã NEC (nếu nhập tay)
              <Input
                value={code}
                onChange={e => setCode(e.target.value)}
                placeholder="0x01:0x02"
              />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={onClose}>
                Hủy
              </Button>
              <Button
                variant="outline"
                disabled={
                  !name.trim() || !necCodeSchema.safeParse(code.trim()).success
                }
                onClick={save}
              >
                Lưu
              </Button>
              <Button
                disabled={!name.trim() || starting}
                onClick={() => void startLearning()}
              >
                <Radio /> Bắt đầu học
              </Button>
            </div>
          </div>
        )}
        {step === "learning" && (
          <div className="space-y-4">
            <p className="text-sm">
              {transport === "realtime"
                ? "Đã gửi lệnh học qua Realtime WebSocket. Hướng remote về đầu thu IR và bấm nút trong 30 giây."
                : "Lệnh học đã gửi lên Supabase. Hướng remote về đầu thu IR và bấm nút trong 30 giây."}
            </p>
            {error && (
              <Button onClick={() => void startLearning()} disabled={starting}>
                Thử lại
              </Button>
            )}
            <Button variant="outline" onClick={onClose}>
              Hủy
            </Button>
          </div>
        )}
        {step === "captured" && (
          <div className="space-y-4">
            <p className="flex items-center gap-2 text-sm">
              <Check size={18} /> Đã nhận NEC · {code}
            </p>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => void startLearning()}
                disabled={starting}
              >
                Học lại
              </Button>
              <Button onClick={save}>Lưu nút</Button>
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
