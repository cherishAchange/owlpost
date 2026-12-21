import artwork from './entry-art.html?raw';

// Only clone the trail and handwriting when that answer is actually opened.
const template = document.createElement('template');
template.innerHTML = artwork;
export function art(name: string) {
  return template.content.querySelector('.' + name)!.cloneNode(true) as Element;
}

export function fly(stage: HTMLElement, perch: Element, actions: HTMLElement) {
  const trail = art('trail');
  stage.append(trail);
  const path = trail.querySelector<SVGPathElement>('.wind')!;
  const width = stage.clientWidth;
  const x = perch.clientWidth * 0.44;
  const y = stage.clientHeight * 0.43;
  const distance = width + 50 - x;
  const duration = 1080;
  // The owl, fading dashes and sparks all follow the same two curves.
  path.setAttribute(
    'd',
    `M${x} ${y} c` +
      [
        0.14 * distance,
        -55,
        0.27 * distance,
        -34,
        0.43 * distance,
        -15,
        0.16 * distance,
        19,
        0.34 * distance,
        23,
        0.57 * distance,
        -44,
      ].join(' ')
  );
  const length = path.getTotalLength();
  const point = (f: number) => path.getPointAtLength(length * f);
  const progress = (f: number) => 0.13 + 0.87 * Math.pow(f, 0.87);
  const frames: Keyframe[] = [
    { offset: 0, transform: 'none' },
    { offset: 0.08, transform: 'translate(-2px,4px) scale(1.09,.88) rotate(-7deg)' },
    { offset: 0.13, transform: 'translateY(0) scale(.97,1.07) rotate(6deg)' },
  ];
  const clips: Keyframe[] = [];
  for (let k = 0; k <= 48; k++) {
    const f = k / 48;
    const p = point(f);
    const offset = progress(f);
    const angle = 5 + 17 * Math.sin(Math.PI * f) - 18 * f ** 3;
    const bob = Math.sin(f * 8 * Math.PI) * 2.4;
    if (k)
      frames.push({
        offset,
        transform: `translate(${p.x - x}px,${p.y - y + bob}px) rotate(${angle}deg) scale(${
          1.05 - 0.32 * f
        })`,
      });
    clips.push({
      offset,
      clipPath: `inset(-80px ${width - p.x + 12}px -80px ${point(Math.max(0, f - 0.27)).x}px)`,
      opacity: Math.min(0.66, 5 * f, (1 - f) * 4),
    });
  }
  const flight = perch.querySelector('.flight')!.animate(frames, { duration, fill: 'forwards' });
  trail.querySelector('.trace')!.animate(clips, duration);
  trail.querySelectorAll('.glint').forEach((star, i) => {
    const f = [0.09, 0.24, 0.45, 0.69][i]!;
    const p = point(f);
    const tr = (s: number, r: number, dy: number) =>
      `translate(${p.x}px,${p.y + dy}px) scale(${s}) rotate(${r}deg)`;
    star.animate(
      [
        { transform: tr(0.1, 0, 0), opacity: 0 },
        { transform: tr(1.26, 55, 3), offset: 0.34, opacity: 1 },
        { transform: tr(0.2, 130, 14), opacity: 0 },
      ],
      { delay: duration * progress(f), duration: duration * 0.32 }
    );
  });
  actions.querySelectorAll('button').forEach((button, i) => {
    const delay = duration * (0.26 + i * 0.145);
    button.animate(
      [
        {
          opacity: 0,
          visibility: 'hidden',
          transform: 'translate(-9px,6px) rotate(-6deg) scale(.86)',
        },
        {
          offset: 0.68,
          opacity: 1,
          visibility: 'visible',
          transform: 'translateY(-2px) scale(1.035)',
        },
        { opacity: 1, transform: 'none' },
      ],
      { delay, duration: 270, fill: 'backwards', easing: 'ease-out' }
    );
    const line = button.querySelector<SVGPathElement>('.swash')!;
    const len = line.getTotalLength();
    line.animate(
      [
        { strokeDasharray: String(len), strokeDashoffset: len },
        { strokeDasharray: String(len), strokeDashoffset: 0 },
      ],
      { duration: 300, delay: delay + 130, fill: 'backwards', easing: 'ease-out' }
    );
  });
  return { flight, trail };
}
