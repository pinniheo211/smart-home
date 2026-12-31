"use client"

import { useRef, useState } from "react"
import { CloudUpload, Download, HardDrive, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useWorkspace } from "@/components/workspace-provider"
import { parseWorkspace, type WorkspaceData } from "@/lib/workspace-store"

const LOCAL_STORAGE_KEY = "smart-ir-hub.workspace.v1"

export function WorkspaceTransfer() {
  const { devices, activities, refreshWorkspace } = useWorkspace()
  const input = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<{
    source: "localStorage" | "file"
    data: WorkspaceData
  } | null>(null)
  const [importing, setImporting] = useState(false)
  const [message, setMessage] = useState("")

  function download() {
    const payload = {
      devices,
      activities: activities.map(a => ({
        id: a.id,
        title: a.title,
        detail: a.detail,
      })),
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = "smart-ir-hub-backup.json"
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setMessage("Đã tạo bản sao JSON từ dữ liệu Supabase hiện tại.")
  }

  function readLocalStorage() {
    setPending(null)
    setMessage("")
    try {
      const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY)
      const data = parseWorkspace(raw)
      if (!data) {
        setMessage(
          "Không tìm thấy dữ liệu localStorage cũ trên trình duyệt này."
        )
        return
      }
      setPending({ source: "localStorage", data })
    } catch {
      setMessage("Không đọc được localStorage trên trình duyệt này.")
    }
  }

  async function readFile(file?: File) {
    setPending(null)
    setMessage("")
    if (!file) return
    try {
      const data = parseWorkspace(await file.text())
      if (!data) throw new Error()
      setPending({ source: "file", data })
    } catch {
      setMessage("Tệp không hợp lệ. Hãy chọn bản sao JSON của Smart IR Hub.")
    }
  }

  async function apply(mode: "merge" | "replace_matching") {
    if (!pending) return
    setImporting(true)
    setMessage("")
    try {
      const response = await fetch("/api/workspace/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          devices: pending.data.devices,
          activities: pending.data.activities,
        }),
      })
      const result = await response.json()
      if (!response.ok) {
        throw new Error(result.error ?? "Không nhập được dữ liệu lên Supabase.")
      }
      const s = result.summary
      setMessage(
        `Đã nhập lên Supabase: +${s.createdDevices} thiết bị (cập nhật ${s.updatedDevices}, bỏ qua ${s.skippedDevices}), +${s.createdButtons} nút (cập nhật ${s.updatedButtons}, bỏ qua ${s.skippedButtons}), +${s.importedActivities} nhật ký.`
      )
      setPending(null)
      await refreshWorkspace()
    } catch (err) {
      setMessage(
        err instanceof Error
          ? err.message
          : "Không nhập được dữ liệu lên Supabase."
      )
    } finally {
      setImporting(false)
    }
  }

  return (
    <section className="space-y-3 rounded-xl border p-4">
      <div>
        <h3 className="font-medium">Sao lưu &amp; di chuyển dữ liệu lên Supabase</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Đưa thiết bị, nút IR và bố cục từ localStorage cũ hoặc tệp JSON lên
          cloud mà không xóa hay ghi đè ngoài ý muốn.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={readLocalStorage}>
          <HardDrive /> Nhập từ localStorage
        </Button>
        <Button variant="outline" onClick={() => input.current?.click()}>
          <Upload /> Nhập tệp JSON
        </Button>
        <Button variant="outline" onClick={download}>
          <Download /> Xuất bản sao Cloud
        </Button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={event => {
            void readFile(event.target.files?.[0])
            event.target.value = ""
          }}
        />
      </div>
      {pending && (
        <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
          <p className="text-sm">
            Nguồn{" "}
            <strong>
              {pending.source === "localStorage"
                ? "localStorage trình duyệt"
                : "tệp JSON"}
            </strong>{" "}
            có <strong>{pending.data.devices.length}</strong> thiết bị,{" "}
            <strong>
              {pending.data.devices.reduce(
                (sum, d) => sum + d.buttons.length,
                0
              )}
            </strong>{" "}
            nút và <strong>{pending.data.activities.length}</strong> nhật ký.
          </p>
          <p className="text-xs text-muted-foreground">
            Chế độ “Chỉ thêm mới” sẽ bỏ qua các thiết bị/nút đã từng nhập để tránh
            ghi đè dữ liệu cloud.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={importing} onClick={() => void apply("merge")}>
              <CloudUpload /> Chỉ thêm mới (an toàn)
            </Button>
            <Button
              variant="outline"
              disabled={importing}
              onClick={() => void apply("replace_matching")}
            >
              Cập nhật mục trùng ID
            </Button>
            <Button
              variant="ghost"
              disabled={importing}
              onClick={() => setPending(null)}
            >
              Hủy
            </Button>
          </div>
        </div>
      )}
      {message && (
        <p role="status" className="text-sm text-muted-foreground">
          {message}
        </p>
      )}
    </section>
  )
}
