"use client";
import Image from "next/image";
import Link from "next/link";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";

export function SpeciesSourcesNote() {
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => { if (disclosure.current) disclosure.current.inert = !open; }, [open]);
  const id = useId();
  const disclosure = useRef<HTMLDivElement>(null);
  return <section className="species-sources-note">
    <button type="button" className="species-sources-trigger" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
      <span>Where does this information come from?</span><ChevronDown size={16} aria-hidden="true"/>
    </button>
    <div id={id} className="species-sources-body" data-open={open} aria-hidden={!open} ref={disclosure}>
      <div><div className="species-sources-copy">
        <div className="species-source-row">
          <p>We bring together published research and observations from public agencies, universities, and scientific collections. We draw on dozens of sources, including <span className="source-example"><Image width={22} height={22} unoptimized src="/source-logos/usfs.svg" alt="" />the U.S. Forest Service</span> and <span className="source-example"><Image width={22} height={22} unoptimized src="/source-logos/harvard.png" alt="" />Harvard’s Museum of Comparative Zoology</span>.</p>
          <Link href="/data-sources">Data sources <ArrowRight size={15} aria-hidden="true"/></Link>
        </div>
        <div className="species-source-row">
          <p>Each profile links to the sources behind its description, identification tips, and guidance. For county findings, we check the species name, place, and date so you can see where and when it was reported.</p>
          <Link href="/approach">Our approach <ArrowRight size={15} aria-hidden="true"/></Link>
        </div>
        <div className="species-source-row">
          <p>If a county has no matching record, the species may still live there. It may have gone unreported, or we may still be reviewing records for that area.</p>
          <Link href="/research">Research progress <ArrowRight size={15} aria-hidden="true"/></Link>
        </div>
      </div></div>
    </div>
  </section>;
}
