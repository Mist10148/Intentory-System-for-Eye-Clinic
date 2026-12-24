// Original line drawings. They use theme colors, so they follow light and dark.
const drawings = {
  counter: <>
    <path className="art-soft" d="M34 262V120q0-86 86-86h140q86 0 86 86v142z" />
    <path className="art-paper" d="M136 62h108q8 0 8 8v126q0 8-8 8H136q-8 0-8-8V70q0-8 8-8z" />
    <path className="art-ink" d="M181 98h18M181 98v22M181 109h14M181 120h18M160 138v18M160 138h12a5 5 0 010 10h-12M207 138h16M215 138v18M152 172h14M178 172h10M200 172h10M222 172h10M154 186h10M176 186h8M196 186h8M216 186h10" />
    <path className="art-shelf" d="M22 262h336" />
    <path className="art-frame" d="M96 262q-2-20 10-24" />
    <g className="art-glasses"><ellipse className="art-lens" cx="146" cy="234" rx="35" ry="28" /><ellipse className="art-lens" cx="234" cy="234" rx="35" ry="28" />
      <path className="art-frame" d="M181 230q9-9 18 0M111 230l-16-9M269 230l16-9" /><path className="art-shine" d="M127 226q6-11 17-12M215 226q6-11 17-12" /></g>
    <path className="art-frame" d="M284 262q2-20-10-24" />
    <path className="art-leaf" d="M318 262v-50M318 236q-20-2-22-22 20 0 22 22zM318 224q20-2 22-24-20 2-22 24z" />
    <path className="art-pot" d="M304 262l-4-20h36l-4 20z" />
  </>,
  visit: <>
    <rect className="art-soft" x="20" y="26" width="120" height="94" rx="16" />
    <rect className="art-paper" x="34" y="38" width="92" height="74" rx="8" />
    <path className="art-ink" d="M34 58h92M56 30v16M104 30v16M50 74h8M72 74h8M94 74h8M50 92h8" />
    <circle className="art-lens" cx="88" cy="92" r="11" /><circle className="art-lens" cx="116" cy="92" r="11" /><path className="art-frame" d="M99 90q3-3 6 0" />
  </>,
  record: <>
    <rect className="art-soft" x="14" y="20" width="132" height="102" rx="18" />
    <circle className="art-paper" cx="58" cy="58" r="17" /><path className="art-paper" d="M30 108q2-28 28-28t28 28z" />
    <circle className="art-lens" cx="51" cy="57" r="8" /><circle className="art-lens" cx="68" cy="57" r="8" /><path className="art-frame" d="M59 56q1-1 1 0" />
    <path className="art-ink" d="M100 46h30M100 62h22M100 78h28M100 94h16" />
  </>,
};
export function Art({ name }: { name: keyof typeof drawings }) {
  return <svg className={"art art-" + name} viewBox={name === "counter" ? "0 0 380 290" : "0 0 160 140"} fill="none" aria-hidden="true">{drawings[name]}</svg>;
}
