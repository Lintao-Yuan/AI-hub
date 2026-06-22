import { redirect } from "next/navigation";

export default function MySkillsRedirect() {
  redirect("/me?tab=skills");
}
