"use client"

import { createLocalId } from "@/lib/local-id"

import { createContext, useContext, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react"
import { ButtonEditor } from "@/components/button-editor"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { deviceKinds, type Activity, type Device, type DeviceKind, type RemoteButton, type RemoteShape } from "@/lib/demo-data"
import { getServerWorkspaceSnapshot, getWorkspaceSnapshot, subscribeWorkspace, updateWorkspace, type WorkspaceSnapshot } from "@/lib/workspace-store"

type Modal =
  | { type: "add" }
  | { type: "edit" | "delete"; device: Device }
  | { type: "button-add"; deviceId: string }
  | { type: "button-edit" | "button-relearn" | "button-delete"; deviceId: string; button: RemoteButton }
  | null

type WorkspaceContextValue = {
  devices: Device[]
  activities: Activity[]
  persistence: WorkspaceSnapshot["persistence"]
  setModal: (modal: Modal) => void
  updateButtons: (deviceId: string, buttons: RemoteButton[]) => void
  updateFrame: (deviceId: string, frame: RemoteShape) => void
  record: (title: string, detail: string) => void
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)

export function useWorkspace() {
  const context = useContext(WorkspaceContext)
  if (!context) throw new Error("WorkspaceProvider is required")
  return context
}

function DeviceForm({ device, onSave }: { device?: Device; onSave: (device: Device) => void }) {
  const [name, setName] = useState(device?.name ?? "")
  const [room, setRoom] = useState(device?.room ?? "")
  const [kind, setKind] = useState<DeviceKind>(device?.kind ?? "projector")
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) return
    onSave({ ...device, id: device?.id ?? createLocalId(), name: name.trim(), room: room.trim() || "Chưa chọn phòng", kind, buttons: device?.buttons ?? [] })
  }
  return (
    <form onSubmit={submit} className="mt-5 flex flex-col gap-4">
      <label className="flex flex-col gap-2 text-sm font-medium">Tên thiết bị
        <Input required maxLength={60} value={name} onChange={e => setName(e.target.value)} placeholder="Ví dụ: Máy chiếu phòng khách" />
      </label>
      <label className="flex flex-col gap-2 text-sm font-medium">Loại thiết bị
        <select className="h-9 rounded-lg border border-input bg-background px-3 text-sm" value={kind} onChange={e => setKind(e.target.value as DeviceKind)}>
          {deviceKinds.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-2 text-sm font-medium">Phòng
        <Input maxLength={40} value={room} onChange={e => setRoom(e.target.value)} placeholder="Ví dụ: Phòng khách" />
      </label>
      <Button type="submit">{device ? "Lưu thay đổi" : "Thêm thiết bị"}</Button>
    </form>
  )
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { devices, activities, persistence } = useSyncExternalStore(subscribeWorkspace, getWorkspaceSnapshot, getServerWorkspaceSnapshot)
  const [modal, setModal] = useState<Modal>(null)

  function setDevices(update: (previous: Device[]) => Device[]) {
    updateWorkspace(previous => ({ ...previous, devices: update(previous.devices) }))
  }
  function record(title: string, detail: string) {
    const item = { id: createLocalId(), title, detail }
    updateWorkspace(previous => ({ ...previous, activities: [item, ...previous.activities].slice(0, 50) }))
  }
  function saveDevice(device: Device) {
    const exists = devices.some(item => item.id === device.id)
    setDevices(previous => exists ? previous.map(item => item.id === device.id ? device : item) : [...previous, device])
    record(exists ? "Đã sửa thiết bị" : "Đã thêm thiết bị", device.name)
    setModal(null)
  }
  function deleteDevice(device: Device) {
    setDevices(previous => previous.filter(item => item.id !== device.id))
    record("Đã xóa thiết bị", device.name)
    setModal(null)
  }
  function updateButtons(deviceId: string, buttons: RemoteButton[]) {
    setDevices(previous => previous.map(device => device.id === deviceId ? { ...device, buttons } : device))
  }
  function updateFrame(deviceId: string, frame: RemoteShape) {
    setDevices(previous => previous.map(device => device.id === deviceId ? { ...device, frame } : device))
  }
  function saveButton(deviceId: string, button: RemoteButton) {
    const device = devices.find(item => item.id === deviceId)
    if (!device) return
    const exists = device.buttons.some(item => item.id === button.id)
    updateButtons(deviceId, exists ? device.buttons.map(item => item.id === button.id ? { ...item, ...button } : item) : [...device.buttons, button])
    record(exists ? "Đã cập nhật nút" : "Đã thêm nút", button.name)
    setModal(null)
  }
  return (
    <WorkspaceContext.Provider value={{ devices, activities, persistence, setModal, updateButtons, updateFrame, record }}>
      {children}
      {persistence === "memory" && <p role="alert" className="fixed right-4 bottom-4 z-50 max-w-sm rounded-xl border bg-popover p-4 text-sm text-popover-foreground shadow-lg">Trình duyệt không cho lưu dữ liệu cục bộ. Thay đổi chỉ được giữ trong phiên hiện tại.</p>}
      {(modal?.type === "button-add" || modal?.type === "button-edit" || modal?.type === "button-relearn") ?
        <ButtonEditor key={modal.type + ("button" in modal ? modal.button.id : "")}
          mode={modal.type === "button-add" ? "add" : modal.type === "button-edit" ? "edit" : "relearn"}
          button={"button" in modal ? modal.button : undefined} onClose={() => setModal(null)} onSave={button => saveButton(modal.deviceId, button)} />
        : <Dialog open={modal !== null} onOpenChange={open => { if (!open) setModal(null) }}>
          <DialogContent>
            {(modal?.type === "add" || modal?.type === "edit") && <>
              <DialogTitle>{modal.type === "add" ? "Thêm thiết bị" : "Chỉnh sửa thiết bị"}</DialogTitle>
              <DialogDescription>Nhập thông tin thiết bị trong bản xem trước.</DialogDescription>
              <DeviceForm key={modal.type === "edit" ? modal.device.id : "new"} device={modal.type === "edit" ? modal.device : undefined} onSave={saveDevice} />
            </>}
            {modal?.type === "delete" && <>
              <DialogTitle>Xóa thiết bị?</DialogTitle>
              <DialogDescription>Xóa {modal.device.name} cùng các nút khỏi bản xem trước?</DialogDescription>
              <div className="mt-5 flex gap-2"><Button variant="outline" onClick={() => setModal(null)}>Hủy</Button><Button variant="destructive" onClick={() => deleteDevice(modal.device)}>Xóa thiết bị</Button></div>
            </>}
            {modal?.type === "button-delete" && <>
              <DialogTitle>Xóa nút?</DialogTitle>
              <DialogDescription>Xóa nút {modal.button.name} khỏi remote?</DialogDescription>
              <div className="mt-5 flex gap-2"><Button variant="outline" onClick={() => setModal(null)}>Hủy</Button>
                <Button variant="destructive" onClick={() => {
                  const device = devices.find(item => item.id === modal.deviceId)
                  if (device) updateButtons(device.id, device.buttons.filter(item => item.id !== modal.button.id))
                  record("Đã xóa nút", modal.button.name)
                  setModal(null)
                }}>Xóa nút</Button>
              </div>
            </>}
          </DialogContent>
        </Dialog>}
    </WorkspaceContext.Provider>
  )
}

