"use client"

import { useState, type FormEvent } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Loader2, Radio, Wifi } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { ThemeToggle } from "@/components/theme-controls"
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client"

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const registering = mode === "register"
  const router = useRouter()
  const searchParams = useSearchParams()
  const configured = isSupabaseConfigured()

  const rawNext = searchParams.get("next") ?? "/dashboard"
  const nextPath =
    rawNext.startsWith("/") && !rawNext.startsWith("//")
      ? rawNext
      : "/dashboard"
  const callbackError = searchParams.get("error") === "auth_callback"

  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(
    callbackError
      ? "Liên kết xác thực không hợp lệ hoặc đã hết hạn. Vui lòng thử lại."
      : ""
  )
  const [notice, setNotice] = useState("")

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError("")
    setNotice("")

    if (!configured) {
      setError(
        "Chưa cấu hình biến môi trường Supabase (NEXT_PUBLIC_SUPABASE_URL và NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)."
      )
      return
    }

    if (registering && password !== confirmPassword) {
      setError("Mật khẩu xác nhận không khớp.")
      return
    }

    setSubmitting(true)
    try {
      const supabase = createClient()
      if (registering) {
        const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: redirectTo },
        })
        if (signUpError) throw signUpError
        if (data.session) {
          router.push(nextPath)
          router.refresh()
        } else {
          setNotice(
            "Đã tạo tài khoản. Vui lòng kiểm tra email để xác nhận trước khi đăng nhập."
          )
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        })
        if (signInError) throw signInError
        router.push(nextPath)
        router.refresh()
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : ""
      if (raw.includes("Invalid login credentials")) {
        setError(
          "Email hoặc mật khẩu không đúng (hoặc tài khoản chưa được tạo trên Supabase)."
        )
      } else if (raw.includes("Email not confirmed")) {
        setError(
          "Email chưa được xác nhận. Hãy kiểm tra hộp thư hoặc xác nhận user trong Supabase Dashboard."
        )
      } else if (raw.includes("User already registered")) {
        setError("Email này đã được đăng ký. Hãy chuyển sang trang Đăng nhập.")
      } else {
        setError(
          raw ||
            (registering
              ? "Không thể tạo tài khoản."
              : "Email hoặc mật khẩu không đúng.")
        )
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-svh bg-background text-foreground">
      <header className="flex h-16 items-center justify-between border-b px-5 sm:px-8">
        <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Radio size={19} />
          </span>
          Smart IR Hub
        </Link>
        <ThemeToggle />
      </header>
      <main className="mx-auto grid min-h-[calc(100svh-4rem)] max-w-6xl items-center gap-8 px-5 py-10 lg:grid-cols-2 lg:gap-16 lg:px-10">
        <aside className="relative hidden min-h-[480px] overflow-hidden rounded-3xl border bg-muted/50 p-8 lg:flex lg:flex-col lg:justify-between">
          <div className="relative z-10">
            <p className="text-sm font-medium text-muted-foreground">
              Smart IR Hub
            </p>
            <h1 className="mt-4 max-w-sm text-4xl font-semibold tracking-tight">
              Thiết bị trong tầm tay
            </h1>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
              Điều khiển thiết bị hồng ngoại qua ESP32-S3 và Supabase, đồng bộ
              remote giữa điện thoại và máy tính.
            </p>
          </div>
          <div
            className="relative flex h-52 items-center justify-center"
            aria-hidden="true"
          >
            {[64, 98, 136, 174].map(size => (
              <span
                key={size}
                className="absolute rounded-full border border-primary/15"
                style={{ width: size, height: size }}
              />
            ))}
            <span className="relative flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg">
              <Wifi size={26} />
            </span>
          </div>
          <div className="text-xs text-muted-foreground">
            Kết nối cloud an toàn qua Supabase Auth &amp; RLS
          </div>
        </aside>
        <section className="mx-auto w-full max-w-md">
          <Card>
            <CardHeader>
              <CardTitle className="text-2xl font-semibold tracking-tight">
                {registering ? "Tạo tài khoản" : "Đăng nhập"}
              </CardTitle>
              <CardDescription>
                {registering
                  ? "Đăng ký để lưu thiết bị, bố cục remote và lịch sử lên Supabase."
                  : "Đăng nhập để truy cập remote đồng bộ trên mọi thiết bị."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!configured && (
                <p
                  role="alert"
                  className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300"
                >
                  Chưa cấu hình biến môi trường Supabase trên máy chủ.
                </p>
              )}
              <form onSubmit={handleSubmit} className="space-y-4">
                <label className="block space-y-2 text-sm font-medium">
                  Email
                  <Input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="ban@example.com"
                  />
                </label>
                <label className="block space-y-2 text-sm font-medium">
                  Mật khẩu
                  <Input
                    type="password"
                    required
                    minLength={6}
                    autoComplete={
                      registering ? "new-password" : "current-password"
                    }
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="••••••••"
                  />
                </label>
                {registering && (
                  <label className="block space-y-2 text-sm font-medium">
                    Xác nhận mật khẩu
                    <Input
                      type="password"
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={e => setConfirmPassword(e.target.value)}
                      placeholder="••••••••"
                    />
                  </label>
                )}
                {error && (
                  <p role="alert" className="text-sm text-destructive">
                    {error}
                  </p>
                )}
                {notice && (
                  <p
                    role="status"
                    className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300"
                  >
                    {notice}
                  </p>
                )}
                <Button
                  type="submit"
                  className="w-full"
                  disabled={submitting || !configured}
                >
                  {submitting && <Loader2 className="animate-spin" />}
                  {registering ? "Đăng ký" : "Đăng nhập"}
                </Button>
              </form>
              <p className="mt-4 text-center text-sm text-muted-foreground">
                {registering ? "Đã có tài khoản? " : "Chưa có tài khoản? "}
                <Link
                  className="font-medium text-foreground underline underline-offset-4"
                  href={registering ? "/login" : "/register"}
                >
                  {registering ? "Đăng nhập" : "Đăng ký"}
                </Link>
              </p>
            </CardContent>
          </Card>
        </section>
      </main>
    </div>
  )
}
