import Link from "next/link"
import { ArrowLeft, ArrowUpRight, Radio, Wifi } from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { ThemeToggle } from "@/components/theme-controls"

export function AccountPreview({ mode }: { mode: "login" | "register" }) {
  const registering = mode === "register"
  return (
    <div className="min-h-svh bg-background text-foreground">
      <header className="flex h-16 items-center justify-between border-b px-5 sm:px-8">
        <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Radio size={19} /></span>
          Smart IR Hub
        </Link>
        <ThemeToggle />
      </header>
      <main className="mx-auto grid min-h-[calc(100svh-4rem)] max-w-6xl items-center gap-8 px-5 py-10 lg:grid-cols-2 lg:gap-16 lg:px-10">
        <aside className="relative hidden min-h-[480px] overflow-hidden rounded-3xl border bg-muted/50 p-8 lg:flex lg:flex-col lg:justify-between">
          <div className="relative z-10">
            <p className="text-sm font-medium text-muted-foreground">Smart IR Hub</p>
            <h1 className="mt-4 max-w-sm text-4xl font-semibold tracking-tight">Thiết bị trong tầm tay</h1>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">Quản lý remote và các thiết bị hồng ngoại trong không gian của bạn.</p>
          </div>
          <div className="relative flex h-52 items-center justify-center" aria-hidden="true">
            {[64, 98, 136, 174].map(size => <span key={size} className="absolute rounded-full border border-primary/15" style={{ width: size, height: size }} />)}
            <span className="relative flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg"><Wifi size={26} /></span>
          </div>
          <div className="text-xs text-muted-foreground">Bản xem trước giao diện</div>
        </aside>
        <section className="mx-auto w-full max-w-md">
          <Link href="/dashboard" className="mb-5 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft size={15} /> Về Tổng quan</Link>
          <Card>
            <CardHeader>
              <CardTitle className="text-2xl font-semibold tracking-tight">{registering ? "Tạo tài khoản" : "Đăng nhập"}</CardTitle>
              <CardDescription>{registering ? "Xem bố cục đăng ký Smart IR Hub." : "Xem bố cục đăng nhập Smart IR Hub."}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {registering && <label className="block space-y-2 text-sm font-medium">Tên hiển thị
                <Input readOnly placeholder="Tên của bạn" />
              </label>}
              <label className="block space-y-2 text-sm font-medium">Email
                <Input readOnly placeholder="ban@example.com" />
              </label>
              <label className="block space-y-2 text-sm font-medium">Mật khẩu
                <Input readOnly type="password" placeholder="••••••••" />
              </label>
              {registering && <label className="block space-y-2 text-sm font-medium">Xác nhận mật khẩu
                <Input readOnly type="password" placeholder="••••••••" />
              </label>}
              <Button className="w-full" disabled>{registering ? "Đăng ký" : "Đăng nhập"}</Button>
              <p className="text-center text-sm text-muted-foreground">
                {registering ? "Đã có tài khoản? " : "Chưa có tài khoản? "}
                <Link className="font-medium text-foreground underline underline-offset-4" href={registering ? "/login" : "/register"}>{registering ? "Đăng nhập" : "Đăng ký"}</Link>
              </p>
              <div className="space-y-2 border-t pt-4">
                <p className="text-xs leading-relaxed text-muted-foreground">Màn hình minh họa chỉ để xem bố cục. Các trường không nhận thông tin tài khoản.</p>
                <Link className={buttonVariants({ variant: "outline", className: "w-full" })} href="/dashboard">Xem trước Dashboard <ArrowUpRight size={15} /></Link>
              </div>
            </CardContent>
          </Card>
        </section>
      </main>
    </div>
  )
}
