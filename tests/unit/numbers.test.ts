import { describe, expect, it } from "vitest";
import { normalise, trainNumbers } from "@/lib/pipeline/numbers";

describe("numbers", () => {
  it("T1.1 digit-by-digit English", () => {
    expect(trainNumbers("one two six two seven")).toEqual(["12627"]);
  });

  it("T1.2 grouped English", () => {
    expect(trainNumbers("twelve six twenty seven")).toEqual(["12627"]);
    expect(trainNumbers("twelve six twenty-seven")).toEqual(["12627"]);
  });

  it("T1.3 Hindi words, romanised and Devanagari", () => {
    expect(trainNumbers("ek do chhe do saat")).toEqual(["12627"]);
    expect(trainNumbers("एक दो छह दो सात")).toEqual(["12627"]);
    expect(trainNumbers("१२६२७")).toEqual(["12627"]);
  });

  it("T1.4 numeric and spaced digits", () => {
    expect(trainNumbers("1 2 6 2 7")).toEqual(["12627"]);
    expect(trainNumbers("12627")).toEqual(["12627"]);
    expect(trainNumbers("12,627")).toEqual(["12627"]);
  });

  it("T1.5 only the train number is extracted from a sentence", () => {
    expect(
      trainNumbers("Train number 12627 will arrive on platform number six at 10:30."),
    ).toEqual(["12627"]);
    expect(
      trainNumbers("Train number one two six two seven will arrive on platform number six."),
    ).toEqual(["12627"]);
  });

  it("normalises platform words and punctuation", () => {
    expect(normalise("Platform No. Six!")).toBe("platform no 6");
    expect(normalise("प्लेटफ़ॉर्म")).toBe("प्लेटफॉर्म");
  });
});
