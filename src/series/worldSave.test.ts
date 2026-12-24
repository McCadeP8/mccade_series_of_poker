import { describe, expect, it } from "vitest";
import { decode, encode } from "../game/save";
import { dropTableLeftovers, encodeWorld, type World, type WorldEvent } from "./store";

const hero = { rows: [{ label: "1.1" }], tourPlayers: [{ id: 4, entry: 1 }], whole: new Map([[1, { hands: 9 }]]), feed: [{ hand: 1 }] };
const over = { number: 7, seed: 3, recorded: true, heroAlive: false, hero } as unknown as WorldEvent;
const world = { version: 1, season: 0, clock: 5, fields: { 7: [1, 2] }, events: { 7: over, 9: { number: 9, seed: 1, banks: [Infinity] } }, drawn: true } as unknown as World;

describe("saving the series", () => {
  it("packs event by event to the same state as all at once, and again after one changes", async () => {
    expect(decode((await encodeWorld(world))!)).toEqual(decode(encode(world)));
    const next = { ...world, clock: 6, events: { ...world.events, 9: { number: 9, seed: 2 } } } as World;
    expect(decode((await encodeWorld(next))!)).toEqual(decode(encode(next)));
    expect(decode((await encodeWorld({ ...world, events: {} }))!)).toEqual({ ...world, events: {} });
  });

  it("stops when a newer save has taken over", async () => {
    expect(await encodeWorld({ ...world, events: { 1: { number: 1, seed: 1 } } }, () => true)).toBeNull();
  });

  it("lets go of your table once your result is recorded, but never of hands not stored elsewhere", () => {
    expect(dropTableLeftovers(over, true)).toEqual({ number: 7, seed: 3, recorded: true, heroAlive: false });
    const kept = dropTableLeftovers(over, false);
    expect(kept.hero).toEqual({ rows: hero.rows, tourPlayers: hero.tourPlayers });
    expect(dropTableLeftovers(kept, false)).toBe(kept);
    const playing = { ...over, recorded: undefined };
    expect(dropTableLeftovers(playing, true)).toBe(playing);
  });
});
