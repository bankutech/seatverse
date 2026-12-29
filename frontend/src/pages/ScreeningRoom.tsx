import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { request } from "../lib/api";
import type { Inventory, Seat, VenueConfig } from "../lib/types";
import { formatMoney } from "../lib/format";
import { useAuthStore } from "../store/auth";
import { VenueCanvas, SeatMiniCanvas, supportsWebGL2 } from "../three/VenueCanvas";
import { VenueScene } from "../three/VenueScene";
import type { CinemaCameraPreset } from "../venue-engine/camera";
import { computeSeatScore } from "../venue-engine/sightlines";
import {
  screenAngle,
  suggestGroup,
  type Preference,
} from "../venue-engine/cinemaChoice";
import { SCENE_LIGHTING_LABELS, type SceneLighting } from "../three/lighting";
import "./cinema.css";

const formats: Record<string, string> = {
  standard: "Standard",
  imax: "Large format",
  dolby: "Premium surround",
  "4dx": "Motion",
  screenx: "Panoramic",
  recliner: "Luxury",
};
interface Receipt {
  reference: string;
  expires: string;
  ids: number[];
  amount: number;
  state: string;
}
interface Data {
  config: VenueConfig;
  seats: Seat[];
  limit: number;
  mine: Receipt | null;
  busy: Record<number, Seat["status"]>;
}
const money = (n: number) => formatMoney(n, "INR");
const baseTiers = ["standard", "premium", "recliner", "vip"].map((key, i) => ({
  key,
  name: key,
  price_cents: [18000, 26000, 39000, 52000][i],
  color: ["#509d99", "#cf854d", "#946788", "#a44646"][i],
  sort_order: i,
}));
const fabrics: Record<string, string[]> = {
  standard: ["#943143", "#ad4050", "#864837", "#ac6240"],
  imax: ["#365288", "#496fa0", "#355283", "#324877"],
  dolby: ["#513953", "#744659", "#955267", "#9b4a42"],
  screenx: ["#276270", "#397e89", "#2c7581", "#613943"],
  "4dx": ["#663d32", "#a85630", "#ac5526", "#ac4933"],
  recliner: ["#864037", "#954639", "#862f28", "#a85636"],
};
const descriptions: Record<string, string> = {
  standard: "Raked rows and upholstered seats",
  imax: "Tall screen and a steeper rake",
  dolby: "Overhead arrays and acoustic panels",
  "4dx": "Effects fixtures and wider seat spacing",
  screenx: "Front projection with two side screens",
  recliner: "Extended footrests and wider rows",
};
const label = (s: Seat) => s.section + " · " + s.rowLabel + " / " + s.number;

export default function ScreeningRoom() {
  const [params, setParams] = useSearchParams();
  const input = params.get("room") || "standard";
  const key = Object.hasOwn(formats, input) ? input : "standard";
  const film = params.get("film") || "";
  const staff = useAuthStore((s) => s.user?.role === "admin");
  const shared = staff && params.has("shared");
  return (
    <Studio
      key={key + shared}
      startingCode={params.get("seat")||""}
      film={film}
      room={key}
      shared={shared}
      staff={staff}
      change={(room, test) =>
        setParams({
          room,
          ...(film ? { film } : {}),
          ...(test ? { shared: "1" } : {}),
        })
      }
    />
  );
}

function Studio({
  startingCode,
  film,
  room,
  shared,
  staff,
  change,
}: {
  startingCode:string;
  film: string;
  room: string;
  shared: boolean;
  staff: boolean;
  change: (key: string, shared: boolean) => void;
}) {
  const tiers = useMemo(
    () => baseTiers.map((t, i) => ({ ...t, color: fabrics[room][i] })),
    [room],
  );
  const [preference, prefer] = useState<Preference>("Balanced");
  const [lighting, illuminate] = useState<SceneLighting>("preshow");
  const [title, nameFilm] = useState("");
  const [reload, refreshRoom] = useState(0);
  useEffect(() => {
    document.title = formats[room] + " · SeatVerse 3D";
    if (!film) return;
    const abort = new AbortController();
    request<{ title: string }>("/movies/" + encodeURIComponent(film), {
      signal: abort.signal,
    })
      .then((result) => nameFilm(result.title))
      .catch(() => {});
    return () => abort.abort();
  }, [film, room]);
  const [data, set] = useState<Data>();
  const [ids, select] = useState<number[]>([]);
  const [eye, inspect] = useState<number | null>(null);
  const [compare, split] = useState(false);
  const [camera, move] = useState<CinemaCameraPreset>("overview");
  const [revision, reset] = useState(0);
  const [note, say] = useState("");
  const [receipt, show] = useState<Receipt | null>(null);
  const [pending, wait] = useState(false);
  const [now, tick] = useState(Date.now);
  const [graphics, enable] = useState(() => supportsWebGL2());
  const [size, group] = useState(1);
  const path = "/practice/" + encodeURIComponent(room);
  const suffix = shared ? "?shared=true" : "";
  useEffect(() => {
    const abort = new AbortController();
    const refresh = async (initial = false) => {
      try {
        const d = await request<Data>(path + suffix, { signal: abort.signal });
        set(d);
        if (d.mine) {
          show(d.mine);
          select(d.mine.ids);
          tick(Date.now());
        } else if (!initial || reload > 0)
          show((old) => (old?.state === "held" ? null : old));
        if(initial&&!d.mine&&startingCode&&!reload){
          const found=d.seats.find(s=>s.code===startingCode&&s.status==="available"&&!d.busy[s.id]);
          if(found)select([found.id]);
          else say("That seat is no longer available. Choose another.");
        }
        if (!d.mine) select((prev) => prev.filter((id) => !d.busy[id]));
      } catch (e) {
        if (!abort.signal.aborted) say((e as Error).message);
      }
    };
    void refresh(true);
    const t = shared ? setInterval(() => void refresh(), 8000) : undefined;
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      abort.abort();
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [path, suffix, shared, reload,startingCode]);
  const held = receipt?.state === "held";
  const left = receipt
    ? Math.max(0, Math.ceil((Date.parse(receipt.expires) - now) / 1000))
    : 0;
  useEffect(() => {
    if (!held) return;
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [held]);
  useEffect(() => {
    if (held && !left) {
      show(null);
      say("Your practice hold expired. Select again to retry.");
    }
  }, [held, left]);
  const inv = useMemo<Inventory | undefined>(() => {
    if (!data) return;
    const seats = data.seats.map((s) => ({
      ...s,
      status: data.busy[s.id] || s.status,
    }));
    return {
      seats,
      config: data.config,
      seatsById: new Map(seats.map((s) => [s.id, s])),
      priceCategories: tiers,
      currency: "INR",
      version: 1,
      eventId: -1,
    };
  }, [data, tiers]);
  const seats = inv?.seats || [];
  const selected = ids.map((id) => inv?.seatsById.get(id)).filter((s):s is Seat=>!!s);
  const current = eye ? inv?.seatsById.get(eye) : undefined;
  const views=selected.filter(s=>s.status==="available").slice(0,4);
  const comparing=compare&&views.length>=2;
  useEffect(()=>{
   function exit(e:KeyboardEvent){ if(e.key==="Escape"){split(false);inspect(null)} }
   window.addEventListener("keydown",exit);
   return ()=>window.removeEventListener("keydown",exit);
  },[]);
  function compareSamples(){
   if(!inv||receipt||pending)return;
   const centre=suggestGroup(seats,1,inv.config.screens[0],"Balanced")?.[0];
   const other=seats.filter(s=>s.status==="available"&&!s.accessible&&s.section==="L"&&s.id!==centre?.id&&s.sightline?.quality==="clear")
    .sort((a,b)=>Math.abs(a.row-4)-Math.abs(b.row-4)||b.x-a.x)[0];
   if(!centre||!other)return say("Choose two available seats to compare.");
   select([other.id,centre.id]);inspect(null);split(true);say("Compare the side block with a central seat. Measurements are model estimates.");
  }
  const sight = current?.sightline;
  const total = selected.reduce((n, s) => n + s.priceCents, 0);
  function toggle(id: number) {
    if (receipt || pending) return;
    if (ids.includes(id)) {
      select(ids.filter((x) => x !== id));
      if (eye === id) inspect(null);
    } else if (inv?.seatsById.get(id)?.status !== "available")
      say("This seat is already held.");
    else if (ids.length >= Math.min(data?.limit || 10, 10))
      say("Booking limit reached.");
    else {
      select([...ids, id]);
      say("");
    }
  }
  function suggest() {
    const best =
      inv && suggestGroup(seats, size, inv.config.screens[0], preference);
    if (!best)
      return say("No clear adjacent group found. Try a smaller group.");
    select(best.map((s) => s.id));
    inspect(null);
    split(false);
    say(
      preference +
        " · Adjacent seats with clear modelled sightlines. Ranked by the weakest view in the group.",
    );
  }
  async function act(action: string) {
    wait(true);
    say("");
    try {
      if (action === "reset") {
        await request(path + "/shared", { method: "DELETE" });
        location.reload();
        return;
      }
      const result = await request<Receipt>(
        path +
          "/" +
          (action === "hold" ? "hold" : receipt!.reference + "/" + action) +
          suffix,
        { method: "POST", body: action === "hold" ? { ids } : undefined },
      );
      tick(Date.now());
      show(["held", "complete"].includes(result.state) ? result : null);
      if (result.state === "declined")
        say("Test payment declined. Seats released.");
      if (result.state === "released") say("Practice hold released.");
    } catch (e) {
      say((e as Error).message);
      refreshRoom((n) => n + 1);
    } finally {
      wait(false);
    }
  }
  const blocked = !!receipt || pending;
  return (
    <main className="sv-studio">
      <div className="film-tools studio-toolbar">
        <Link to={title ? "/movies/" + encodeURIComponent(film) : "/movies"}>
          ← {title || "Films"}
        </Link>
        <strong>{shared ? "Shared staff test" : "Private demo"}</strong>
        <select
          aria-label="Auditorium format"
          value={room}
          disabled={held || pending}
          onChange={(e) => change(e.target.value, shared)}
        >
          {Object.entries(formats).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        {graphics && (
          <select
            aria-label="Auditorium lighting"
            value={lighting}
            onChange={(e) => illuminate(e.target.value as SceneLighting)}
          >
            {Object.entries(SCENE_LIGHTING_LABELS).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        )}
        {staff && (
          <button disabled={held} onClick={() => change(room, !shared)}>
            {shared ? "Private demo" : "Shared test"}
          </button>
        )}
        {shared && (
          <button
            onClick={() => {
              if (confirm("Reset all shared test holds for this room?"))
                void act("reset");
            }}
          >
            Reset test
          </button>
        )}
        <button
          onClick={() => {
            enable(!graphics);
            split(false);
          }}
        >
          {graphics ? "2D only" : "Try 3D"}
        </button>
        {document.fullscreenEnabled && (
          <button
            onClick={() =>
              void (
                document.fullscreenElement
                  ? document.exitFullscreen()
                  : document.querySelector(".sv-studio")!.requestFullscreen()
              ).catch(() => say("Fullscreen unavailable"))
            }
          >
            Fullscreen
          </button>
        )}
      </div>
      <div className="studio-body">
        {graphics && inv && (
          <div className="studio-stage">
            {comparing ? (
              <div className="studio-split">
                {views.map((s) => (
                  <div key={s.id}>
                    <SeatMiniCanvas
                      sceneLighting={lighting}
                      cinemaFormat={room}
                      inventory={inv}
                      seat={s}
                      config={inv.config}
                    />
                    <strong>{label(s)} · {money(s.priceCents)}</strong>
                    <button className="compare-inspect" onClick={()=>{split(false);inspect(s.id)}}>
                     <b>{s.sightline?.distance_m} m / {s.sightline?.offset_deg}° / {s.sightline?.quality}</b>
                     <span>View from this seat →</span>
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <VenueCanvas
                className="studio-frame"
                frameloop="demand"
                dpr={[1, 1.75]}
                shadows={false}
              >
                <VenueScene
                  lighting={lighting}
                  category="practice"
                  technicalView={camera === "technical" && !current}
                  config={inv.config}
                  seats={seats}
                  priceCategories={tiers}
                  cinemaFormat={room}
                  cameraPreset={camera}
                  selectedIds={ids}
                  previewSeat={current || null}
                  onSelect={toggle}
                  resetToken={revision}
                />
              </VenueCanvas>
            )}
            {comparing ? (
              <button className="end-compare" onClick={() => split(false)}>
                Exit comparison
              </button>
            ) : (
              <div className="studio-actions film-tools">
                {(["overview", "front", "rear", "technical"] as const).map(
                  (p) => (
                    <button
                      key={p}
                      aria-pressed={!current && camera === p}
                      onClick={() => {
                        split(false);
                        inspect(null);
                        move(p);
                        reset(revision + 1);
                      }}
                    >
                      {p}
                    </button>
                  ),
                )}
              </div>
            )}
          </div>
        )}
        <aside className="studio-panel">
          <small>REFERENCE ROOM · NO REAL TICKETS</small>
          {title&&<div className="studio-film">{title} · Practice</div>}
          <h1>{formats[room]}</h1>
          <p>{descriptions[room]}</p>
          {inv && (
            <p>
              {seats.length} seats · {inv.config.screens[0].width} ×{" "}
              {inv.config.screens[0].height} m · {inv.config.screens.length}{" "}
              projection{" "}
              {inv.config.screens.length === 1 ? "surface" : "surfaces"}
            </p>
          )}
          {!ids.length&&inv&&graphics&&!blocked&&<button className="quick-compare" onClick={compareSamples}>Compare two views <span>↗</span></button>}
          <p role="status">{note || (!inv ? "Opening room…" : "")}</p>
          {!inv && note && (
            <button
              onClick={() => {
                say("");
                refreshRoom((n) => n + 1);
              }}
            >
              Retry
            </button>
          )}
          {receipt?.state === "complete" ? (
            <section className="studio-ticket">
              <small>✓ PRACTICE BOOKING CONFIRMED</small>
              <h2>Demo complete</h2>
              <p>{title}</p>
              <code>{receipt.reference}</code>
              <p>
                {selected.map(label).join(", ")} · {money(receipt.amount)}
              </p>
              <p>No money moved. This receipt cannot be used for entry.</p>
              <button onClick={() => location.reload()}>Return to room</button>
            </section>
          ) : (
            <>
              {held && receipt && (
                <section>
                  <h2>Practice checkout</h2>
                  <p>{selected.map(label).join(", ")}</p>
                  <p>
                    {left}s remaining · {money(receipt.amount)} · No charge
                  </p>
                  <div className="film-tools">
                    {["confirm", "decline", "release"].map((a) => (
                      <button
                        className={a==="confirm"?"film-primary":""}
                        disabled={pending}
                        key={a}
                        onClick={() => void act(a)}
                      >
                        {a === "confirm"
                          ? "Confirm demo"
                          : a === "decline"
                            ? "Test decline"
                            : "Release"}
                      </button>
                    ))}
                  </div>
                </section>
              )}
              {inv && !held && !comparing && (
                <div className="film-tools studio-suggest">
                  <select
                    aria-label="Group size"
                    value={size}
                    onChange={(e) => group(+e.target.value)}
                  >
                    {Array.from(
                      { length: Math.min(10, data!.limit) },
                      (_, i) => (
                        <option key={i} value={i + 1}>
                          {i + 1} seat{i ? "s" : ""}
                        </option>
                      ),
                    )}
                  </select>
                  <select
                    aria-label="Seating preference"
                    value={preference}
                    onChange={(e) => prefer(e.target.value as Preference)}
                  >
                    {[
                      "Balanced",
                      "Immersive",
                      "Lower price",
                      "Aisle",
                      "Back rows",
                    ].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                  <button disabled={blocked} onClick={suggest}>
                    Suggest seats
                  </button>
                </div>
              )}
              <div className="film-tools studio-selected">
                {selected.map((s) => (
                  <div key={s.id}>
                    <button
                      aria-pressed={eye === s.id}
                      onClick={() => {
                        split(false);
                        inspect(s.id);
                      }}
                    >
                      Inspect {label(s)}
                    </button>
                    {!held && (
                      <button
                        aria-label={"Remove " + s.code}
                        onClick={() => {
                          toggle(s.id);
                          split(false);
                        }}
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {sight && current && inv && !comparing && (
                <section>
                  <strong>
                    {current.code} · {current.tier} ·{" "}
                    {money(current.priceCents)}
                  </strong>
                  <p>
                    {sight.distance_m} m · {sight.offset_deg}° horizontal ·{" "}
                    {sight.elevation_deg}° vertical
                  </p>
                  <p>
                    {inv.config.screens
                      .map(
                        (screen) =>
                          screen.label +
                          " · " +
                          screenAngle(current, screen) +
                          "°",
                      )
                      .join(" / ")}{" "}
                    horizontal span
                  </p>
                  <p>
                    View score {computeSeatScore(sight)}/100 · Estimated{" "}
                    {sight.quality} · {sight.rating}/5 · {sight.blocked_targets}{" "}
                    of {sight.total_targets} sample lines blocked. Assumes 1.15
                    m eye height.
                  </p>
                  <p>
                    {sight.blocked_targets
                      ? "Some sample lines cross modelled obstacles."
                      : Math.abs(sight.elevation_deg) > 20
                        ? "A higher upward viewing angle may require more neck movement."
                        : Math.abs(sight.offset_deg) > 25
                          ? "Off-centre view. Choose a seat nearer the middle for a straighter angle."
                          : "Direct viewing angle with no modelled obstructions."}
                  </p>
                </section>
              )}
              {!!ids.length && !held && (
                <div className="film-tools studio-checkout">
                  <button
                    disabled={pending}
                    onClick={() => {
                      select([]);
                      inspect(null);
                      split(false);
                    }}
                  >
                    Clear
                  </button>
                  {views.length >= 2 && graphics && (
                    <button onClick={() => split(!compare)}>
                      {comparing
                        ? "Back"
                        : "Compare first " + Math.min(4, ids.length)}
                    </button>
                  )}
                  <button
                    className="film-primary"
                    disabled={pending}
                    onClick={() => {split(false);void act("hold")}}
                  >
                    Hold · {money(total)}
                  </button>
                </div>
              )}
              {!held && inv && (
                <>
                  <p>
                    Tap to select or remove. Use Inspect for the view. ♿ marks
                    a designated space. Wheelchair access is unverified.
                  </p>
                  <div className="studio-map">
                    <div className="map-screen">SCREEN</div>
                    <div className="map-blocks">
                      {inv.config.levels[0].sections.map((sec) => (
                        <details open key={sec.code}>
                          <summary>
                            {sec.name} ·{" "}
                            {money(
                              seats.find((s) => s.section === sec.code)!
                                .priceCents,
                            )}
                          </summary>
                          {Array.from({ length: sec.rows }, (_, row) => (
                            <div className="studio-row" key={row}>
                              <span>{row + 1}</span>
                              {seats
                                .filter(
                                  (s) =>
                                    s.section === sec.code && s.row === row,
                                )
                                .map((s) => (
                                  <button
                                    key={s.id}
                                    disabled={
                                      pending || s.status !== "available"
                                    }
                                    aria-label={
                                      s.code +
                                      (s.accessible
                                        ? " designated space"
                                        : "") +
                                      " " +
                                      s.status
                                    }
                                    aria-pressed={ids.includes(s.id)}
                                    onClick={() => {
                                      split(false);
                                      toggle(s.id);
                                    }}
                                  >
                                    {s.accessible ? "♿" : s.number}
                                  </button>
                                ))}
                            </div>
                          ))}
                        </details>
                      ))}
                    </div>
                  </div>
                  <p>
                    SeatVerse sample projection · Geometry and access are
                    estimates.
                  </p>
                </>
              )}
            </>
          )}
        </aside>
      </div>
    </main>
  );
}
