/*
 * The railway as a graph: every line is cut into edges (signal blocks, station tracks, branch
 * legs) joined at nodes (switches and block boundaries). Trains drive along edges and, at a
 * switch, pick one of the onward edges that a train can physically run onto.
 *
 * Safety is by reservation: a train may only enter an edge (and pass the switch before it) once
 * it owns them; it releases them when its tail has cleared. Near a switch the tracks are too
 * close for two trains, so a node is owned together with the edge behind it and kept until the
 * tail is `foul` metres past it.
 */

/** Geometry of one edge: a stretch [s0, s0 + len] of a line, optionally one lane of a zone. */
export class EdgePath {
  constructor(base, s0, len, zone = null, lane = 0) {
    this.base = base;
    this.s0 = s0;
    this.length = len;
    this.zone = zone;
    this.lane = lane;
    this.closed = false;
    this._t = { x: 0, z: 0 };
    this._a = { x: 0, z: 0 };
    this._b = { x: 0, z: 0 };
  }
  wrap(t) {
    return Math.min(this.length, Math.max(0, t));
  }
  baseS(t) {
    const s = this.s0 + this.wrap(t);
    return this.base.closed ? this.base.wrap(s) : s;
  }
  sample(t, out) {
    const s = this.baseS(t);
    this.base.sample(s, out);
    if (this.zone && this.lane) {
      this.base.tangent(s, this._t);
      const o = this.lane * this.zone.factor(s);
      out.x += this._t.z * o;
      out.z -= this._t.x * o;
    }
    return out;
  }
  tangent(t, out) {
    const a = this.sample(t - 1, this._a);
    const b = this.sample(t + 1, this._b);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    out.x = dx / l;
    out.z = dz / l;
    return out;
  }
}

const SWITCH_FOUL = 32;

export function buildGraph(lines, junctions) {
  const nodes = [];
  const edges = [];
  const mkNode = (foul = 0) => {
    const n = { id: nodes.length, ends: [], foul, owner: null };
    nodes.push(n);
    return n;
  };
  const splits = new Map(lines.map((l) => [l, []]));
  for (const j of junctions) {
    const n = mkNode(SWITCH_FOUL);
    n.junction = true;
    for (const a of j) splits.get(a.line).push({ s: a.s === 'end' ? a.line.path.length : a.s, node: n });
  }
  const addEdge = (line, s0, len, zone, lane, na, nb) => {
    const e = {
      id: edges.length,
      line,
      path: new EdgePath(line.path, s0, len, zone, lane),
      len,
      zone,
      lane,
      a: na,
      b: nb,
      oneway: !line.bidir,
      owner: null,
      stops: [],
      region: line.region || null,
      electric: !!line.electric,
      vlim: lane ? 15 : line.vlim ?? Infinity, // through the turnouts of a loop / branch line speed
    };
    edges.push(e);
    na.ends.push({ edge: e, end: 0 });
    nb.ends.push({ edge: e, end: 1 });
    return e;
  };

  for (const line of lines) {
    const P = line.path;
    const L = P.length;
    const list = splits.get(line);
    for (const z of line.zones) {
      list.push({ s: z.s0, node: mkNode(SWITCH_FOUL), zs: z });
      list.push({ s: z.s1, node: mkNode(SWITCH_FOUL), ze: z });
    }
    for (const s of line.blockAt || []) list.push({ s, node: mkNode(0) });
    if (!line.closed) {
      if (!list.some((x) => x.s < 1)) list.push({ s: 0, node: mkNode(0) });
      if (!list.some((x) => x.s > L - 1)) list.push({ s: L, node: mkNode(0) });
    }
    for (const x of list) x.s = line.closed ? P.wrap(x.s) : Math.min(L, Math.max(0, x.s));
    if (line.closed && !list.length) list.push({ s: 0, node: mkNode(0) });
    list.sort((a, b) => a.s - b.s);
    const n = list.length;
    for (let i = 0; i < (line.closed ? n : n - 1); i++) {
      const a = list[i];
      const b = list[(i + 1) % n];
      let len = b.s - a.s;
      if (line.closed && len <= 0) len += L;
      if (len < 0.5) continue;
      const zone = a.zs && b.ze === a.zs ? a.zs : null;
      if (zone) {
        for (const lane of [0, ...zone.lanes]) addEdge(line, a.s, len, zone, lane, a.node, b.node);
        continue;
      }
      // long plain stretches are split into signal blocks
      const k = line.solo ? 1 : Math.max(1, Math.round(len / (line.blockLen || 460)));
      let prev = a.node;
      for (let q = 0; q < k; q++) {
        const nn = q === k - 1 ? b.node : mkNode(0);
        addEdge(line, a.s + (q * len) / k, len / k, null, 0, prev, nn);
        prev = nn;
      }
    }
  }

  // station stops on the edges that carry a platform
  for (const line of lines) {
    for (const st of line.stations) {
      for (const e of edges) {
        if (e.line !== line) continue;
        if (st.zone) {
          if (e.zone !== st.zone || !st.platformLanes.includes(e.lane)) continue;
        } else if (e.zone) continue;
        let t = st.s - e.path.s0;
        if (line.closed) t = ((t % line.path.length) + line.path.length) % line.path.length;
        if (t < 0 || t > e.len) continue;
        e.stops.push({ st, t });
      }
    }
  }
  for (const e of edges) e.deadB = !!(e.line.deadEnd && Math.abs(e.path.s0 + e.len - e.line.deadEnd) < 1);

  // fouling length of every switch, measured: how far from the node the tracks are still closer
  // than a train's width (a branch merging at a shallow angle runs alongside for a long way)
  {
    const p = { x: 0, z: 0 };
    const along = (end, d) => end.edge.path.sample(end.end === 0 ? d : end.edge.len - d, { x: 0, z: 0 });
    for (const n of nodes) {
      if (n.ends.length < 3) continue;
      let f = 0;
      for (const A of n.ends) {
        const others = [];
        for (const B of n.ends) {
          if (B === A) continue;
          for (let d = 0; d <= Math.min(B.edge.len / 2, 300); d += 2) others.push(along(B, d));
        }
        for (let d = 0; d <= Math.min(A.edge.len / 2, 260); d += 2) {
          A.edge.path.sample(A.end === 0 ? d : A.edge.len - d, p);
          let m = Infinity;
          for (const q of others) m = Math.min(m, (q.x - p.x) ** 2 + (q.z - p.z) ** 2);
          if (m < 4.6 * 4.6) f = Math.max(f, d);
        }
      }
      n.foul = f + 4;
    }
  }

  // which edges can a train run onto from (edge, dir)? (no reversing through a switch)
  const ta = { x: 0, z: 0 };
  const tb = { x: 0, z: 0 };
  const heading = (e, end, dir, out) => {
    e.path.tangent(end ? e.len - 0.5 : 0.5, out);
    out.x *= dir;
    out.z *= dir;
    return out;
  };
  for (const e of edges) {
    e.next = { 1: [], [-1]: [] };
    for (const dir of [1, -1]) {
      if (e.oneway && dir < 0) continue;
      const node = dir > 0 ? e.b : e.a;
      heading(e, dir > 0 ? 1 : 0, dir, ta);
      for (const end of node.ends) {
        if (end.edge === e && end.end === (dir > 0 ? 1 : 0)) continue;
        const d2 = end.end === 0 ? 1 : -1;
        if (end.edge.oneway && d2 < 0) continue;
        heading(end.edge, end.end, d2, tb);
        if (ta.x * tb.x + ta.z * tb.z > 0.5) e.next[dir].push({ edge: end.edge, dir: d2, node });
      }
    }
  }
  // and the reverse: from which (edge, dir) can a train arrive on (edge, dir)?
  for (const e of edges) e.prev = { 1: [], [-1]: [] };
  for (const e of edges) for (const dir of [1, -1]) for (const nx of e.next[dir] || []) nx.edge.prev[nx.dir].push({ edge: e, dir, node: nx.node });
  return { nodes, edges };
}
