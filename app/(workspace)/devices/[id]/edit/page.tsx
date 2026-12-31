import { RemotePage } from "@/components/workspace-pages"

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <RemotePage id={id} editing />
}
