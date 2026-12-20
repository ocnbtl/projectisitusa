// Only the clean, rendered public reading surface. This module never reads
// an input value, constructs a visitor identifier or initiates a request.
const profile = /^\/species\/(?!page$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function readingRoute(path:string) {
  return ["/", "/research", "/terms", "/species"].includes(path) ||
    /^\/species\/page\/(?:[2-9]|[1-9]\d+)$/.test(path) || profile.test(path);
}
const sensitive = [
  "form","input","textarea","select","[contenteditable]","[data-private]","iframe","dialog","[role=dialog]",
  "#records",".profile-evidence",".profile-map-panel",".profile-participate","#profile-correction",".profile-correction",
  ".species-search-controls",".directory-active-filters",".directory-display-controls",".directory-name-match",
  ".atlas-map",".atlas-topbar",".atlas-toolbar",".county-sheet",".atlas-notice",".atlas-data-status",".state-picker",
  ".research-page > :not(.research-heading):not(.research-tabs)",".research-heading > :not(.research-heading-copy)",
  ".research-location-controls",".research-state-control",".research-tabs","[role=listbox]"
].join(",");
export const readingBlocks = sensitive;
let retired = "";
let installed = false;
type Press = {at:number; x:number; y:number; left:number; top:number; target:Element};
const presses = new WeakMap<object, Press[]>();
const lastLayout = new WeakMap<object,string>();
export function watchReading(stop:()=>void, active:()=>object|undefined) {
  if (installed) return;
  installed = true;
  const retire = (event: Event) => {
    if (!readingRoute(location.pathname)) return;
    const target = event.target;
    if (!(target instanceof Element) || !target.closest(sensitive)) return;
    retired = location.pathname;
    stop();
  };
  for (const type of ["focusin","pointerdown","mousedown","touchstart","keydown","beforeinput","input","change","click","submit","wheel"]) {
    window.addEventListener(type, retire, {capture:true,passive:true});
  }
  window.addEventListener("click", event=>{
    if (!event.isTrusted || !event.detail || shell() || !readingRoute(location.pathname) ||
        !(event.target instanceof Element) || event.target.closest(sensitive)) return;
    const target=event.target.closest(controls);
    if (!target || document.elementFromPoint(event.clientX,event.clientY)?.closest(controls)!==target) return;
    const scope=active();
    if(!scope)return;
    const entries=presses.get(scope)||[];
    entries.push({at:Date.now(),x:event.clientX,y:event.clientY,top:scrollY,left:scrollX,target});
    presses.set(scope,entries.slice(-8));
  },true);
}
// The hydrated atlas mounts both search boxes even when their panels are
// closed. Only the untouched pair qualifies. Neither picker enters a frame.
function closedPickers(main: HTMLElement) {
  const pickers = main.querySelectorAll(".state-picker");
  if (pickers.length !== 2) return false;
  for (const wrapper of [".desktop-state-picker", ".mobile-state-filter"]) {
    const picker = main.querySelector(wrapper + " > .state-picker");
    if (!picker || picker.matches(":focus-within") || picker.querySelectorAll("input").length !== 1) return false;
    const trigger = picker.querySelector(':scope > button.state-picker-trigger[aria-expanded="false"][aria-label="Focus on a state: All states"]');
    const input = picker.querySelector(':scope > .state-picker-popover[data-open="false"][aria-hidden="true"][inert] > label > input:not([type])[role="combobox"][aria-expanded="false"][aria-label="Find a state"][placeholder="Find a state"]:placeholder-shown');
    if (!trigger?.getAttribute("aria-controls") || input?.getAttribute("aria-controls") !== trigger.getAttribute("aria-controls")) return false;
  }
  return true;
}
export function readingSurface(path:string) {
  if (retired === path || location.origin !== "https://isitusa.com") return false;
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (canonical?.href !== location.href || document.querySelectorAll('link[rel="canonical"]').length !== 1 ||
      document.querySelector("main.not-found-page,main [data-private],main [contenteditable],main textarea,main iframe,dialog[open],[role=dialog],.directory-active-filters,.directory-name-match,.county-sheet,.atlas.has-state,.atlas.has-county")) return false;
  const main = document.querySelector<HTMLElement>("main#main-content");
  if (document.querySelectorAll("main").length > 1 || document.activeElement?.closest(sensitive)) return false;
  if (path === "/") {
    // The atlas streams in after the header. All map, toolbar and data
    // descendants are blocked from the initial snapshot and from deltas.
    return (!main || main.matches(".atlas,.atlas-loading,main:not([class])")) &&
      !document.querySelector('.atlas-control-row.has-applied-filters,.atlas-filter-panel[data-open="true"],.mobile-map-search-button[aria-expanded="true"],.atlas-search [aria-expanded="true"]') &&
      (!document.querySelector("main .state-picker") || (!!main && main.matches(".atlas") && closedPickers(main))) &&
      !document.querySelector('main form:not(.atlas-search[role=search]),main input:not(.atlas-search input, .atlas .state-picker input),main select,main input:not(:placeholder-shown)');
  }
  if (!main || main.querySelector("form")) return false;
  if (path === "/research") return main.matches(".research-page") && !!main.querySelector(".research-heading");
  if (path === "/terms") return main.querySelector("h1")?.textContent?.trim()==="Supporting ISITUSA." && !main.querySelector("input, select");
  if (profile.test(path)) return main.matches(".species-profile") && main.dataset.profilePath===path &&
    !!main.dataset.speciesId && !main.querySelector("input,select:not(.profile-evidence select)");
  return main.matches(".species-page") && !!main.querySelector(".species-directory") &&
    !main.querySelector('input:not(.species-search-controls input[type=search]),select,input:not(:placeholder-shown)');
}

// Reconstruct only stationary public landmarks. Never forward the source
// document, its mutations, link URLs, app state or arbitrary CSS/text.
type Dict = Record<string,unknown>;
type Frame = {type:number;timestamp:number;data:Dict};
const slots = [
  [".site-header","Navigation","bar"],[".site-header .site-brand","ISITUSA","brand"],
  [".site-header nav a[href='/']","Map","nav"],[".site-header nav a[href='/species']","Species","nav"],
  [".site-header nav a[href='/research']","Research","nav"],[".site-header nav a[href='/about']","About","nav"],
  [".site-header nav a[href='/support']","Support","nav"],[".site-header button","Menu","nav"]
] as const;
const reading = [
  [".profile-back-nav","Species navigation","nav"],[".profile-title","Species profile","title"],
  [".profile-scientific-name","Scientific name","text"],[".profile-description","Overview","text"],
  [".profile-section-nav","On this page","nav"],[".profile-gallery-window","Photograph","photo"],
  [".profile-gallery-toolbar","Gallery controls","nav"],[".profile-taxonomy-heading","Taxonomy","text"],
  [".directory-hero h1","Explore species","title"],[".directory-intro-copy p","Directory introduction","text"],
  [".directory-results-heading h2","Species","title"],[".directory-card","", "card"],
  [".directory-card-photo","Photo","photo"],[".directory-card-names","Species name","text"],
  [".directory-summary","Description","text"],[".directory-profile-action","View profile","nav"],
  [".directory-pagination","More species","nav"]
] as const;
const terms = [["main h1","Supporting ISITUSA","title"],["main h2","Terms","title"],["main p","","text"]] as const;
const heading = [[".atlas-intro h1","Find invasive species near you","title"],
  [".research-heading-copy h1","Explore the research","title"]] as const;
const shell = () => location.pathname==="/" || location.pathname==="/research";
const paint = {
  bar:"background:#fcfcf7;border:1px solid #dce1d9;border-radius:25px;z-index:5",
  brand:"font:bold 16px Georgia;color:#1c513b;z-index:6",
  nav:"background:#e2ede4;color:#215240;border-radius:8px;z-index:6",
  title:"font:bold 20px Georgia;color:#153a2f",
  card:"background:#fafbf7;border:1px solid #dbe4db;border-radius:12px",
  text:"background:repeating-linear-gradient(transparent 0 12px,#e2e8df 12px 16px,transparent 16px 22px);color:#385044",
  photo:"background:#d6e3d9;color:#435d50;border-radius:9px"
};
function layoutFrame() {
  const nodes:Dict[]=[];
  const absolute = !shell();
  const maxY = document.querySelector("main.species-profile #records")?.getBoundingClientRect().top ?? Infinity;
  let height=innerHeight;
  const parts = [...slots,...(absolute ? location.pathname==="/terms" ? terms : reading : heading)];
  for (const [slot,[selector,label,kind]] of parts.entries()) {
    let index=0;
    for (const el of Array.from(document.querySelectorAll(selector)).slice(0,24)) {
      const id=10+slot*50+index++*2;
      if (el.closest(sensitive) || el.closest("[hidden],[inert]")) continue;
      const rect=el.getBoundingClientRect(), header=!!el.closest(".site-header");
      if (!rect.width || !rect.height || rect.width>10000 || rect.height>4000 ||
          (!header && rect.bottom>maxY) || getComputedStyle(el).visibility!=="visible") continue;
      const left=rect.left+(header?0:scrollX),top=rect.top+(header?0:scrollY);
      if (!header) height=Math.max(height,top+rect.height+32);
      const style="position:"+(header?"fixed":"absolute")+";left:"+left+"px;top:"+top+"px;width:"+rect.width+"px;height:"+rect.height+
        "px;display:flex;align-items:center;justify-content:center;box-sizing:border-box;white-space:nowrap;overflow:hidden;"+paint[kind];
      nodes.push({type:2,id,tagName:"div",attributes:{class:"reading-"+kind,style},
        childNodes:label?[{type:3,id:id+1,textContent:label}]:[]});
    }
  }
  const canScroll=absolute && maxY>=innerHeight;
  const style="margin:0;background:#f5f6f1;color:#21483b;font:13px Arial;position:relative;min-height:"+Math.ceil(height)+"px";
  const node={type:0,id:1,childNodes:[{type:1,id:2,name:"html",publicId:"",systemId:""},
    {type:2,id:3,tagName:"html",attributes:{},childNodes:[
      {type:2,id:4,tagName:"head",attributes:{},childNodes:[]},
      {type:2,id:5,tagName:"body",attributes:{style},childNodes:nodes}
    ]}]};
  return {node,initialOffset:{top:canScroll?scrollY:0,left:canScroll?scrollX:0}};
}
const controls=".directory-profile-action,.directory-card-photo,.directory-card-names a,.directory-pagination a,.profile-gallery-toolbar button,.profile-back-nav a,.profile-section-nav a";
function coordinate(value:unknown) {
  if(typeof value!=="number" || !Number.isFinite(value) || value<0 || value>1000000)throw Error("Invalid position");
  return value;
}
export function readingFrames(frames:Frame[], scope:object) {
  try {
    const output:Frame[]=[];
    let refresh:Frame|undefined;
    for(const {type,timestamp,data} of frames){
      if (type===4) output.push({type,timestamp,data:{href:location.href,width:innerWidth,height:innerHeight}});
      if (type===2) {
        const data=layoutFrame();
        lastLayout.set(scope,JSON.stringify(data.node));
        output.push({type,timestamp,data});
        refresh=undefined;
      }
      if (type!==3) continue;
      if (data.source===4 || data.source===0) {
        if(data.source===4)output.push({type,timestamp,data:{source:4,width:innerWidth,height:innerHeight}});
        refresh={type:2,timestamp,data:{}};
      }
      if(shell()) continue;
      if(data.source===3 && data.id===1) {
        const x=coordinate(data.x),y=coordinate(data.y);
        const area=document.querySelector("main.species-profile #records");
        if (area && y+innerHeight>area.getBoundingClientRect().top+scrollY) continue;
        output.push({type,timestamp,data:{source:3,id:1,x,y}});
      }
      if(data.source===2 && data.type===2){
        const x=coordinate(data.x), y=coordinate(data.y);
        const target=document.elementFromPoint(x,y);
        const entries=presses.get(scope);
        const i=entries?.findIndex(p=>Math.abs(p.at-timestamp)<=80 && p.x===x && p.y===y &&
          p.top===scrollY && p.left===scrollX && p.target.isConnected && p.target===target?.closest(controls));
        if(i!==undefined && i>=0 && target && !target.closest(sensitive)) {
          entries?.splice(i,1);
          output.push({type,timestamp,data:{source:2,type:2,id:5,x,y}});
        }
      }
    }
    if(refresh) {
      const data=layoutFrame(), key=JSON.stringify(data.node);
      if(key!==lastLayout.get(scope)){
        refresh.data=data;
        lastLayout.set(scope,key);
        output.push(refresh);
        output.sort((a,b)=>a.timestamp-b.timestamp);
      }
    }
    return output.length?output:undefined;
  }catch{return;}
}
