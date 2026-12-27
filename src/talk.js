import { COMMANDS, custom } from './commands.js';
import { WALKS } from './life.js';

// Turns a sentence into steps the robot can do. Plain rules, runs in the page, nothing is sent anywhere.
const NUM = { one: 1, once: 1, a: 1, an: 1, two: 2, twice: 2, three: 3, thrice: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, один: 1, одну: 1, раз: 1, два: 2, две: 2, дважды: 2, три: 3, трижды: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10 };
const L = /\bleft\b|лев/, R = /\bright\b|прав/;
const MOVES = [
  ['robot', /robot dance|the robot|like a robot|танец робота|как робот/], ['guitar', /guitar|гитар/], ['drums', /drum|барабан/], ['conduct', /conduct|orchestra|дириж/], ['fly', /\bfly|flap|wings|bird|лети|летай|крыл|птиц/], ['twist', /\btwist|твист/],
  ['dance', /danc|groove|party|танц|пляш/], ['swim', /swim|плав|плыв/], ['jacks', /jumping jack|star arms|exercise|warm ?up|зарядк|размин/], ['stretch', /stretch|потян/], ['toes', /reach down|touch (your|the) (toes|floor|ground)|pick .*up|bend down|нагн|наклон/],
  ['box', /\bbox|punch|fight|бокс|удар|бей|дер(и|ё)сь/], ['squat', /squat|crouch|sit down|присе|присяд/], ['flex', /flex|muscle|biceps|strong|мускул|бицепс/], ['salute', /salute|честь|козыр/], ['clap', /clap|applau|хлоп|аплод/], ['hug', /\bhug|обни|обним/],
  ['handsup', /hands? up|surrender|give up|руки вверх|сда(й|в)/], ['tpose', /t[- ]?pose|т[- ]?поз/], ['point', /\bpoint|укажи|покажи пальц/], ['shrug', /shrug|don'?t know|пожми/], ['no', /\bsay no|refuse|shake your head|скажи нет/],
  ['bow', /\bbow|thank|поклон|спасибо/], ['wave', /\bwave|\bhi\b|hello|hey|goodbye|\bbye|greet|помаш|маши|привет|пока\b|здоров/],
];
const CYCLE = { squat: 3.7, clap: 0.57, jacks: 1.85, box: 1.35, bow: 6, wave: 1, twist: 1.2, swim: 2.4, fly: 1.26, toes: 6, stretch: 7 };

function amount(s) {
  const word = Object.keys(NUM).filter((w) => w.length > 2).join('|');
  const m = s.match(/(\d+(?:[.,]\d+)?)/) ?? s.match(new RegExp(`(?:^|\\s)(${word})(?=\\s|$)`));
  return m ? Math.min(360, NUM[m[1]] ?? parseFloat(m[1].replace(',', '.'))) : null;
}
const unit = (s) => (/met(er|re)|метр|\bm\b/.test(s) ? 'm' : /sec|\bs\b|сек/.test(s) ? 's' : /deg|°|град/.test(s) ? 'deg' : /step|шаг/.test(s) ? 'step' : null);

function arms(s) {
  if (!/\barms?\b|\bhands?\b|elbow|рук|локо?т/.test(s)) return null;
  const sides = L.test(s) && !R.test(s) ? ['left'] : R.test(s) && !L.test(s) ? ['right'] : ['left', 'right'];
  const n = amount(s), out = {}, who = sides.length === 2 ? 'both arms' : `the ${sides[0]} arm`;
  let what;
  for (const side of sides) {
    const f = side === 'left' ? 1 : -1, set = (p, r, e) => Object.assign(out, { [`${side}_shoulder_pitch`]: p, [`${side}_shoulder_roll`]: r * f, [`${side}_shoulder_yaw`]: 0, [`${side}_elbow`]: e });
    if (/lower|drop|down|опуст|вниз/.test(s)) { set(4, 9, 84); what = 'Lowering'; }
    else if (/bend|elbow|согн|локо?т/.test(s)) { set(4, 10, 90 - Math.min(145, n ?? 90)); what = 'Bending'; }
    else if (/side|outward|spread|сторон|развед/.test(s)) { set(0, 88, 90); what = 'Spreading'; }
    else if (/forward|front|ahead|out\b|впер(е|ё)д|вытян/.test(s)) { set(-Math.min(170, unit(s) === 'deg' && n ? n : 88), 5, 90); what = 'Reaching out with'; }
    else if (/raise|lift|\bup\b|high|подн|вверх/.test(s)) { set(-Math.min(172, n && n > 12 ? n : 168), 10, 84); what = 'Raising'; } else return null;
  }
  return { pose: out, label: `${what} ${who}` };
}

export function understand(text, partNames) {
  const clean = text.toLowerCase().replace(/[!?"“”«»]/g, ' ').replace(/\s+/g, ' ').trim();
  const pieces = clean.split(/\s*(?:[,;.](?!\d)|\band then\b|\bthen\b|\bafter that\b|\band\b(?! right| left)|(?:^|\s)(?:а потом|и потом|потом|затем|после этого|и)(?=\s))\s*/).map((s) => s.trim()).filter(Boolean);
  const steps = [], lost = [];
  for (const s of pieces) {
    const n = amount(s), u = unit(s);
    const go = (name, extra = {}) => steps.push({ kind: 'move', name, label: (COMMANDS[name] ?? WALKS[name]).label, ...extra });
    const travel = (name) => {
      const x = u === 'm' ? { meters: n ?? 1 } : u === 's' ? { secs: n ?? 3 } : { secs: n ? n / 3 + 0.4 : 4 };
      go(name, { ...x, label: `${WALKS[name].label}${n ? ` ${n} ${u === 'm' ? 'm' : u === 's' ? 's' : n === 1 ? 'step' : 'steps'}` : ''}` });
    };
    if (/\bmusic|\bsong|музык/.test(s)) { steps.push({ kind: 'music', on: !/off|stop|выкл|стоп|убер/.test(s), label: 'Music' }); continue; }
    if (/put (it |everything |all |them )?(back|together)|assemble|rebuild|собер(и|ись)|(^|\s)верни(\s|$)/.test(s)) { steps.push({ kind: 'whole', label: 'Put back together' }); continue; }
    if (/take (it |yourself |everything |all )?(all )?apart|disassemble|explode|fall apart|разбер|разлож/.test(s)) { steps.push({ kind: 'apart', label: 'Take apart' }); continue; }
    if (/remove|take off|detach|pull off|\bdrop\b|сними|снять|убери|открути/.test(s)) {
      const key = s.replace(/.*?(remove|take off|detach|pull off|drop|сними|снять|убери|открути)\s*/, '').replace(/^(the|your|its|my)\s+/, '').trim();
      const part = partNames(key);
      if (part) { steps.push({ kind: 'remove', part, label: `Remove ${key}` }); continue; }
    }
    if (/power off|shut ?down|switch off|turn off|sleep|\bdie\b|collapse|\bfall\b|play dead|выключ|упади|усни|спать/.test(s)) { steps.push({ kind: 'off', label: 'Power off' }); continue; }
    if (/get up|stand up|wake up|\bstand\b|\bstop\b|freeze|\bwait\b|still|встань|стой|стоп|замри|жди|проснись/.test(s)) { go('stand', { secs: n && u === 's' ? n : 1.2, label: /wait|жди/.test(s) ? 'Wait' : 'Stand' }); continue; }
    if (/around|spin|\bturn|rotate|face|повер|кругом|крути/.test(s) && !/arm|hand|рук/.test(s)) {
      const deg = u === 'deg' && n ? n : /spin|full|крути/.test(s) ? 360 : /around|back|кругом|назад/.test(s) ? 180 : 90;
      go(R.test(s) ? 'turnright' : 'turn', { degrees: deg, label: `Turn ${R.test(s) ? 'right' : 'left'} ${deg}°` });
      continue;
    }
    const a = /hands? up|руки вверх/.test(s) ? null : arms(s);
    if (a && !/clap|wave|хлоп|маш|surrender/.test(s)) { steps.push({ kind: 'pose', make: () => custom(a.pose, a.label), label: a.label, secs: u === 's' && n ? n : 2.6 }); continue; }
    if (/\blean|наклонись (в|на)л|накрен/.test(s)) { const f = R.test(s) ? 1 : -1; steps.push({ kind: 'pose', make: () => custom({ waist_roll: 26 * f }, 'Leaning'), label: `Lean ${f > 0 ? 'right' : 'left'}`, secs: 2.4 }); continue; }
    const move = MOVES.find(([, re]) => re.test(s));
    if (move) {
      const [name] = move, c = COMMANDS[name], times = u ? null : n;
      go(name, { secs: u === 's' && n ? n : times && CYCLE[name] ? times * CYCLE[name] + (name === 'bow' ? -1.4 : 0.5) : c.once, label: `${c.label}${times > 1 ? ` ×${times}` : ''}` });
      continue;
    }
    if (/\bleg|\bknee|\bkick|\bfoot|\bjump|\bhop|ногу|колен|пни|прыг/.test(s)) { lost.push(`${s} (it would lose balance)`); continue; }
    if (/march|марш|на месте/.test(s)) { travel('march'); continue; }
    if (/\brun\b|hurry|fast|jog|бег|быстр/.test(s)) { travel('run'); continue; }
    if (/walk|\bgo\b|\bcome|\bmove|\bstep|forward|backward|\bback\b|шаг|иди|пройди|ступай|впер(е|ё)д|назад/.test(s)) { travel(/back|назад/.test(s) ? 'back' : L.test(s) ? 'left' : R.test(s) ? 'right' : 'walk'); continue; }
    lost.push(s);
  }
  return { steps: steps.slice(0, 12), lost };
}
