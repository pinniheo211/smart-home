"use client"

import { useState } from "react"
import Link from "next/link"
import { MoreHorizontal, Pencil, SlidersHorizontal, Trash2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { deviceKinds, type Device, type DeviceKind } from "@/lib/demo-data"

export function DataTable({ devices, onAdd, onEdit, onDelete, onManage }: {
  devices: Device[]
  onAdd: () => void
  onEdit: (device: Device) => void
  onDelete: (device: Device) => void
  onManage: (device: Device) => void
}) {
  const [filter, setFilter] = useState<"all" | DeviceKind>("all")
  const filtered = filter === "all" ? devices : devices.filter(device => device.kind === filter)
  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="text-lg font-semibold">Danh sách thiết bị</CardTitle>
          <CardDescription className="mt-1">Thêm thiết bị, sửa thông tin và tùy chỉnh các nút remote.</CardDescription>
        </div>
        <Button onClick={onAdd}><Plus /> Thêm thiết bị</Button>
      </CardHeader>
      <CardContent className="min-w-0">
        <Tabs value={filter} onValueChange={value => setFilter(value as "all" | DeviceKind)} className="mb-4">
          <TabsList className="max-w-full justify-start">
            <TabsTrigger value="all">Tất cả</TabsTrigger>
            {deviceKinds.filter(kind => devices.some(device => device.kind === kind.value)).map(kind => (
              <TabsTrigger key={kind.value} value={kind.value}>{kind.label}</TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Thiết bị</TableHead><TableHead>Loại</TableHead><TableHead>Phòng</TableHead><TableHead>Nút</TableHead><TableHead><span className="sr-only">Thao tác</span></TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map(device => (
                <TableRow key={device.id}>
                  <TableCell className="font-medium whitespace-nowrap"><Link className="text-left hover:underline" href={"/devices/" + encodeURIComponent(device.id) + "/edit"}>{device.name}</Link></TableCell>
                  <TableCell><Badge variant="outline">{deviceKinds.find(kind => kind.value === device.kind)?.label}</Badge></TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{device.room}</TableCell>
                  <TableCell>{device.buttons.length}</TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={"Tùy chọn " + device.name} />}><MoreHorizontal /></DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => onManage(device)}><SlidersHorizontal /> Chỉnh sửa nút</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onEdit(device)}><Pencil /> Sửa thông tin</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onDelete(device)}><Trash2 /> Xóa thiết bị</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
              {!filtered.length && <TableRow><TableCell colSpan={5} className="h-20 text-center text-muted-foreground">Chưa có thiết bị trong mục này.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}


