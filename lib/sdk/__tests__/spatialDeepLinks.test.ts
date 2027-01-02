// lib/sdk/__tests__/spatialDeepLinks.test.ts
import { describe, it, expect } from "vitest";
import {
  buildCozySpatialPostLink,
  buildCritterverseItemLink,
  buildCustomSchemeLink,
  buildDeepLinkPair,
  buildUniversalLink,
  clampPercent,
  clampPinBounds,
  computeFittedBounds,
  denormalizeSpatialPoint,
  findNearestPin,
  fromShoppablePin,
  imagePercentToContainerPercent,
  isValidSpatialCoordinate,
  normalizeSpatialPoint,
  parseDeepLink,
  percentToPixel,
  pixelToPercent,
  toCozyTagEventCoords,
} from "../spatialDeepLinks";

describe("Spatial Coordinate Helpers", () => {
  it("normalizes, denormalizes, clamps, and validates 0..100% coordinates", () => {
    expect(clampPercent(-5)).toBe(0);
    expect(clampPercent(150)).toBe(100);
    expect(clampPercent(Number.NaN)).toBe(0);
    expect(isValidSpatialCoordinate({ x: 38, y: 55 })).toBe(true);
    expect(isValidSpatialCoordinate({ x: 101, y: 50 })).toBe(false);

    expect(normalizeSpatialPoint({ x: 25, y: 75 })).toEqual({ x: 0.25, y: 0.75 });
    expect(denormalizeSpatialPoint({ x: 0.4, y: 0.6 })).toEqual({ x: 40, y: 60 });
    expect(clampPinBounds({ x: 0.5, y: 99.5 }, 4)).toEqual({ x: 4, y: 96 });
    expect(toCozyTagEventCoords({ x: 38.123456, y: 120 })).toEqual({
      coordinate_x: 38.1235,
      coordinate_y: 100,
    });
  });

  it("converts between pixels and percentages including contain/cover fitted bounds", () => {
    expect(pixelToPercent({ x: 200, y: 150 }, { width: 800, height: 600 })).toEqual({
      x: 25,
      y: 25,
    });
    expect(percentToPixel({ x: 50, y: 25 }, { width: 1000, height: 400 })).toEqual({
      x: 500,
      y: 100,
    });

    // 1000x500 image inside 1000x1000 square with contain -> vertical letterbox 250px top/bottom
    const contain = computeFittedBounds(
      { width: 1000, height: 500 },
      { width: 1000, height: 1000 },
      "contain",
    );
    expect(contain).toEqual({ x: 0, y: 250, width: 1000, height: 500 });

    const mapped = imagePercentToContainerPercent(
      { x: 50, y: 50 },
      { width: 1000, height: 500 },
      { width: 1000, height: 1000 },
      "contain",
    );
    expect(mapped).toEqual({ x: 50, y: 50 });

    const topEdge = imagePercentToContainerPercent(
      { x: 0, y: 0 },
      { width: 1000, height: 500 },
      { width: 1000, height: 1000 },
      "contain",
    );
    expect(topEdge).toEqual({ x: 0, y: 25 });
  });

  it("finds nearest spatial pin and converts from ShoppablePin shape", () => {
    const pins = [
      fromShoppablePin({ id: "pin_a", productId: "prod_1", x: 10, y: 10, label: "A" }, "post_1"),
      fromShoppablePin({ id: "pin_b", productId: "prod_2", x: 40, y: 55, label: "B" }, "post_1"),
    ];
    const hit = findNearestPin({ x: 42, y: 54 }, pins, 10);
    expect(hit?.pin.id).toBe("pin_b");
    expect(findNearestPin({ x: 90, y: 90 }, pins, 5)).toBeNull();
  });
});

describe("Universal Deep-Link Generators & Parsers", () => {
  it("builds universal and custom scheme links for Makerverse, Cozy, and Critterverse", () => {
    const cozyPair = buildCozySpatialPostLink({
      id: "pin_001a",
      productId: "prod_001",
      postId: "post_001",
      brandHandle: "@forge-collective",
      x: 38,
      y: 55,
    });
    expect(cozyPair.universalUrl).toBe(
      "https://cozy.sunshade.icu/forge-collective?product=prod_001&post=post_001&pin=pin_001a&x=38&y=55&src=cozy",
    );
    expect(cozyPair.schemeUrl).toBe(
      "cozy://spatial_pin?product=prod_001&post=post_001&pin=pin_001a&x=38&y=55&src=cozy&brand=forge-collective",
    );
    expect(cozyPair.fallbackUrl).toContain("https://makerverse.sunshade.icu/forge-collective?");

    const parsedUniversal = parseDeepLink(cozyPair.universalUrl);
    expect(parsedUniversal).toMatchObject({
      app: "cozy",
      isUniversal: true,
      type: "spatial_pin",
      brandHandle: "forge-collective",
      productId: "prod_001",
      postId: "post_001",
      pinId: "pin_001a",
      coordinates: { x: 38, y: 55 },
      sourceApp: "cozy",
    });

    const parsedScheme = parseDeepLink(cozyPair.schemeUrl);
    expect(parsedScheme).toMatchObject({
      app: "cozy",
      isUniversal: false,
      type: "spatial_pin",
      brandHandle: "forge-collective",
      productId: "prod_001",
      coordinates: { x: 38, y: 55 },
    });

    const critterPair = buildCritterverseItemLink("prod_007", {
      brandHandle: "timber-stone",
      batchId: "batch_1",
      chipUid: "04:D8:1A",
    });
    expect(critterPair.universalUrl).toContain("https://critterverse.sunshade.icu/timber-stone?");
    expect(critterPair.schemeUrl).toContain("critterverse://nfc_tap?");
    expect(parseDeepLink(critterPair.universalUrl)?.type).toBe("nfc_tap");
  });

  it("strips forbidden secret keys and supports staging origin overrides", () => {
    const url = buildUniversalLink(
      {
        type: "nfc_tap",
        brandHandle: "solstice-foundry",
        productId: "prod_009",
        params: { cmac_secret_key: "DEAD", ref: "booth" },
      },
      { originOverride: "https://makerverse-stag.sunshade.icu" },
    );
    expect(url).toContain("https://makerverse-stag.sunshade.icu/solstice-foundry?");
    expect(url).toContain("ref=booth");
    expect(url).not.toContain("cmac_secret_key");

    const scheme = buildCustomSchemeLink({ type: "hold", holdId: "hold-123" });
    expect(scheme).toBe("makerverse://hold?hold=hold-123");

    const pair = buildDeepLinkPair({ type: "brand", brandHandle: "get-bent" });
    expect(pair.webPath).toBe("/get-bent");
  });

  it("rejects disallowed protocols, untrusted hosts, and path traversal", () => {
    expect(parseDeepLink("javascript:alert(1)")).toBeNull();
    expect(parseDeepLink("https://evil.example.com/forge-collective?product=1")).toBeNull();
    expect(parseDeepLink("https://makerverse.sunshade.icu/../admin")).toBeNull();
    expect(parseDeepLink("https://makerverse.sunshade.icu/%2e%2e/admin")).toBeNull();
    expect(parseDeepLink("https://makerverse.sunshade.icu/%E0%A4%A")).toBeNull();
    expect(() =>
      buildUniversalLink({ type: "brand", brandHandle: "../admin" }),
    ).toThrow(/Invalid path segment/);
  });
});
