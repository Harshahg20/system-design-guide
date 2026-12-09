import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

export interface LabDef {
  id: string;
  title: string;
  blurb: string;
  /** palette scope (see palettes.json "modules") */
  module: string;
  /** docs the lab relates to */
  related: string[];
  tag: string;
  Component: LazyExoticComponent<ComponentType>;
}

export const labs: LabDef[] = [
  { id: 'estimation', title: 'Capacity Estimator', blurb: 'Turn DAU and payload size into QPS, storage, bandwidth and cache size.', module: 'HLD/01-foundations', related: ['HLD/01-foundations/05-back-of-envelope-estimation'], tag: 'Estimation', Component: lazy(() => import('./estimation')) },
  { id: 'availability', title: 'Availability Calculator', blurb: 'Nines, downtime budgets, and serial vs parallel component maths.', module: 'HLD/02-cap-consistency-availability', related: ['HLD/02-cap-consistency-availability/05-availability-in-numbers'], tag: 'Reliability', Component: lazy(() => import('./availability')) },
  { id: 'quorum', title: 'Quorum Explorer', blurb: 'Flip R, W and N; see which replicas answer and when reads go stale.', module: 'HLD/02-cap-consistency-availability', related: ['HLD/02-cap-consistency-availability/03-consistency-patterns'], tag: 'Consistency', Component: lazy(() => import('./quorum')) },
  { id: 'load-balancer', title: 'Load Balancer Simulator', blurb: 'Round robin, least connections, hashing and power-of-two choices under load.', module: 'HLD/04-load-balancing-and-app-layer', related: ['HLD/04-load-balancing-and-app-layer/02-load-balancing-algorithms'], tag: 'Scaling', Component: lazy(() => import('./load-balancer')) },
  { id: 'consistent-hashing', title: 'Consistent Hashing Ring', blurb: 'Add and remove nodes; watch how few keys move compared with modulo hashing.', module: 'HLD/05-databases', related: ['HLD/05-databases/04-sharding-and-partitioning'], tag: 'Sharding', Component: lazy(() => import('./consistent-hashing')) },
  { id: 'cache-simulator', title: 'Cache Eviction Simulator', blurb: 'Compare LRU, LFU and FIFO hit ratios on different access patterns.', module: 'HLD/06-caching', related: ['HLD/06-caching/03-eviction-and-invalidation'], tag: 'Caching', Component: lazy(() => import('./cache-simulator')) },
  { id: 'rate-limiter', title: 'Rate Limiter Playground', blurb: 'Token bucket, fixed window and sliding window against bursty traffic.', module: 'HLD/13-case-studies', related: ['HLD/13-case-studies/03-rate-limiter'], tag: 'Traffic control', Component: lazy(() => import('./rate-limiter')) },
  { id: 'circuit-breaker', title: 'Circuit Breaker Simulator', blurb: 'Closed, open and half-open states against a flaky dependency.', module: 'HLD/11-reliability-resiliency-security', related: ['HLD/11-reliability-resiliency-security/02-resiliency-patterns'], tag: 'Resiliency', Component: lazy(() => import('./circuit-breaker')) },
  { id: 'bloom-filter', title: 'Bloom Filter Lab', blurb: 'Insert and query keys; tune m and k and watch the false-positive rate.', module: 'HLD/12-distributed-systems-advanced', related: ['HLD/12-distributed-systems-advanced/04-probabilistic-data-structures'], tag: 'Data structures', Component: lazy(() => import('./bloom-filter')) },
];

export const getLab = (id: string) => labs.find((l) => l.id === id);
