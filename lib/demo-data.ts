export type DeviceKind = "projector" | "tv" | "ac" | "fan" | "other"
export type RemoteIcon = "power" | "up" | "down" | "left" | "right" | "check" | "home" | "menu" | "back" | "plus" | "minus" | "volume"
export type Signal = { protocol: "NEC" | "RAW" | "Mẫu"; code: string }
export type RemoteShape = "square" | "circle" | "arc"
export type ButtonLayout = { x: number; y: number; width: number; height: number; shape: RemoteShape }
export type RemoteButton = { id: string; name: string; icon: RemoteIcon; color: string; signal: Signal; layout?: ButtonLayout }
export type Device = { id: string; name: string; kind: DeviceKind; room: string; buttons: RemoteButton[]; frame?: RemoteShape }
export type Activity = { id: string; title: string; detail: string }

export const deviceKinds: { value: DeviceKind; label: string }[] = [
  { value: "projector", label: "Máy chiếu" },
  { value: "tv", label: "TV" },
  { value: "ac", label: "Điều hòa" },
  { value: "fan", label: "Quạt" },
  { value: "other", label: "Khác" },
]

export const buttonColors = [
  { value: "slate", label: "Xám", className: "border-slate-500/50 bg-slate-500/15 text-slate-700 dark:text-slate-200" },
  { value: "red", label: "Đỏ", className: "border-red-500/50 bg-red-500/15 text-red-700 dark:text-red-300" },
  { value: "blue", label: "Xanh dương", className: "border-blue-500/50 bg-blue-500/15 text-blue-700 dark:text-blue-300" },
  { value: "green", label: "Xanh lá", className: "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  { value: "amber", label: "Vàng", className: "border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  { value: "purple", label: "Tím", className: "border-purple-500/50 bg-purple-500/15 text-purple-700 dark:text-purple-300" },
]
export type ButtonColor = (typeof buttonColors)[number]["value"]

function sampleButton(id: string, name: string, icon: RemoteIcon, color = "slate", code?: string): RemoteButton {
  return { id, name, icon, color, signal: { protocol: code ? "NEC" : "Mẫu", code: code ?? "" } }
}

export const initialDevices: Device[] = [
  { id: "projector", name: "GOOJODOA Projector", kind: "projector", room: "Phòng khách", buttons: [
    sampleButton("p1", "POWER", "power", "red", "0xFF28D7"),
    sampleButton("p2", "PLUS", "plus", "green", "0xFFD02F"),
    sampleButton("p3", "MINUS", "minus", "slate", "0xFF1AE5"),
    sampleButton("p4", "MENU", "menu", "blue", "0xFFC837"),
    sampleButton("p5", "HOME", "home", "slate", "0xFF12ED"),
    sampleButton("p6", "BACK", "back", "slate", "0xFF3AC5"),
  ] },
  { id: "tv", name: "Smart TV", kind: "tv", room: "Phòng ngủ", buttons: [
    sampleButton("t1", "Nguồn", "power", "red"), sampleButton("t2", "Lên", "up"),
    sampleButton("t3", "Trái", "left"), sampleButton("t4", "OK", "check", "green"),
    sampleButton("t5", "Phải", "right"), sampleButton("t6", "Xuống", "down"),
    sampleButton("t7", "Home", "home", "blue"), sampleButton("t8", "Lùi", "back"),
  ] },
  { id: "ac", name: "Điều hòa Daikin", kind: "ac", room: "Phòng làm việc", buttons: [
    sampleButton("a1", "Nguồn", "power", "red"), sampleButton("a2", "Tăng", "plus", "blue"),
    sampleButton("a3", "Giảm", "minus", "blue"), sampleButton("a4", "Chế độ", "menu"),
    sampleButton("a5", "Quạt", "volume"),
  ] },
]

