import { redirect } from "next/navigation";

// 首页移除 — 跟 Navbar 的 logo/品牌/sub-nav 内容完全重复,直接重定向到 /skills(Skills tab 是默认首选)
export default function HomePage() {
  redirect("/skills");
}
