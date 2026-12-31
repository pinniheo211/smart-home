import { Monitor, SlidersHorizontal, Radio, Activity } from "lucide-react"
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardFooter,
} from "@/components/ui/card"
import type { Device } from "@/lib/demo-data"

export function SectionCards({
  devices,
  activityCount,
  hubOnline = false,
  hasHub = false,
}: {
  devices: Device[]
  activityCount: number
  hubOnline?: boolean
  hasHub?: boolean
}) {
  const hubLabel = !hasHub
    ? "Chưa tạo Hub"
    : hubOnline
      ? "Trực tuyến"
      : "Ngoại tuyến"

  const cards = [
    {
      label: "Thiết bị",
      value: devices.length,
      icon: Monitor,
      note: "Đồng bộ trên Supabase",
    },
    {
      label: "Nút điều khiển",
      value: devices.reduce((total, item) => total + item.buttons.length, 0),
      icon: SlidersHorizontal,
      note: "Tổng số nút đã lưu",
    },
    {
      label: "IR Hub",
      value: hubLabel,
      icon: Radio,
      note: hasHub ? "Kết nối HTTP qua API" : "Tạo Hub trong Cài đặt",
    },
    {
      label: "Thao tác",
      value: activityCount,
      icon: Activity,
      note: "Nhật ký gần nhất",
    },
  ]

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 min-[900px]:grid-cols-4">
      {cards.map(({ label, value, icon: Icon, note }) => (
        <Card key={label} size="sm">
          <CardHeader>
            <CardDescription className="flex items-center justify-between gap-2">
              {label}
              <Icon className="size-4" />
            </CardDescription>
            <CardTitle className="text-xl font-semibold tracking-tight tabular-nums">
              {value}
            </CardTitle>
          </CardHeader>
          <CardFooter className="text-xs text-muted-foreground">
            {note}
          </CardFooter>
        </Card>
      ))}
    </div>
  )
}
