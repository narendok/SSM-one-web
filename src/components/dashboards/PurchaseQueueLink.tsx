import { Link } from "@tanstack/react-router";
import type { PurchaseQueue } from "@/lib/purchase-queues";
import { PermissionGate } from "@/components/PermissionGate";

export function PurchaseQueueLink({queue}: {queue: PurchaseQueue}) {
  const style = "mt-2 inline-block text-xs font-medium text-primary underline";
  return <PermissionGate permission="procurement.view">
    {queue === "review" ?
      <Link className={style} to="/procurement/requests" search={{queue}}>Review requests</Link> :
      <Link className={style} to="/procurement/orders" search={{order:undefined, queue}}>
        {queue === "open" ? "View open orders" : "View orders awaiting receipt"}
      </Link>}
  </PermissionGate>;
}
