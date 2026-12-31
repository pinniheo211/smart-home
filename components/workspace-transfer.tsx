"use client"

import { useRef, useState } from "react"
import { Download, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { getWorkspaceSnapshot, parseWorkspace, updateWorkspace, type WorkspaceData } from "@/lib/workspace-store"

export function WorkspaceTransfer() {
  const input = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<WorkspaceData | null>(null)
  const [message, setMessage] = useState("")

  function download() {
    const { devices, activities } = getWorkspaceSnapshot()
    const blob = new Blob([JSON.stringify({ devices, activities }, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = "smart-ir-hub-backup.json"
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setMessage("Đã tạo bản sao dữ liệu.")
  }

  async function readFile(file?: File) {
    setPending(null)
    setMessage("")
    if (!file) return
    try {
      const data = parseWorkspace(await file.text())
      if (!data) throw new Error()
      setPending(data)
    } catch {
      setMessage("Tệp không hợp lệ. Hãy chọn bản sao JSON của Smart IR Hub.")
    }
  }

  function apply() {
    if (!pending) return
    updateWorkspace(() => pending)
    setPending(null)
    setMessage("Đã nhập dữ liệu vào trình duyệt này.")
  }

  return <section className="space-y-3 rounded-xl border p-4">
    <div>
      <h3 className="font-medium">Chuyển dữ liệu remote</h3>
      <p className="mt-1 text-sm text-muted-foreground">Xuất từ trình duyệt đang có dữ liệu rồi nhập vào trình duyệt mới.</p>
    </div>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={download}><Download /> Xuất bản sao</Button>
      <Button variant="outline" onClick={() => input.current?.click()}><Upload /> Nhập bản sao</Button>
      <input ref={input} type="file" accept=".json,application/json" className="hidden"
        onChange={event => { void readFile(event.target.files?.[0]); event.target.value = "" }} />
    </div>
    {pending && <div className="space-y-2 rounded-lg border p-3">
      <p>Bản sao có {pending.devices.length} thiết bị. Nhập sẽ thay dữ liệu hiện tại trong trình duyệt này.</p>
      <div className="flex gap-2">
        <Button onClick={apply}>Xác nhận nhập</Button>
        <Button variant="outline" onClick={() => setPending(null)}>Hủy</Button>
      </div>
    </div>}
    {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
  </section>
}
