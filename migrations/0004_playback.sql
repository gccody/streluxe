-- Startup time rounded up to 250ms. All other events use bucket zero.
CREATE TABLE playback_samples (
  day TEXT NOT NULL, source TEXT NOT NULL, platform TEXT NOT NULL,
  event TEXT NOT NULL, bucket INTEGER NOT NULL, count INTEGER NOT NULL,
  total_ms INTEGER NOT NULL, PRIMARY KEY(day,source,platform,event,bucket)
);
INSERT INTO playback_samples SELECT day,source,'unknown',event,-1,count,total_ms
  FROM playback_metrics WHERE event NOT IN ('resolved','empty');
