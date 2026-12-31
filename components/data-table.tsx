"use client"

import { useState } from "react"
import Link from "next/link"
import {
  AirVent,
  Fan,
  Monitor,
  MoreHorizontal,
  Pencil,
  Plus,
  Projector,
  Radio,
  SlidersHorizontal,
  Trash2,
  Tv,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { deviceKinds, type Device, type DeviceKind } from "@/lib/demo-data"

const deviceIcons = {
  projector: Projector,
  tv: Tv,
  ac: AirVent,
  fan: Fan,
  other: Monitor,
} satisfies Record<DeviceKind, typeof Monitor>

export function DataTable({
  devices,
  onAdd,
  onEdit,
  onDelete,
  onManage,
}: {
  devices: Device[]
  onAdd: () => void
  onEdit: (device: Device) => void
  onDelete: (device: Device) => void
  onManage: (device: Device) => void
}) {
  const [filter, setFilter] = useState<"all" | DeviceKind>("all")
  const filtered =
    filter === "all"
      ? devices
      : devices.filter(device => device.kind === filter)

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="text-lg font-semibold">
            Danh sách thiết bị
          </CardTitle>
          <CardDescription className="mt-1">
            Thêm thiết bị, sửa thông tin và tùy chỉnh các nút remote.
          </CardDescription>
        </div>
        <Button onClick={onAdd}>
          <Plus /> Thêm thiết bị
        </Button>
      </CardHeader>
      <CardContent className="min-w-0">
        <Tabs
          value={filter}
          onValueChange={value => setFilter(value as "all" | DeviceKind)}
          className="mb-4"
        >
          <TabsList className="max-w-full justify-start overflow-x-auto">
            <TabsTrigger value="all">Tất cả</TabsTrigger>
            {deviceKinds
              .filter(kind => devices.some(device => device.kind === kind.value))
              .map(kind => (
                <TabsTrigger key={kind.value} value={kind.value}>
                  {kind.label}
                </TabsTrigger>
              ))}
          </TabsList>
        </Tabs>

        {filtered.length ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map(device => {
              const Icon = deviceIcons[device.kind]
              const kindLabel = deviceKinds.find(
                kind => kind.value === device.kind
              )?.label
              return (
                <Card
                  key={device.id}
                  className="flex flex-col justify-between gap-4 p-4 transition-colors hover:bg-muted/30"
                >
                  <div className="flex items-start gap-3">
                    <Link
                      href={"/devices/" + encodeURIComponent(device.id)}
                      className="flex size-11 shrink-0 items-center justify-center rounded-xl border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={"Mở remote " + device.name}
                    >
                      <Icon className="size-5" />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <Link
                        href={"/devices/" + encodeURIComponent(device.id)}
                        className="block truncate text-base font-semibold hover:underline"
                      >
                        {device.name}
                      </Link>
                      <p className="mt-0.5 truncate text-sm text-muted-foreground">
                        {device.room}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline">{kindLabel}</Badge>
                        <Badge variant="secondary">
                          {device.buttons.length} nút
                        </Badge>
                      </div>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={"Tùy chọn " + device.name}
                          />
                        }
                      >
                        <MoreHorizontal />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => onManage(device)}>
                          <SlidersHorizontal /> Chỉnh sửa nút
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onEdit(device)}>
                          <Pencil /> Sửa thông tin
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onDelete(device)}>
                          <Trash2 /> Xóa thiết bị
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  <div className="flex items-center gap-2 border-t pt-3">
                    <Button
                      nativeButton={false}
                      render={
                        <Link
                          href={"/devices/" + encodeURIComponent(device.id)}
                        />
                      }
                      size="sm"
                      className="flex-1"
                    >
                      <Radio /> Điều khiển
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onManage(device)}
                    >
                      <SlidersHorizontal /> Sửa nút
                    </Button>
                  </div>
                </Card>
              )
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            Chưa có thiết bị trong mục này.
          </div>
        )}
      </CardContent>
    </Card>
  )
}
