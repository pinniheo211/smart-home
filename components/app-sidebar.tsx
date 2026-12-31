"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  LayoutDashboard,
  Monitor,
  Activity,
  Settings2,
  Radio,
  House,
} from "lucide-react"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  useSidebar,
} from "@/components/ui/sidebar"
import { useWorkspace } from "@/components/workspace-provider"

const items = [
  { href: "/dashboard", label: "Tổng quan", icon: LayoutDashboard },
  { href: "/devices", label: "Thiết bị", icon: Monitor },
  { href: "/activity", label: "Hoạt động", icon: Activity },
]

export function AppSidebar() {
  const pathname = usePathname()
  const { userEmail, persistence } = useWorkspace()
  const { isMobile, toggleSidebar } = useSidebar()
  const controlView = /^\/devices\/[^/]+$/.test(pathname)
  const activePath = controlView ? "/dashboard" : pathname
  function closeMobile() {
    if (isMobile) toggleSidebar()
  }
  return (
    <Sidebar collapsible="icon" variant="inset">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              tooltip="Smart IR Hub"
              render={<Link href="/dashboard" onClick={closeMobile} />}
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Radio className="size-4" />
              </span>
              <span className="grid flex-1 text-left leading-tight">
                <span className="truncate font-semibold">Smart IR Hub</span>
                <span className="truncate text-xs text-muted-foreground">
                  Nhà của tôi
                </span>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Không gian làm việc</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {items.map(({ href, label, icon: Icon }) => (
                <SidebarMenuItem key={href}>
                  <SidebarMenuButton
                    isActive={
                      activePath === href || activePath.startsWith(href + "/")
                    }
                    tooltip={label}
                    render={<Link href={href} onClick={closeMobile} />}
                  >
                    <Icon />
                    <span>{label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Cài đặt"
              isActive={pathname === "/settings"}
              render={<Link href="/settings" onClick={closeMobile} />}
            >
              <Settings2 />
              <span>Cài đặt</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <div className="flex items-center gap-2 rounded-lg p-2 group-data-[collapsible=icon]:hidden">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted">
                <House />
              </span>
              <span className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">
                  {userEmail ?? "Nhà của tôi"}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {persistence === "cloud"
                    ? "Đã đồng bộ Cloud"
                    : "Chưa đồng bộ"}
                </span>
              </span>
            </div>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
