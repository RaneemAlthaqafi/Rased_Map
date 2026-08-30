import { redirect } from "next/navigation";

export default function AdminQmoPage() {
  redirect("/qmo?mode=admin");
}
