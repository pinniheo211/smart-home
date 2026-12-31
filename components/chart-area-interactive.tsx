"use client"

import { useState } from "react"
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

const config = {
  commands: { label: "Lệnh điều khiển", color: "#34d399" },
  learning: { label: "Lần học IR", color: "#60a5fa" },
} satisfies ChartConfig

const week = [
  { day: "T2", commands: 8, learning: 2 }, { day: "T3", commands: 14, learning: 4 },
  { day: "T4", commands: 10, learning: 3 }, { day: "T5", commands: 19, learning: 5 },
  { day: "T6", commands: 15, learning: 3 }, { day: "T7", commands: 23, learning: 6 },
  { day: "CN", commands: 17, learning: 4 },
]
const month = [
  { day: "Tuần 1", commands: 42, learning: 8 }, { day: "Tuần 2", commands: 58, learning: 12 },
  { day: "Tuần 3", commands: 49, learning: 9 }, { day: "Tuần 4", commands: 71, learning: 17 },
]

export function ChartAreaInteractive() {
  const [period, setPeriod] = useState("7")
  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="text-lg font-semibold">Hoạt động IR</CardTitle>
          <CardDescription className="mt-1">Biểu đồ minh họa số lệnh và lượt học tín hiệu.</CardDescription>
        </div>
        <ToggleGroup value={[period]} onValueChange={value => { if (value[0]) setPeriod(String(value[0])) }} variant="outline" className="self-start">
          <ToggleGroupItem value="7" aria-label="7 ngày">7 ngày</ToggleGroupItem>
          <ToggleGroupItem value="30" aria-label="30 ngày">30 ngày</ToggleGroupItem>
        </ToggleGroup>
      </CardHeader>
      <CardContent>
        <ChartContainer config={config} className="h-[230px] w-full aspect-auto">
          <AreaChart accessibilityLayer data={period === "7" ? week : month} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
            <defs>
              <linearGradient id="fillCommands" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-commands)" stopOpacity={0.38} />
                <stop offset="100%" stopColor="var(--color-commands)" stopOpacity={0.04} />
              </linearGradient>
              <linearGradient id="fillLearning" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-learning)" stopOpacity={0.34} />
                <stop offset="100%" stopColor="var(--color-learning)" stopOpacity={0.05} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={10} />
            <YAxis width={30} tickLine={false} axisLine={false} allowDecimals={false} />
            <ChartTooltip cursor={false} content={<ChartTooltipContent indicator="dot" />} />
            <Area dataKey="commands" type="natural" stroke="var(--color-commands)" strokeWidth={2} fill="url(#fillCommands)" />
            <Area dataKey="learning" type="natural" stroke="var(--color-learning)" strokeWidth={2} fill="url(#fillLearning)" />
          </AreaChart>
        </ChartContainer>
        <div className="mt-4 flex flex-wrap justify-center gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-2"><i className="size-2 rounded-sm bg-emerald-400" />Lệnh điều khiển</span>
          <span className="flex items-center gap-2"><i className="size-2 rounded-sm bg-blue-400" />Lần học IR</span>
        </div>
      </CardContent>
    </Card>
  )
}
