import type {
  CastMember,
  CatalogRow,
  HomeResponse,
  MediaType,
  ProviderGroup,
  SearchResponse,
  SeasonSummary,
  TitleDetail,
  TitleSummary,
  WatchProviders,
} from "../shared/types";

interface DemoTitle extends TitleSummary {
  runtime: number | null;
  seasons: number;
  status: string;
  tagline: string;
  cast: [name: string, character: string][];
  providers: string[];
}

const DEMO_TITLES: DemoTitle[] = [
  {
    id: 693134,
    mediaType: "movie",
    title: "Dune: Part Two",
    overview:
      "Paul Atreides unites with Chani and the Fremen while seeking revenge against the conspirators who destroyed his family, facing a choice between the love of his life and the fate of the universe.",
    posterPath: "/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg",
    backdropPath: "/24Ov8wnusgnzXwjV1eDm0Lzo5da.jpg",
    year: "2024",
    voteAverage: 8.1,
    genres: ["Sci-Fi", "Adventure", "Drama"],
    runtime: 166,
    seasons: 0,
    status: "Released",
    tagline: "Long live the fighters.",
    cast: [
      ["Timothée Chalamet", "Paul Atreides"],
      ["Zendaya", "Chani"],
      ["Rebecca Ferguson", "Lady Jessica"],
      ["Javier Bardem", "Stilgar"],
    ],
    providers: ["Max", "Prime Video"],
  },
  {
    id: 27205,
    mediaType: "movie",
    title: "Inception",
    overview:
      "A skilled thief who steals secrets from within dreams is offered a chance at redemption: plant an idea in a target's subconscious. To pull it off, he assembles a team for a journey through layered dreams.",
    posterPath: "/oYuLEt3zVCKq57qu2F8dT7NIa6f.jpg",
    backdropPath: "/s3TBrRGB1iav7gFOCNx3H31MoES.jpg",
    year: "2010",
    voteAverage: 8.4,
    genres: ["Action", "Sci-Fi", "Thriller"],
    runtime: 148,
    seasons: 0,
    status: "Released",
    tagline: "Your mind is the scene of the crime.",
    cast: [
      ["Leonardo DiCaprio", "Dom Cobb"],
      ["Joseph Gordon-Levitt", "Arthur"],
      ["Elliot Page", "Ariadne"],
      ["Tom Hardy", "Eames"],
    ],
    providers: ["Netflix", "Prime Video"],
  },
  {
    id: 157336,
    mediaType: "movie",
    title: "Interstellar",
    overview:
      "With humanity facing extinction, a former NASA pilot leads an expedition through a newly discovered wormhole to find a new home among the stars — and a way back to the daughter he left behind.",
    posterPath: "/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg",
    backdropPath: "/xJHokMbljvjADYdit5fK5VQsXEG.jpg",
    year: "2014",
    voteAverage: 8.4,
    genres: ["Sci-Fi", "Adventure", "Drama"],
    runtime: 169,
    seasons: 0,
    status: "Released",
    tagline: "Mankind was born on Earth. It was never meant to die here.",
    cast: [
      ["Matthew McConaughey", "Cooper"],
      ["Anne Hathaway", "Brand"],
      ["Jessica Chastain", "Murph"],
      ["Michael Caine", "Professor Brand"],
    ],
    providers: ["Paramount+", "Prime Video"],
  },
  {
    id: 603,
    mediaType: "movie",
    title: "The Matrix",
    overview:
      "A hacker discovers that the world he knows is a simulation built by machines, and joins a rebellion to fight for the last remnants of humanity.",
    posterPath: "/f89U3ADr1oiB1s9GkdPOEpXUk5H.jpg",
    backdropPath: "/icmmSD4vTTDKOq2vvdulafOGw93.jpg",
    year: "1999",
    voteAverage: 8.2,
    genres: ["Action", "Sci-Fi"],
    runtime: 136,
    seasons: 0,
    status: "Released",
    tagline: "Welcome to the real world.",
    cast: [
      ["Keanu Reeves", "Neo"],
      ["Laurence Fishburne", "Morpheus"],
      ["Carrie-Anne Moss", "Trinity"],
      ["Hugo Weaving", "Agent Smith"],
    ],
    providers: ["Max", "Tubi"],
  },
  {
    id: 550,
    mediaType: "movie",
    title: "Fight Club",
    overview:
      "An insomniac office worker and a soap salesman form an underground fight club that evolves into something much bigger — and far more dangerous.",
    posterPath: "/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg",
    backdropPath: "/hZkgoQYus5vegHoetLkCJzb17zJ.jpg",
    year: "1999",
    voteAverage: 8.4,
    genres: ["Drama", "Thriller"],
    runtime: 139,
    seasons: 0,
    status: "Released",
    tagline: "Mischief. Mayhem. Soap.",
    cast: [
      ["Edward Norton", "The Narrator"],
      ["Brad Pitt", "Tyler Durden"],
      ["Helena Bonham Carter", "Marla Singer"],
      ["Meat Loaf", "Bob"],
    ],
    providers: ["Hulu", "Prime Video"],
  },
  {
    id: 155,
    mediaType: "movie",
    title: "The Dark Knight",
    overview:
      "Batman raises the stakes in his war on crime. With the help of Lt. Jim Gordon and District Attorney Harvey Dent, he sets out to dismantle the remaining criminal organizations — until a rising criminal mastermind called the Joker throws Gotham into chaos.",
    posterPath: "/qJ2tW6WMUDux911r6m7haRef0WH.jpg",
    backdropPath: null,
    year: "2008",
    voteAverage: 8.5,
    genres: ["Action", "Crime", "Drama"],
    runtime: 152,
    seasons: 0,
    status: "Released",
    tagline: "Why so serious?",
    cast: [
      ["Christian Bale", "Bruce Wayne"],
      ["Heath Ledger", "The Joker"],
      ["Aaron Eckhart", "Harvey Dent"],
      ["Michael Caine", "Alfred"],
    ],
    providers: ["Max", "Prime Video"],
  },
  {
    id: 680,
    mediaType: "movie",
    title: "Pulp Fiction",
    overview:
      "The lives of two mob hitmen, a boxer, a gangster's wife and a pair of diner bandits intertwine in four tales of violence and redemption.",
    posterPath: "/d5iIlFn5s0ImszYzBPb8JPIfbXD.jpg",
    backdropPath: null,
    year: "1994",
    voteAverage: 8.5,
    genres: ["Crime", "Drama"],
    runtime: 154,
    seasons: 0,
    status: "Released",
    tagline: "You won't know the facts until you've seen the fiction.",
    cast: [
      ["John Travolta", "Vincent Vega"],
      ["Uma Thurman", "Mia Wallace"],
      ["Samuel L. Jackson", "Jules Winnfield"],
      ["Bruce Willis", "Butch Coolidge"],
    ],
    providers: ["Netflix", "Prime Video"],
  },
  {
    id: 872585,
    mediaType: "movie",
    title: "Oppenheimer",
    overview:
      "The story of American scientist J. Robert Oppenheimer and his role in the development of the atomic bomb, and the political fallout that followed.",
    posterPath: "/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg",
    backdropPath: null,
    year: "2023",
    voteAverage: 8.1,
    genres: ["Drama", "History"],
    runtime: 181,
    seasons: 0,
    status: "Released",
    tagline: "The world forever changes.",
    cast: [
      ["Cillian Murphy", "J. Robert Oppenheimer"],
      ["Emily Blunt", "Kitty Oppenheimer"],
      ["Matt Damon", "Leslie Groves"],
      ["Robert Downey Jr.", "Lewis Strauss"],
    ],
    providers: ["Peacock", "Prime Video"],
  },
  {
    id: 346698,
    mediaType: "movie",
    title: "Barbie",
    overview:
      "Barbie suffers a crisis that leads her to question her world and her existence, and travels to the real world with Ken in search of answers.",
    posterPath: "/iuFNMS8U5cb6xfzi51Dbkovj7vM.jpg",
    backdropPath: null,
    year: "2023",
    voteAverage: 7.0,
    genres: ["Comedy", "Fantasy", "Adventure"],
    runtime: 114,
    seasons: 0,
    status: "Released",
    tagline: "She's everything. He's just Ken.",
    cast: [
      ["Margot Robbie", "Barbie"],
      ["Ryan Gosling", "Ken"],
      ["America Ferrera", "Gloria"],
      ["Kate McKinnon", "Weird Barbie"],
    ],
    providers: ["Max", "Prime Video"],
  },
  {
    id: 545611,
    mediaType: "movie",
    title: "Everything Everywhere All at Once",
    overview:
      "An exhausted Chinese-American laundromat owner is swept up in an insane adventure in which she alone can save existence by exploring other universes and the lives she could have led.",
    posterPath: "/w3LxiVYdWWRvEVdn5RYq6jIqkb1.jpg",
    backdropPath: null,
    year: "2022",
    voteAverage: 7.8,
    genres: ["Action", "Adventure", "Sci-Fi"],
    runtime: 139,
    seasons: 0,
    status: "Released",
    tagline: "The universe is so much bigger than you realize.",
    cast: [
      ["Michelle Yeoh", "Evelyn Wang"],
      ["Ke Huy Quan", "Waymond Wang"],
      ["Stephanie Hsu", "Joy Wang"],
      ["Jamie Lee Curtis", "Deirdre Beaubeirdre"],
    ],
    providers: ["Paramount+", "Prime Video"],
  },
  {
    id: 361743,
    mediaType: "movie",
    title: "Top Gun: Maverick",
    overview:
      "After thirty years of service as a top naval aviator, Maverick is called back to train an elite team of graduates for a mission that demands the ultimate sacrifice.",
    posterPath: "/62HCnUTziyWcpDaBO2i1DX17ljH.jpg",
    backdropPath: null,
    year: "2022",
    voteAverage: 8.2,
    genres: ["Action", "Drama"],
    runtime: 131,
    seasons: 0,
    status: "Released",
    tagline: "Feel the need... the need for speed.",
    cast: [
      ["Tom Cruise", "Maverick"],
      ["Miles Teller", "Rooster"],
      ["Jennifer Connelly", "Penny"],
      ["Jon Hamm", "Cyclone"],
    ],
    providers: ["Paramount+", "Prime Video"],
  },
  {
    id: 634649,
    mediaType: "movie",
    title: "Spider-Man: No Way Home",
    overview:
      "With Spider-Man's identity revealed, Peter asks Doctor Strange for help. When a spell goes wrong, dangerous foes from other worlds start to appear, forcing Peter to discover what it truly means to be Spider-Man.",
    posterPath: "/1g0dhYtq4irTY1GPXvft6k4YLjm.jpg",
    backdropPath: null,
    year: "2021",
    voteAverage: 8.0,
    genres: ["Action", "Adventure", "Sci-Fi"],
    runtime: 148,
    seasons: 0,
    status: "Released",
    tagline: "The multiverse unleashed.",
    cast: [
      ["Tom Holland", "Peter Parker"],
      ["Zendaya", "MJ"],
      ["Benedict Cumberbatch", "Doctor Strange"],
      ["Jacob Batalon", "Ned Leeds"],
    ],
    providers: ["Disney+", "Starz"],
  },
  {
    id: 24428,
    mediaType: "movie",
    title: "The Avengers",
    overview:
      "Earth's mightiest heroes must come together and learn to fight as a team if they are going to stop the mischievous Loki and his alien army from enslaving humanity.",
    posterPath: "/RYMX2wcKCBAr24UyPD7xwmjaTn.jpg",
    backdropPath: null,
    year: "2012",
    voteAverage: 7.8,
    genres: ["Action", "Sci-Fi", "Adventure"],
    runtime: 143,
    seasons: 0,
    status: "Released",
    tagline: "Some assembly required.",
    cast: [
      ["Robert Downey Jr.", "Iron Man"],
      ["Chris Evans", "Captain America"],
      ["Mark Ruffalo", "The Hulk"],
      ["Chris Hemsworth", "Thor"],
    ],
    providers: ["Disney+"],
  },
  {
    id: 299534,
    mediaType: "movie",
    title: "Avengers: Endgame",
    overview:
      "After the devastating events of Infinity War, the remaining Avengers assemble once more to reverse Thanos' actions and restore balance to the universe.",
    posterPath: "/or06FN3Dka5tukK1e9sl16pB3iy.jpg",
    backdropPath: null,
    year: "2019",
    voteAverage: 8.2,
    genres: ["Action", "Sci-Fi", "Adventure"],
    runtime: 181,
    seasons: 0,
    status: "Released",
    tagline: "Avenge the fallen.",
    cast: [
      ["Robert Downey Jr.", "Iron Man"],
      ["Chris Evans", "Captain America"],
      ["Mark Ruffalo", "The Hulk"],
      ["Chris Hemsworth", "Thor"],
    ],
    providers: ["Disney+"],
  },
  {
    id: 496243,
    mediaType: "movie",
    title: "Parasite",
    overview:
      "Greed and class discrimination threaten the newly formed symbiotic relationship between the wealthy Park family and the destitute Kim clan.",
    posterPath: "/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg",
    backdropPath: null,
    year: "2019",
    voteAverage: 8.5,
    genres: ["Thriller", "Drama", "Comedy"],
    runtime: 133,
    seasons: 0,
    status: "Released",
    tagline: "Act like you own the place.",
    cast: [
      ["Song Kang-ho", "Ki-taek"],
      ["Lee Sun-kyun", "Dong-ik"],
      ["Cho Yeo-jeong", "Yeon-kyo"],
      ["Choi Woo-shik", "Ki-woo"],
    ],
    providers: ["Hulu", "Max"],
  },
  {
    id: 313369,
    mediaType: "movie",
    title: "La La Land",
    overview:
      "A jazz pianist and an aspiring actress fall in love while pursuing their dreams in Los Angeles, discovering that success sometimes comes at a cost.",
    posterPath: "/uDO8zWDhfWwoFdKS4fzkUJt0Rf0.jpg",
    backdropPath: null,
    year: "2016",
    voteAverage: 7.9,
    genres: ["Romance", "Music", "Drama"],
    runtime: 128,
    seasons: 0,
    status: "Released",
    tagline: "Here's to the fools who dream.",
    cast: [
      ["Ryan Gosling", "Sebastian"],
      ["Emma Stone", "Mia"],
      ["John Legend", "Keith"],
      ["Rosemarie DeWitt", "Laura"],
    ],
    providers: ["Netflix", "Prime Video"],
  },
  {
    id: 438631,
    mediaType: "movie",
    title: "Dune",
    overview:
      "A mythic and emotionally charged hero's journey, Dune tells the story of Paul Atreides, a brilliant and gifted young man born into a great destiny beyond his understanding.",
    posterPath: "/d5NXSklXo0qyIYkgV94XAgMIckC.jpg",
    backdropPath: null,
    year: "2021",
    voteAverage: 7.8,
    genres: ["Sci-Fi", "Adventure", "Drama"],
    runtime: 155,
    seasons: 0,
    status: "Released",
    tagline: "Beyond fear, destiny awaits.",
    cast: [
      ["Timothée Chalamet", "Paul Atreides"],
      ["Rebecca Ferguson", "Lady Jessica"],
      ["Oscar Isaac", "Duke Leto"],
      ["Zendaya", "Chani"],
    ],
    providers: ["Max", "Prime Video"],
  },
  {
    id: 1396,
    mediaType: "tv",
    title: "Breaking Bad",
    overview:
      "When Walter White, a New Mexico chemistry teacher, is diagnosed with Stage III cancer and given a prognosis of only two years left, he becomes filled with a sense of fearlessness and an unrelenting desire to secure his family's financial future.",
    posterPath: "/ggFHVNu6YYI5L9pCfOacjizRGt.jpg",
    backdropPath: null,
    year: "2008",
    voteAverage: 8.9,
    genres: ["Crime", "Drama", "Thriller"],
    runtime: 47,
    seasons: 5,
    status: "Ended",
    tagline: "Remember my name.",
    cast: [
      ["Bryan Cranston", "Walter White"],
      ["Aaron Paul", "Jesse Pinkman"],
      ["Anna Gunn", "Skyler White"],
      ["Dean Norris", "Hank Schrader"],
    ],
    providers: ["Netflix"],
  },
  {
    id: 66732,
    mediaType: "tv",
    title: "Stranger Things",
    overview:
      "When a young boy vanishes, a small town uncovers a mystery involving secret experiments, terrifying supernatural forces and one strange little girl.",
    posterPath: "/uOOtwVbSr4QDjAGIifLDwpb2Pdl.jpg",
    backdropPath: "/9P4IIMYY3HifqeruZq0ZZ9g7YUi.jpg",
    year: "2016",
    voteAverage: 8.6,
    genres: ["Sci-Fi", "Mystery", "Drama"],
    runtime: 55,
    seasons: 5,
    status: "Ended",
    tagline: "Every ending is a new beginning.",
    cast: [
      ["Millie Bobby Brown", "Eleven"],
      ["Finn Wolfhard", "Mike Wheeler"],
      ["Winona Ryder", "Joyce Byers"],
      ["David Harbour", "Jim Hopper"],
    ],
    providers: ["Netflix"],
  },
  {
    id: 1399,
    mediaType: "tv",
    title: "Game of Thrones",
    overview:
      "Seven noble families fight for control of the mythical land of Westeros, while a forgotten enemy stirs beyond the Wall and an exiled princess builds an army across the sea.",
    posterPath: "/1XS1oqL89opfnbLl8WnZY1O1uJx.jpg",
    backdropPath: null,
    year: "2011",
    voteAverage: 8.4,
    genres: ["Fantasy", "Drama", "Action"],
    runtime: 60,
    seasons: 8,
    status: "Ended",
    tagline: "Winter is coming.",
    cast: [
      ["Emilia Clarke", "Daenerys Targaryen"],
      ["Peter Dinklage", "Tyrion Lannister"],
      ["Kit Harington", "Jon Snow"],
      ["Lena Headey", "Cersei Lannister"],
    ],
    providers: ["Max", "Hulu"],
  },
  {
    id: 100088,
    mediaType: "tv",
    title: "The Last of Us",
    overview:
      "Twenty years after modern civilization has been destroyed, Joel, a hardened survivor, is hired to smuggle Ellie, a 14-year-old girl, out of an oppressive quarantine zone.",
    posterPath: "/uKvVjHNqB5VmOrdxqAt2F7J78ED.jpg",
    backdropPath: null,
    year: "2023",
    voteAverage: 8.6,
    genres: ["Drama", "Sci-Fi", "Adventure"],
    runtime: 55,
    seasons: 2,
    status: "Returning Series",
    tagline: "When you're lost in the darkness, look for the light.",
    cast: [
      ["Pedro Pascal", "Joel Miller"],
      ["Bella Ramsey", "Ellie Williams"],
      ["Anna Torv", "Tess"],
      ["Gabriel Luna", "Tommy Miller"],
    ],
    providers: ["Max", "Prime Video"],
  },
  {
    id: 94605,
    mediaType: "tv",
    title: "Arcane",
    overview:
      "Amid the stark discord of twin cities Piltover and Zaun, two sisters fight on rival sides of a war between magic technologies and clashing convictions.",
    posterPath: "/fqldf2t8ztc9aiwn3k6mlX3tvRT.jpg",
    backdropPath: null,
    year: "2021",
    voteAverage: 8.8,
    genres: ["Animation", "Sci-Fi", "Action"],
    runtime: 42,
    seasons: 2,
    status: "Ended",
    tagline: "Two sisters. Two cities. One war.",
    cast: [
      ["Hailee Steinfeld", "Vi"],
      ["Kevin Alejandro", "Jayce"],
      ["Katie Leung", "Caitlyn"],
      ["Jason Spisak", "Silco"],
    ],
    providers: ["Netflix"],
  },
  {
    id: 119051,
    mediaType: "tv",
    title: "Wednesday",
    overview:
      "Wednesday Addams navigates her years at Nevermore Academy, where she attempts to master her emerging psychic ability, thwart a monstrous killing spree and solve the supernatural mystery that embroiled her parents 25 years ago.",
    posterPath: "/9PFonBhy4cQy7Jz20NpMygczOkv.jpg",
    backdropPath: null,
    year: "2022",
    voteAverage: 8.0,
    genres: ["Comedy", "Fantasy", "Mystery"],
    runtime: 50,
    seasons: 2,
    status: "Returning Series",
    tagline: "Revenge is never far behind.",
    cast: [
      ["Jenna Ortega", "Wednesday Addams"],
      ["Emma Myers", "Enid Sinclair"],
      ["Catherine Zeta-Jones", "Morticia Addams"],
      ["Luis Guzmán", "Gomez Addams"],
    ],
    providers: ["Netflix"],
  },
  {
    id: 71446,
    mediaType: "tv",
    title: "Money Heist",
    overview:
      "An unusual group of robbers attempt to carry out the most perfect robbery in Spanish history — stealing 2.4 billion euros from the Royal Mint of Spain.",
    posterPath: "/reEMJA1uzscCbkpeRJeTT2bjqUp.jpg",
    backdropPath: null,
    year: "2017",
    voteAverage: 8.2,
    genres: ["Crime", "Drama", "Thriller"],
    runtime: 50,
    seasons: 5,
    status: "Ended",
    tagline: "The perfect robbery doesn't exist.",
    cast: [
      ["Úrsula Corberó", "Tokyo"],
      ["Álvaro Morte", "The Professor"],
      ["Itziar Ituño", "Raquel Murillo"],
      ["Pedro Alonso", "Berlin"],
    ],
    providers: ["Netflix"],
  },
  {
    id: 60574,
    mediaType: "tv",
    title: "Peaky Blinders",
    overview:
      "A gangster family epic set in 1919 Birmingham, centered on a gang who sew razor blades in the peaks of their caps, and their fierce boss Tommy Shelby.",
    posterPath: "/vUUqzWa2LnHIVqkaKVlVGkVcZIW.jpg",
    backdropPath: null,
    year: "2013",
    voteAverage: 8.5,
    genres: ["Crime", "Drama"],
    runtime: 60,
    seasons: 6,
    status: "Ended",
    tagline: "By order of the Peaky Blinders.",
    cast: [
      ["Cillian Murphy", "Tommy Shelby"],
      ["Paul Anderson", "Arthur Shelby"],
      ["Helen McCrory", "Polly Gray"],
      ["Sophie Rundle", "Ada Shelby"],
    ],
    providers: ["Netflix", "BBC iPlayer"],
  },
];

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function toSummary(t: DemoTitle): TitleSummary {
  return {
    id: t.id,
    mediaType: t.mediaType,
    title: t.title,
    overview: t.overview,
    posterPath: t.posterPath,
    backdropPath: t.backdropPath,
    year: t.year,
    voteAverage: t.voteAverage,
    genres: t.genres,
  };
}

function providerGroup(names: string[]): ProviderGroup[] {
  return names.map((name) => ({ id: `demo-${slug(name)}`, name, logoPath: null }));
}

function demoProviders(t: DemoTitle): WatchProviders {
  return {
    link: `https://www.themoviedb.org/${t.mediaType}/${t.id}/watch`,
    flatrate: providerGroup(t.providers),
    free: [],
    ads: [],
    rent: [],
    buy: [],
  };
}

function demoCast(t: DemoTitle): CastMember[] {
  return t.cast.map(([name, character], i) => ({
    id: t.id * 100 + i,
    name,
    character,
    profilePath: null,
  }));
}

function demoSources(t: DemoTitle): SeasonSummary[] {
  if (t.mediaType !== "tv") return [];
  return Array.from({ length: t.seasons }, (_, i) => ({
    seasonNumber: i + 1,
    name: `Season ${i + 1}`,
    episodeCount: 10,
    airDate: null,
    posterPath: t.posterPath,
  }));
}

function sortByVote(a: DemoTitle, b: DemoTitle): number {
  return b.voteAverage - a.voteAverage;
}

function hasGenre(t: DemoTitle, genres: string[]): boolean {
  return t.genres.some((g) => genres.includes(g));
}

export function demoHome(): HomeResponse {
  const cards = DEMO_TITLES.map(toSummary);
  const movies = DEMO_TITLES.filter((t) => t.mediaType === "movie");
  const shows = DEMO_TITLES.filter((t) => t.mediaType === "tv");
  const trendingIds = [
    693134, 66732, 100088, 872585, 119051, 27205, 1396, 94605, 361743, 603,
  ];
  const trending = trendingIds
    .map((id) => DEMO_TITLES.find((t) => t.id === id))
    .filter((t): t is DemoTitle => Boolean(t))
    .map(toSummary);
  const rows: CatalogRow[] = [
    { id: "trending", title: "Trending Now", items: trending, ranked: true },
    { id: "my-list", title: "My List", items: [] },
    { id: "movies", title: "Popular Movies", items: [...movies].sort(sortByVote).map(toSummary) },
    { id: "tv", title: "Popular TV Shows", items: [...shows].sort(sortByVote).map(toSummary) },
    {
      id: "acclaimed",
      title: "Critically Acclaimed",
      items: DEMO_TITLES.filter((t) => t.voteAverage >= 8.4).sort(sortByVote).map(toSummary),
    },
    {
      id: "scifi",
      title: "Sci-Fi & Fantasy",
      items: DEMO_TITLES.filter((t) => hasGenre(t, ["Sci-Fi", "Fantasy"]))
        .sort(sortByVote)
        .map(toSummary),
    },
    {
      id: "action",
      title: "Action & Adventure",
      items: DEMO_TITLES.filter((t) => hasGenre(t, ["Action", "Adventure"]))
        .sort(sortByVote)
        .map(toSummary),
    },
    {
      id: "comedy",
      title: "Comedies & Romances",
      items: DEMO_TITLES.filter((t) => hasGenre(t, ["Comedy", "Romance", "Music"]))
        .sort(sortByVote)
        .map(toSummary),
    },
  ].filter((row) => row.items.length > 0);
  const hero = [693134, 27205, 157336, 603, 550]
    .map((id) => cards.find((c) => c.id === id))
    .filter((c): c is TitleSummary => Boolean(c));
  return { source: "demo", hero, rows };
}

export function demoSearch(q: string): SearchResponse {
  const query = q.trim().toLowerCase();
  if (!query) return { results: [], source: "demo" };
  const results = DEMO_TITLES.filter((t) => {
    const haystack = `${t.title} ${t.year ?? ""} ${t.genres.join(" ")} ${t.overview}`.toLowerCase();
    return query.split(/\s+/).every((word) => haystack.includes(word));
  })
    .sort(sortByVote)
    .map(toSummary);
  return { results, source: "demo" };
}

export function demoDetail(mediaType: MediaType, id: number): TitleDetail | null {
  const t = DEMO_TITLES.find((x) => x.mediaType === mediaType && x.id === id);
  if (!t) return null;
  return {
    ...toSummary(t),
    tagline: t.tagline,
    status: t.status,
    releaseDate: t.year ? `${t.year}-01-01` : null,
    runtime: t.runtime,
    numberOfSeasons: t.mediaType === "tv" ? t.seasons : null,
    genres: t.genres,
    cast: demoCast(t),
    providers: demoProviders(t),
    trailerKey: null,
    seasons: demoSources(t),
    source: "demo",
  };
}

export function demoTitleExists(mediaType: MediaType, id: number): boolean {
  return DEMO_TITLES.some((x) => x.mediaType === mediaType && x.id === id);
}
