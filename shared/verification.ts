/**
 * Results of the latest full test run (specs/traceability.md). Shown on the verification slide of
 * the presentation; update after running `npm test` and `npm run test:e2e`.
 */
export const VERIFICATION = {
  date: "10 December 2026",
  tests: { unit: 131, integration: 46, e2e: 7 },
  measured: [
    { id: "C6-NF1", label: "Alarm on screen (p95)", value: "18 ms", limit: "10 s" },
    { id: "C6-NF2", label: "Dashboard, 2 million readings", value: "10 ms", limit: "2 s" },
    { id: "C5-NF2", label: "Accesses logged", value: "100 / 100", limit: "100 %" },
    { id: "C6-NF3", label: "Data lost on restart", value: "0", limit: "0" },
  ],
};
