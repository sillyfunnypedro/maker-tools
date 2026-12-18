import { describe, expect, it } from "vitest";
import { PROFILES, Ribbon, TWISTS } from "./ribbon.js";

/**
 * The Python side is the oracle.
 *
 * `boxjoint/surface.py` holds the same geometry and has held it longer, with
 * its own tests against closed forms. These numbers came out of it, and this
 * file is the only thing standing between two implementations of one surface
 * and the slow drift that always follows. It is the same arrangement
 * `tests/test_reference.py` has with `reference/systainer/`: one side is
 * the authority and the other is checked against it.
 *
 * Regenerate with:
 *
 *     python - <<'EOF'
 *     from boxjoint.surface import Ribbon, PROFILES, TWISTS
 *     r = Ribbon(200.0, PROFILES["leaf"](40.0, 200.0),
 *                TWISTS["linear"](540.0, 200.0))
 *     print(r.edge_lengths(), r.area(), r.twist_cost())
 *     EOF
 *
 * If one of these fails after a change here, this side moved and the Python
 * did not. Find out which is right before touching the numbers.
 */
const ORACLE = [
  { profile: "flat", twist: "linear", w: 40, deg: 360, H: 200,
    edgeLeft: 236.2019, edgeSpine: 200, edgeRight: 236.2019,
    area: 8500.528, twistWorst: 50.26548, twistMean: 50.26548 },
  { profile: "leaf", twist: "linear", w: 40, deg: 540, H: 200,
    edgeLeft: 253.5291, edgeSpine: 200, edgeRight: 253.5291,
    area: 6418.997, twistWorst: 75.39752, twistMean: 45.17906 },
  { profile: "taper", twist: "ease", w: 30, deg: 720, H: 150,
    edgeLeft: 190.0981, edgeSpine: 150, edgeRight: 190.0981,
    area: 2745.814, twistWorst: 51.107, twistMean: 25.63577 },
  { profile: "barrel", twist: "accel", w: 50, deg: 900, H: 300,
    edgeLeft: 454.2922, edgeSpine: 300, edgeRight: 454.2922,
    area: 14379.432, twistWorst: 150.46934, twistMean: 87.40293 },
  { profile: "waist", twist: "late", w: 25, deg: 270, H: 120,
    edgeLeft: 133.347, edgeSpine: 120, edgeRight: 133.347,
    area: 1942.931, twistWorst: 73.63107, twistMean: 11.62711 },
] as const;

describe("TypeScript agrees with the Python oracle", () => {
  it.each(ORACLE)("$profile / $twist", (c) => {
    const r = new Ribbon({
      height: c.H,
      width: PROFILES[c.profile]!(c.w, c.H),
      rotation: TWISTS[c.twist]!(c.deg, c.H),
    });
    const [left, spine, right] = r.edgeLengths();
    expect(left).toBeCloseTo(c.edgeLeft, 2);
    expect(spine).toBeCloseTo(c.edgeSpine, 2);
    expect(right).toBeCloseTo(c.edgeRight, 2);
    // Area is a Riemann sum over the same grid in both, so it agrees to the
    // grid and not beyond it.
    expect(r.area()).toBeCloseTo(c.area, 1);
    const [worst, mean] = r.twistCost();
    expect(worst).toBeCloseTo(c.twistWorst, 3);
    expect(mean).toBeCloseTo(c.twistMean, 3);
  });
});
