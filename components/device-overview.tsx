"use client"

import Link from "next/link"
import { AirVent, ChevronRight, Fan, Monitor, Projector, Tv } from "lucide-react"
import { Card } from "@/components/ui/card"
import { useWorkspace } from "@/components/workspace-provider"
import { deviceKinds, type DeviceKind } from "@/lib/demo-data"

const deviceIcons = { projector: Projector, tv: Tv, ac: AirVent, fan: Fan, other: Monitor } satisfies Record<DeviceKind, typeof Monitor>

export function DeviceOverview() {
  const { devices } = useWorkspace()
  return (
    <section className="space-y-4" aria-labelledby="overview-devices-title">
      <div>
        <h2 id="overview-devices-title" className="text-xl font-semibold tracking-tight">Thiết bị của tôi</h2>
        <p className="mt-1 text-sm text-muted-foreground">Chọn một thiết bị để mở remote điều khiển.</p>
      </div>
      {devices.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {devices.map(device => {
          const Icon = deviceIcons[device.kind]
          return <Link key={device.id} href={"/devices/" + encodeURIComponent(device.id)}
            className="rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Card className="flex flex-row items-center gap-3 p-4 transition-colors hover:bg-muted/50">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border bg-muted"><Icon className="size-5" /></span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-base font-semibold">{device.name}</div>
                <div className="mt-1 truncate text-sm text-muted-foreground">{deviceKinds.find(kind => kind.value === device.kind)?.label} · {device.room}</div>
              </div>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </Card>
          </Link>
        })}
      </div> : <div className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
        Chưa có thiết bị. <Link href="/devices" className="font-medium text-foreground underline">Thêm thiết bị</Link>
      </div>}
    </section>
  )
}
