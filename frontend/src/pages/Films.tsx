import { useState, useEffect, useRef } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { request } from "../lib/api";
import { useAuthStore } from "../store/auth";
import "./cinema.css";
import "./auditorium.css";

interface Film {
  source: string;
  slug: string;
  title: string;
  language: string;
  release: string;
  genre: string;
  director: string;
  cast: string;
  synopsis: string;
  trailer: string;
  poster: string;
  backdrop: string;
  website: string;
  music: string;
  production: string;
  certification: string;
  minutes: number | null;
  count: number;
  average: number | null;
  histogram: Record<string, number>;
  saved: boolean;
}
interface Show {
  id: number;
  slug: string;
  city: string;
  cinema: string;
  room: string;
  starts: string;
  format: string;
  language: string;
  facilities: string;
  access: string;
  address: string;
  link: string;
  event_id?: number | null;
  event_slug?: string | null;
  price_cents?: number | null;
  currency?: string;
  bookable?: boolean;
}
interface Review {
  id: number;
  stars: number;
  name: string;
  created: string;
  mine: boolean;
  body: string;
  helpful: number;
  reports: number;
  hidden: boolean;
}
interface Catalogue {
  films: Film[];
  shows: Show[];
}
const cities = [
  "Kolkata",
  "Mumbai",
  "Delhi NCR",
  "Bengaluru",
  "Hyderabad",
  "Chennai",
  "Kochi",
  "Pune",
];
const formats = {
  standard: "Standard",
  imax: "Large format",
  dolby: "Premium surround",
  "4dx": "Motion",
  screenx: "Panoramic",
  recliner: "Recliner",
};
const dateInIndia = (date: string) =>
  new Date(date).toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
const matchCity = (s: Show, c: string) =>
  !c ||
  s.city === c ||
  (c === "Delhi NCR" &&
    [
      "Delhi",
      "New Delhi",
      "Noida",
      "Gurugram",
      "Ghaziabad",
      "Faridabad",
    ].includes(s.city));
const genres = (f: Film) => f.genre.split(/ · |, */);
const unique = (a: string[]) => Array.from(new Set(a)).sort();
const similarity = (a: Film, b: Film) =>
  genres(a).filter((g) => genres(b).includes(g)).length * 2 +
  Number(a.language === b.language);

function Artwork({ film: f }: { film: Film }) {
  const [failed, fail] = useState(false);
  return f.poster && !failed ? (
    <img
      onError={() => fail(true)}
      className="film-art supplied"
      alt={f.title}
      src={f.poster}
      loading="lazy"
      referrerPolicy="no-referrer"
    />
  ) : (
    <div
      className="film-art"
      data-title={f.slug}
      title="SeatVerse editorial illustration"
    >
      <small>
        {f.language} / {f.release.slice(0, 4)}
      </small>
      <strong>{f.title}</strong>
      <span>{f.director}</span>
    </div>
  );
}
function Shelf({ list }: { list: Film[] }) {
  return (
    <div className="film-shelf">
      {list.map((f) => (
        <article key={f.slug} className="film-card">
          <Link to={"/movies/" + f.slug} className="film-card-link">
            <Artwork film={f} />
            <div className="film-card-meta">
              <h3>{f.title}</h3>
              <p className="film-card-sub">
                {f.language} · {f.release.slice(0, 4)}
                {f.average ? ` · ★ ${f.average}` : ""}
              </p>
              <p className="film-card-genre">{f.genre}</p>
            </div>
          </Link>
          <Link
            to={`/practice?room=standard&film=${encodeURIComponent(f.slug)}`}
            className="film-card-3d"
          >
            Preview in 3D →
          </Link>
        </article>
      ))}
    </div>
  );
}
function FilmEditor({
  film,
  save,
}: {
  film?: Film;
  save: (path: string, method: string, body: unknown) => Promise<void>;
}) {
  const fields = [
    "slug",
    "title",
    "language",
    "release",
    "genre",
    "director",
    "cast",
    "synopsis",
    "source",
    "trailer",
    "minutes",
    "certification",
    "music",
    "production",
    "poster",
    "backdrop",
    "website",
  ] as const;
  return (
    <details className="film-admin">
      <summary>{film ? "Edit film" : "Add an Indian film"}</summary>
      <p>
        Publish only verified Indian productions. Record your source and use
        licensed image URLs and official trailer IDs.
      </p>
      <form
        className="film-tools"
        onSubmit={(e) => {
          e.preventDefault();
          const { slug, ...record } = Object.fromEntries(
            new FormData(e.currentTarget),
          );
          void save("/movies/" + slug, "PUT", {
            ...record,
            minutes: record.minutes ? Number(record.minutes) : null,
            origin: "IN",
          });
        }}
      >
        {fields.map((k, i) => (
          <label key={k}>
            {k === "trailer" ? "YouTube video ID" : k}
            <input
              name={k}
              required={i < 9}
              readOnly={k === "slug" && !!film}
              defaultValue={film?.[k] ?? ""}
              type={
                k === "release"
                  ? "date"
                  : k === "minutes"
                    ? "number"
                    : ["poster", "backdrop", "website"].includes(k)
                      ? "url"
                      : "text"
              }
              pattern={k === "slug" ? "[a-z0-9\\-]{1,100}" : undefined}
            />
          </label>
        ))}
        <button className="film-primary">Publish film</button>
      </form>
    </details>
  );
}

function Player({ film: f, close }: { film: Film; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog className="film-video" ref={ref} onCancel={close}>
      <div className="film-tools">
        <strong>{f.title} · Official trailer</strong>
        <button onClick={close}>Close</button>
      </div>
      <iframe
        title={f.title + " trailer"}
        src={
          "https://www.youtube-nocookie.com/embed/" +
          f.trailer +
          "?rel=0&autoplay=1"
        }
        allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
        allowFullScreen
      />
      <a
        target="_blank"
        rel="noopener noreferrer"
        href={"https://www.youtube.com/watch?v=" + f.trailer}
      >
        Unavailable here? Open the official trailer on YouTube ↗
      </a>
    </dialog>
  );
}
function Filter({
  title,
  value,
  values,
  set,
}: {
  title: string;
  value: string;
  values: string[];
  set: (v: string) => void;
}) {
  return (
    <select
      aria-label={title}
      value={value}
      onChange={(e) => set(e.target.value)}
    >
      <option value="">{title}</option>
      {values.map((x) => (
        <option key={x}>{x}</option>
      ))}
    </select>
  );
}

export default function Films({ home = false }: { home?: boolean }) {
  const { slug } = useParams();
  const user = useAuthStore((s) => s.user);
  const admin = user?.role === "admin";
  const [params, update] = useSearchParams();
  const [db, set] = useState<Catalogue>({ films: [], shows: [] });
  const [filters, openFilters] = useState(false);
  const [spotlight, setSpotlight] = useState(0);
  const [revision, reload] = useState(0);
  const [ready, loaded] = useState(false);
  const [msg, tell] = useState("");
  const [playing, play] = useState(false);
  const [help, sortHelp] = useState(false);
  const [reviews, read] = useState<Review[]>([]);
  const [city, choose] = useState(() => {
    try {
      return localStorage.getItem("sv-city") || "";
    } catch {
      return "";
    }
  });
  const [day, pick] = useState("");
  const [cinema, find] = useState("");
  const [language, setLang] = useState("");
  const [genre, setGenre] = useState("");
  const [type, setType] = useState("");
  const [order, sort] = useState("");
  const [period, filter] = useState("");
  const [min, rate] = useState("");
  const [release, after] = useState("");
  const search = params.get("q") || "";
  const film = db.films.find((f) => f.slug === slug);
  const mine = reviews.find((x) => x.mine);
  useEffect(() => {
    const abort = new AbortController(),
      options = { signal: abort.signal };
    loaded(false);
    Promise.all([
      request<Catalogue>("/movies", options),
      slug
        ? request<{ reviews: Review[] }>("/movies/" + slug, options)
        : Promise.resolve({ reviews: [] }),
    ])
      .then(([list, detail]) => {
        set(list);
        read(detail.reviews);
        loaded(true);
      })
      .catch((e) => {
        if (!abort.signal.aborted) {
          tell(e.message);
          loaded(true);
        }
      });
    return () => abort.abort();
  }, [slug, revision, user?.id]);
  useEffect(() => {
    play(false);
    tell("");
    if (!home)
      document.title = (film?.title || "Indian cinema") + " · SeatVerse";
  }, [slug, home, film?.title]);
  async function send(path: string, method = "POST", body?: unknown) {
    try {
      await request(path, { method, body });
      tell("Saved");
      reload((n) => n + 1);
    } catch (e) {
      tell((e as Error).message);
    }
  }
  const today = dateInIndia(new Date().toISOString());
  const upcoming = (f: Film) => f.release > today;
  const shows = db.shows.filter(
    (s) =>
      matchCity(s, city) &&
      (!day || dateInIndia(s.starts) === day) &&
      (!type || s.format === type) &&
      s.cinema.toLowerCase().includes(cinema.toLowerCase()),
  );
  const matching = shows.filter((s) => !slug || s.slug === slug);
  const saved = db.films.filter((f) => f.saved);
  const score = (f: Film) => saved.reduce((n, g) => n + similarity(g, f), 0);
  const resetFilters = () => {
    update({}, { replace: true });
    setType("");
    setLang("");
    setGenre("");
    after("");
    rate("");
    pick("");
    sort("");
    filter("");
    find("");
  };
  const terms = search
    .toLowerCase()
    .replace(
      /\b(find|show|me|movies?|films?|in|my|city|with|cinema|showtimes?|highly|rated|upcoming|running|now)\b/g,
      " ",
    )
    .trim()
    .split(/\s+/);
  const activePeriod=period||(shows.some(show=>db.films.some(f=>f.slug===show.slug&&!upcoming(f)))?"Now playing":"Archive");
  const list = db.films
    .filter((f) => {
      const times = shows.filter((s) => s.slug === f.slug);
      const meta = [
        f.title,
        f.language,
        f.genre,
        f.director,
        f.cast,
        ...times.map((s) => s.format + " " + s.city + " " + s.cinema),
      ]
        .join(" ")
        .toLowerCase();
      return (
        terms.every((t) => meta.includes(t)) &&
        (!language || language === f.language) &&
        (!genre || genres(f).includes(genre)) &&
        (!release || f.release >= release) &&
        (!min || (f.average || 0) >= parseInt(min)) &&
        (!/highly rated/i.test(search) || (f.average || 0) >= 4) &&
        (!(activePeriod === "Upcoming" || /upcoming/i.test(search)) || upcoming(f)) &&
        (activePeriod!=="Archive"||/upcoming/i.test(search)||(!upcoming(f)&&!db.shows.some(show=>show.slug===f.slug))) &&
        (activePeriod!=="Now playing"||!upcoming(f)) &&
        (period !== "Watchlist" || f.saved) &&
        (!(
          activePeriod === "Now playing" ||
          type ||
          day ||
          cinema ||
          /showtimes?|my city|now running/i.test(search)
        ) ||
          times.length)
      );
    })
    .sort((a, b) =>
      order === "Rating"
        ? (b.average || 0) - (a.average || 0)
        : order === "Most rated"
          ? b.count - a.count
          : order === "For you"
            ? score(b) - score(a)
            : b.release.localeCompare(a.release),
    );
  const cityPicker = (
    <Filter
      title="All India"
      values={unique([...cities, ...db.shows.map((s) => s.city)])}
      value={city}
      set={(v) => {
        choose(v);
        try {
          localStorage.setItem("sv-city", v);
        } catch {
          /* private browsing */
        }
      }}
    />
  );
  const options = (
    <div className="film-tools">
      {slug && cityPicker}
      <input
        type="search"
        aria-label="Cinema name"
        placeholder="Cinema name"
        value={cinema}
        onChange={(e) => find(e.target.value)}
      />
      <input
        type="date"
        aria-label="Show date"
        value={day}
        onChange={(e) => pick(e.target.value)}
      />
      <Filter
        title="All formats"
        value={type}
        set={setType}
        values={unique(db.shows.map((s) => s.format))}
      />
    </div>
  );
  const visible = matching.filter(
    (s) => slug || list.some((f) => f.slug === s.slug),
  );
  const schedule = (
    <>
      {visible.length === 0 ? (
        <p>
          No confirmed shows {city ? "in " + city : "for this selection"}. Try
          the reference rooms below.
        </p>
      ) : (
        visible.map((s) => (
          <article className="film-show" key={s.id}>
            <h3>
              {s.cinema} · {s.city}
            </h3>
            <p>
              {s.address} · {s.room} · {s.language} · {s.format}
            </p>
            <Link to={"/movies/" + s.slug}>
              {db.films.find((f) => f.slug === s.slug)?.title}
            </Link>{" "}
            ·{" "}
            {new Date(s.starts).toLocaleString("en-IN", {
              timeZone: "Asia/Kolkata",
            })}{" "}
            IST
            <p>
              {s.facilities && s.facilities + " · "}
              {s.access || "Access information unavailable"}
            </p>
            {s.bookable && s.event_slug && (
              <Link className="sv-btn sv-btn--primary" to={`/events/${s.event_slug}/explore`}>
                Book seats in 3D{s.price_cents != null ? ` · ${(s.price_cents / 100).toFixed(0)} ${s.currency || "INR"}` : ""}
              </Link>
            )}
            {s.link && (
              <a href={s.link} target="_blank" rel="noreferrer">
                Book on {new URL(s.link).hostname} ↗
              </a>
            )}
            {admin && (
              <button onClick={() => void send("/showtimes/" + s.id, "DELETE")}>
                Withdraw show
              </button>
            )}
          </article>
        ))
      )}
    </>
  );
  const rooms = (
    <section className="room-invite">
      <small>SEATVERSE 3D / SIX AUDITORIUMS</small>
      <h2>Find your favourite view</h2>
      <p>Choose a reference room to practise booking. No tickets are issued.</p>
      <div className="film-tools">
        {Object.entries(formats).map(([k, v]) => (
          <Link
            key={k}
            to={"/practice?room=" + k + (slug ? "&film=" + slug : "")}
          >
            {v} ↗
          </Link>
        ))}
      </div>
    </section>
  );
  if (home) {
    const featured = db.films[spotlight % Math.max(1, db.films.length)];
    const local = db.films.filter((f) => shows.some((s) => s.slug === f.slug));
    const shelves: [string, Film[]][] = [
      [
        city ? "Showing in " + city : "Now showing in India",
        local.filter((f) => !upcoming(f)),
      ],
      [
        "Coming soon",
        db.films
          .filter(upcoming)
          .sort((a, b) => a.release.localeCompare(b.release)),
      ],
      [
        "Most rated by viewers",
        db.films.filter((f) => f.count).sort((a, b) => b.count - a.count),
      ],
      [
        "Inspired by your watchlist",
        db.films
          .filter((f) => !f.saved && score(f) > 0)
          .sort((a, b) => score(b) - score(a)),
      ],
    ];
    return (
      <>
      <nav className="film-reel" aria-label="Indian film archive">
       <div className="film-notch">Film archive<Link to="/movies">All films ↗</Link></div>
       <div className="reel-frames">{db.films.filter(f=>!upcoming(f)&&!db.shows.some(s=>s.slug===f.slug)).slice(0,5).map(f=><Link key={f.slug} to={"/movies/"+f.slug} aria-label={f.title}><Artwork film={f}/><b>{f.title}</b></Link>)}</div>
      </nav>
      <section className="film-page film-home" id="india">
        <div className="film-heading">
          <div>
            <small>THE SEATVERSE COLLECTION</small>
            <h2>Indian cinema</h2>
          </div>
          {cityPicker}
        </div>
        {featured && (
          <article className="film-spotlight">
            <Artwork key={featured.slug} film={featured} />
            <div>
              <small>FEATURED FILM / {featured.language.toUpperCase()}</small>
              <h2>{featured.title}</h2>
              <p>{featured.synopsis}</p>
              <div className="film-tools">
                <Link className="film-primary" to={"/movies/" + featured.slug}>
                  Discover film ↗
                </Link>
                <button
                  aria-label="Previous film"
                  onClick={() =>
                    setSpotlight(
                      (spotlight + db.films.length - 1) % db.films.length,
                    )
                  }
                >
                  ←
                </button>
                <button
                  aria-label="Next film"
                  onClick={() =>
                    setSpotlight((spotlight + 1) % db.films.length)
                  }
                >
                  →
                </button>
              </div>
            </div>
          </article>
        )}
        <p role="status">
          {msg ||
            (!ready
              ? "Opening library…"
              : !local.length
                ? "No confirmed local screenings. Explore the film archive below."
                : "")}
        </p>
        {shelves.map(
          ([title, items]) =>
            items.length > 0 && (
              <section key={title}>
                <h2>{title}</h2>
                <Shelf list={items.slice(0, 5)} />
              </section>
            ),
        )}
        <div className="film-heading">
          <h2>Across languages</h2>
          <Link to="/movies">All films →</Link>
        </div>
        <Shelf list={db.films.slice(0, 5)} />
        {rooms}
      </section></>
    );
  }
  return (
    <main className="film-page">
      <div role="status">{msg || (!ready ? "Loading cinema…" : "")}</div>
      {slug ? (
        film ? (
          <>
            <Link to="/movies">← All films</Link>
            <div
              className="film-feature"
              style={
                film.backdrop
                  ? {
                      backgroundImage:
                        "linear-gradient(90deg,#101217,#101217bb),url(" +
                        encodeURI(film.backdrop) +
                        ")",
                    }
                  : undefined
              }
            >
              <Artwork key={film.slug} film={film} />
              <div>
                <small>
                  {film.language} · {film.genre} · {film.release}
                </small>
                <h1>{film.title}</h1>
                <p className="film-state">{upcoming(film)?"Coming soon":!db.shows.some(s=>s.slug===film.slug)?"Reference archive — no live showtimes currently scheduled. Explore this room in 3D to compare rows and viewing angles.":matching.length?"Confirmed screenings below":"No local show confirmed"}</p>
                <p>{film.synopsis}</p>
                <div className="film-tools"><Link className="film-primary" to={"/practice?room=standard&film="+encodeURIComponent(film.slug)}>Preview in 3D</Link><span className="film-practice-note">Practice only · No tickets issued</span></div>
                <p>
                  Directed by {film.director}
                  <br />
                  {film.cast}
                </p>
                <p>
                  {[
                    film.minutes && film.minutes + " min",
                    film.certification,
                    film.music,
                    film.production,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <div className="film-tools">
                  {film.trailer && (
                    <button className="film-primary" onClick={() => play(true)}>
                      ▶ Official trailer
                    </button>
                  )}
                  {film.website && (
                    <a href={film.website} target="_blank" rel="noreferrer">
                      Official site ↗
                    </a>
                  )}
                  {user ? (
                    <button
                      onClick={() =>
                        void send("/movies/" + slug + "/saved", "PUT")
                      }
                    >
                      {film.saved
                        ? "Remove from watchlist"
                        : "Save to watchlist"}
                    </button>
                  ) : (
                    <Link to={"/login?next=/movies/" + slug}>
                      Sign in to save
                    </Link>
                  )}
                </div>
              </div>
            </div>
            {playing && <Player film={film} close={() => play(false)} />}
            {admin && <FilmEditor key={slug} film={film} save={send} />}
            <h2>Showtimes</h2>
            {options}
            {schedule}
            {rooms}
            <h2>Audience reviews</h2>
            <p>
              {film.count
                ? film.average + " / 5 · " + film.count + " ratings"
                : "No ratings yet"}
            </p>
            {!!film.count && (
              <p>
                {[5, 4, 3, 2, 1]
                  .map((n) => n + "★ (" + (film.histogram[n] || 0) + ")")
                  .join("   ·   ")}
              </p>
            )}
            {user ? (
              <form
                key={slug + mine?.id + revision}
                className="film-tools"
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = new FormData(e.currentTarget);
                  void send("/movies/" + slug + "/review", "PUT", {
                    stars: Number(v.get("stars")),
                    body: v.get("body"),
                  });
                }}
              >
                <select
                  name="stars"
                  required
                  defaultValue={mine?.stars || ""}
                  aria-label="Rating"
                >
                  <option value="">Rate</option>
                  {[1, 2, 3, 4, 5].map((x) => (
                    <option key={x} value={x}>
                      {x} ★
                    </option>
                  ))}
                </select>
                <textarea
                  aria-label="Review"
                  name="body"
                  maxLength={2000}
                  defaultValue={mine?.body}
                  placeholder="Share your experience"
                />
                <button>{mine ? "Update" : "Submit"} review</button>
                {mine && (
                  <button
                    type="button"
                    onClick={() =>
                      void send("/movies/" + slug + "/review", "DELETE")
                    }
                  >
                    Delete review
                  </button>
                )}
              </form>
            ) : (
              <Link to={"/login?next=/movies/" + slug}>Sign in to review</Link>
            )}
            {!!reviews.length && (
              <button onClick={() => sortHelp(!help)}>
                Sort by {help ? "newest" : "helpfulness"}
              </button>
            )}
            {[...reviews]
              .sort((a, b) => (help ? b.helpful - a.helpful : 0))
              .map((r) => (
                <article className="film-show" key={r.id}>
                  <strong>
                    {r.name} · {r.stars}/5 · {dateInIndia(r.created)}
                  </strong>
                  <p>{r.body}</p>
                  <div className="film-tools">
                    {r.helpful} helpful{" "}
                    {user &&
                      !r.mine &&
                      !r.hidden &&
                      ["helpful", "report"].map((k) => (
                        <button
                          key={k}
                          onClick={() =>
                            void send("/reviews/" + r.id + "/" + k)
                          }
                        >
                          {k}
                        </button>
                      ))}
                    {admin && (
                      <button
                        onClick={() =>
                          void send(
                            "/reviews/" +
                              r.id +
                              (r.hidden ? "/restore" : "/hide"),
                          )
                        }
                      >
                        {r.reports} reports · {r.hidden ? "Restore" : "Hide"}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            {admin && (
              <details>
                <summary>Publish an authorized show</summary>
                <form
                  className="film-tools"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const v = Object.fromEntries(new FormData(e.currentTarget));
                    void send("/movies/" + slug + "/showtimes", "POST", {
                      ...v,
                      starts: v.starts + ":00+05:30",
                    });
                  }}
                >
                  {[
                    "city",
                    "cinema",
                    "address",
                    "room",
                    "format",
                    "language",
                    "facilities",
                    "access",
                    "link",
                    "starts",
                  ].map((k) => (
                    <label key={k}>
                      {k === "starts" ? "Start (IST)" : k}
                      <input
                        type={
                          k === "starts"
                            ? "datetime-local"
                            : k === "link"
                              ? "url"
                              : "text"
                        }
                        name={k}
                        required={!["link", "access", "facilities"].includes(k)}
                      />
                    </label>
                  ))}
                  <button>Publish</button>
                </form>
              </details>
            )}
            <h2>Similar films</h2>
            <p>Based on shared genres and language</p>
            <Shelf
              list={db.films
                .filter((f) => f.slug !== slug && similarity(f, film) > 0)
                .sort((a, b) => similarity(b, film) - similarity(a, film))
                .slice(0, 5)}
            />
          </>
        ) : (
          ready && <Link to="/movies">Return to films</Link>
        )
      ) : (
        <>
          <div className="film-heading">
            <div>
              <small>SEATVERSE / FILM LIBRARY</small>
              <h1>Indian cinema</h1>
            </div>
            <div className="film-tools">
              {cityPicker}
              <Link className="film-primary" to="/practice">
                Explore in 3D
              </Link>
            </div>
          </div>
          {admin && <FilmEditor save={send} />}
          <nav aria-label="Film collections" className="release-nav">
           {Object.entries({"Now playing":"Now Showing","Upcoming":"Coming Soon",Archive:"Archive",...(user?{Watchlist:"Watchlist"}:{})}).map(([value,label])=><button key={value} aria-pressed={activePeriod===value} onClick={()=>filter(value)}>{label}</button>)}
          </nav>

          <div className="film-tools">
            <input
              className="film-search"
              type="search"
              value={search}
              aria-label="Search films"
              placeholder="Search by title, cast or genre"
              onChange={(e) => update({ q: e.target.value }, { replace: true })}
            />
            <Filter
              title="All languages"
              values={unique(db.films.map((f) => f.language))}
              value={language}
              set={setLang}
            />
            <Filter
              title="All genres"
              values={unique(db.films.flatMap(genres))}
              value={genre}
              set={setGenre}
            />

            <button
              aria-expanded={filters}
              onClick={() => openFilters(!filters)}
            >
              Filters {filters ? "−" : "+"}
            </button>
          </div>
          {filters && (
            <div className="film-extra">
              <div className="film-tools">
                <Filter
                  title="Newest releases"
                  values={[
                    "Rating",
                    "Most rated",
                    ...(saved.length ? ["For you"] : []),
                  ]}
                  value={order}
                  set={sort}
                />
                <Filter
                  title="Any rating"
                  values={["3+", "4+", "5"]}
                  value={min}
                  set={rate}
                />
                <label>
                  Released since{" "}
                  <input
                    type="date"
                    value={release}
                    onChange={(e) => after(e.target.value)}
                  />
                </label>
              </div>
              {options}
            </div>
          )}
          <div className="film-heading">
            <p>
              {list.length} {list.length === 1 ? "film" : "films"} ·{" "}
              {order === "For you"
                ? "Ranked by genres and languages in your watchlist"
                : activePeriod === "Archive"
                  ? "Reference archive · No live showtimes"
                  : "Indian cinema"}{" "}
              · SeatVerse illustrations
            </p>
            {(search ||
              period ||
              genre ||
              language ||
              release ||
              order ||
              min ||
              day ||
              type ||
              cinema) && <button onClick={resetFilters}>Reset filters</button>}
          </div>
          <Shelf list={list} />
          {!list.length && ready && <p>{activePeriod==="Now playing"?"No confirmed screenings match your selection. Explore the archive or try a private practice booking.":activePeriod==="Upcoming"?"No upcoming releases have been confirmed for this selection.":"No films match these filters."}</p>}
          {visible.length>0&&<><h2>Cinemas and shows</h2>{schedule}</>}
          {rooms}
        </>
      )}
    </main>
  );
}
