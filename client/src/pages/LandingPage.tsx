import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Cube, ShareNetwork, Coins, SignOut } from 'phosphor-react';
import { Reveal, Counter } from '../lib/reveal';
import { Wordmark, LogoMark } from '../components/brand/Logo';
import { HeroSchematic } from '../components/brand/Illustrations';
import { ThemeToggle } from '../components/ThemeToggle';
import { useAuth } from '../hooks/useAuth';

/* ------------------------------------------------------------------ */
/*  Navigation                                                         */
/* ------------------------------------------------------------------ */

const Nav: React.FC = () => {
  const [scrolled, setScrolled] = useState(false);
  const { user, loading, logout } = useAuth();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={`fixed top-0 inset-x-0 z-50 transition-all duration-500 ease-out-expo ${
        scrolled
          ? 'bg-paper/85 backdrop-blur-md border-b border-line py-3'
          : 'bg-transparent border-b border-transparent py-5'
      }`}
    >
      <div className="max-w-7xl mx-auto px-6 lg:px-10 flex items-center justify-between">
        <Wordmark />
        <nav className="hidden md:flex items-center gap-10">
          {[
            ['Principles', '#principles'],
            ['Method', '#method'],
            ['Numbers', '#numbers'],
          ].map(([label, href]) => (
            <a key={href} href={href} className="link-ink text-sm">
              {label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-4">
          <ThemeToggle />
          {/* Wait for the auth check before committing to a CTA to avoid a flash */}
          {loading ? (
            <span className="h-10 w-28 rounded-xl bg-ink/5 animate-pulse" aria-hidden />
          ) : user ? (
            <>
              <span className="hidden sm:inline-flex items-center gap-2 text-sm text-ink-soft">
                <span className="w-2 h-2 rounded-full bg-success inline-block" />
                <span className="font-medium text-ink truncate max-w-[140px]">
                  {user.name || user.email}
                </span>
              </span>
              <button
                onClick={() => logout()}
                className="hidden sm:inline-flex p-2 rounded-lg text-muted border-2 border-transparent hover:text-danger hover:border-danger/25 hover:bg-danger/5 transition-all duration-200"
                title="Log out"
                aria-label="Log out"
              >
                <SignOut size={16} weight="bold" />
              </button>
              <Link to="/canvas" className="btn-press-accent text-sm px-5 py-2.5 rounded-xl group">
                Open the canvas
                <ArrowRight size={16} weight="bold" className="arrow-slide" />
              </Link>
            </>
          ) : (
            <>
              <Link to="/login" className="link-ink text-sm hidden sm:inline-block">
                Sign in
              </Link>
              <Link
                to="/register"
                className="btn-press-accent text-sm px-5 py-2.5 rounded-xl group"
              >
                Start free
                <ArrowRight size={16} weight="bold" className="arrow-slide" />
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
};

/* ------------------------------------------------------------------ */
/*  Hero                                                               */
/* ------------------------------------------------------------------ */

const Hero: React.FC = () => {
  const { user } = useAuth();
  return (
  <section className="relative pt-40 pb-24 lg:pt-48 lg:pb-32 overflow-hidden">
    <div className="max-w-7xl mx-auto px-6 lg:px-10 grid lg:grid-cols-[1.05fr_1fr] gap-16 lg:gap-10 items-center">
      <div>
        <Reveal>
          <p className="tag-mono cursor-blink mb-8">A studio for system design</p>
        </Reveal>
        <Reveal delay={100}>
          <h1 className="font-display text-[clamp(3rem,7vw,5.5rem)] leading-[0.98] tracking-tight text-ink">
            The drafting table for{' '}
            <em className="relative whitespace-nowrap">
              distributed
              <svg
                viewBox="0 0 300 14"
                className="absolute -bottom-2 left-0 w-full text-accent"
                fill="none"
                aria-hidden
              >
                <path
                  d="M4 9 C 60 3, 150 12, 296 6"
                  stroke="currentColor"
                  strokeWidth={4}
                  strokeLinecap="round"
                  className="draw-path draw-now"
                  style={{ ['--draw-delay' as string]: '900ms' }}
                />
              </svg>
            </em>{' '}
            systems.
          </h1>
        </Reveal>
        <Reveal delay={220}>
          <p className="mt-8 max-w-md text-lg text-ink-soft leading-relaxed">
            Sketch architectures, wire the protocols, stress-test the request path — and read the
            monthly bill before you write a line of infra.
          </p>
        </Reveal>
        <Reveal delay={340}>
          <div className="mt-10 flex flex-wrap items-center gap-5">
            {user ? (
              <Link to="/canvas" className="btn-press-accent group text-base px-7 py-4 rounded-2xl">
                Open the canvas
                <ArrowRight size={18} weight="bold" className="arrow-slide" />
              </Link>
            ) : (
              <>
                <Link
                  to="/register"
                  className="btn-press-accent group text-base px-7 py-4 rounded-2xl"
                >
                  Start designing — free
                  <ArrowRight size={18} weight="bold" className="arrow-slide" />
                </Link>
                <Link to="/login" className="btn-ghost text-base px-7 py-4 rounded-2xl">
                  Sign in
                </Link>
              </>
            )}
          </div>
        </Reveal>
        <Reveal delay={460}>
          <p className="mt-10 font-mono text-[11px] tracking-[0.16em] uppercase text-muted">
            No credit card&ensp;·&ensp;10 primitives&ensp;·&ensp;Live cost estimates
          </p>
        </Reveal>
      </div>

      {/* Illustration + floating instrument chips */}
      <Reveal delay={250} variant="scale" className="relative">
        <div className="relative text-ink">
          <HeroSchematic className="w-full h-auto" />

          <div className="absolute -top-2 right-4 lg:right-0 animate-float">
            <div className="bg-card border-2 border-ink rounded-xl shadow-press-sm px-4 py-2.5">
              <p className="tag-mono !text-[9px] !text-muted">Est. monthly</p>
              <p className="font-mono font-medium text-lg text-ink leading-tight">
                $412<span className="text-muted text-xs">/mo</span>
              </p>
            </div>
          </div>

          <div className="absolute bottom-14 -left-2 lg:-left-6 animate-float-late">
            <div className="bg-ink text-paper rounded-xl shadow-press-accent-sm px-4 py-2.5 flex items-center gap-2.5">
              <span className="w-2 h-2 rounded-full bg-success inline-block animate-blink" />
              <p className="font-mono text-[11px] tracking-[0.14em] uppercase">Health: optimal</p>
            </div>
          </div>
        </div>
      </Reveal>
    </div>
  </section>
  );
};

/* ------------------------------------------------------------------ */
/*  Marquee                                                            */
/* ------------------------------------------------------------------ */

const MARQUEE_ITEMS = [
  'Client',
  'CDN',
  'Load balancer',
  'API gateway',
  'Service',
  'Cache',
  'Database',
  'Object storage',
  'Queue',
  'Worker',
];

const Marquee: React.FC = () => (
  <div className="border-y-2 border-ink bg-panel py-5 overflow-hidden select-none">
    <div className="marquee-track items-center">
      {[0, 1].map((half) => (
        <div key={half} className="flex items-center shrink-0" aria-hidden={half === 1}>
          {MARQUEE_ITEMS.map((item) => (
            <span key={`${half}-${item}`} className="flex items-center">
              <span className="font-mono uppercase tracking-[0.22em] text-sm text-ink px-8">
                {item}
              </span>
              <LogoMark size={16} className="mx-1" />
            </span>
          ))}
        </div>
      ))}
    </div>
  </div>
);

/* ------------------------------------------------------------------ */
/*  Principles                                                         */
/* ------------------------------------------------------------------ */

const PRINCIPLES = [
  {
    icon: Cube,
    num: '01',
    title: 'Compose',
    body: 'Ten opinionated primitives — clients, balancers, services, stores, queues — each with real configuration, not clip-art.',
  },
  {
    icon: ShareNetwork,
    num: '02',
    title: 'Interrogate',
    body: 'Sixteen validation rules read your diagram like a staff engineer: single points of failure, missing caches, unbounded fan-out.',
  },
  {
    icon: Coins,
    num: '03',
    title: 'Price',
    body: 'Every knob feeds a live cost model. Watch the monthly estimate move as you resize instances or shed a region.',
  },
];

const Principles: React.FC = () => (
  <section id="principles" className="py-28 lg:py-36">
    <div className="max-w-7xl mx-auto px-6 lg:px-10">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-16">
        <div>
          <Reveal>
            <p className="tag-mono mb-5">01 — Principles</p>
          </Reveal>
          <Reveal delay={100}>
            <h2 className="font-display text-[clamp(2.4rem,5vw,4rem)] leading-[1.02] text-ink">
              Minimal by discipline,
              <br />
              <em>honest</em> by design.
            </h2>
          </Reveal>
        </div>
        <Reveal delay={200}>
          <p className="max-w-xs text-ink-soft leading-relaxed">
            A whiteboard flatters every architecture. A drafting table makes it answer questions.
          </p>
        </Reveal>
      </div>

      <div className="grid md:grid-cols-3 gap-6">
        {PRINCIPLES.map((p, i) => (
          <Reveal key={p.num} delay={i * 140}>
            <article className="group h-full bg-card border-2 border-ink/15 rounded-2xl p-8 transition-all duration-300 ease-out-expo hover:border-ink hover:shadow-press hover:-translate-x-1 hover:-translate-y-1 cursor-default">
              <div className="flex items-start justify-between mb-14">
                <span className="inline-flex items-center justify-center w-12 h-12 rounded-xl border-2 border-ink bg-paper text-ink transition-colors duration-300 group-hover:bg-accent group-hover:text-paper group-hover:border-ink">
                  <p.icon size={22} weight="regular" />
                </span>
                <span className="font-display text-4xl text-faint transition-colors duration-300 group-hover:text-accent">
                  {p.num}
                </span>
              </div>
              <h3 className="font-sans font-bold text-2xl text-ink mb-3">{p.title}</h3>
              <p className="text-ink-soft leading-relaxed text-[15px]">{p.body}</p>
            </article>
          </Reveal>
        ))}
      </div>
    </div>
  </section>
);

/* ------------------------------------------------------------------ */
/*  Method — sticky heading, revealing steps                           */
/* ------------------------------------------------------------------ */

const STEPS = [
  {
    num: '01',
    title: 'Drop the primitives',
    body: 'Drag components from the palette onto the grid. Each arrives with production-shaped defaults — vCPUs, replicas, retention windows.',
  },
  {
    num: '02',
    title: 'Wire the flows',
    body: 'Connect nodes and declare each edge: HTTPS or gRPC, sync or pub/sub. The traffic model propagates downstream automatically.',
  },
  {
    num: '03',
    title: 'Simulate the path',
    body: 'Press play and watch a request travel client-to-database, hop by hop. Dead ends and orphan nodes surface immediately.',
  },
  {
    num: '04',
    title: 'Read the bill',
    body: 'The SRE panel turns DAU and payload sizes into RPS, bandwidth, storage growth — and an itemized monthly invoice.',
  },
];

const Method: React.FC = () => (
  <section id="method" className="py-28 lg:py-36 border-t border-line">
    <div className="max-w-7xl mx-auto px-6 lg:px-10 grid lg:grid-cols-[1fr_1.2fr] gap-16">
      <div className="lg:sticky lg:top-32 self-start">
        <Reveal>
          <p className="tag-mono mb-5">02 — Method</p>
        </Reveal>
        <Reveal delay={100}>
          <h2 className="font-display text-[clamp(2.4rem,5vw,4rem)] leading-[1.02] text-ink">
            Four moves from
            <br />
            sketch to <em className="text-accent">invoice</em>.
          </h2>
        </Reveal>
        <Reveal delay={200}>
          <p className="mt-8 max-w-sm text-ink-soft leading-relaxed">
            The same loop senior engineers run in design reviews — made tactile, visual, and
            repeatable.
          </p>
        </Reveal>
        <Reveal delay={300}>
          <Link to="/register" className="group inline-flex items-center gap-2 mt-10 link-ink font-semibold">
            Try the loop yourself
            <ArrowUpRight size={16} weight="bold" className="arrow-slide" />
          </Link>
        </Reveal>
      </div>

      <div>
        {STEPS.map((s, i) => (
          <Reveal key={s.num} delay={i * 80}>
            <div className="group border-t-2 border-ink/10 py-10 first:border-t-0 transition-colors duration-300 hover:border-ink/10">
              <div className="flex items-baseline gap-8">
                <span className="font-display text-3xl text-faint w-12 shrink-0 transition-all duration-300 ease-out-expo group-hover:text-accent group-hover:-translate-y-1">
                  {s.num}
                </span>
                <div>
                  <h3 className="font-sans font-bold text-xl text-ink mb-2.5">{s.title}</h3>
                  <p className="text-ink-soft leading-relaxed max-w-lg text-[15px]">{s.body}</p>
                </div>
              </div>
            </div>
          </Reveal>
        ))}
      </div>
    </div>
  </section>
);

/* ------------------------------------------------------------------ */
/*  Numbers — ink band with count-ups                                  */
/* ------------------------------------------------------------------ */

const Numbers: React.FC = () => (
  <section id="numbers" className="bg-ink text-paper py-28 lg:py-32 relative overflow-hidden">
    <div className="absolute top-10 right-10 opacity-20" aria-hidden>
      <LogoMark size={140} />
    </div>
    <div className="max-w-7xl mx-auto px-6 lg:px-10">
      <Reveal>
        <p className="tag-mono !text-paper/50 mb-5">03 — Numbers</p>
      </Reveal>
      <Reveal delay={100}>
        <h2 className="font-display text-[clamp(2.2rem,4.5vw,3.6rem)] leading-[1.05] max-w-2xl">
          “Sketch like it’s a napkin.
          <br />
          <em className="text-accent">Account</em> like it’s production.”
        </h2>
      </Reveal>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-y-14 gap-x-8 mt-20">
        {[
          { to: 10, suffix: '', label: 'System primitives' },
          { to: 40, suffix: '+', label: 'Configuration knobs' },
          { to: 16, suffix: '', label: 'Validation rules' },
          { to: 30, suffix: 's', label: 'To a first estimate' },
        ].map((stat, i) => (
          <Reveal key={stat.label} delay={i * 120}>
            <div className="border-l-2 border-accent/70 pl-6">
              <Counter
                to={stat.to}
                suffix={stat.suffix}
                className="font-display text-6xl lg:text-7xl leading-none"
              />
              <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-paper/50 mt-4">
                {stat.label}
              </p>
            </div>
          </Reveal>
        ))}
      </div>
    </div>
  </section>
);

/* ------------------------------------------------------------------ */
/*  Closing CTA + footer                                               */
/* ------------------------------------------------------------------ */

const ClosingCta: React.FC = () => {
  const { user } = useAuth();
  return (
    <section className="py-32 lg:py-44 text-center px-6">
      <Reveal>
        <p className="tag-mono mb-8">Free while in studio beta</p>
      </Reveal>
      <Reveal delay={120}>
        <h2 className="font-display text-[clamp(3rem,8vw,6.5rem)] leading-[0.98] text-ink">
          Ready to <em className="text-accent">draft</em>?
        </h2>
      </Reveal>
      <Reveal delay={260}>
        <div className="mt-12 flex justify-center">
          <Link
            to={user ? '/canvas' : '/register'}
            className="btn-press group text-lg px-10 py-5 rounded-2xl"
          >
            Open the canvas
            <ArrowRight size={20} weight="bold" className="arrow-slide" />
          </Link>
        </div>
      </Reveal>
    </section>
  );
};

const Footer: React.FC = () => (
  <footer className="border-t border-line">
    <div className="max-w-7xl mx-auto px-6 lg:px-10 py-12 flex flex-col md:flex-row items-center justify-between gap-6">
      <Wordmark size="sm" />
      <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted text-center">
        BUILT FOR ENGINEERS, BY ENGINEERS
      </p>
      <div className="flex items-center gap-8">
        <Link to="/login" className="link-ink text-sm">
          Sign in
        </Link>
        <Link to="/register" className="link-ink text-sm">
          Register
        </Link>
        <span className="font-mono text-[11px] text-muted">© 2026</span>
      </div>
    </div>
  </footer>
);

/* ------------------------------------------------------------------ */

export const LandingPage: React.FC = () => (
  <div className="min-h-screen bg-paper text-ink font-sans">
    <Nav />
    <main>
      <Hero />
      <Marquee />
      <Principles />
      <Method />
      <Numbers />
      <ClosingCta />
    </main>
    <Footer />
  </div>
);

export default LandingPage;
