import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";

test("upgrading a populated site preserves accounts, watch history and old playback samples", async () => {
  const db = new Database(":memory:");
  const migrate = async (name: string) => db.exec(await Bun.file(import.meta.dir + "/../migrations/" + name + ".sql").text());
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const name of ["0001_init", "0002_accounts", "0003_metrics"]) await migrate(name);
    db.exec(`
      INSERT INTO accounts(id,name,key_hash) VALUES ('viewer','Viewer','test');
      INSERT INTO sessions VALUES ('session','viewer',unixepoch()+3600);
      INSERT INTO viewer_data VALUES ('viewer','progress','{"show":{"updatedAt":23}}',4);
      INSERT INTO playback_metrics VALUES (date('now'),'first','started',6,12345),
        (date('now'),'first','failed',2,0), (date('now'),'cached','resolved',1,100);
    `);
    for (const name of ["0004_playback","0005_family","0006_cast","0007_device_sign_in","0008_audio_languages"]) await migrate(name);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(db.query("SELECT account_id,adult FROM sessions").get()).toEqual({ account_id:"viewer",adult:0 });
    expect(db.query("SELECT value,revision FROM viewer_data").get()).toEqual({
      value:'{"show":{"updatedAt":23}}',revision:4,
    });
    expect(db.query("SELECT event,platform,bucket,count,total_ms FROM playback_samples ORDER BY event").all())
      .toEqual([
        { event:"failed", platform:"unknown", bucket:-1, count:2, total_ms:0 },
        { event:"started", platform:"unknown", bucket:-1, count:6, total_ms:12345 },
      ]);
    expect(db.query("SELECT count FROM playback_metrics WHERE event='resolved'").get()).toEqual({count:1});
  } finally {
    db.close();
  }
});
