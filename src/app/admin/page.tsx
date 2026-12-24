import { redirect } from "next/navigation";
import { requirePlatformAdmin } from "@/core/auth";

export default async function AdminHome() {
  await requirePlatformAdmin();
  redirect("/admin/reservations");
}
