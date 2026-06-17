import { redirect } from "next/navigation";

export default function Home() {
  const basePath = process.env.NEXT_PUBLIC_RASED_BASE_PATH ?? "";
  redirect(`${basePath}/dashboard`);
}
