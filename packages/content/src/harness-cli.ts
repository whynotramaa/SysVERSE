import { formatRows, runHarness } from './harness';
import { PROBLEMS } from './index';

const want = process.argv[2];
const levels = process.argv[3] ? process.argv[3].split(',').map(Number) : undefined;
let failed = 0;
for (const p of PROBLEMS) {
  if (want && want !== 'all' && p.slug !== want) continue;
  const rows = runHarness(p, { levels });
  failed += rows.filter((r) => !r.passed).length;
  console.log(formatRows(rows));
}
process.exit(failed ? 1 : 0);
