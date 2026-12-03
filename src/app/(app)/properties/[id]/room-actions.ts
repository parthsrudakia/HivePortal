"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/types";
import { updateRoomsWithNotification } from "@/lib/notifications";
import { setRoomAvailableFromSynced } from "@/lib/room-availability";
import { hasPermission } from "@/lib/section-access";

type RoomStatus = Database["public"]["Enums"]["room_status"];
const VALID_STATUSES: RoomStatus[] = [
  "occupied",
  "available",
  "reserved",
  "maintenance",
];

export type RoomFormState = { error?: string } | undefined;

type RoomValues = {
  base_rent: number | null;
  bundle_fee: number | null;
  status: RoomStatus;
  available_from: string | null;
  has_private_bathroom: boolean;
  has_ac: boolean;
  notes: string | null;
  marketing_description: string | null;
  photos_url: string | null;
};

function parseRoom(formData: FormData): RoomValues | { error: string } {
  const numOrNull = (k: string) => {
    const v = String(formData.get(k) ?? "").trim();
    if (v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  const status = String(formData.get("status") ?? "available") as RoomStatus;
  if (!VALID_STATUSES.includes(status)) return { error: "Invalid status." };

  const available_from =
    String(formData.get("available_from") ?? "").trim() || null;

  return {
    base_rent: numOrNull("base_rent"),
    bundle_fee: numOrNull("bundle_fee"),
    status,
    available_from,
    has_private_bathroom: formData.get("has_private_bathroom") === "on",
    has_ac: formData.get("has_ac") === "on",
    notes: String(formData.get("notes") ?? "").trim() || null,
    marketing_description:
      String(formData.get("marketing_description") ?? "").trim() || null,
    photos_url: String(formData.get("photos_url") ?? "").trim() || null,
  };
}

export async function addRoom(
  propertyId: string,
  _prev: RoomFormState,
  formData: FormData,
): Promise<RoomFormState> {
  const parsed = parseRoom(formData);
  if ("error" in parsed) return parsed;

  const room_number = String(formData.get("room_number") ?? "").trim();
  if (!room_number) return { error: "Room name/number is required." };

  const supabase = await createClient();

  const [{ data: property }, { count: roomCount }, { data: duplicate }] =
    await Promise.all([
      supabase
        .from("properties")
        .select("bedrooms")
        .eq("id", propertyId)
        .maybeSingle(),
      supabase
        .from("rooms")
        .select("id", { count: "exact", head: true })
        .eq("property_id", propertyId),
      supabase
        .from("rooms")
        .select("id")
        .eq("property_id", propertyId)
        .eq("room_number", room_number)
        .maybeSingle(),
    ]);

  // A unit never has more rooms than bedrooms (no cap while bedrooms is
  // unset). Rooms are normally created automatically with the property.
  if (property?.bedrooms != null && (roomCount ?? 0) >= property.bedrooms) {
    return {
      error: `This unit has ${property.bedrooms} bedroom${property.bedrooms === 1 ? "" : "s"} and all of its rooms already exist. Raise the bedroom count on the property to add another room.`,
    };
  }

  if (duplicate) {
    return { error: `"${room_number}" already exists in this property.` };
  }

  // A new room always starts out available — status only becomes meaningful
  // once a tenancy or maintenance state changes it.
  const { error } = await supabase.from("rooms").insert({
    ...parsed,
    status: "available",
    property_id: propertyId,
    room_number,
  });

  if (error) return { error: error.message };

  revalidatePath(`/properties/${propertyId}`);
  return undefined;
}

export async function updateRoom(
  propertyId: string,
  roomId: string,
  _prev: RoomFormState,
  formData: FormData,
): Promise<RoomFormState> {
  const parsed = parseRoom(formData);
  if ("error" in parsed) return parsed;

  const supabase = await createClient();

  // The date goes first, on its own: with a tenant living in the room their
  // move-out date moves with it (or the edit is refused), same as Inventory.
  const { data: current } = await supabase
    .from("rooms")
    .select("available_from")
    .eq("id", roomId)
    .maybeSingle();
  if (current && (current.available_from ?? null) !== parsed.available_from) {
    const dated = await setRoomAvailableFromSynced(
      supabase,
      roomId,
      parsed.available_from,
      { canEditMoveOut: await hasPermission("ledger") },
    );
    if ("error" in dated) return { error: dated.error };
    revalidatePath("/tenants");
    revalidatePath("/inventory");
  }

  const { error } = await updateRoomsWithNotification(supabase, roomId, parsed);

  if (error) return { error: error.message };

  revalidatePath(`/properties/${propertyId}`);
  return undefined;
}

export async function deleteRoom(formData: FormData) {
  const roomId = String(formData.get("room_id") ?? "");
  const propertyId = String(formData.get("property_id") ?? "");
  if (!roomId || !propertyId) return;

  const supabase = await createClient();
  const { error } = await supabase.from("rooms").delete().eq("id", roomId);
  if (error) {
    throw new Error(
      error.code === "23503"
        ? "This room has tenancies with payment history, which can't be deleted. The room must stay for the books."
        : `Failed to delete room: ${error.message}`,
    );
  }
  revalidatePath(`/properties/${propertyId}`);
}
