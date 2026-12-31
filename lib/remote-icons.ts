import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, House, Menu, Power,
  RotateCcw, Volume2, Plus, Minus, type LucideIcon,
} from "lucide-react"
import type { RemoteIcon } from "@/lib/demo-data"

export const remoteIcons: Record<RemoteIcon, LucideIcon> = {
  power: Power, up: ArrowUp, down: ArrowDown, left: ArrowLeft, right: ArrowRight,
  check: Check, home: House, menu: Menu, back: RotateCcw, plus: Plus, minus: Minus, volume: Volume2,
}
