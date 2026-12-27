// Cuts the MuJoCo model: a removed link leaves a stub, whatever hung on it becomes a body of its own.
function parse(text) {
  const root = { tag: '#', at: {}, kids: [] }, stack = [root];
  for (const m of text.matchAll(/<(\/?)([\w]+)((?:\s+[\w:]+\s*=\s*"[^"]*")*)\s*(\/?)>/g)) {
    if (m[1]) { stack.pop(); continue; }
    const node = { tag: m[2], at: Object.fromEntries([...m[3].matchAll(/([\w:]+)\s*=\s*"([^"]*)"/g)].map((a) => [a[1], a[2]])), kids: [] };
    stack.at(-1).kids.push(node);
    if (!m[4]) stack.push(node);
  }
  return root.kids[0];
}
const write = (n) => `<${n.tag}${Object.entries(n.at).map(([k, v]) => ` ${k}="${v}"`).join('')}${n.kids.length ? `>${n.kids.map(write).join('')}</${n.tag}>` : '/>'}`;
const walk = (n, f, up = null) => { f(n, up); for (const k of [...n.kids]) walk(k, f, n); };

// gone: links taken out. loose: links cut free, with the place where each one is now.
export function cut(text, gone, loose) {
  const tree = parse(text), world = tree.kids.find((k) => k.tag === 'worldbody');
  const parentOf = new Map(), body = new Map();
  walk(world, (n, up) => { if (n.tag === 'body') { body.set(n.at.name, n); parentOf.set(n.at.name, up); } });
  const dead = new Set(), lost = new Set();
  for (const name of gone) {
    const n = body.get(name);
    for (const k of n.kids) { if (k.tag === 'geom' && k.at.name && name !== 'pelvis') dead.add(k.at.name); if (k.tag === 'inertial') Object.assign(k.at, { mass: '0.03', diaginertia: '0.00002 0.00002 0.00002' }); }
  }
  for (const [name, { pos, quat }] of loose) {
    const n = body.get(name), up = parentOf.get(name);
    up.kids = up.kids.filter((k) => k !== n);
    n.kids = n.kids.filter((k) => { if (k.tag !== 'joint') return true; lost.add(k.at.name); return false; });
    n.kids.unshift({ tag: 'freejoint', at: { name: `${name}_free` }, kids: [] });
    Object.assign(n.at, { pos: pos.join(' '), quat: quat.join(' ') });
    if (up.at?.childclass && !n.at.childclass) n.at.childclass = up.at.childclass;
    n.at.childclass ??= 'g1';
    world.kids.push(n);
  }
  tree.kids = tree.kids.filter((k) => k.tag !== 'keyframe' || !(gone.size || loose.size));
  for (const s of tree.kids) {
    if (s.tag === 'contact') s.kids = s.kids.filter((k) => !dead.has(k.at.geom1) && !dead.has(k.at.geom2));
    if (s.tag === 'actuator') s.kids = s.kids.filter((k) => !lost.has(k.at.joint));
  }
  return write(tree);
}
export function below(text) { // link -> links hanging directly on it
  const out = {}; walk(parse(text).kids.find((k) => k.tag === 'worldbody'), (n) => { if (n.tag === 'body') out[n.at.name] = n.kids.filter((k) => k.tag === 'body').map((k) => k.at.name); }); return out;
}
