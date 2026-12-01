import { redirect } from "next/navigation";

/** Ad-hoc upload lives on One-time now. */
export default function SendAdhocRedirectPage() {
  redirect("/dashboard/send/onetime");
}
