import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CloudArrowDown,
  GitFork,
  Funnel,
  Cube,
  Lightning,
  Database,
  HardDrive,
  Queue,
  Gear,
} from 'phosphor-react';
import { Reveal } from '../lib/reveal';
import { Wordmark } from '../components/brand/Logo';
import { ThemeToggle } from '../components/ThemeToggle';
import { PRICING, HOURS_PER_MONTH } from '../constants/pricing';

/* ------------------------------------------------------------------ */
/*  Rate card behind every live estimate — derived from PRICING so the */
/*  documentation can never drift out of sync with the cost model.     */
/* ------------------------------------------------------------------ */

const usd = (n: number, d = 2) =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;

// Derived monthly rates.
const LB_BASE_L7 = PRICING.lbHourly.L7 * HOURS_PER_MONTH;
const LB_LCU_MONTH = PRICING.lbPerLCUHour * HOURS_PER_MONTH;

interface RateRow {
  label: string;
  value: string;
}
interface ExampleRow {
  label: string;
  value: string;
  strong?: boolean;
}
interface PricingEntry {
  icon: React.ElementType;
  name: string;
  driver: string;
  rates: RateRow[];
  example: { title: string; rows: ExampleRow[] };
}

const PRICING_DOC: PricingEntry[] = [
  {
    icon: CloudArrowDown,
    name: 'CDN',
    driver: 'Edge bandwidth served, plus origin fetches on cache misses.',
    rates: [
      { label: 'Data transfer (per edge region +4%)', value: `${usd(PRICING.cdnPerGB, 3)} / GB` },
      { label: 'Origin fetch (cache miss)', value: `${usd(PRICING.cdnOriginFetchPerGB, 3)} / GB` },
    ],
    example: {
      title: '1,000 GB served · 85% hit ratio',
      rows: [
        { label: '1,000 GB delivered', value: usd(1000 * PRICING.cdnPerGB) },
        { label: '150 GB origin fetch (15% miss)', value: usd(150 * PRICING.cdnOriginFetchPerGB) },
        { label: 'Monthly', value: usd(1000 * PRICING.cdnPerGB + 150 * PRICING.cdnOriginFetchPerGB), strong: true },
      ],
    },
  },
  {
    icon: GitFork,
    name: 'Load Balancer',
    driver: 'A flat hourly base plus capacity units for traffic and connections.',
    rates: [
      { label: 'Base — L7 (L4 is cheaper)', value: `${usd(LB_BASE_L7)} / mo` },
      { label: 'Capacity unit (per 100 rps / 3k conns)', value: `${usd(LB_LCU_MONTH)} / mo` },
    ],
    example: {
      title: 'L7 · ~500 rps (5 capacity units)',
      rows: [
        { label: 'Base', value: usd(LB_BASE_L7) },
        { label: '5 capacity units', value: usd(5 * LB_LCU_MONTH) },
        { label: 'Monthly', value: usd(LB_BASE_L7 + 5 * LB_LCU_MONTH), strong: true },
      ],
    },
  },
  {
    icon: Funnel,
    name: 'API Gateway',
    driver: 'Per-request, tiered — the first 300M/mo at full rate, 20% off beyond.',
    rates: [
      { label: 'Requests (first 300M)', value: `${usd(PRICING.gatewayPerMillionReq)} / M` },
      { label: 'Requests (300M+)', value: `${usd(PRICING.gatewayPerMillionReq * 0.8)} / M` },
      { label: 'Response cache', value: `${usd(PRICING.gatewayCachePerGBMonth)} / GB-mo` },
    ],
    example: {
      title: '100M requests / month',
      rows: [
        { label: '100M requests', value: usd(100 * PRICING.gatewayPerMillionReq) },
        { label: 'Monthly', value: usd(100 * PRICING.gatewayPerMillionReq), strong: true },
      ],
    },
  },
  {
    icon: Cube,
    name: 'Service',
    driver: 'Provisioned compute — vCPU + memory, multiplied by instance count.',
    rates: [
      { label: 'vCPU', value: `${usd(PRICING.vcpuPerMonth)} / mo` },
      { label: 'Memory', value: `${usd(PRICING.ramPerGBMonth)} / GB-mo` },
    ],
    example: {
      title: 'Medium instance — 2 vCPU · 4 GB',
      rows: [
        { label: '2 vCPU', value: usd(2 * PRICING.vcpuPerMonth) },
        { label: '4 GB memory', value: usd(4 * PRICING.ramPerGBMonth) },
        { label: 'Per instance / mo', value: usd(2 * PRICING.vcpuPerMonth + 4 * PRICING.ramPerGBMonth), strong: true },
      ],
    },
  },
  {
    icon: Lightning,
    name: 'Cache',
    driver: 'Billed on in-memory footprint; replicas multiply the RAM cost.',
    rates: [
      { label: 'Memory (Redis / Memcached)', value: `${usd(PRICING.cacheRamPerGBMonth)} / GB-mo` },
      { label: 'Each replica', value: '× RAM cost' },
    ],
    example: {
      title: '4 GB primary + 1 replica',
      rows: [
        { label: '4 GB primary', value: usd(4 * PRICING.cacheRamPerGBMonth) },
        { label: '4 GB replica', value: usd(4 * PRICING.cacheRamPerGBMonth) },
        { label: 'Monthly', value: usd(8 * PRICING.cacheRamPerGBMonth), strong: true },
      ],
    },
  },
  {
    icon: Database,
    name: 'Database',
    driver: 'Compute for the instance, plus storage that scales with capacity.',
    rates: [
      { label: 'Compute', value: `vCPU ${usd(PRICING.vcpuPerMonth)} + RAM ${usd(PRICING.ramPerGBMonth)}` },
      { label: 'Storage — SSD', value: `${usd(PRICING.storagePerGBMonth.ssd, 3)} / GB-mo` },
      { label: 'Storage — HDD / NVMe', value: `${usd(PRICING.storagePerGBMonth.hdd, 3)} / ${usd(PRICING.storagePerGBMonth.nvme, 2)}` },
      { label: 'Backups', value: `${usd(PRICING.backupPerGBMonth, 3)} / GB-mo` },
    ],
    example: {
      title: 'SSD storage, by capacity',
      rows: [
        { label: '10 GB', value: usd(10 * PRICING.storagePerGBMonth.ssd) },
        { label: '20 GB', value: usd(20 * PRICING.storagePerGBMonth.ssd) },
        { label: '100 GB', value: usd(100 * PRICING.storagePerGBMonth.ssd) },
        { label: '+ Medium compute', value: usd(2 * PRICING.vcpuPerMonth + 4 * PRICING.ramPerGBMonth), strong: true },
      ],
    },
  },
  {
    icon: HardDrive,
    name: 'Object Storage',
    driver: 'Stored volume, egress on download, and per-request charges.',
    rates: [
      { label: 'Storage', value: `${usd(PRICING.objectStoragePerGBMonth, 3)} / GB-mo` },
      { label: 'Egress (download)', value: `${usd(PRICING.egressPerGB)} / GB` },
      { label: 'Requests', value: `${usd(PRICING.objectRequestsPerMillion)} / M` },
    ],
    example: {
      title: 'Stored volume, by capacity',
      rows: [
        { label: '100 GB', value: usd(100 * PRICING.objectStoragePerGBMonth) },
        { label: '500 GB', value: usd(500 * PRICING.objectStoragePerGBMonth) },
        { label: '1,000 GB', value: usd(1000 * PRICING.objectStoragePerGBMonth), strong: true },
      ],
    },
  },
  {
    icon: Queue,
    name: 'Queue',
    driver: 'Per-message for managed queues; brokered engines add per-partition cost.',
    rates: [
      { label: 'Managed messages (SQS-style)', value: `${usd(PRICING.queuePerMillionMsg)} / M` },
      { label: 'Broker partition (Kafka / Rabbit)', value: `${usd(PRICING.queueBrokerPerPartitionMonth)} / mo` },
      { label: 'FIFO ordering', value: '+25%' },
    ],
    example: {
      title: '300M messages / month, managed',
      rows: [
        { label: '300M messages', value: usd(300 * PRICING.queuePerMillionMsg) },
        { label: 'Monthly', value: usd(300 * PRICING.queuePerMillionMsg), strong: true },
      ],
    },
  },
  {
    icon: Gear,
    name: 'Worker',
    driver: 'Compute prorated by utilization — you pay for busy time, not idle.',
    rates: [
      { label: 'vCPU', value: `${usd(PRICING.vcpuPerMonth)} / mo` },
      { label: 'Memory', value: `${usd(PRICING.ramPerGBMonth)} / GB-mo` },
      { label: 'Billed hours', value: '× utilization' },
    ],
    example: {
      title: '1 vCPU · 2 GB at 50% utilization',
      rows: [
        { label: 'Full-time rate', value: usd(PRICING.vcpuPerMonth + 2 * PRICING.ramPerGBMonth) },
        { label: '× 50% busy', value: usd((PRICING.vcpuPerMonth + 2 * PRICING.ramPerGBMonth) * 0.5), strong: true },
      ],
    },
  },
];

export const PricingPage: React.FC = () => (
  <div className="min-h-screen bg-paper text-ink font-sans">
    {/* Header */}
    <header className="sticky top-0 z-40 bg-paper/85 backdrop-blur-md border-b border-line">
      <div className="max-w-7xl mx-auto px-6 lg:px-10 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-5 min-w-0">
          <Wordmark size="sm" to="/canvas" />
          <span className="hidden sm:inline w-px h-6 bg-line" />
          <span className="hidden sm:inline font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
            Pricing reference
          </span>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <ThemeToggle variant="subtle" />
          <Link
            to="/canvas"
            className="inline-flex items-center gap-2 rounded-xl border-2 border-ink/15 px-4 py-2 text-xs font-semibold text-ink-soft hover:border-ink hover:text-ink hover:bg-card transition-all duration-200 ease-out-expo"
          >
            <ArrowLeft size={14} weight="bold" />
            Back to canvas
          </Link>
        </div>
      </div>
    </header>

    <main className="max-w-7xl mx-auto px-6 lg:px-10 py-16 lg:py-24">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-16">
        <div>
          <Reveal>
            <p className="tag-mono mb-5">Rate card</p>
          </Reveal>
          <Reveal delay={100}>
            <h1 className="font-display text-[clamp(2.4rem,5vw,4.2rem)] leading-[1.02] text-ink">
              What each primitive
              <br />
              <em className="text-accent">actually</em> costs.
            </h1>
          </Reveal>
        </div>
        <Reveal delay={200}>
          <p className="max-w-sm text-ink-soft leading-relaxed">
            The exact rate card behind every live estimate on your canvas — modeled on real AWS/GCP
            pricing. No surprises: read the meter before you draft. Rates in USD / month.
          </p>
        </Reveal>
      </div>

      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5">
        {PRICING_DOC.map((entry, i) => (
          <Reveal key={entry.name} delay={(i % 3) * 90}>
            <article className="h-full flex flex-col bg-card border-2 border-ink/15 rounded-2xl p-7 transition-colors duration-300 hover:border-ink">
              <div className="flex items-center gap-3 mb-3">
                <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl border-2 border-ink bg-paper text-ink shrink-0">
                  <entry.icon size={18} weight="regular" />
                </span>
                <h2 className="font-sans font-bold text-lg text-ink">{entry.name}</h2>
              </div>
              <p className="text-ink-soft text-[13px] leading-relaxed mb-5">{entry.driver}</p>

              <dl className="space-y-2 mb-5">
                {entry.rates.map((r) => (
                  <div key={r.label} className="flex items-baseline justify-between gap-3 text-sm">
                    <dt className="text-ink-soft">{r.label}</dt>
                    <dd className="font-mono text-ink whitespace-nowrap shrink-0">{r.value}</dd>
                  </div>
                ))}
              </dl>

              <div className="mt-auto rounded-xl border border-ink/10 bg-paper/60 p-4">
                <p className="tag-mono !text-[9px] !text-muted mb-3">{entry.example.title}</p>
                <div className="space-y-1.5">
                  {entry.example.rows.map((row) => (
                    <div
                      key={row.label}
                      className={`flex items-baseline justify-between gap-3 text-[13px] ${
                        row.strong ? 'pt-1.5 border-t border-ink/10' : ''
                      }`}
                    >
                      <span className={row.strong ? 'font-semibold text-ink' : 'text-ink-soft'}>
                        {row.label}
                      </span>
                      <span
                        className={`font-mono whitespace-nowrap shrink-0 ${
                          row.strong ? 'font-semibold text-accent' : 'text-ink'
                        }`}
                      >
                        {row.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </article>
          </Reveal>
        ))}
      </div>

      <Reveal delay={120}>
        <p className="mt-10 font-mono text-[11px] tracking-[0.14em] uppercase text-muted">
          Also metered · Inter-zone transfer {usd(PRICING.interZonePerGB)}/GB · Internet egress{' '}
          {usd(PRICING.egressPerGB)}/GB · Clients generate traffic and are never billed
        </p>
      </Reveal>
    </main>
  </div>
);

export default PricingPage;
