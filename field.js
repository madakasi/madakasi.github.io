(() => {
  const canvas = document.querySelector('.field canvas');
  const context = canvas.getContext('2d');
  if (!context) return;

  const indicator = document.querySelector('.scan-position');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const hover = matchMedia('(any-hover: hover) and (any-pointer: fine)');
  let wake = null;
  const clamp = value => Math.max(0, Math.min(1, value));
  const smooth = value => value * value * (3 - 2 * value);
  const tau = Math.PI * 2;
  const columns = 130;
  const rows = 77;
  const accent = [232, 121, 96];
  const palette = [[191, 211, 174], [136, 189, 171], accent].map(base =>
    Array.from({ length: 33 }, (_, step) => `rgb(${base.map((value, channel) =>
      Math.round(value + (accent[channel] - value) * step / 32)).join(',')})`));
  let samples = [];
  let radiusX, radiusY, centerX, centerY;
  let progress = 0;
  let frame = 0;
  let previous = 0;
  let elapsed = 0;

  function resize() {
    const { width, height } = canvas.getBoundingClientRect();
    const scale = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    const portrait = width / height <= 0.8;
    centerX = width * (portrait ? 0.5 : 0.54);
    centerY = height * (portrait ? 0.54 : 0.5);
    radiusX = Math.max(width * 0.64, height * 0.36);
    radiusY = height * 0.72;
    samples = [];
    for (let row = 0; row < rows; row++) {
      const vertical = row / (rows - 1) * 2 - 1;
      for (let column = 0; column < columns; column++) {
        const horizontal = column / (columns - 1) * 2 - 1;
        const angle = Math.atan2(vertical, horizontal);
        const distance = Math.hypot(horizontal, vertical);
        const bend = 0.045 * Math.sin(3 * angle + distance * 3) + 0.065 * Math.cos(angle * 2 - distance * 4);
        const radial = distance + bend;
        const ring = Math.exp(-((radial - 0.68) ** 2) / 0.053) * smooth(clamp((1.04 - distance) * 12));
        const carrier = Math.sin(horizontal * 4.7 - vertical * 2.4) + 0.48 * Math.cos(horizontal * 8 + vertical * 1.8);
        const envelope = Math.exp(-((horizontal - 0.1) ** 2) / 0.43);
        const bus = Math.floor(row / 11);
        const wire = row % 11;
        const gate = Math.sin(horizontal * (6 + bus % 3) + bus * 1.91 + 0.035 * wire);
        const logic = (bus - 3) * 0.239 + (wire - 5) * 0.008 + 0.117 * Math.tanh(gate * 9);
        samples.push({ horizontal, vertical, radial, ring, angle, envelope, carrier, logic,
          active: bus === 2 || bus === 5, edge: smooth(clamp((1 - Math.abs(horizontal)) * 11)),
          color: (angle < -0.5 && angle > -0.67 && radial > 0.55) || (row % 25 === 0 && column % 7 === 0) ? 2 : row % 8 < 3 ? 1 : 0 });
      }
    }
    readScroll();
  }

  function paint(time) {
    const stage = progress * 2;
    const wave = smooth(clamp(stage));
    const bus = smooth(clamp(stage - 1));
    const ringWeight = 1 - wave;
    const waveWeight = wave - bus;
    const size = Math.max(1.25, Math.min(radiusX, radiusY) * 0.006);
    const reach = Math.min(100, Math.max(56, radiusY * 0.18));
    const reachSquared = reach * reach;
    context.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    for (const point of samples) {
      const { horizontal, vertical, radial, ring, envelope, logic, edge } = point;
      const pulse = (1 + Math.cos(radial * 69 - time * 1.5 + 0.75 * Math.cos(point.angle * 2 + time * 0.35))) * 0.5;
      const signal = 0.43 * vertical + envelope * (0.32 * point.carrier + 0.15 * Math.sin(horizontal * 5 + vertical * 3 - time * 0.7));
      const packet = (1 + Math.cos(horizontal * 10 - time * 1.3 + vertical * 6)) * 0.5;
      let ink = ringWeight * ring * (0.10 + 0.88 * pulse ** 2) + waveWeight * edge * (0.32 + 0.62 * packet) + bus * edge * (0.28 + (point.active ? 0.67 : 0.33) * packet);
      let positionX = centerX + radiusX * horizontal * (1 + 0.14 * wave);
      let positionY = centerY + radiusY * (ringWeight * vertical + waveWeight * signal + bus * logic);
      if (wake && wake.strength > 0) {
        const offsetX = positionX - wake.centerX;
        const offsetY = positionY - wake.centerY;
        const distanceSquared = offsetX * offsetX + offsetY * offsetY;
        if (distanceSquared < reachSquared) {
          const distance = Math.sqrt(distanceSquared / reachSquared);
          const falloff = (1 - smooth(distance)) * wake.strength * 0.22;
          const ripple = Math.sin(tau * (distance * 1.2 - time));
          positionX += falloff * (wake.pullX + offsetX * ripple * 0.42 - offsetY * ringWeight * 0.34);
          positionY += falloff * (wake.pullY + offsetY * ripple * 0.42 + offsetX * ringWeight * 0.34);
          ink += (1 - ink) * falloff * (0.16 + 0.17 * (1 + ripple));
        }
      }
      if (ink < 0.045) continue;
      const side = size * (0.65 + 0.67 * ink);
      context.globalAlpha = ink;
      const heat = point.active ? bus * smooth(clamp((packet - 0.65) / 0.35)) : 0;
      context.fillStyle = palette[point.color][Math.round(heat * 32)];
      context.fillRect(positionX - side / 2, positionY - side / 2, side, side);
    }
    context.globalAlpha = 1;
  }

  function trackPointer(event) {
    if (reduced.matches || !hover.matches || event.pointerType === 'touch') return;
    const { clientX, clientY } = event;
    if (!wake) {
      wake = { centerX: clientX, centerY: clientY, targetX: clientX, targetY: clientY, pullX: 0, pullY: 0, strength: 0 };
    }
    wake.targetX = clientX;
    wake.targetY = clientY;
  }

  function advanceWake(seconds) {
    if (!wake) return;
    const deltaX = wake.targetX - wake.centerX;
    const deltaY = wake.targetY - wake.centerY;
    const distance = Math.hypot(deltaX, deltaY);
    const follow = 1 - Math.exp(-seconds * 13);
    wake.centerX += deltaX * follow;
    wake.centerY += deltaY * follow;
    const limit = 48 / Math.max(distance, 48);
    wake.pullX = deltaX * limit;
    wake.pullY = deltaY * limit;
    wake.strength = Math.max(clamp(distance / 48), wake.strength * Math.exp(-seconds * 8));
    if (wake.strength < 0.005) wake.strength = 0;
  }

  function tick(now) {
    frame = 0;
    if (reduced.matches || document.hidden) return;
    if (!previous || now - previous >= 32) {
      const seconds = previous ? Math.min(now - previous, 80) / 1000 : 0;
      elapsed += seconds;
      advanceWake(seconds);
      previous = now;
      paint(elapsed);
    }
    frame = requestAnimationFrame(tick);
  }

  function readScroll() {
    const range = document.documentElement.scrollHeight - document.documentElement.clientHeight;
    progress = clamp(scrollY / Math.max(1, range));
    indicator.style.setProperty('--travel', `${60 * progress}px`);
    if (reduced.matches || !frame) paint(reduced.matches ? 0 : elapsed);
  }

  function configure() {
    cancelAnimationFrame(frame);
    wake = null;
    frame = 0;
    previous = 0;
    readScroll();
    if (!document.hidden && !reduced.matches) frame = requestAnimationFrame(tick);
  }

  document.documentElement.classList.add('live');
  resize();
  configure();
  addEventListener('pointermove', trackPointer, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { wake = null; });
  addEventListener('scroll', readScroll, { passive: true });
  addEventListener('resize', resize);
  document.addEventListener('visibilitychange', configure);
  reduced.addEventListener('change', configure);
})();