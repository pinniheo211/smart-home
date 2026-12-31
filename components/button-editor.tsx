"use client"

import { useEffect, useState } from "react"
import { Check, Radio } from "lucide-react"
import { createLocalId } from "@/lib/local-id"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { remoteIcons } from "@/lib/remote-icons"
import { necCodeSchema } from "@/lib/ir-signal"
import { buttonColors, type RemoteButton, type RemoteIcon } from "@/lib/demo-data"

const iconLabels: Record<RemoteIcon, string> = {
  power: "Nguồn", up: "Lên", down: "Xuống", left: "Trái", right: "Phải",
  check: "Xác nhận", home: "Trang chủ", menu: "Menu", back: "Quay lại",
  plus: "Tăng", minus: "Giảm", volume: "Âm lượng",
}

export function ButtonEditor({ mode, button, onClose, onSave }: {
  mode: "add" | "edit" | "relearn"
  button?: RemoteButton
  onClose: () => void
  onSave: (button: RemoteButton) => void
}) {
  const [name, setName] = useState(button?.name ?? "")
  const [icon, setIcon] = useState<RemoteIcon>(button?.icon ?? "power")
  const [color, setColor] = useState(button?.color ?? "slate")
  const [code, setCode] = useState(button?.signal.protocol === "NEC" ? button.signal.code : "")
  const [step, setStep] = useState<"details" | "learning" | "captured">("details")
  const [error, setError] = useState("")
  const [starting, setStarting] = useState(false)

  useEffect(() => {
    if (step !== "learning") return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const deadline = Date.now() + 30000
    async function poll() {
      if (Date.now() >= deadline) {
        setError("Đã hết thời gian chờ. Hãy bắt đầu học lại.")
        return
      }
      try {
        const response = await fetch("/api/esp32/learn", { cache: "no-store" })
        if (!response.ok) throw new Error()
        const data = await response.json()
        if (!active) return
        if (data.state === "captured" && necCodeSchema.safeParse(data.code).success) {
          setCode(data.code)
          setStep("captured")
          return
        }
      } catch {
        if (active) setError("Mất kết nối ESP32. Hãy thử lại.")
        return
      }
      if (active) timer = setTimeout(poll, 1000)
    }
    void poll()
    return () => { active = false; clearTimeout(timer) }
  }, [step])

  async function startLearning() {
    setError("")
    setStarting(true)
    try {
      const response = await fetch("/api/esp32/learn", { method: "POST" })
      if (!response.ok) throw new Error()
      setStep("learning")
    } catch {
      setError("Không bắt đầu học được. Kiểm tra kết nối ESP32.")
    } finally {
      setStarting(false)
    }
  }

  function save() {
    if (!name.trim() || !necCodeSchema.safeParse(code.trim()).success) return
    onSave({ id: button?.id ?? createLocalId(), name: name.trim(), icon, color,
      signal: { protocol: "NEC", code: code.trim() } })
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent>
        <DialogTitle>{mode === "add" ? "Thêm nút điều khiển" : mode === "relearn" ? "Học lại tín hiệu" : "Chỉnh sửa nút"}</DialogTitle>
        <DialogDescription>Học tín hiệu NEC từ remote gốc hoặc nhập mã đã biết.</DialogDescription>
        {step === "details" && <div className="mt-5 space-y-4">
          <label className="flex flex-col gap-2 text-sm font-medium">Tên nút
            <Input value={name} onChange={e => setName(e.target.value)} maxLength={40} />
          </label>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Biểu tượng</legend>
            <div className="grid grid-cols-6 gap-2">
              {(Object.keys(remoteIcons) as RemoteIcon[]).map(key => {
                const Icon = remoteIcons[key]
                return <Button key={key} type="button" variant={icon === key ? "default" : "outline"} size="icon" aria-label={iconLabels[key]} aria-pressed={icon === key} onClick={() => setIcon(key)}><Icon /></Button>
              })}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Màu nút</legend>
            <div className="flex flex-wrap gap-2">
              {buttonColors.map(item => <Button key={item.value} type="button" size="sm" variant="outline" className={item.className + (color === item.value ? " ring-2 ring-foreground" : "")} aria-pressed={color === item.value} onClick={() => setColor(item.value)}>{item.label}</Button>)}
            </div>
          </fieldset>
          <label className="flex flex-col gap-2 text-sm">Mã NEC (nếu nhập tay)
            <Input value={code} onChange={e => setCode(e.target.value)} placeholder="0x01:0x02" />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Hủy</Button>
            <Button variant="outline" disabled={!name.trim() || !necCodeSchema.safeParse(code.trim()).success} onClick={save}>Lưu</Button>
            <Button disabled={!name.trim() || starting} onClick={startLearning}><Radio /> Bắt đầu học</Button>
          </div>
        </div>}
        {step === "learning" && <div className="space-y-4">
          <p className="text-sm">Hướng remote về đầu thu IR và bấm nút trong 30 giây.</p>
          {error && <Button onClick={startLearning} disabled={starting}>Thử lại</Button>}
          <Button variant="outline" onClick={onClose}>Hủy</Button>
        </div>}
        {step === "captured" && <div className="space-y-4">
          <p className="flex items-center gap-2 text-sm"><Check size={18} /> Đã nhận NEC · {code}</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={startLearning} disabled={starting}>Học lại</Button>
            <Button onClick={save}>Lưu nút</Button>
          </div>
        </div>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </DialogContent>
    </Dialog>
  )
}
