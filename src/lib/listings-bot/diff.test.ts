import { describe, expect, it } from "vitest";
import {
  describeChanges,
  diffInventory,
  formatOpenActions,
  isEmptyDiff,
  onlyRooms,
  type InvRoom,
} from "./diff";

function room(over: Partial<InvRoom> = {}): InvRoom {
  return {
    id: "room-1",
    unit: "12 Example St Apt 3A",
    building_name: null,
    street_address: "12 Example St",
    unit_number: "3A",
    neighborhood: "Journal Square",
    bedrooms: 3,
    bathrooms: 1,
    room_number: "2",
    status: "available",
    available_from: null,
    rent: { base: 1300, services: 150, total: 1450 },
    amenities: {
      has_private_bathroom: false,
      has_ac: true,
      unit: ["Dishwasher"],
      building: ["Elevator"],
    },
    photos_url: "https://example.com/photos",
    marketing_description: "Sunny room",
    facebook_ads: false,
    listing_action: "no_action",
    ...over,
  };
}

const asMap = (rooms: InvRoom[]) => new Map(rooms.map((r) => [r.id, r]));

describe("diffInventory", () => {
  it("reports nothing when nothing changed", () => {
    expect(isEmptyDiff(diffInventory(asMap([room()]), [room()]))).toBe(true);
  });

  it("separates new, changed and removed rooms", () => {
    const d = diffInventory(asMap([room(), room({ id: "gone" })]), [
      room({ rent: { base: 1350, services: 150, total: 1500 } }),
      room({ id: "new" }),
    ]);
    expect(d.added.map((r) => r.id)).toEqual(["new"]);
    expect(d.removed.map((r) => r.id)).toEqual(["gone"]);
    expect(d.changed).toHaveLength(1);
    expect(d.changed[0].changes).toEqual([
      "Total rent: $1,450 → <b>$1,500</b>",
      "Base rent: $1,300 → <b>$1,350</b>",
    ]);
  });
});

describe("onlyRooms", () => {
  it("keeps just the rooms that have an ad", () => {
    const d = diffInventory(asMap([room(), room({ id: "gone" }), room({ id: "gone-no-ad" })]), [
      room({ rent: { base: 1350, services: 150, total: 1500 } }),
      room({ id: "new" }),
    ]);
    const withAds = onlyRooms(d, new Set(["room-1", "gone"]));
    expect(withAds.added).toEqual([]);
    expect(withAds.changed.map((c) => c.room.id)).toEqual(["room-1"]);
    expect(withAds.removed.map((r) => r.id)).toEqual(["gone"]);
    expect(isEmptyDiff(onlyRooms(d, new Set()))).toBe(true);
  });
});

describe("describeChanges", () => {
  it("covers every listing-relevant field", () => {
    const lines = describeChanges(
      room(),
      room({
        status: "occupied",
        available_from: "2026-12-15",
        amenities: {
          has_private_bathroom: true,
          has_ac: true,
          unit: ["Dishwasher", "Washer"],
          building: [],
        },
        photos_url: null,
        marketing_description: "Bright & <big> room",
        facebook_ads: true,
        listing_action: "update_price_or_date",
      }),
    );
    expect(lines).toEqual([
      "Status: Available → <b>Occupied</b>",
      "Available from: Now → <b>Dec 15, 2026</b>",
      "Private bathroom: No → <b>Yes</b>",
      "Unit amenities: added Washer",
      "Building amenities: removed Elevator",
      "Photos link removed",
      "Description updated:\n<blockquote>Bright &amp; &lt;big&gt; room</blockquote>",
      "Facebook ads: Off → <b>On</b>",
      "Listing action: No action → <b>Update price/date</b>",
    ]);
  });

  it("ignores a listing action cleared back to No action", () => {
    expect(
      describeChanges(room({ listing_action: "update_price_or_date" }), room()),
    ).toEqual([]);
  });

  it("ignores amenity reordering", () => {
    const a = room({
      amenities: { has_private_bathroom: false, has_ac: true, unit: ["A", "B"], building: [] },
    });
    const b = room({
      amenities: { has_private_bathroom: false, has_ac: true, unit: ["B", "A"], building: [] },
    });
    expect(describeChanges(a, b)).toEqual([]);
  });
});

describe("formatOpenActions", () => {
  it("lists only flagged rooms", () => {
    expect(formatOpenActions([room()])).toBe("No rooms are flagged for a listing action.");
    expect(formatOpenActions([room(), room({ id: "b", room_number: "3", listing_action: "boost_post" })])).toBe(
      "<b>Rooms flagged for a listing action:</b>\n• 12 Example St Apt 3A · Room 3 — Boost post",
    );
  });
});
