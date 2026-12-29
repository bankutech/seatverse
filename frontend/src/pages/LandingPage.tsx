import Films from "./Films";
import "./auditorium.css";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { api, request } from "../lib/api";
import { formatNumber, venueTypeLabel } from "../lib/format";
import type { Seat, VenueConfig, VenueSummary } from "../lib/types";
import { useScrollReveal } from "../lib/useScrollEffects";
import { useExploreStore } from "../store/explore";
import { VenueCanvas, supportsWebGL2 } from "../three/VenueCanvas";
import { VenueScene } from "../three/VenueScene";

type Room = {config:VenueConfig;seats:Seat[];busy:Record<number,string>};
const fabric=["standard","premium","recliner","vip"].map((key,i)=>({key,name:key,color:["#ab364a","#c45050","#984233","#b35736"][i],price_cents:0,sort_order:i}));
function HeroStage() {
 const [room,setRoom]=useState<Room>();
 const [seat,preview]=useState<Seat|null>(null);
 const [failed,fail]=useState(false);
 const [loading,setLoading]=useState(true);
 const [attempt,retry]=useState(0);
 const [webgl,setWebgl]=useState(true);
 const [show2d,setShow2d]=useState(false);
 useEffect(()=>{
   const abort=new AbortController();
   setLoading(true);
   fail(false);
   setWebgl(supportsWebGL2());
   request<Room>("/practice/standard",{signal:abort.signal})
     .then(data=>{
       setRoom({...data,seats:data.seats.map(s=>({...s,status:data.busy[s.id]?"reserved":s.status}))});
       setLoading(false);
     })
     .catch(()=>{if(!abort.signal.aborted){fail(true);setLoading(false);}});
   const escape=(e:KeyboardEvent)=>{if(e.key==="Escape")preview(null)};
   window.addEventListener("keydown",escape);
   return ()=>{abort.abort();window.removeEventListener("keydown",escape)};
 },[attempt]);
 const options=[["Front",2],["Centre",7],["Rear",12]] as const;
 const candidates=room?.seats.filter(s=>s.section==="C"&&s.status==="available"&&!s.accessible)||[];
 const choices=options.map(([name,row])=>({name,chair:candidates.filter(s=>s.row===row).sort((a,b)=>Math.abs(a.x)-Math.abs(b.x))[0]}));
 const choose=(id:number)=>{
  const found=room?.seats.find(s=>s.id===id&&s.status==="available");
  if(found)preview(found);
 };
 return <section aria-labelledby="hero-title" className={"auditorium"+(seat?" is-seated":"")}>
 <div className="house-stage">
 {room&&webgl&&!show2d&&<VenueCanvas className="sv-hero-webgl" dpr={[1,1.45]} frameloop="demand" shadows={false}>
 <VenueScene mode="hero" category="practice" config={room.config} seats={room.seats} priceCategories={fabric} lighting="preshow" previewSeat={seat} onSelect={choose}/>
 </VenueCanvas>}
 </div>
 <div className="house-copy" hidden={!!seat}>
 <span className="reel-label">Lumen Cinema · Standard auditorium</span>
 <h1 id="hero-title">See the view from your seat.</h1>
 <p>{failed?"Could not load the reference auditorium.":!webgl||show2d?"Using 2D row guide. Pick a row below to inspect its simulated angle and distance.":"Click any chair to glide to eye level, or jump straight to a row below."}</p>
 <div className="house-links">
   <Link to="/events/night-train-to-oslo/explore">Explore full cinema</Link>
   <Link to="/practice">Compare formats</Link>
   {failed&&<button type="button" className="hero-retry-btn" onClick={()=>retry(n=>n+1)}>Retry</button>}
 </div>
 </div>
 <div className="house-controls">
 <div className="sv-hero-tag" aria-live="polite">
   {seat?<>
     <b>{seat.code}</b>
     <span> · {seat.sightline?.distance_m} m</span>
     <span> · {seat.sightline?.offset_deg}° off-axis</span>
     <span> · {seat.sightline?.elevation_deg}° elev</span>
     <span className="hero-sim-note"> · {seat.sightline?.quality ?? "clear"} (simulated)</span>
   </>:loading?"Loading reference auditorium…":room?`Standard · ${room.seats.length} seats · Simulated sightlines`:"Reference auditorium"}
 </div>
 {room&&<nav aria-label="Seat perspectives">
 {seat&&<button type="button" onClick={()=>preview(null)}>← Overview</button>}
 {choices.map(({name,chair})=>chair&&<button type="button" key={name} aria-pressed={chair.id===seat?.id} aria-label={`${name}: Row ${chair.rowLabel}, Seat ${chair.number}`} onClick={()=>preview(chair)}>{name}<small>Row {chair.rowLabel}, Seat {chair.number}</small></button>)}
 {seat&&<Link to={"/practice?room=standard&seat="+encodeURIComponent(seat.code)}>Compare view ↗</Link>}
 {webgl&&!seat&&<button type="button" className="hero-mode-toggle" onClick={()=>setShow2d(v=>!v)}>{show2d?"3D":"2D"}</button>}
 </nav>}
 </div>
 </section>
}

const CUES = [
  {
    cue: "Step 1",
    title: "Explore the venue in 3D",
    text: "Orbit the room, check aisles and overhangs, or jump directly by section, row and seat number.",
  },
  {
    cue: "Step 2",
    title: "Preview at eye level",
    text: "Move the camera to seated eye height (1.15 m) and check distance, angle and sightlines from the actual geometry.",
  },
  {
    cue: "Step 3",
    title: "Hold and checkout",
    text: "Select up to 10 seats, compare views side by side, and test a timed hold with demo checkout.",
  },
];

const IS_NOT = [
  "A photograph, video or 360° capture of the venue.",
  "A survey-grade guarantee of the real view. Real venues differ: people, rigging, cameras and temporary structures are not in the model.",
  "A connection to a live ticket provider. Seats and sales are SeatVerse's own demonstration inventory.",
];

export function LandingPage() {
  const [venues, setVenues] = useState<VenueSummary[] | null>(null);
  const compareSeatCount = useExploreStore((state) => state.compare.seatIds.length);
  const landingRef = useRef<HTMLElement>(null);

  useScrollReveal(landingRef, venues?.length ?? 0);



  useEffect(() => {
    document.title = "SeatVerse 3D — Explore cinema seats at eye level";
    let cancelled = false;
    api
      .listVenues()
      .then((list) => {
        if (!cancelled) setVenues(list);
      })
      .catch(() => {
        if (!cancelled) setVenues([]);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main ref={landingRef} className="sv-landing">
      <HeroStage />
      <Films home />
      <nav className="house-footer" aria-label="Event experiences">
      <Link to="/events">Browse all events →</Link><Link to="/venues">Explore venues →</Link></nav>

      <section className="sv-section sv-cues" aria-labelledby="steps-title">
        <div className="sv-section-head" data-reveal>
          <h2 id="steps-title">Pick a seat. Sit in it. Decide.</h2>
          <p>
            No flat dots on a chart. Sit in the actual room geometry under stage rigs and house lighting before
            committing a booking.
          </p>
        </div>
        <ol className="sv-cue-sheet">
          {CUES.map((item, index) => (
            <li
              key={item.cue}
              className="sv-cue-row"
              data-reveal
              style={{ "--reveal-delay": `${index * 80}ms` } as CSSProperties}
            >
              <span className="sv-cue-code sv-num">{item.cue}</span>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="sv-section sv-venues-strip" aria-labelledby="venues-title">
        <div className="sv-section-head" data-reveal>
          <h2 id="venues-title">Explore the venues.</h2>
          <p>
            Choose a venue to see upcoming events and explore the seating in 3D.
          </p>
        </div>
        {venues === null ? (
          <div className="sv-venue-rows" aria-hidden="true">
            {[0, 1, 2].map((index) => (
              <div key={index} className="sv-skeleton-row" />
            ))}
          </div>
        ) : venues.length === 0 ? (
          <p className="sv-muted">No venues are published yet. Run the seed command to load the demonstration venues.</p>
        ) : (
          <div className="sv-venue-rows">
            {venues.map((venue, index) => (
              <Link
                key={venue.id}
                to={`/events?venue=${venue.slug}`}
                className="sv-venue-row"
                data-reveal
                style={{ "--reveal-delay": `${Math.min(index * 65, 320)}ms` } as CSSProperties}
              >
                <span className="sv-venue-index sv-num" aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="sv-venue-type">{venueTypeLabel(venue.venue_type)}</span>
                <span className="sv-venue-name">{venue.name}</span>
                <span className="sv-venue-place">
                  {venue.city}, {venue.country}
                </span>
                <span className="sv-venue-cap sv-num">{formatNumber(venue.capacity)} seats</span>
                <span className="sv-venue-go" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
                    <path d="M5 12h14m0 0-5-5m5 5-5 5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              </Link>
            ))}
          </div>
        )}
        <div className="sv-strip-foot" data-reveal>
          <Link to="/venues" className="sv-textlink">
            See every venue
          </Link>
          {compareSeatCount > 0 && (
            <Link to="/compare" className="sv-textlink">
              Return to your seat comparison ({compareSeatCount})
            </Link>
          )}
        </div>
      </section>

      <section className="sv-section sv-honesty" aria-labelledby="honesty-title">
        <div className="sv-section-head" data-reveal>
          <h2 id="honesty-title">What this preview is — and what it is not.</h2>
          <p>
            A preview is only useful if you know how far to trust it. Every seat view in SeatVerse is labelled
            as a geometry simulation.
          </p>
        </div>
        <div className="sv-honesty-cols" data-reveal>
          <div>
            <h3>What you are looking at</h3>
            <ul>
              <li>A camera placed at the selected seat's stored coordinates, at 1.15 m seated eye height.</li>
              <li>The actual venue geometry: stage or screen, tiers, balcony, walls, pillars and fields.</li>
              <li>Sightline data calculated from that geometry: distance, viewing angle and obstruction checks against modelled boxes.</li>
            </ul>
          </div>
          <div>
            <h3>What it is not</h3>
            <ul>
              {IS_NOT.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}
