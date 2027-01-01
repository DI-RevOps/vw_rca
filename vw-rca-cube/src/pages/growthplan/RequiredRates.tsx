/** What the 2027 plan asks of each lever beside what was actually achieved, for the whole company. */
import type { Rate, Rates } from "@/lib/requiredRates";
import { box, label, td, th } from "./StateTargets";

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const signed = (v: number) => `${v < 0 ? "−" : "+"}${pct(Math.abs(v))}`;
const left = { textAlign: "left" as const, whiteSpace: "normal" as const };

/** Above what was achieved is amber: that is the part somebody has to explain. */
function verdict({ actual, needed, ramping }: Rate): [string, boolean] {
  if (ramping) return ["New or still ramping", false];
  if (actual == null) return ["No earlier year", false];
  if (needed <= actual) return ["Within this year’s growth", false];
  if (actual < 0) return ["Fell this year", true];
  if (actual < 0.001) return ["No growth this year", true];
  return [`${(needed / actual).toFixed(1)}× this year’s growth`, true];
}

function Table({ name, head, rows, cell }: { name: string; head: string[]; rows: Rate[]; cell: (r: Rate) => [string, string, string, boolean] }) {
  return (
    <table aria-label={name} style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
      <thead><tr>{head.map((h, i) => <th key={h} style={i && i < 3 ? th : { ...th, ...left }}>{h}</th>)}</tr></thead>
      <tbody>
        {rows.map(r => {
          const [actual, needed, note, high] = cell(r);
          return (
            <tr key={r.key}>
              <td style={{ ...td, ...left }}>{r.name}</td>
              <td style={td}>{actual}</td>
              <td style={{ ...td, fontWeight: 600 }}>{needed}</td>
              <td style={{ ...td, ...left, color: high ? "#8A5A00" : "#6B6B6B" }}>{note}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const growth = (r: Rate): [string, string, string, boolean] => [r.actual == null ? "—" : signed(r.actual), signed(r.needed), ...verdict(r)];
const conversion = (r: Rate): [string, string, string, boolean] => {
  const gap = (r.needed - r.actual!) * 100;
  return [pct(r.actual!), pct(r.needed), gap > 0.05 ? `${gap.toFixed(1)} points more than today` : "Same as today", gap > 0.05];
};

export function RequiredRates({ rates }: { rates: Rates }) {
  return (
    <section style={{ marginBottom: 28 }} aria-label="Required against actual">
      <div style={{ fontSize: 22, fontWeight: 600, letterSpacing: "-0.02em", margin: "0 0 12px" }}>Required against actual, whole company</div>
      <div style={{ ...box, overflowX: "auto" }}>
        {rates.hasLast ? null : <div style={{ fontSize: 12, color: "#8A5A00", marginBottom: 8 }}>Last year’s orders are not available until the engine is updated, so growth has nothing to compare with.</div>}
        <Table name="Growth required against actual" head={["Lever", "Actual, this year", "Needed for 2027", "Reading"]} rows={rates.growth} cell={growth} />
        <div style={{ ...label, margin: "16px 0 4px" }}>New business conversion</div>
        <Table name="Conversion required against actual" head={["Step", "Actual, today", "Needed for 2027", "Reading"]} rows={rates.conversion} cell={conversion} />
        <details style={{ marginTop: 14 }}>
          <summary style={{ ...label, cursor: "pointer" }}>By product</summary>
          <Table name="Growth required by product" head={["Product", "Actual, this year", "Needed for 2027", "Reading"]} rows={rates.products} cell={growth} />
        </details>
        <div style={{ fontSize: 11.5, color: "#6B6B6B", marginTop: 10, lineHeight: 1.45 }}>
          Growth: orders per weekday, this year against the same period a year earlier; launch products are left out of the two lever rows. Conversion: orders divided by sign-ups or by the step before, within the period, so not the same providers throughout. No earlier year is kept for it.
        </div>
      </div>
    </section>
  );
}
