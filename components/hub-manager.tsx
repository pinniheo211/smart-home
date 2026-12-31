"use client"

import { useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { Check, Copy, KeyRound, LogOut, Plus, Radio } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useWorkspace } from "@/components/workspace-provider"

function formatLastSeen(value: string | null) {
  if (!value) return "Chưa kết nối lần nào"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "Không rõ"
  return date.toLocaleString("vi-VN")
}

export function HubManager() {
  const router = useRouter()
  const { hubs, userEmail, refreshWorkspace } = useWorkspace()
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [issuedToken, setIssuedToken] = useState<{
    hubName: string
    token: string
  } | null>(null)
  const [copied, setCopied] = useState(false)

  async function createHub(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    setError("")
    setIssuedToken(null)
    try {
      const response = await fetch("/api/hubs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      })
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error ?? "Không tạo được Hub.")
      }
      setIssuedToken({ hubName: data.hub.name, token: data.token })
      setName("")
      await refreshWorkspace()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tạo được Hub.")
    } finally {
      setBusy(false)
    }
  }

  async function rotateToken(hubId: string, hubName: string) {
    setBusy(true)
    setError("")
    setIssuedToken(null)
    try {
      const response = await fetch(`/api/hubs/${encodeURIComponent(hubId)}/token`, {
        method: "POST",
      })
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error ?? "Không tạo lại được token.")
      }
      setIssuedToken({ hubName, token: data.token })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tạo lại được token.")
    } finally {
      setBusy(false)
    }
  }

  async function copyToken() {
    if (!issuedToken) return
    await navigator.clipboard.writeText(issuedToken.token)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  async function signOut() {
    await fetch("/auth/signout", { method: "POST" })
    router.push("/login")
    router.refresh()
  }

  return (
    <section className="space-y-4 rounded-xl border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-medium">Quản lý ESP32-S3 Hub &amp; tài khoản</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Tạo Hub để lấy token dán vào file{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
              secrets.h
            </code>{" "}
            trong Arduino IDE.
          </p>
        </div>
        {userEmail && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">{userEmail}</span>
            <Button variant="outline" size="sm" onClick={signOut}>
              <LogOut /> Đăng xuất
            </Button>
          </div>
        )}
      </div>

      <form onSubmit={createHub} className="flex flex-wrap gap-2">
        <Input
          className="max-w-xs"
          value={name}
          onChange={e => setName(e.target.value)}
          maxLength={80}
          placeholder="Ví dụ: ESP32 Phòng khách"
          required
        />
        <Button type="submit" disabled={busy || !name.trim()}>
          <Plus /> Tạo Hub mới
        </Button>
      </form>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {issuedToken && (
        <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          <p className="font-medium">
            Token mới cho “{issuedToken.hubName}” (chỉ hiển thị 1 lần):
          </p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto rounded bg-background px-2.5 py-1.5 font-mono text-xs">
              {issuedToken.token}
            </code>
            <Button type="button" size="sm" variant="outline" onClick={copyToken}>
              {copied ? <Check /> : <Copy />}
              {copied ? "Đã chép" : "Sao chép"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Dán token này vào <code>HUB_DEVICE_TOKEN</code> trong{" "}
            <code>firmware/esp32_ir_hub/secrets.h</code>. Hệ thống chỉ lưu bản
            băm SHA-256 trên database.
          </p>
        </div>
      )}

      {hubs.length > 0 ? (
        <div className="divide-y rounded-lg border">
          {hubs.map(hub => (
            <div
              key={hub.id}
              className="flex flex-wrap items-center justify-between gap-3 p-3"
            >
              <div className="flex items-center gap-3">
                <Radio className="size-4 text-muted-foreground" />
                <div>
                  <div className="flex items-center gap-2 font-medium">
                    {hub.name}
                    <Badge
                      variant="outline"
                      className={
                        hub.online
                          ? "border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                          : "text-muted-foreground"
                      }
                    >
                      {hub.online ? "Trực tuyến" : "Ngoại tuyến"}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Lần cuối: {formatLastSeen(hub.lastSeenAt)}
                    {hub.firmwareVersion ? ` · FW ${hub.firmwareVersion}` : ""}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void rotateToken(hub.id, hub.name)}
              >
                <KeyRound /> Đổi token
              </Button>
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
          Chưa có Hub nào. Tạo Hub đầu tiên để kết nối ESP32-S3.
        </p>
      )}
    </section>
  )
}
