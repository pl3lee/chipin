import { redirect } from "next/navigation";

export const metadata = { title: "Sign up" };

/** There is no separate signup: the first Google sign-in creates the account. */
export default function SignupPage() {
  redirect("/login");
}
