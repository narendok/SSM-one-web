import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export function NotificationCenter() {
  const { user } = useAuth();
  return user ? <Inbox key={user.id} actor={user.id} /> : null;
}

function Inbox({ actor }: { actor: string }) {
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(8);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const inbox = useQuery({
    queryKey: ["notification-center", actor, limit],
    gcTime: 0, retry: false, refetchInterval: 60000,
    queryFn: async ({ signal }) => {
      const [items, state] = await Promise.all([
        supabase.from("notifications").select("id,title,body,target_url,is_read,created_at,target_entity_id,target_entity_type")
          .eq("user_id", actor).order("created_at", { ascending: false }).order("id", { ascending: false })
          .limit(limit + 1).abortSignal(signal),
        supabase.rpc("get_notification_inbox_state").abortSignal(signal),
      ]);
      const count = (state.data as { unread_count?: number } | null)?.unread_count;
      if (items.error || state.error || !items.data || count == null || !Number.isSafeInteger(Number(count)) || Number(count) < 0)
        throw new Error("Inbox unavailable");
      return { items: items.data.slice(0, limit), more: items.data.length > limit, unread: Number(count) };
    },
  });
  const unread = inbox.data?.unread ?? 0;
  async function mark(id?: string) {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      const result = id ? await supabase.rpc("mark_notification_read", { _notification_id: id })
        : await supabase.rpc("mark_all_notifications_read");
      if (result.error) throw result.error;
      await inbox.refetch();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  return <Popover open={open} onOpenChange={next => {
    setOpen(next);
    if (next) void inbox.refetch();
    else setLimit(8);
  }}>
    <PopoverTrigger asChild>
      <Button size="icon" variant="ghost" title="Notifications" aria-label={unread ? "Notifications, " + unread + " unread" : "Notifications"} className="relative">
        <Bell className="h-4 w-4" />
        {unread > 0 && <span className="absolute right-1 top-1 min-w-4 rounded-full bg-destructive px-1 text-[10px] leading-4 text-destructive-foreground">{unread}</span>}
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end" className="w-80 p-0">
      <div className="flex items-center justify-between border-b px-3 py-2">
        <p className="text-sm font-semibold">Notifications</p>
        <Button variant="ghost" size="sm" disabled={!unread || saving || inbox.isError} onClick={() => void mark()}><CheckCheck /> Mark all read</Button>
      </div>
      {failed && <p role="alert" className="p-3 text-sm">Read status could not be updated. Please retry.</p>}
      <div className="max-h-96 overflow-auto">
        {inbox.isError ? <p role="alert" className="p-3 text-sm">Inbox unavailable. <Button variant="link" onClick={() => void inbox.refetch()}>Retry</Button></p>
          : inbox.isPending ? <p className="p-3 text-sm">Loading notifications…</p>
          : inbox.data.items.length ? inbox.data.items.map(item => {
            const content = <><p className="font-medium">{item.title}</p>
              {item.body && <p className="mt-1 text-xs text-muted-foreground">{item.body}</p>}
              <p className="mt-2 text-[11px] text-muted-foreground">{new Date(item.created_at).toLocaleString()}</p></>;
            const className = "block w-full border-b px-3 py-3 text-left text-sm hover:bg-accent " + (item.is_read ? "" : "bg-primary/5");
            const onClick = () => { if (!item.is_read) void mark(item.id); };
            const inspection = item.target_entity_type === "incoming_inspection";
            const id = inspection && z.string().uuid().safeParse(item.target_entity_id);
            if (id && id.success && item.target_url === "/quality/incoming?inspection=" + id.data)
              return <Link key={item.id} className={className} to="/quality/incoming" search={{ inspection: id.data, grn: undefined }} onClick={onClick}>{content}</Link>;
            return !inspection && item.target_url && /^\/(?![\/\\])/.test(item.target_url)
              ? <Link key={item.id} to={item.target_url} className={className} onClick={onClick}>{content}</Link>
              : <button key={item.id} className={className} onClick={onClick}>{content}</button>;
          }) : <p className="px-3 py-8 text-center text-sm text-muted-foreground">You’re all caught up.</p>}
        {!inbox.isError && inbox.data?.more && <Button variant="ghost" className="w-full" onClick={() => setLimit(limit + 8)}>Show older notifications</Button>}
      </div>
    </PopoverContent>
  </Popover>;
}
