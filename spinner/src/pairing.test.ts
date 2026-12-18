/**
 * Which two things are selected, and what they carry.
 *
 * 👤 *"ok so how do i connect two derived quads?"* -- you could not, and the
 * reason was worth a test: the quads were drawn and nothing could select one,
 * so there was no pair to connect and the only route to a second layer was a
 * bulk button nobody asked for.
 */

import { describe, expect, it } from "vitest";
import { parseVertexKey, selectedPair } from "./ui.js";
import { vertexKey } from "./facets.js";

const none = { mark: null, mate: null, quad: null, quadMate: null };

describe("keys", () => {
  it("round-trip through vertexKey", () => {
    for (const side of [1, -1] as const) {
      for (const layer of [1, 2, 7]) {
        for (const at of [0, 3, 12]) {
          expect(parseVertexKey(vertexKey(side, layer, at)))
            .toEqual({ side, layer, at });
        }
      }
    }
  });

  it("refuses rubbish rather than half-parsing it", () => {
    for (const k of [null, "", "r", "r1", "x1:2", "r1:2:3", "rA:2"]) {
      expect(parseVertexKey(k)).toBeNull();
    }
  });
});

describe("what a selection carries", () => {
  it("nothing, with nothing selected", () => {
    expect(selectedPair(none)).toBeNull();
    expect(selectedPair({ ...none, quad: vertexKey(1, 1, 2) })).toBeNull();
  });

  it("two rhomboids carry a layer-1 quad", () => {
    expect(selectedPair({ ...none, mark: 3, mate: 4 }))
      .toEqual({ layer: 0, at: 3 });
    // Order of clicking must not matter.
    expect(selectedPair({ ...none, mark: 4, mate: 3 }))
      .toEqual({ layer: 0, at: 3 });
  });

  it("needs a rhomboid deliberately marked, not just one being edited", () => {
    // 🔁 The asymmetry the owner found: `picked` is never null, so pairing
    // off it meant clicking a neighbour of whatever the panel happened to be
    // editing made a pair against a first pick nobody had chosen.
    expect(selectedPair({ ...none, mate: 4 })).toBeNull();
  });

  it("refuses two rhomboids that are not neighbours", () => {
    expect(selectedPair({ ...none, mark: 2, mate: 5 })).toBeNull();
  });

  it("two quads of a layer carry one at the next layer out", () => {
    expect(selectedPair({
      ...none, quad: vertexKey(1, 2, 5), quadMate: vertexKey(1, 2, 6),
    })).toEqual({ layer: 2, at: 5 });
  });

  it("refuses two quads that are not neighbours", () => {
    expect(selectedPair({
      ...none, quad: vertexKey(1, 1, 2), quadMate: vertexKey(1, 1, 4),
    })).toBeNull();
  });

  it("refuses two quads in different layers", () => {
    expect(selectedPair({
      ...none, quad: vertexKey(1, 1, 2), quadMate: vertexKey(1, 2, 3),
    })).toBeNull();
  });

  it("refuses two quads on opposite sides", () => {
    // They do not touch: the spine is between them.
    expect(selectedPair({
      ...none, quad: vertexKey(1, 1, 2), quadMate: vertexKey(-1, 1, 3),
    })).toBeNull();
  });

  it("prefers the quad pair when both kinds are somehow set", () => {
    expect(selectedPair({
      mark: 0, mate: 1,
      quad: vertexKey(1, 3, 1), quadMate: vertexKey(1, 3, 2),
    })).toEqual({ layer: 3, at: 1 });
  });
});
