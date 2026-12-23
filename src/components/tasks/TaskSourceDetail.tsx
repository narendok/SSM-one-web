import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { readInventoryPages } from "@/lib/assignment-pages";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export function TaskSourceDetail({ kind, id }: { kind: "request" | "capa"; id: string }) {
  const { user } = useAuth();
  const purchase = kind === "request";
  const record = useQuery({
    queryKey: [purchase ? "purchase_requests" : "qms_capas", "task-source", user?.id, id],
    enabled: Boolean(user?.id),
    retry: false,
    queryFn: async () => {
      if (kind === "capa") {
        const { data, error } = await supabase
          .from("qms_capas")
          .select(
            "id,capa_code,title,status,target_date,problem_statement,containment_action,root_cause_summary,correction_action,corrective_action,effectiveness_due_date,effectiveness_review",
          )
          .eq("id", id)
          .maybeSingle();
        if (error) throw error;
        if (!data || data.id !== id) return null;
        return {
          title: data.capa_code + " · " + data.title,
          lines: null,
          fields: {
            Status: data.status,
            "Target date": data.target_date,
            Problem: data.problem_statement,
            Containment: data.containment_action,
            "Root cause": data.root_cause_summary,
            Correction: data.correction_action,
            "Corrective action": data.corrective_action,
            "Effectiveness due": data.effectiveness_due_date,
            "Effectiveness review": data.effectiveness_review,
          },
        };
      }
      const { data, error } = await supabase
        .from("purchase_requests")
        .select(
          "id,request_number,status,required_date,urgency,urgency_reason,delay_impact,notes,review_notes",
        )
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      if (!data || data.id !== id) return null;
      const lines = await readInventoryPages(async (from, to) => {
        const result = await supabase
          .from("purchase_request_items")
          .select("id,mpn,description,required_quantity,unit", { count: "exact" })
          .eq("purchase_request_id", id)
          .order("id")
          .range(from, to);
        if (result.error) throw result.error;
        return { data: result.data, count: result.count };
      });
      return {
        title: data.request_number,
        lines,
        fields: {
          Status: data.status,
          "Required by": data.required_date,
          Urgency: data.urgency,
          "Urgency reason": data.urgency_reason,
          "Delay impact": data.delay_impact,
          Notes: data.notes,
          "Review notes": data.review_notes,
        },
      };
    },
  });
  return (
    <Card className="m-4 space-y-4 p-5">
      <Link
        className="text-sm text-primary underline"
        to={purchase ? "/procurement/requests" : "/qms/capa"}
        search={{}}
      >
        {purchase ? "All purchase requests" : "All CAPAs"}
      </Link>
      {record.isError ? (
        <div role="alert">
          Could not load this record.{" "}
          <Button variant="outline" onClick={() => void record.refetch()}>
            Retry
          </Button>
        </div>
      ) : record.isPending || record.isFetching ? (
        <p role="status">Loading linked record…</p>
      ) : !record.data ? (
        <p role="status">The linked record is unavailable.</p>
      ) : (
        <>
          <h1 className="text-xl font-semibold">{record.data.title}</h1>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            {Object.entries(record.data.fields).map(([label, value]) => (
              <div className="min-w-0" key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="break-words whitespace-pre-wrap">{value || "—"}</dd>
              </div>
            ))}
          </dl>
          {record.data.lines && (
            <div className="overflow-x-auto">
              <h2 className="font-medium">Requested material</h2>
              {record.data.lines.length ? (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th>MPN</th>
                      <th>Description</th>
                      <th>Required quantity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {record.data.lines.map((line) => (
                      <tr className="border-t" key={line.id}>
                        <td>{line.mpn || "—"}</td>
                        <td>{line.description || "—"}</td>
                        <td>
                          {line.required_quantity} {line.unit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p>No accessible material lines.</p>
              )}
            </div>
          )}
        </>
      )}
    </Card>
  );
}
