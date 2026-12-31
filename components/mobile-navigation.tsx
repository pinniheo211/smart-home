"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Activity, LayoutDashboard, Menu, Monitor, Settings2, X } from "lucide-react"
import { useRef } from "react"

const links = [
  { href: "/dashboard", label: "Tổng quan", icon: LayoutDashboard },
  { href: "/devices", label: "Thiết bị", icon: Monitor },
  { href: "/activity", label: "Hoạt động", icon: Activity },
  { href: "/settings", label: "Cài đặt", icon: Settings2 },
]

export function MobileNavigation() {
  const pathname = usePathname()
  const details = useRef<HTMLDetailsElement>(null)
  function close() {
    if (details.current) details.current.open = false
  }
  return <details ref={details} className="group/mobile relative md:hidden" onKeyDown={event => {
    if (event.key === "Escape" && details.current?.open) {
      close()
      details.current.querySelector("summary")?.focus()
    }
  }}>
    <summary aria-label="Mở hoặc đóng menu" className="relative z-30 flex size-11 cursor-pointer list-none items-center justify-center rounded-lg border bg-background text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden open:before:fixed open:before:inset-0 open:before:-z-10 open:before:bg-black/35">
      <Menu className="size-5 group-open/mobile:hidden" />
      <X className="hidden size-5 group-open/mobile:block" />
    </summary>
    <nav aria-label="Menu mobile" className="absolute top-full left-0 z-40 mt-2 w-60 rounded-xl border bg-popover p-2 text-popover-foreground shadow-lg">
      {links.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(href + "/")
        return <Link key={href} href={href} onClick={close} aria-current={active ? "page" : undefined}
          className={`flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium hover:bg-muted ${active ? "bg-muted" : ""}`}>
          <Icon className="size-5" />{label}
        </Link>
      })}
    </nav>
  </details>
}
