import { redirect } from "next/navigation";
import type { FriendsResponse } from "@chipin/contracts";
import { CircleDollarSign } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { AddFriendDialog } from "@/components/friends/add-friend-dialog";
import { FriendsView } from "@/components/friends/friends-view";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api";
import { requireSession } from "@/lib/session";

export const metadata = { title: "Friends" };

export default async function FriendsPage() {
  await requireSession();

  let data: FriendsResponse | null = null;
  let unavailable: string | null = null;
  try {
    data = await apiFetch<FriendsResponse>("/friends");
  } catch (error) {
    if (error instanceof ApiRequestError && (error.status === 401 || error.code === "unauthorized")) redirect("/login");
    unavailable = errorMessage(error);
  }

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="People"
        title="Friends"
        subtitle="Everyone you split with directly, and where you stand with each of them."
        actions={<AddFriendDialog />}
      />

      {data ? (
        <FriendsView friends={data.friends} incoming={data.incoming} outgoing={data.outgoing} />
      ) : (
        <EmptyState
          icon={<CircleDollarSign className="size-6" />}
          title="Friends aren't available yet"
          description={`GET /api/friends answered with: ${unavailable ?? "no data"}. This page is wired to the friends contract and fills in as soon as the identity module responds.`}
          action={<AddFriendDialog />}
        />
      )}
    </div>
  );
}
