"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { ExpenseCommentDTO } from "@chipin/contracts";
import { ApiRequestError, apiClient, errorMessage } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Label, Textarea } from "@/components/ui/input";

export function ExpenseComments({
  expenseId,
  comments,
  currentUserId,
}: {
  expenseId: string;
  comments: ExpenseCommentDTO[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const text = body.trim();
    if (!text) {
      setError("Write something first.");
      return;
    }
    setPending(true);
    try {
      await apiClient("/expenses/" + expenseId + "/comments", { method: "POST", body: { body: text } });
      setBody("");
      toast.success("Comment added");
      router.refresh();
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.payload?.error.fields) {
        setError(Object.values(caught.payload.error.fields)[0] ?? caught.message);
      } else {
        setError(errorMessage(caught));
      }
    } finally {
      setPending(false);
    }
  }

  async function remove(commentId: string) {
    setRemoving(commentId);
    try {
      await apiClient("/expenses/" + expenseId + "/comments/" + commentId, { method: "DELETE" });
      toast.success("Comment deleted");
      router.refresh();
    } catch (caught) {
      toast.error(errorMessage(caught));
    } finally {
      setRemoving(null);
    }
  }

  return (
    <div>
      {comments.length === 0 ? (
        <p className="text-[0.8125rem] text-muted">No comments yet. Ask a question or add context for the group.</p>
      ) : (
        <ul className="space-y-3">
          {comments.map((comment) => (
            <li key={comment.id} className="flex items-start gap-2.5">
              <Avatar
                name={comment.user?.name ?? "Removed member"}
                color={comment.user?.avatarColor ?? "#726c5c"}
                src={comment.user?.avatarUrl ?? null}
                size={26}
              />
              <div className="min-w-0 flex-1">
                <p className="text-[0.75rem]">
                  <span className="font-medium">{comment.user?.name ?? "Removed member"}</span>
                  <span className="ml-1.5 text-muted">{formatDateTime(comment.createdAt)}</span>
                </p>
                {comment.deleted ? (
                  <p className="mt-0.5 text-[0.8125rem] italic text-muted">This comment was removed.</p>
                ) : (
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-[0.8125rem] text-ink-soft">{comment.body}</p>
                )}
              </div>
              {comment.user?.id === currentUserId && !comment.deleted ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  loading={removing === comment.id}
                  onClick={() => remove(comment.id)}
                  aria-label="Delete comment"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={submit} className="mt-4 border-t border-line pt-3">
        <Label htmlFor="expense-comment">Add a comment</Label>
        <Textarea
          id="expense-comment"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder="Who had the steak?"
          rows={2}
          maxLength={2000}
        />
        {error ? <p role="alert" className="mt-1 text-[0.75rem] text-coral">{error}</p> : null}
        <div className="mt-2 flex justify-end">
          <Button type="submit" size="sm" loading={pending}>
            Comment
          </Button>
        </div>
      </form>
    </div>
  );
}
