import { PLAN_LIMITS, PLAN_NAMES, type PlanLimits } from '@syssim/db';

export const metadata = { title: 'Pricing' };

type PlanId = keyof typeof PLAN_LIMITS;

const plans = Object.keys(PLAN_LIMITS) as PlanId[];

const yesNo = (v: boolean) => (v ? 'Yes' : 'No');
const limit = (n: number) => (n === 0 ? 'None' : n.toLocaleString('en-US'));

const rows: { label: string; value: (l: PlanLimits) => string }[] = [
  { label: 'Problems', value: (l) => (l.allProblems ? 'All problems' : 'Free problems only') },
  { label: 'Hidden grading', value: (l) => yesNo(l.hiddenGrading) },
  { label: 'Graded submissions per day', value: (l) => limit(l.gradedSubmissionsPerDay) },
  { label: 'LLM writeup reviews per day', value: (l) => limit(l.llmReviewsPerDay) },
  { label: 'Rooms per month', value: (l) => limit(l.maxRoomsPerMonth) },
  { label: 'Private rooms', value: (l) => yesNo(l.privateRooms) },
  { label: 'Replay storage', value: (l) => (l.replayStorageDays === 0 ? 'None' : `${l.replayStorageDays} days`) },
];

export default function Pricing() {
  return (
    <main className="ss-page">
      <div className="ss-stack" style={{ ['--gap' as string]: '10px', marginBottom: 32 }}>
        <h1>Pricing</h1>
        <p className="ss-lede">
          Plans differ in which problems you can open, how many graded submissions and writeup reviews you get each day, and whether you can host private rooms. The limits below are the ones the grader and room creation enforce.
        </p>
      </div>
      <table className="ss-price-table" data-testid="plan-table">
        <thead>
          <tr>
            <th scope="col" />
            {plans.map((id) => (
              <th scope="col" key={id} className="ss-price-plan">
                {PLAN_NAMES[id]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Price</th>
            {plans.map((id) => (
              <td key={id}>{id === 'free' ? 'Free' : 'Pricing to be announced'}</td>
            ))}
          </tr>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">{r.label}</th>
              {plans.map((id) => (
                <td key={id} className="ss-price-num">
                  {r.value(PLAN_LIMITS[id])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
