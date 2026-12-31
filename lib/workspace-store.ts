"use client"

import { z } from "zod"
import { initialDevices, type Activity, type Device } from "@/lib/demo-data"

const STORAGE_KEY = "smart-ir-hub.workspace.v1"

const shapeSchema = z.enum(["square", "circle", "arc"])
const layoutSchema = z.object({
  x: z.number().min(0).max(100), y: z.number().min(0).max(100),
  width: z.number().min(1).max(100), height: z.number().min(1).max(100),
  shape: shapeSchema,
})
const buttonSchema = z.object({
  id: z.string(),
  name: z.string(),
  icon: z.enum(["power", "up", "down", "left", "right", "check", "home", "menu", "back", "plus", "minus", "volume"]),
  color: z.string(),
  signal: z.object({ protocol: z.enum(["NEC", "RAW", "Mẫu"]), code: z.string() }),
  layout: layoutSchema.optional(),
})
const workspaceSchema = z.object({
  devices: z.array(z.object({
    id: z.string(), name: z.string(),
    kind: z.enum(["projector", "tv", "ac", "fan", "other"]),
    room: z.string(), buttons: z.array(buttonSchema), frame: shapeSchema.optional(),
  })),
  activities: z.array(z.object({ id: z.string(), title: z.string(), detail: z.string() })),
})

export type WorkspaceData = { devices: Device[]; activities: Activity[] }
export type WorkspaceSnapshot = WorkspaceData & { persistence: "pending" | "local" | "memory" }

const initial: WorkspaceSnapshot = { devices: initialDevices, activities: [], persistence: "pending" }
let snapshot: WorkspaceSnapshot = initial
let initialized = false
const listeners = new Set<() => void>()

export function parseWorkspace(value: string | null): WorkspaceData | null {
  if (!value) return null
  try {
    const parsed = workspaceSchema.safeParse(JSON.parse(value))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export function getWorkspaceSnapshot(): WorkspaceSnapshot {
  if (typeof window === "undefined") return initial
  if (!initialized) {
    initialized = true
    try {
      const stored = parseWorkspace(window.localStorage.getItem(STORAGE_KEY))
      snapshot = { ...(stored ?? initial), persistence: "local" }
    } catch {
      snapshot = { ...initial, persistence: "memory" }
    }
  }
  return snapshot
}

export function getServerWorkspaceSnapshot() {
  return initial
}

function notify() {
  listeners.forEach(listener => listener())
}

function onStorage(event: StorageEvent) {
  if (event.key !== STORAGE_KEY && event.key !== null) return
  const stored = parseWorkspace(event.newValue)
  snapshot = { ...(stored ?? initial), persistence: "local" }
  notify()
}

export function subscribeWorkspace(listener: () => void) {
  if (listeners.size === 0) window.addEventListener("storage", onStorage)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener("storage", onStorage)
  }
}

export function updateWorkspace(update: (previous: WorkspaceData) => WorkspaceData) {
  const current = getWorkspaceSnapshot()
  const next = update({ devices: current.devices, activities: current.activities })
  let persistence: WorkspaceSnapshot["persistence"] = "local"
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    persistence = "memory"
  }
  snapshot = { ...next, persistence }
  notify()
}
