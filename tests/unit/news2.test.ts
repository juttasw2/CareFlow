import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  alarmLevel, calculateNews2, colourBand, riskOf, scoreConsciousness, scoreOxygen, scoreVital,
  type Consciousness, type News2Inputs, type VitalParameter,
} from "../../shared/news2";

/**
 * C1-F5 Calculate NEWS2: every band of Table 2 of the specification (RCP 2017, SpO₂ scale 1),
 * tested at both edges, plus totals, red score, risk, incomplete and not-applicable cases.
 */
const CHART: [VitalParameter, number, number][] = [
  // Respiration rate: ≤8: 3 | 9–11: 1 | 12–20: 0 | 21–24: 2 | ≥25: 3
  ["respirationRate", 5, 3], ["respirationRate", 8, 3], ["respirationRate", 9, 1], ["respirationRate", 11, 1],
  ["respirationRate", 12, 0], ["respirationRate", 20, 0], ["respirationRate", 21, 2], ["respirationRate", 24, 2],
  ["respirationRate", 25, 3], ["respirationRate", 40, 3],
  // SpO₂ scale 1: ≤91: 3 | 92–93: 2 | 94–95: 1 | ≥96: 0
  ["oxygenSaturation", 85, 3], ["oxygenSaturation", 91, 3], ["oxygenSaturation", 92, 2], ["oxygenSaturation", 93, 2],
  ["oxygenSaturation", 94, 1], ["oxygenSaturation", 95, 1], ["oxygenSaturation", 96, 0], ["oxygenSaturation", 100, 0],
  // Systolic BP: ≤90: 3 | 91–100: 2 | 101–110: 1 | 111–219: 0 | ≥220: 3
  ["systolicBP", 70, 3], ["systolicBP", 90, 3], ["systolicBP", 91, 2], ["systolicBP", 100, 2], ["systolicBP", 101, 1],
  ["systolicBP", 110, 1], ["systolicBP", 111, 0], ["systolicBP", 219, 0], ["systolicBP", 220, 3],
  // Pulse: ≤40: 3 | 41–50: 1 | 51–90: 0 | 91–110: 1 | 111–130: 2 | ≥131: 3
  ["pulse", 35, 3], ["pulse", 40, 3], ["pulse", 41, 1], ["pulse", 50, 1], ["pulse", 51, 0], ["pulse", 90, 0],
  ["pulse", 91, 1], ["pulse", 110, 1], ["pulse", 111, 2], ["pulse", 130, 2], ["pulse", 131, 3],
  // Temperature: ≤35.0: 3 | 35.1–36.0: 1 | 36.1–38.0: 0 | 38.1–39.0: 1 | ≥39.1: 2
  ["temperature", 34.2, 3], ["temperature", 35.0, 3], ["temperature", 35.1, 1], ["temperature", 36.0, 1],
  ["temperature", 36.1, 0], ["temperature", 38.0, 0], ["temperature", 38.1, 1], ["temperature", 39.0, 1],
  ["temperature", 39.1, 2], ["temperature", 40.5, 2],
];

const NOW = new Date("2026-12-07T02:40:00Z");
const ADULT = { dateOfBirth: "1954-03-14", pregnant: false };
const at = (minAgo = 0) => new Date(NOW.getTime() - minAgo * 60_000).toISOString();

function inputs(v: Partial<Record<VitalParameter, number>> = {}, manual: { consciousness?: Consciousness; supplementalOxygen?: boolean } = {}, ageMin = 0): News2Inputs {
  const base = { respirationRate: 16, oxygenSaturation: 97, systolicBP: 125, pulse: 72, temperature: 37.0, ...v };
  return {
    vitals: Object.fromEntries(Object.entries(base).map(([k, value]) => [k, { value, at: at(ageMin) }])),
    manual: { consciousness: manual.consciousness ?? "alert", supplementalOxygen: manual.supplementalOxygen ?? false, at: at(60) },
  };
}

describe("C1-F5 NEWS2 chart (30 chart cases + boundaries)", () => {
  for (const [p, value, points] of CHART) {
    it(`${p} ${value} scores ${points}`, () => assert.equal(scoreVital(p, value), points));
  }

  it("rounds before scoring: RR 20.4 is 20 (0 points), 20.5 is 21 (2 points); temperature 38.04 is 38.0", () => {
    assert.equal(scoreVital("respirationRate", 20.4), 0);
    assert.equal(scoreVital("respirationRate", 20.5), 2);
    assert.equal(scoreVital("temperature", 38.04), 0);
    assert.equal(scoreVital("temperature", 38.06), 1);
  });

  it("supplemental oxygen scores 2, air 0; any ACVPU level other than alert scores 3", () => {
    assert.equal(scoreOxygen(true), 2);
    assert.equal(scoreOxygen(false), 0);
    assert.equal(scoreConsciousness("alert"), 0);
    for (const c of ["confusion", "voice", "pain", "unresponsive"] as const) assert.equal(scoreConsciousness(c), 3);
  });

  it("risk levels: 0–4 low, 5–6 medium, 7 or more high", () => {
    assert.deepEqual([0, 4, 5, 6, 7, 20].map(riskOf), ["low", "low", "medium", "medium", "high", "high"]);
  });
});

describe("C1-F5 NEWS2 total", () => {
  it("all normal values give 0, low risk, no red score", () => {
    const r = calculateNews2(inputs(), NOW, ADULT);
    assert.equal(r.status, "complete");
    assert.equal(r.total, 0);
    assert.equal(r.risk, "low");
    assert.equal(r.redScore, false);
  });

  it("Paul at 02:40 (scenario S2): RR 23, SpO₂ 92, HR 112 give 6, medium", () => {
    const r = calculateNews2(inputs({ respirationRate: 23, oxygenSaturation: 92, pulse: 112 }), NOW, ADULT);
    assert.equal(r.total, 6);
    assert.equal(r.risk, "medium");
    assert.equal(colourBand(r), "medium");
    assert.equal(alarmLevel(r), 1);
  });

  it("a single parameter scoring 3 is a red score: yellow band and an alarm although the total is 3", () => {
    const r = calculateNews2(inputs({ systolicBP: 89 }), NOW, ADULT);
    assert.equal(r.total, 3);
    assert.equal(r.redScore, true);
    assert.equal(colourBand(r), "red-score");
    assert.equal(alarmLevel(r), 1);
  });

  it("new confusion alone is a red score of 3", () => {
    const r = calculateNews2(inputs({}, { consciousness: "confusion" }), NOW, ADULT);
    assert.equal(r.total, 3);
    assert.equal(r.redScore, true);
  });

  it("oxygen adds 2: 5 becomes 7, high, alarm level 2", () => {
    const r = calculateNews2(inputs({ respirationRate: 21, oxygenSaturation: 95, pulse: 95 }, { supplementalOxygen: true }), NOW, ADULT);
    assert.equal(r.total, 2 + 1 + 2 + 1 + 0);
    const r7 = calculateNews2(inputs({ respirationRate: 23, oxygenSaturation: 95, pulse: 112 }, { supplementalOxygen: true }), NOW, ADULT);
    assert.equal(r7.total, 7);
    assert.equal(r7.risk, "high");
    assert.equal(colourBand(r7), "high");
    assert.equal(alarmLevel(r7), 2);
  });

  it("a total of 4 without a red score raises no alarm (level 0)", () => {
    const r = calculateNews2(inputs({ respirationRate: 21, temperature: 38.5, pulse: 95 }), NOW, ADULT);
    assert.equal(r.total, 4);
    assert.equal(alarmLevel(r), 0);
    assert.equal(colourBand(r), "low");
  });
});

describe("C1-F5 incomplete and not applicable", () => {
  it("a vital sign older than 15 minutes makes the score incomplete: no total, no alarm", () => {
    const i = inputs();
    i.vitals.temperature = { value: 37, at: at(16) };
    const r = calculateNews2(i, NOW, ADULT);
    assert.equal(r.status, "incomplete");
    assert.equal(r.total, null);
    assert.deepEqual(r.missing, ["temperature"]);
    assert.equal(alarmLevel(r), null);
    assert.equal(colourBand(r), "none");
  });

  it("a value exactly 15 minutes old still counts", () => {
    const i = inputs();
    i.vitals.temperature = { value: 37, at: at(15) };
    assert.equal(calculateNews2(i, NOW, ADULT).status, "complete");
  });

  it("without a manual observation consciousness and oxygen are missing", () => {
    const i = inputs();
    i.manual = null;
    const r = calculateNews2(i, NOW, ADULT);
    assert.equal(r.status, "incomplete");
    assert.deepEqual(r.missing, ["supplementalOxygen", "consciousness"]);
  });

  it("manual observations stay valid until changed (C1-F4), even when hours old", () => {
    const i = inputs();
    i.manual = { consciousness: "alert", supplementalOxygen: false, at: at(600) };
    assert.equal(calculateNews2(i, NOW, ADULT).status, "complete");
  });

  it("no score under 16 years", () => {
    const r = calculateNews2(inputs({ pulse: 140 }), NOW, { dateOfBirth: "2011-01-01", pregnant: false });
    assert.equal(r.status, "not-applicable");
    assert.equal(r.total, null);
    assert.equal(alarmLevel(r), null);
  });

  it("16th birthday counts: scored from that day (in ward time Europe/Zurich)", () => {
    assert.equal(calculateNews2(inputs(), NOW, { dateOfBirth: "2010-12-07", pregnant: false }).status, "complete");
    assert.equal(calculateNews2(inputs(), NOW, { dateOfBirth: "2010-12-08", pregnant: false }).status, "not-applicable");
    // 23:30 UTC is already 00:30 the next day in Europe/Zurich
    const justAfterMidnightZurich = new Date("2026-12-06T23:30:00Z");
    const freshInputs = {
      vitals: Object.fromEntries(Object.entries({ respirationRate: 16, oxygenSaturation: 97, systolicBP: 125, pulse: 72, temperature: 37.0 }).map(([k, value]) => [k, { value, at: justAfterMidnightZurich.toISOString() }])),
      manual: { consciousness: "alert" as const, supplementalOxygen: false, at: justAfterMidnightZurich.toISOString() },
    };
    assert.equal(calculateNews2(freshInputs, justAfterMidnightZurich, { dateOfBirth: "2010-12-07", pregnant: false }).status, "complete");
  });

  it("no score during pregnancy", () => {
    const r = calculateNews2(inputs(), NOW, { dateOfBirth: "1990-01-01", pregnant: true });
    assert.equal(r.status, "not-applicable");
    assert.match(r.notApplicableReason ?? "", /pregnan/);
  });
});
