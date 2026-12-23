import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PermissionGate } from "@/components/PermissionGate";
import { Card, CardContent } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { readRegisterPages } from "@/lib/register-pages";
import { pendingRounds } from "@/lib/pending-interviews";

export function InterviewQueueCard({actorId}:{actorId:string}) {
  return <PermissionGate permission="recruitment.manage"><Queue actorId={actorId}/></PermissionGate>;
}

function Queue({actorId}:{actorId:string}) {
  const count = useQuery({
    queryKey:["hr_recruitment_snapshot",actorId,"pending-interviews"],
    refetchInterval:60000,
    queryFn:async ({signal})=>{
      const now = Date.now();
      const {data} = await readRegisterPages("interview reviews",(start,end)=>
        supabase.from("hr_interview_rounds")
          .select("id,application_id,status,scheduled_for,application:hr_applications!inner(id,status,stage)",{count:"exact"})
          .eq("status","scheduled").lt("scheduled_for",new Date(now).toISOString())
          .order("id").range(start,end).abortSignal(signal));
      return pendingRounds(data.map(row=>row.application),data,now).size;
    },
  });
  return <Card><CardContent className="p-4">
    <p className="text-sm text-muted-foreground">Past interviews awaiting review</p>
    <p role="status" className="mt-1 text-3xl font-semibold">{count.isError ? "Unavailable" : count.isPending ? "…" : count.data}</p>
    <p className="text-xs text-muted-foreground">Active applications with a past round still marked scheduled</p>
    {count.isError && <button className="mr-2 text-xs underline" onClick={()=>void count.refetch()}>Retry</button>}
    <Link className="mt-2 inline-block text-xs font-medium text-primary underline" to="/hr/recruitment" search={{queue:"interviews"}}>Review interviews</Link>
  </CardContent></Card>;
}
