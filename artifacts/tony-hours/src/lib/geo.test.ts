import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { distanceMeters, isInsideWorkplace } from "./geo.ts";

describe("distanceMeters", () => {
  it("is ~0 for the same point", () => {
    const d = distanceMeters(
      { lat: 37.0742, lng: -93.2941 },
      { lat: 37.0742, lng: -93.2941 },
    );
    assert.ok(d < 0.5);
  });

  it("measures roughly 111m per 0.001° latitude", () => {
    const d = distanceMeters(
      { lat: 37.0, lng: -93.0 },
      { lat: 37.001, lng: -93.0 },
    );
    assert.ok(d > 100 && d < 120);
  });
});

describe("isInsideWorkplace", () => {
  const workplace = {
    name: "Tony",
    lat: 37.0742,
    lng: -93.2941,
    radiusMeters: 100,
  };

  it("includes the pin itself", () => {
    assert.equal(
      isInsideWorkplace({ lat: 37.0742, lng: -93.2941, accuracyMeters: 10 }, workplace),
      true,
    );
  });

  it("excludes a far point", () => {
    assert.equal(
      isInsideWorkplace({ lat: 37.1, lng: -93.3, accuracyMeters: 10 }, workplace),
      false,
    );
  });
});
