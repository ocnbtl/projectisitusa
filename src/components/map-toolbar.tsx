"use client";
import "./atlas/disclosure-motion.css";
import Image from "next/image";
import { speciesNameMatches, matchedSpeciesName } from "@/lib/data/species-name-search";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Check, ChevronDown, Globe2, Leaf, MapPin, Search, SlidersHorizontal, Sprout, X } from "lucide-react";
import { NatureIcon, EnvironmentIcon, CATEGORY_NATURE } from "@/components/atlas/nature-icon";
import { StatePicker, StateFlag } from "@/components/atlas/state-picker";
import { CATEGORY_OPTIONS, ENVIRONMENT_OPTIONS } from "@/lib/constants";
import { toggleEnvironment } from "@/lib/data/environment-filters";
import type { CountyRecord, EnvironmentTag, ExplorerSpecies, SpeciesCategory } from "@/lib/data/types";

interface MapToolbarProps {
  counties: Record<string, CountyRecord>; species: ExplorerSpecies[];
  countyCounts: Record<string, number>; speciesCounts: Record<string, number>; dataReady: boolean;
  categories: SpeciesCategory[]; environment: EnvironmentTag[]; stateCode: string | null;
  speciesId: string | null; query: string; zipStatus: string | null; isSearching: boolean;
  onCountySelect: (fips: string) => void; onStateChange: (state: string | null) => void;
  onSpeciesSelect: (id: string | null) => void; onQueryChange: (query: string) => void;
  onCategoryToggle: (category: SpeciesCategory) => void; onEnvironmentChange: (value: EnvironmentTag[]) => void;
  onApplyFilters: (categories: SpeciesCategory[], environment: EnvironmentTag[], state: string | null) => void;
  onZipSearch: (zip: string) => void; onClearFilters: () => void;
}
type SearchResult = { slug?: string; id: string; label: string; detail: string; image?: string; credit?: string; count?: string; stateCode?: string };
const categoryOrder: SpeciesCategory[] = ["wildlife", "plants", "insects", "fungi-diseases"];
function SearchAvatar({ src, kind, stateCode }: { src?: string; kind: "place" | "species"; stateCode?: string }) {
  const [failed, setFailed] = useState(false);
  if (kind === "place" && stateCode) return <span className="search-avatar search-state-flag"><StateFlag code={stateCode}/></span>;
  const Icon = kind === "place" ? MapPin : Leaf;
  return <span className="search-avatar">{src && !failed ? <Image src={src} alt="" width={40} height={40} unoptimized onError={() => setFailed(true)} /> : <Icon size={19} />}</span>;
}
function SearchField({ kind, results, value, onChange, onChoose, onSubmit, busy = false }: {
  kind: "place" | "species"; results: SearchResult[]; value: string; onChange: (value: string) => void;
  onChoose: (id: string) => void; onSubmit?: (value: string) => void; busy?: boolean;
}) {
  const [open, setOpen] = useState(false), [active, setActive] = useState(-1);
  const root = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const id = useId(), normalized = value.trim(), isZip = kind === "place" && /^\d{5}$/.test(normalized);
  const options: SearchResult[] = isZip ? [{ id: normalized, label: "Find ZIP " + normalized, detail: "See what has been recorded in this county" }] : results;
  useEffect(() => { if (open && active >= 0) document.getElementById(id + "-" + active)?.scrollIntoView({ block: "nearest" }); }, [open, active, id]);
  useEffect(() => {
    function outside(e: PointerEvent) { if (!root.current?.contains(e.target as Node)) setOpen(false); }
    document.addEventListener("pointerdown", outside); return () => document.removeEventListener("pointerdown", outside);
  }, []);
  function choose(result: SearchResult) {
    if (result.slug && window.matchMedia("(min-width: 1024px)").matches) { window.location.assign("/species/" + encodeURIComponent(result.slug)); return; }
    if (isZip) onSubmit?.(result.id); else onChoose(result.id);
    onChange(""); setActive(-1); setOpen(false);
    if (!window.matchMedia("(max-width:700px)").matches) input.current?.focus({ preventScroll: true });
  }
  function submit() {
    const result = options[active >= 0 ? active : 0];
    if (result) choose(result); else if (kind === "species" && normalized.length >= 2) { onSubmit?.(normalized); setOpen(false); }
  }
  const Icon = Search;
  return <div ref={root} className="map-search-field" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
    <form className="atlas-search glass-panel" role="search" aria-label={kind === "place" ? "Find a place" : "Find a species"} onSubmit={e => { e.preventDefault(); submit(); }}>
      <Icon size={18} aria-hidden="true" />
      <input ref={input} role="combobox" aria-label={kind === "place" ? "Search a county or ZIP" : "Search species"} aria-expanded={open} aria-controls={id} aria-autocomplete="list" aria-activedescendant={open && options[active] ? id + "-" + active : undefined}
        placeholder={kind === "place" ? "Search a county or ZIP" : "Search species"} autoComplete="off" value={value} maxLength={120}
        onFocus={() => setOpen(true)} onChange={e => { onChange(e.target.value); setActive(-1); setOpen(true); }}
        onKeyDown={e => {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOpen(true); setActive(i => Math.max(0, Math.min(options.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))); }
        }} />
      {value && <button type="button" aria-label={"Clear " + kind + " search"} onClick={() => { onChange(""); setActive(-1); input.current?.focus(); }}><X size={16} /></button>}
      <button type="submit" className="search-submit" aria-label={kind === "place" ? "Find county" : "Find species"} disabled={busy || (!normalized && active < 0)}><Search size={17} /></button>
    </form>
    <div className="search-suggestion-panel" data-open={open} aria-hidden={!open} inert={!open}>
      <div className="search-results" id={id} role="listbox" aria-label={kind === "place" ? "Matching counties" : "Matching species"}>
        {options.map((result,index) => <button id={id + "-" + index} key={result.id} type="button" role="option" aria-selected={active === index} tabIndex={-1} onMouseDown={e => e.preventDefault()} onClick={() => choose(result)}>
          <SearchAvatar src={result.image} kind={kind} stateCode={result.stateCode} /><span><strong>{result.label}</strong>{result.detail && <small className={kind === "species" ? "scientific-name" : ""}>{result.detail}</small>}{result.count && <small className="suggestion-count">{result.count}</small>}</span><span className="search-profile-action">{isZip ? "Find county" : kind === "place" ? "County profile" : "Species profile"} <ArrowUpRight size={15} aria-hidden="true" /></span><ArrowUpRight className="search-mobile-arrow" size={15} aria-hidden="true" />
        </button>)}
        {!options.length && <div className="search-empty"><p>{kind === "place" ? "Try a county name with its state, or a five-digit ZIP." : "Try a common or scientific name."}</p></div>}
      </div>
      {kind === "species" && options.some(option => option.image) && <details className="suggestion-credits"><summary>About these photos</summary>{options.filter(option => option.image).map(option => <p key={option.id}><strong>{option.label}</strong> · {option.credit}</p>)}</details>}
    </div>
  </div>;
}
export function MapToolbar(props: MapToolbarProps) {
  const [placeSearch,setPlaceSearch] = useState(""), [speciesSearch,setSpeciesSearch] = useState(""), [filterOpen,setFilterOpen] = useState(false);
  const [draftCategories,setDraftCategories] = useState(props.categories), [draftEnvironment,setDraftEnvironment] = useState(props.environment);
  const root = useRef<HTMLDivElement>(null), filterButton = useRef<HTMLButtonElement>(null);
  const filtersId = useId(), searchId = useId();
  const toolbarRoot = useRef<HTMLDivElement>(null), searchButton = useRef<HTMLButtonElement>(null);
  const [searchOpen, setSearchOpen] = useState(false), [searchKind, setSearchKind] = useState<"place" | "species">("place");
  const [draftState, setDraftState] = useState(props.stateCode);
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(max-width:700px)");
    const update = () => setMobile(query.matches);
    update(); query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    function outside(event: PointerEvent) { if (!toolbarRoot.current?.contains(event.target as Node)) setSearchOpen(false); }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  function closeSearch() { setSearchOpen(false); searchButton.current?.focus({ preventScroll: true }); }
  function chooseSearch(action: () => void) { action(); setSearchOpen(false); if (window.matchMedia("(max-width:700px)").matches) requestAnimationFrame(() => searchButton.current?.focus({ preventScroll: true })); }
  const placeResults = useMemo(() => {
    const q = placeSearch.trim().toLowerCase();
    return Object.values(props.counties).filter(c => (!props.stateCode || c.stateCode === props.stateCode) && (!q || (c.name + " " + c.stateCode).toLowerCase().includes(q)))
      .sort((a,b) => (props.countyCounts[b.countyFips] ?? 0) - (props.countyCounts[a.countyFips] ?? 0) || a.name.localeCompare(b.name)).slice(0,12)
      .map(c => ({ id:c.countyFips, label:`${c.name}, ${c.stateCode}`, detail:"", stateCode:c.stateCode, count:props.dataReady && Object.hasOwn(props.countyCounts,c.countyFips) ? props.countyCounts[c.countyFips].toLocaleString() + " species recorded" : props.dataReady ? "Records unavailable" : "Records loading" }));
  }, [props.counties,props.stateCode,props.countyCounts,props.dataReady,placeSearch]);
  const speciesResults = useMemo(() => {
    const q = speciesSearch.trim().toLowerCase();
    return props.species.filter(s => !q || speciesNameMatches(s, q))
      .sort((a,b) => (props.speciesCounts[b.id] ?? 0) - (props.speciesCounts[a.id] ?? 0) || a.commonName.localeCompare(b.commonName)).slice(0,12)
      .map(s => ({ id:s.id, slug:s.slug, label:s.commonName, detail:[s.scientificName, matchedSpeciesName(s, q)].filter(Boolean).join(" · "), image:s.image?.thumbnail ?? s.image?.src, credit:s.image?.credit, count:props.dataReady ? (props.speciesCounts[s.id] ?? 0).toLocaleString() + (props.stateCode ? " counties in " + props.stateCode : " counties across the U.S.") : "County records loading" }));
  }, [props.species,props.speciesCounts,props.stateCode,props.dataReady,speciesSearch]);
  useEffect(() => {
    function outside(e: PointerEvent) { if (!root.current?.contains(e.target as Node)) setFilterOpen(false); }
    document.addEventListener("pointerdown",outside); return () => document.removeEventListener("pointerdown",outside);
  }, []);
  const selectedSpecies = props.species.find(s => s.id === props.speciesId);
  const count = props.categories.length + props.environment.length;
  const hasFilters = Boolean(count || props.speciesId || props.query);
  function close() { setFilterOpen(false); filterButton.current?.focus({ preventScroll: true }); }
  return <div ref={toolbarRoot} className="atlas-toolbar">
    <div className={"atlas-control-row" + (hasFilters ? " has-applied-filters" : "")}>
      <button ref={searchButton} type="button" className="mobile-map-search-button" aria-label="Search the map" title="Search" aria-expanded={searchOpen} aria-controls={searchId} onClick={() => {setSearchOpen(!searchOpen);setFilterOpen(false);}}><Search size={20} aria-hidden="true" /></button>
      <div ref={node => { if (node) node.inert = mobile && !searchOpen; }} id={searchId} className="map-search-panel" data-open={searchOpen} data-kind={searchKind} onKeyDown={event => { if(event.key === "Escape") {event.stopPropagation();closeSearch();} }}>
        <header className="mobile-search-heading"><h2>Search the map</h2><button type="button" aria-label="Close search" onClick={closeSearch}><X size={19}/></button></header>
        <div className="mobile-search-modes" aria-label="Search type">
          <button type="button" aria-pressed={searchKind === "place"} onClick={() => setSearchKind("place")}><MapPin size={17}/>County or ZIP</button>
          <button type="button" aria-pressed={searchKind === "species"} onClick={() => setSearchKind("species")}><Sprout size={17}/>Species</button>
        </div>
        <div className="map-search-place"><SearchField kind="place" value={placeSearch} results={placeResults} onChange={setPlaceSearch} onChoose={id => chooseSearch(() => props.onCountySelect(id))} onSubmit={zip => chooseSearch(() => props.onZipSearch(zip))} busy={props.isSearching} /></div>
        <div className="map-search-species"><SearchField kind="species" value={speciesSearch} results={speciesResults} onChange={setSpeciesSearch} onChoose={id => chooseSearch(() => props.onSpeciesSelect(id))} onSubmit={value => chooseSearch(() => props.onQueryChange(value))} /></div>
      </div>
      <div className="desktop-state-picker"><StatePicker value={props.stateCode} onChange={props.onStateChange} /></div>
      <div className="filter-cluster">
      <div ref={root} className="filter-control" onKeyDown={e => { if(e.key === "Escape") {e.stopPropagation();close();} }}>
        <button ref={filterButton} type="button" aria-label="Filters" className="filter-trigger glass-panel" aria-expanded={filterOpen} aria-controls={filtersId} onClick={() => { if (!filterOpen) {setDraftCategories(props.categories);setDraftEnvironment(props.environment);setDraftState(props.stateCode);} setSearchOpen(false);setFilterOpen(!filterOpen); }}><SlidersHorizontal size={17} /><span>Filters</span>{count > 0 && <b>{count}</b>}{props.stateCode && <span className="mobile-state-indicator">{props.stateCode}</span>}<ChevronDown size={14} /></button>
        <section ref={node => { if (node) node.inert = !filterOpen; }} id={filtersId} className="atlas-filter-panel" data-open={filterOpen} aria-hidden={!filterOpen} aria-label="Map filters">
          <header><h2>What would you like to see?</h2><button type="button" aria-label="Close filters" onClick={close}><X size={19} /></button></header>
          <div className="mobile-state-filter"><p>State</p><StatePicker value={draftState} onChange={setDraftState}/></div>
          {(selectedSpecies || props.query) && <div className="mobile-selected-search"><span>{selectedSpecies?.commonName ?? props.query}</span><button type="button" aria-label="Remove species search" onClick={() => {props.onSpeciesSelect(null);props.onQueryChange("");}}><X size={16}/></button></div>}
          <fieldset><legend>Species groups</legend><div className="filter-options">{categoryOrder.map(value => CATEGORY_OPTIONS.find(option => option.value === value)!).map(option => {const checked=draftCategories.includes(option.value); return <button key={option.value} type="button" className={"filter-option category-" + option.value} aria-pressed={checked} onClick={() => setDraftCategories(checked ? draftCategories.filter(c=>c!==option.value) : [...draftCategories,option.value])}><NatureIcon kind={CATEGORY_NATURE[option.value]} width={26} height={26}/><span>{option.label}</span></button>;})}</div></fieldset>
          <fieldset className="map-environments"><legend>Environments <small role="status">{draftEnvironment.length ? `${draftEnvironment.length} selected` : "All selected"}</small></legend><div className="filter-options environment-options">{ENVIRONMENT_OPTIONS.map(option => {const value=option.value;const checked=value ? draftEnvironment.includes(value) : !draftEnvironment.length;return <button key={value ?? "all"} type="button" className="filter-option" aria-label={value ? option.label : "All environments"} aria-pressed={checked} onClick={() => setDraftEnvironment(current => value ? toggleEnvironment(current, value) : [])}>{value ? <EnvironmentIcon kind={value} width={20} height={20}/> : checked ? <Check size={20} aria-hidden="true"/> : <Globe2 size={20} aria-hidden="true"/>}<span>{value ? option.label : "All"}</span></button>;})}</div></fieldset>
          <footer><button type="button" className="filter-clear-button" onClick={() => {setDraftCategories([]);setDraftEnvironment([]);setDraftState(null);props.onClearFilters();close();}}>Clear filters</button><button type="button" className="primary-button" onClick={() => {props.onApplyFilters(draftCategories,draftEnvironment,draftState);close();}}>Apply filters <ArrowRight size={16}/></button></footer>
        </section>
      </div>
    {hasFilters && <div className="atlas-filter-row" aria-label="Applied map filters"><div className="applied-filter-chips">
      {props.categories.map(category => <button key={category} className={"filter-chip category-" + category} onClick={() => props.onCategoryToggle(category)} aria-label={"Remove " + CATEGORY_OPTIONS.find(c=>c.value===category)?.label + " filter"}><span>{CATEGORY_OPTIONS.find(c=>c.value===category)?.label}</span><X size={13}/></button>)}
      {props.environment.map(value => <button key={value} className="filter-chip" onClick={()=>props.onEnvironmentChange(props.environment.filter(item => item !== value))} aria-label={"Remove " + ENVIRONMENT_OPTIONS.find(e=>e.value===value)?.label + " environment filter"}><span>{ENVIRONMENT_OPTIONS.find(e=>e.value===value)?.label}</span><X size={13}/></button>)}
      {selectedSpecies && <button className="filter-chip" onClick={()=>props.onSpeciesSelect(null)} aria-label="Remove species filter"><span>{selectedSpecies.commonName}</span><X size={13}/></button>}
      {props.query && <button className="filter-chip" onClick={()=>props.onQueryChange("")} aria-label="Remove search filter"><span>{props.query}</span><X size={13}/></button>}
      </div><button className="clear-all-filters" type="button" onClick={props.onClearFilters} aria-label="Clear all filters" title="Clear all filters"><X size={16}/></button>
    </div>}
      </div>
    </div>

    {props.zipStatus && <p className="atlas-search-status" role="status">{props.zipStatus}</p>}
  </div>;
}
