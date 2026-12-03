import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { todayISO } from "@/lib/date";
import { updateRoomsWithNotification } from "@/lib/notifications";
import { setRoomAvailableFromSynced } from "@/lib/room-availability";
import type { Database } from "@/lib/supabase/types";
import { admin, one, propertyLabel } from "./helpers";

export async function listInventory() {
  const supabase = admin();
  const today = todayISO();
  const { data, error } = await supabase
    .from("rooms")
    .select(
      `id, room_number, total_rent, available_from, status, listing_action,
       has_private_bathroom, has_ac, facebook_ads,
       marketing_description, photos_url,
       properties!inner(id, building_name, street_address, unit_number, neighborhood)`,
    )
    .or(`status.eq.available,and(status.eq.occupied,available_from.gte.${today})`)
    // Same rule as the Inventory page: skip rooms queued for a new tenant
    // and rooms of retired properties (!inner so the filter drops the row).
    .eq("pending_tenant", false)
    .is("properties.archived_at", null)
    .order("available_from", { ascending: true, nullsFirst: true });
  if (error) throw new Error(error.message);

  // Each room can carry several ads.
  const { data: adRowsData } = await supabase
    .from("room_ads")
    .select("room_id, url, posted_by")
    .order("created_at", { ascending: true });
  const adsByRoom = new Map<string, { url: string; posted_by: string | null }[]>();
  for (const a of adRowsData ?? []) {
    const list = adsByRoom.get(a.room_id) ?? [];
    list.push({ url: a.url, posted_by: a.posted_by });
    adsByRoom.set(a.room_id, list);
  }

  return (data ?? []).map((r) => {
    const p = one(r.properties);
    return {
      id: r.id,
      room_number: r.room_number,
      unit: p ? propertyLabel(p) : null,
      property_id: p?.id ?? null,
      neighborhood: p?.neighborhood,
      total_rent: r.total_rent,
      available_from: r.available_from,
      status: r.status,
      listing_action: r.listing_action,
      facebook_ads: r.facebook_ads,
      ads: adsByRoom.get(r.id) ?? [],
      has_private_bathroom: r.has_private_bathroom,
      has_ac: r.has_ac,
      description: r.marketing_description,
      photos_url: r.photos_url,
    };
  });
}

export async function setListingAction(args: {
  room_id: string;
  action:
    | "no_action"
    | "update_price_or_date"
    | "delete_listing"
    | "boost_post"
    | "priority";
}) {
  const supabase = admin();
  // Marking a room Delete turns its Facebook ads off (DB trigger enforces
  // the same on every write path).
  const { error } = await updateRoomsWithNotification(supabase, args.room_id, {
    listing_action: args.action,
    ...(args.action === "delete_listing" ? { facebook_ads: false } : {}),
  });
  if (error) throw new Error(error.message);
  return {
    ok: true,
    ...(args.action === "delete_listing" ? { facebook_ads: false } : {}),
  };
}

export async function setFacebookAds(args: { room_id: string; on: boolean }) {
  const supabase = admin();
  if (args.on) {
    const { data: room, error: readErr } = await supabase
      .from("rooms")
      .select("listing_action")
      .eq("id", args.room_id)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (room?.listing_action === "delete_listing") {
      return {
        ok: false,
        error:
          "That listing is marked Delete, so Facebook ads stay off. Change the listing action first.",
      };
    }
  }
  const { error } = await supabase
    .from("rooms")
    .update({ facebook_ads: args.on })
    .eq("id", args.room_id);
  if (error) throw new Error(error.message);
  return { ok: true, facebook_ads: args.on };
}

export async function updateRoomRent(args: {
  room_id: string;
  base_rent: number;
  bundle_fee?: number;
}) {
  const supabase = admin();
  const update: Database["public"]["Tables"]["rooms"]["Update"] = {
    base_rent: args.base_rent,
  };
  if (args.bundle_fee !== undefined) update.bundle_fee = args.bundle_fee;
  const { error } = await supabase
    .from("rooms")
    .update(update)
    .eq("id", args.room_id);
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function setRoomStatus(args: {
  room_id: string;
  status: "occupied" | "available" | "reserved" | "maintenance";
  available_from?: string;
}) {
  const supabase = admin();
  const update: Record<string, unknown> = { status: args.status };
  if (args.available_from !== undefined) {
    if (args.status === "occupied") {
      // The tenant's move-out date moves with an occupied room's date (same
      // rule as the Inventory date edit).
      const synced = await setRoomAvailableFromSynced(
        supabase,
        args.room_id,
        args.available_from || null,
        { canEditMoveOut: true },
      );
      if ("error" in synced) throw new Error(synced.error);
    } else {
      update.available_from = args.available_from;
    }
  }
  const { error } = await updateRoomsWithNotification(
    supabase,
    args.room_id,
    update,
  );
  if (error) throw new Error(error.message);
  return { ok: true };
}

export const roomsTools = [
  betaZodTool({
    name: "list_inventory",
    description:
      "Listable rooms (the inventory queue) — currently vacant or with a scheduled future move-out.",
    inputSchema: z.object({}),
    run: async () => JSON.stringify(await listInventory()),
  }),
  betaZodTool({
    name: "set_listing_action",
    description: "Update a room's VA priority flag.",
    inputSchema: z.object({
      room_id: z.string(),
      action: z.enum([
        "no_action",
        "update_price_or_date",
        "delete_listing",
        "boost_post",
        "priority",
      ]),
    }),
    run: async (args) => JSON.stringify(await setListingAction(args)),
  }),
  betaZodTool({
    name: "set_facebook_ads",
    description:
      "Turn a listing's Facebook-ads flag on or off (whether FB ads are " +
      "currently running for that room). It resets to off whenever a room " +
      "re-enters inventory.",
    inputSchema: z.object({
      room_id: z.string(),
      on: z.boolean(),
    }),
    run: async (args) => JSON.stringify(await setFacebookAds(args)),
  }),
  betaZodTool({
    name: "set_room_status",
    description:
      "Manually flip a room status (occupied / available / reserved / maintenance). " +
      "Use end_tenancy instead when there's an active tenancy.",
    inputSchema: z.object({
      room_id: z.string(),
      status: z.enum(["occupied", "available", "reserved", "maintenance"]),
      available_from: z.string().optional(),
    }),
    run: async (args) => JSON.stringify(await setRoomStatus(args)),
  }),
  betaZodTool({
    name: "update_room_rent",
    description: "Change a room's base rent and (optionally) bundle fee.",
    inputSchema: z.object({
      room_id: z.string(),
      base_rent: z.number().nonnegative(),
      bundle_fee: z.number().nonnegative().optional(),
    }),
    run: async (args) => JSON.stringify(await updateRoomRent(args)),
  }),
];
