/**
 * Reliability item 5: every serviceDetails and service_songs record gets
 * `sortDate` ("YYYY-MM-DD") next to its "M/D/YY" `date`, so the database can
 * filter and sort by date. Saves write it from then on (pickStore).
 */
import { serviceDateKey } from "@/lib/serviceDate";

export const SORT_DATE_COLLECTIONS = ["serviceDetails", "service_songs"];

/** What would change: per collection, records to fill and unreadable dates. */
export async function planSortDates(db) {
  const plan = {};
  for (const name of SORT_DATE_COLLECTIONS) {
    const docs = await db
      .collection(name)
      .find({}, { projection: { _id: 1, date: 1, sortDate: 1 } })
      .toArray();
    const entry = {
      total: docs.length,
      fill: [],
      alreadyRight: 0,
      noDate: [],
      unreadable: [],
    };
    for (const d of docs) {
      if (d.date === undefined) {
        entry.noDate.push(String(d._id));
        continue;
      }
      const key = serviceDateKey(d.date);
      if (!key) entry.unreadable.push(`${d._id} ${JSON.stringify(d.date)}`);
      else if (d.sortDate === key) entry.alreadyRight += 1;
      else entry.fill.push({ _id: d._id, date: d.date, sortDate: key });
    }
    plan[name] = entry;
  }
  return plan;
}

/** Writes the planned sortDate values (only `sortDate` is touched). */
export async function applySortDates(db, plan) {
  const written = {};
  for (const name of SORT_DATE_COLLECTIONS) {
    let n = 0;
    for (const f of plan[name].fill) {
      const r = await db
        .collection(name)
        .updateOne(
          { _id: f._id, date: f.date },
          { $set: { sortDate: f.sortDate } },
        );
      n += r.modifiedCount;
    }
    written[name] = n;
  }
  return written;
}

/** After applying: every dated record's sortDate matches its date. */
export async function verifySortDates(db) {
  const failures = [];
  for (const name of SORT_DATE_COLLECTIONS) {
    const docs = await db
      .collection(name)
      .find(
        { date: { $exists: true } },
        { projection: { date: 1, sortDate: 1 } },
      )
      .toArray();
    for (const d of docs)
      if (d.sortDate !== serviceDateKey(d.date))
        failures.push(`${name} ${d._id} ${d.date} has sortDate ${d.sortDate}`);
  }
  return failures;
}
