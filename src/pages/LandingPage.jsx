import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Phone, Store } from 'lucide-react';

function Ribbon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 720 500" className="w-full drop-shadow-[0_15px_42px_#10b98155]">
      <defs>
        <linearGradient id="silk" x2=".35" y2="1">
          <stop stopColor="#effff8" />
          <stop offset=".3" stopColor="#72ffbf" />
          <stop offset="1" stopColor="#059669" stopOpacity=".13" />
        </linearGradient>
        <linearGradient id="fold" x2="1" y2=".25">
          <stop stopColor="#063746" />
          <stop offset="1" stopColor="#4af4b4" stopOpacity=".7" />
        </linearGradient>
      </defs>
      <g stroke="#adffdf" strokeOpacity=".65" strokeLinejoin="round">
        <path fill="url(#fold)" d="M185 258L390 336 310 435 105 360Z M405 156L578 212 512 324 337 270Z"/>
        <path fill="url(#silk)" d="M0 490L105 360 185 258 310 235 215 373Z M215 373L337 270 405 156 514 129 390 336 310 435Z M390 336L512 184 578 76 700 18 578 212 512 324Z"/>
      </g>
    </svg>
  );
}

export default function LandingPage() {
  return (
    <main className="h-[100dvh] overflow-y-auto bg-[#08172b] text-white">
      <header className="bg-white text-slate-950">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 md:px-12">
          <div className="flex items-center gap-2 font-extrabold tracking-tight sm:text-xl">
            <Store className="rounded-xl bg-emerald-200 p-2" size={40} /> NM MART
          </div>
          <a href="tel:+918282827240" aria-label="Call NM MART at 82828 27240"
            className="flex items-center gap-2 rounded-full border border-slate-200 px-4 py-3 text-sm font-semibold hover:bg-emerald-50">
            <Phone size={16} /> 82828 27240
          </a>
        </div>
      </header>
      <div className="mx-auto grid min-h-[calc(100dvh-86px)] max-w-7xl items-center bg-[radial-gradient(ellipse_at_85%_65%,#104344,transparent_50%)] px-6 py-10 md:px-12 lg:grid-cols-2">
        <div>
          <p className="mb-6 text-xs font-bold uppercase tracking-[.22em] text-emerald-200">Retail management</p>
          <h1 className="text-[clamp(2.65rem,5.3vw,5rem)] font-extrabold leading-[1.08] tracking-[-.05em]">
            Your store.<br /><span className="text-emerald-300">One dashboard.</span>
          </h1>
          <p className="my-7 max-w-md leading-relaxed text-slate-300 sm:text-lg">
            Check today’s sales, track orders and see which products need restocking.
          </p>
          <Link to="/login" className="inline-flex items-center gap-5 rounded-full bg-emerald-300 px-6 py-4 font-bold text-slate-950 transition hover:bg-emerald-200">
            Enter Admin Panel <ArrowUpRight size={20} />
          </Link>
        </div>
        <div className="mx-auto w-full max-w-xl"><Ribbon /></div>
      </div>
    </main>
  );
}
