// Where a result stands among genuine runs, counted only as far as `limit`
// (nobody needs the exact rank beyond that, and it keeps the query cheap).
export async function rankOf(db, sprint, budget, limit) {
  const row = await db.prepare(
    `SELECT COUNT(*) AS n FROM (
       SELECT 1 FROM runs
       WHERE verified = 1 AND approved = 1 AND suspicious = 0 AND player_name IS NOT NULL
         AND (claimed_sprint > ? OR (claimed_sprint = ? AND claimed_budget > ?))
       LIMIT ?)`
  ).bind(sprint, sprint, budget ?? 0, limit).first();
  return (row?.n ?? 0) + 1;
}
