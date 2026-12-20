// Disposable local PostgreSQL only. Measures indexed array transport and exact cosine.
import pg from "pg";
const url = new URL(process.env.TEST_DATABASE_URL);
if (url.hostname !== "127.0.0.1" || !url.pathname.endsWith("_test")) throw Error("Local test database required");
const db = new pg.Client({ connectionString: url.href });
await db.connect();
try {
  await db.query("create temp table bench (id int primary key, v float8[])");
  await db.query("select setseed(0.15)");
  for (const size of [32, 256, 1024]) {
    await db.query("truncate bench");
    await db.query("insert into bench select i, array(select random()+0*i from generate_series(1,768)) from generate_series(1,$1) i", [size]);
    await db.query("analyze bench");
    const times = [];
    for (let run = 0; run < 21; run++) {
      const start = performance.now();
      const { rows } = await db.query("select v from bench order by id limit 32");
      const dot = (a,b) => a.reduce((sum,v,i) => sum + v*b[i], 0);
      const lengths = rows.map(({v}) => Math.sqrt(dot(v,v)));
      rows.forEach(({v},i) => rows.slice(i+1).map(({v:b},j) =>
        dot(v,b)/(lengths[i]*lengths[i+j+1])).sort((a,b) => b-a).slice(0,4));
      if (run) times.push(performance.now()-start);
    }
    times.sort((a,b) => a-b);
    console.log({ size, medianMs: times[9], p95Ms: times[18] });
  }
} finally { await db.end(); }
