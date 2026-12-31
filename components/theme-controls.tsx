"use client"

import { useSyncExternalStore } from "react"
import { useTheme } from "next-themes"
import { Monitor, Moon, Sun } from "lucide-react"
import { Button } from "@/components/ui/button"

const subscribe = () => () => {}
const getClientSnapshot = () => true
const getServerSnapshot = () => false

function useMounted() {
  return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot)
}

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  const mounted = useMounted()
  const dark = !mounted || resolvedTheme === "dark"
  const label = dark ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"
  return (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} disabled={!mounted}
      onClick={() => setTheme(dark ? "light" : "dark")}>
      {dark ? <Sun /> : <Moon />}
    </Button>
  )
}

const choices = [
  { value: "light", label: "Sáng", icon: Sun },
  { value: "dark", label: "Tối", icon: Moon },
  { value: "system", label: "Theo hệ thống", icon: Monitor },
] as const

export function ThemePicker() {
  const { theme, setTheme } = useTheme()
  const mounted = useMounted()
  return (
    <div className="space-y-3">
      <div>
        <h3 className="font-medium">Giao diện</h3>
        <p className="mt-1 text-sm text-muted-foreground">Chọn màu sắc hiển thị cho Smart IR Hub.</p>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Chọn giao diện">
        {choices.map(({ value, label, icon: Icon }) => (
          <Button key={value} variant={mounted && theme === value ? "secondary" : "outline"}
            aria-pressed={mounted && theme === value} disabled={!mounted} onClick={() => setTheme(value)}>
            <Icon />{label}
          </Button>
        ))}
      </div>
    </div>
  )
}
