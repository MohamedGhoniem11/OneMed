import { describe, expect, it } from "vitest";
import { latestObservationDay, validObservationDate } from "../../shared/clinical-observation-date.js";

describe("typed observation dates", () => {
  const now = new Date("2024-02-28T22:05:00Z"); // Feb 29 in Cairo
  it("keeps true date-only observations including Cairo's current day", () => {
    expect(latestObservationDay(now)).toBe("2024-02-29");
    expect(validObservationDate("2024-02-29", now)).toBe(true);
    expect(validObservationDate("2023-12-05T12:20:00+02:00", now)).toBe(true);
  });
  it.each([undefined, null, "", 0, "0000-01-01", "2024-02-30", "2023-02-29",
    "2024-03-01", "29/02/2024", "2024-02-28T10:00", "2024-02-29T10:00:00Z", "2024-02-28T24:00:00Z"])("refuses a missing, impossible, ambiguous or future value", value => {
    expect(validObservationDate(value, now)).toBe(false);
  });
});
