import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export type FeedbackVersion = { id: string; submitted_at: string | null } | null;
type Props = { roundId: string; title: string; busy: boolean; save: (form: FormData, previous: FeedbackVersion) => Promise<void> };

export function InterviewFeedbackEditor(props: Props) {
  const { user } = useAuth();
  return user ? <Editor key={user.id + props.roundId} actor={user.id} {...props} /> : null;
}

function Editor({actor,roundId,title,busy,save}: Props & {actor:string}) {
  const query = useQuery({
    queryKey:["own-interview-feedback",actor,roundId],
    gcTime:0, retry:false, refetchOnWindowFocus:false, refetchOnReconnect:false,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from("hr_interview_feedback")
        .select("id,round_id,interviewer_user_id,submitted_at,rating,recommendation,strengths,concerns")
        .eq("round_id",roundId).eq("interviewer_user_id",actor).abortSignal(signal).maybeSingle();
      if (error || (data && (data.round_id !== roundId || data.interviewer_user_id !== actor)))
        throw new Error("Feedback unavailable");
      return data;
    },
  });
  if (query.isPending || query.isFetching) return <p role="status">Checking your feedback…</p>;
  if (query.isError) return <p role="alert">Could not load your feedback.
    <Button type="button" variant="link" onClick={()=>void query.refetch()}>Retry</Button>
  </p>;
  const row = query.data;
  const previous = row ? {id:row.id,submitted_at:row.submitted_at} : null;
  return <form className="space-y-3 rounded-md border p-4" onSubmit={e=>{
    e.preventDefault();
    if (!busy) void save(new FormData(e.currentTarget),previous);
  }}>
    <h3 className="font-medium">{row ? "Edit my feedback" : "Interview feedback"} · {title}</h3>
    {row?.submitted_at && <p className="text-xs text-muted-foreground">Last saved {new Date(row.submitted_at).toLocaleString()}</p>}
    <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
      <label>Rating<Input name="rating" type="number" min="1" max="5" step="any" defaultValue={row?.rating ?? ""}/></label>
      <label>Recommendation<select className="block h-9 w-full rounded border bg-background px-2" name="recommendation" defaultValue={row?.recommendation ?? ""}>
        <option value="">Choose</option><option value="strong_yes">Strong yes</option>
        <option value="yes">Yes</option><option value="mixed">Mixed</option><option value="no">No</option>
      </select></label>
      <label>Strengths<Textarea name="strengths" maxLength={4000} defaultValue={row?.strengths ?? ""}/></label>
      <label>Concerns<Textarea name="concerns" maxLength={4000} defaultValue={row?.concerns ?? ""}/></label>
    </fieldset>
    <Button disabled={busy}>{busy ? "Saving…" : "Save feedback"}</Button>
    <Button type="button" variant="link" disabled={busy} onClick={()=>{
      if (window.confirm("Discard unsaved changes and reload your feedback?")) void query.refetch();
    }}>Reload my feedback</Button>
  </form>;
}
