import { describe, expect, it } from "vitest";
import { matchTrain } from "@/lib/pipeline/match";

describe("matchTrain", () => {
  it("T1.6 exact number match", () => {
    expect(matchTrain("Train number 12627 is arriving", "12627")).toEqual({
      by: "number",
      heard: "12627",
    });
  });

  it("T1.7 one wrong digit matches, two do not", () => {
    expect(matchTrain("Train number 12687 is arriving", "12627")).toEqual({
      by: "fuzzy",
      heard: "12687",
    });
    expect(matchTrain("Train number 13687 is arriving", "12627")).toBeNull();
  });

  it("T1.7 a different last digit never matches (up/down pair)", () => {
    expect(matchTrain("Train number 12628 is arriving", "12627")).toBeNull();
  });

  it("T1.8 train name matches when no number is heard", () => {
    expect(
      matchTrain("Karnataka Express is arriving on platform 6", "12627", "Karnataka Express"),
    ).toEqual({ by: "name", heard: "Karnataka Express" });
    expect(matchTrain("Mumbai Mail is arriving", "12627", "Karnataka Express")).toBeNull();
  });

  it("T1.9 other train numbers in the transcript do not match", () => {
    expect(
      matchTrain(
        "Train 12951 is cancelled. Train 22691 Karnataka Express is on platform 2.",
        "12627",
        "Karnataka Express",
      ),
    ).toBeNull();
    expect(matchTrain("Train 12951 is cancelled. Train 12627 is arriving.", "12627")?.by).toBe(
      "number",
    );
  });
});
