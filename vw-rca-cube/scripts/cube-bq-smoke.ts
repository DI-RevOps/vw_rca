// Proves the live Cube can read BigQuery right now: one query on the `customers` cube, which is not rolled up into a
// pre-aggregation, so it goes to BigQuery with whatever key Cube is running on. Used by rotate-bq-key.sh.
//   node --env-file=.env.engine.local --import tsx scripts/cube-bq-smoke.ts
import { load } from "../analytics/cube";

const rows = await load({ dimensions: ["customers.customer_id"], limit: 1 });
if (!rows.length) throw new Error("the customers cube returned no rows");
console.log("    live BigQuery query OK (customers cube answered)");
