"use client"

import { usePathname } from "next/navigation"
import { Separator } from "@/components/ui/separator"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Badge } from "@/components/ui/badge"
import { useWorkspace } from "@/components/workspace-provider"
import { ThemeToggle } from "@/components/theme-controls"

export function SiteHeader() {
  const pathname = usePathname()
  const { devices, persistence } = useWorkspace()
  const segments = pathname.split("/")
  const deviceId =
    segments[1] === "devices" && segments[2]
      ? decodeURIComponent(segments[2])
      : null
  const editing = deviceId && segments[3] === "edit"
  const device = devices.find(item => item.id === deviceId)
  const title = editing
    ? "Chỉnh sửa · " + (device?.name ?? "Thiết bị")
    : deviceId
      ? "Remote · " + (device?.name ?? "Thiết bị")
      : pathname === "/devices"
        ? "Thiết bị"
        : pathname === "/activity"
          ? "Hoạt động"
          : pathname === "/settings"
            ? "Cài đặt"
            : "Tổng quan"

  const badgeText =
    persistence === "cloud"
      ? "Supabase Cloud"
      : persistence === "pending"
        ? "Đang đồng bộ…"
        : persistence === "unconfigured"
          ? "Chưa cấu hình"
          : "Lỗi đồng bộ"
  const dotClass =
    persistence === "cloud"
      ? "bg-emerald-400"
      : persistence === "pending"
        ? "bg-amber-400"
        : "bg-red-400"

  return (
    <header className="flex h-16 shrink-0 items-center gap-2 border-b">
      <div className="flex w-full min-w-0 items-center gap-2 px-4 lg:px-6">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mx-2 h-4" />
        <h1 className="truncate text-base font-medium">{title}</h1>
        <div className="ml-auto">
          <ThemeToggle />
        </div>
        <Badge
          variant="outline"
          className="shrink-0 gap-1.5 text-muted-foreground max-sm:hidden"
        >
          <span className={`size-1.5 rounded-full ${dotClass}`} /> {badgeText}
        </Badge>
      </div>
    </header>
  )
}
