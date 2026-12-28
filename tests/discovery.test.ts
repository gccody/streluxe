import { expect, test } from "bun:test";
import { parsePage, feedPath } from "../src/core/router";
import { nextEpisode, releasedSeasons } from "../src/core/store";
import { recovery } from "../src/player/resolution";
import { tmdbLibrary, tmdbDetail, tmdbSearch } from "../worker/tmdb";
import type { Env } from "../worker/env";

test("people, collections and episode schedule have independent addresses", () => {
  expect(parsePage("/person/42")).toEqual({name:"library",kind:"person",id:42});
  expect(parsePage("/collection/1")).toEqual({name:"library",kind:"collection",id:1});
  expect(parsePage(feedPath("upcoming"))).toEqual({name:"new",tab:"upcoming"});
});

test("playback distinguishes offline retries, manual sources and partial results", () => {
  expect(recovery(false,true,true,true,false)).toBe("offline");
  expect(recovery(true,false,true,true,false)).toBe("manual");
  expect(recovery(true,true,true,false,false)).toBe("next");
  expect(recovery(true,true,false,true,false)).toBe("refresh");
  expect(recovery(true,true,false,false,true)).toBe("interrupted");
  expect(recovery(true,true,false,false,false)).toBe("exhausted");
});

test("normalize people, release order, creator links, and stop autoplay before a future episode", async () => {
  const env = { TMDB_API_KEY:"test" } as Env;
  const original = globalThis.fetch;
  const first = { id:1,media_type:"movie",title:"First",release_date:"2011-06-01",original_language:"fr" };
  const second = { ...first,id:2,title:"Second",release_date:"2012-07-01" };
  const artist = { id:3,media_type:"person",name:"Alex" };
  globalThis.fetch = (async input => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/collection/1")) return Response.json({name:"Series",parts:[second,first]});
    if (path.endsWith("/person/3")) return Response.json({name:"Alex",combined_credits:{
      cast:[first],crew:[{...second,job:"Director"},{...first,job:"Director"}],
    }});
    if (path.endsWith("/search/multi")) return Response.json({results:[first,artist]});
    return Response.json({id:9,name:"Series",created_by:[artist],recommendations:{results:[first]},
      seasons:[{season_number:1,episode_count:12}],next_episode_to_air:{
        air_date:"2099-01-01",season_number:1,episode_number:3,
      }});
  }) as typeof fetch;
  try {
    const search = await tmdbSearch(env,"Alex");
    expect(search.people).toEqual([{id:3,name:"Alex"}]);
    expect(search.results[0]?.language).toBe("fr");
    expect((await tmdbLibrary(env,"collection",1)).items.map(t=>t.id)).toEqual([1,2]);
    expect((await tmdbLibrary(env,"person",3)).items.map(t=>t.id)).toEqual([2,1]);
    const detail = (await tmdbDetail(env,"tv",9,"US"))!;
    expect(detail.directors?.[0]?.name).toBe("Alex");
    expect(detail.recommendations?.[0]?.title).toBe("First");
    expect(nextEpisode(releasedSeasons(detail),{season:1,episode:2})).toBeNull();
  } finally { globalThis.fetch=original; }
});
