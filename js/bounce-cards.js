// BounceCards：卡片叠放展示；悬停后平铺成带间距的横向长廊并自动滚动，
// 指针移到某张卡片上时卡片小幅放大、滚动平滑减速停下；移出后收回叠放。

const PATTERN = [1, 0.5, -0.3, -1, 0.2, 0.75, -0.6, 0.35, -0.85, 0.1];

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const wrapX = (value, span) => {
  const half = span / 2;
  return ((value + half) % span + span) % span - half;
};

export function createBounceCards(root, options = {}) {
  if (!root) return { destroy() {} };
  const cards = [...root.querySelectorAll('.bounce-cards__card')];
  if (!cards.length) return { destroy() {} };

  const config = {
    cardSize: 380,
    stackSpread: 48,
    rotation: 7.5,
    arc: 14,
    rowScale: 0.56,
    rowGap: 0.1,
    hoverScale: 1.07,
    scrollSpeed: 62,
    maxFlingSpeed: 2200,
    hoverDelay: 0.45,
    autoExpand: false,
    compactWidth: 620,
    compactReferenceWidth: 620,
    bounciness: 0.55,
    animationDelay: 0.2,
    animationStagger: 0.05,
    enableHover: true,
    ratio: 152 / 102,
    referenceWidth: 900,
    ...options
  };

  const count = cards.length;
  const middle = (count - 1) / 2;
  const reach = Math.max(1, middle);
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  const makeSettings = () => {
    const width = root.clientWidth || config.referenceWidth;
    const height = root.clientHeight || width / 1.47;
    const compact = width <= config.compactWidth;
    const referenceWidth = compact ? config.compactReferenceWidth : config.referenceWidth;
    const scale = Math.min(1, width / referenceWidth);

    // 叠放态卡片大小：随容器缩放，同时限制在容器高度内；小屏上适当放大单张
    const cardW = Math.max(
      72,
      Math.min(
        config.cardSize * scale,
        (height * 0.74) / config.ratio,
        width * (compact ? 0.64 : 0.5)
      )
    );
    const cardH = cardW * config.ratio;
    const unit = cardW / config.cardSize;

    // 叠放态：紧一点的一摞，保证所有卡片不出容器
    const maxStackSpan = width * 0.86;
    const stepBySpan = Math.max(0, (maxStackSpan - cardW) / Math.max(1, count - 1));
    const stackStep = Math.min(config.stackSpread * unit, stepBySpan);
    const arc = config.arc * unit;
    const stackSlots = cards.map((_, i) => {
      const offset = i - middle;
      return {
        x: offset * stackStep,
        y: arc * (offset / reach) ** 2,
        rotate: config.rotation * PATTERN[i % PATTERN.length]
      };
    });

    // 平铺态：固定尺寸并排，不强行塞进视口，超出的部分循环滚动展示
    const rowW = Math.max(60, cardW * config.rowScale);
    const rowH = rowW * config.ratio;
    const rowGap = Math.max(8, rowW * config.rowGap);
    const rowStep = rowW + rowGap;
    const rowScale = rowW / cardW;
    const loopSpan = rowStep * count;
    const rowSlots = cards.map((_, i) => ({
      x: (i - middle) * rowStep,
      y: 0,
      rotate: 0
    }));

    return {
      width,
      height,
      cardW,
      cardH,
      stackSlots,
      rowSlots,
      rowStep,
      rowW,
      rowH,
      rowGap,
      rowScale,
      loopSpan,
      scrollSpeed: config.scrollSpeed * unit,
      maxFlingSpeed: config.maxFlingSpeed * unit,
      delay: Math.max(0, config.animationDelay),
      stagger: Math.max(0, config.animationStagger),
      bounciness: clamp(config.bounciness, 0, 1),
      enableHover: config.enableHover,
      hoverScale: clamp(config.hoverScale, 0.5, 2),
      hoverDelay: Math.max(0, config.hoverDelay)
    };
  };

  let settings = makeSettings();
  const applyCss = () => {
    root.style.setProperty('--bounce-cards-size', `${settings.cardW}px`);
    root.style.setProperty('--bounce-cards-ratio', String(1 / config.ratio));
  };
  applyCss();

  const bodies = [];
  const state = {
    expanded: false,
    hovered: -1,
    time: 0,
    active: -2,
    scroll: 0,
    scrollVel: 0,
    hoverAt: Infinity,
    dragging: false,
    dragId: null,
    dragX: 0,
    dragSamples: []
  };
  const shouldAutoExpand = () =>
    typeof config.autoExpand === 'function' ? config.autoExpand() : Boolean(config.autoExpand);

  let raf = 0;
  let last = performance.now();
  let alive = true;

  const body = (i) => {
    if (!bodies[i]) {
      const slot = settings.stackSlots[i] ?? { x: 0, y: 0, rotate: 0 };
      bodies[i] = {
        x: slot.x,
        y: slot.y,
        rotate: slot.rotate,
        scale: reduce ? 1 : 0,
        vx: 0,
        vy: 0,
        vr: 0,
        vs: 0,
        z: '',
        wrappedX: null,
        born: state.time
      };
    }
    return bodies[i];
  };

  const step = (value, velocity, target, stiffness, damping, dt) => {
    const next = velocity + ((target - value) * stiffness - velocity * damping) * dt;
    return [value + next * dt, next];
  };

  const rowTargetX = (i, s) => wrapX(s.rowSlots[i].x - state.scroll, s.loopSpan);

  const targetFor = (i, s, expanded, hovered) => {
    if (!expanded) {
      const slot = s.stackSlots[i];
      return { x: slot.x, y: slot.y, rotate: slot.rotate, scale: 1 };
    }
    let y = 0;
    let scale = s.rowScale;
    if (hovered === i) {
      y = -s.rowH * 0.05;
      scale = s.rowScale * s.hoverScale;
    }
    return { x: rowTargetX(i, s), y, rotate: 0, scale };
  };

  const frame = (now) => {
    raf = 0;
    if (!alive) return;
    const s = settings;
    const dt = Math.min(1 / 30, Math.max(1 / 240, (now - last) / 1000));
    last = now;
    state.time += dt;

    const hovered = s.enableHover && state.expanded && state.time >= state.hoverAt
      ? state.hovered
      : -1;

    // 自动滚动：平铺且没有悬停/拖拽时向左匀速循环；悬停时平滑减速到停
    const scrolling = state.expanded && hovered < 0 && !state.dragging && !reduce;
    if (state.dragging) {
      state.scrollVel = 0;
    } else {
      const targetVel = scrolling ? s.scrollSpeed : 0;
      // 松手后的惯性滑行减速更缓，手感更顺
      const rate = scrolling
        ? (Math.abs(state.scrollVel) > s.scrollSpeed * 1.6 ? 2.4 : 3.2)
        : 11;
      const ease = 1 - Math.exp(-rate * dt);
      state.scrollVel += (targetVel - state.scrollVel) * ease;
      if (!scrolling && Math.abs(state.scrollVel) < 0.03) state.scrollVel = 0;
      if (state.expanded) state.scroll += state.scrollVel * dt;
    }
    if (state.expanded) {
      state.scroll = ((state.scroll % s.loopSpan) + s.loopSpan) % s.loopSpan;
    }

    // 拖拽时 1:1 跟手；松手惯性滑行阶段用稍硬的弹簧，避免卡片明显落后于滚动
    const fastGlide = Math.abs(state.scrollVel) > s.scrollSpeed * 1.8;
    const posStiffness = state.dragging ? 1100 : fastGlide ? 520 : 190;
    const posDamping =
      2 * (reduce ? 1 : state.dragging ? 1 : fastGlide ? 0.9 : 0.8) * Math.sqrt(posStiffness);
    const scaleStiffness = 210;
    const popZeta = 1 - 0.85 * s.bounciness;
    const settleZeta = reduce ? 1 : 0.82;
    const substeps = Math.ceil(dt / (1 / 240));
    const h = dt / substeps;
    let moving = Math.abs(state.scrollVel);

    for (let i = 0; i < count; i++) {
      const el = cards[i];
      if (!el) continue;
      const card = body(i);
      const appeared = reduce || state.time - card.born >= s.delay + i * s.stagger;
      const target = appeared
        ? targetFor(i, s, state.expanded, hovered)
        : { ...s.stackSlots[i], scale: 0 };

      // 循环滚动时卡片在视口外从一端回到另一端，直接平移弹簧的当前位置，避免横穿画面
      if (appeared && state.expanded) {
        if (card.wrappedX !== null) {
          const jump = target.x - card.wrappedX;
          if (Math.abs(jump) > s.loopSpan * 0.5) {
            card.x += jump;
            card.vx = 0;
          }
        }
        card.wrappedX = target.x;
      } else {
        card.wrappedX = null;
      }

      const scaleDamping = 2 * (appeared ? settleZeta : popZeta) * Math.sqrt(scaleStiffness);

      for (let k = 0; k < substeps; k++) {
        [card.x, card.vx] = step(card.x, card.vx, target.x, posStiffness, posDamping, h);
        [card.y, card.vy] = step(card.y, card.vy, target.y, posStiffness, posDamping, h);
        [card.rotate, card.vr] = step(card.rotate, card.vr, target.rotate, posStiffness, posDamping, h);
        if (reduce) {
          card.scale = target.scale;
          card.vs = 0;
        } else {
          [card.scale, card.vs] = step(card.scale, card.vs, target.scale, scaleStiffness, scaleDamping, h);
        }
      }

      moving +=
        Math.abs(card.vx) +
        Math.abs(card.vy) +
        Math.abs(card.vr) +
        Math.abs(card.vs) * 100 +
        Math.abs(target.x - card.x) +
        Math.abs(target.y - card.y) +
        Math.abs(target.rotate - card.rotate) +
        Math.abs(target.scale - card.scale) * 100 +
        (appeared ? 0 : 1);

      el.style.transform =
        `translate(-50%, -50%) translate3d(${card.x.toFixed(2)}px, ${card.y.toFixed(2)}px, 0) ` +
        `rotate(${card.rotate.toFixed(3)}deg) scale(${Math.max(0, card.scale).toFixed(4)})`;

      // 用缩放值参与层级排序：卡片放大/缩小时层级连续过渡，不会突然切换
      const baseZ = state.expanded
        ? i
        : Math.round((count - Math.abs(i - middle)) * 10);
      const z = String(baseZ + Math.round(Math.max(0, card.scale) * 1000));
      if (card.z !== z) {
        card.z = z;
        el.style.zIndex = z;
      }
    }

    const active = state.expanded && !state.dragging && state.time >= state.hoverAt && state.hovered >= 0
      ? state.hovered
      : -1;
    if (state.active !== active) {
      state.active = active;
      cards.forEach((el, i) => el.toggleAttribute('data-active', i === active));
    }

    if (moving > 0.02 || state.scrollVel !== 0) raf = requestAnimationFrame(frame);
  };

  const wake = () => {
    if (raf || !alive) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };

  // 命中判定用当前滚动位置下的目标坐标；卡片间留白不触发悬停
  const pick = (event) => {
    const s = settings;
    const rect = root.getBoundingClientRect();
    const px = event.clientX - rect.left - rect.width / 2;
    const py = event.clientY - rect.top - rect.height / 2;
    const halfH = (s.rowH * s.hoverScale) / 2 + 8;
    if (Math.abs(py) > halfH) return -1;

    const halfW = (s.rowW * s.hoverScale) / 2;
    if (state.hovered >= 0) {
      const current = rowTargetX(state.hovered, s);
      if (Math.abs(px - current) <= halfW + 4) return state.hovered;
    }

    let best = -1;
    let distance = Infinity;
    for (let i = 0; i < count; i++) {
      const gap = Math.abs(px - rowTargetX(i, s));
      if (gap < distance) {
        distance = gap;
        best = i;
      }
    }
    if (best < 0) return -1;
    if (distance > s.rowW * 0.5 + 1) return -1;
    return best;
  };

  const updateHover = (event) => {
    if (state.time < state.hoverAt) return;
    const next = pick(event);
    if (next !== state.hovered) {
      state.hovered = next;
      wake();
    }
  };

  const onEnter = () => {
    if (!config.enableHover) return;
    if (!state.expanded) {
      state.expanded = true;
      root.dataset.expanded = 'true';
      state.hovered = -1;
      state.scroll = 0;
      state.scrollVel = 0;
      state.hoverAt = state.time + settings.hoverDelay;
      wake();
    }
  };

  // 按住左右拖拽：卡片内容 1:1 跟手，松手后带惯性滑行
  const startDrag = (event) => {
    state.dragging = true;
    state.dragId = event.pointerId;
    state.dragX = event.clientX;
    state.dragSamples = [{ t: performance.now(), x: event.clientX }];
    state.hovered = -1;
    state.scrollVel = 0;
    root.dataset.dragging = 'true';
    try {
      root.setPointerCapture?.(event.pointerId);
    } catch {}
    wake();
  };

  const moveDrag = (event) => {
    const now = performance.now();
    const dx = event.clientX - state.dragX;
    if (dx !== 0) {
      state.scroll -= dx;
      // 拖拽期间直接同步卡片位置，让内容严格跟手，不产生弹簧延迟
      for (let i = 0; i < count; i++) {
        const card = bodies[i];
        if (!card) continue;
        const appeared =
          reduce || state.time - card.born >= settings.delay + i * settings.stagger;
        if (appeared) {
          card.x += dx;
          card.vx = 0;
        }
      }
      state.dragX = event.clientX;
      state.dragSamples.push({ t: now, x: event.clientX });
      while (
        state.dragSamples.length > 8 ||
        (state.dragSamples.length > 1 && now - state.dragSamples[0].t > 120)
      ) {
        state.dragSamples.shift();
      }
      wake();
    }
  };

  const endDrag = (event, cancelled = false) => {
    if (!state.dragging || (event && event.pointerId !== state.dragId)) return;
    const now = performance.now();
    if (event && !cancelled) {
      const last = state.dragSamples[state.dragSamples.length - 1];
      if (!last || last.x !== event.clientX) {
        state.dragSamples.push({ t: now, x: event.clientX });
      }
    }
    let fling = 0;
    const samples = state.dragSamples;
    if (!cancelled && samples.length >= 2) {
      const first = samples[0];
      const last = samples[samples.length - 1];
      if (now - last.t < 90 && last.t > first.t) {
        fling = (-(last.x - first.x) / (last.t - first.t)) * 1000;
      }
    }
    state.scrollVel = clamp(fling, -settings.maxFlingSpeed, settings.maxFlingSpeed);
    state.dragging = false;
    state.dragId = null;
    state.dragSamples = [];
    root.dataset.dragging = 'false';
    try {
      if (event) root.releasePointerCapture?.(event.pointerId);
    } catch {}
    wake();
  };

  const onDown = (event) => {
    if (!config.enableHover) return;
    if (event.button !== undefined && event.button !== 0) return;
    if (!state.expanded) {
      onEnter();
      return;
    }
    event.preventDefault();
    startDrag(event);
  };

  const onMove = (event) => {
    if (!config.enableHover) return;
    if (state.dragging && event.pointerId === state.dragId) {
      event.preventDefault();
      moveDrag(event);
      return;
    }
    if (!state.expanded) onEnter();
    updateHover(event);
  };

  const onUp = (event) => endDrag(event);
  const onCancel = (event) => endDrag(event, true);

  const onLeave = () => {
    if (state.dragging) return;
    // 小屏自动展开模式下不因指针离开而收回叠放
    if (shouldAutoExpand()) {
      if (state.hovered !== -1) {
        state.hovered = -1;
        wake();
      }
      return;
    }
    if (state.expanded || state.hovered !== -1) {
      state.expanded = false;
      root.dataset.expanded = 'false';
      state.hovered = -1;
      state.scroll = 0;
      state.scrollVel = 0;
      state.hoverAt = Infinity;
      wake();
    }
  };

  const onDragStart = (event) => event.preventDefault();

  root.addEventListener('pointerenter', onEnter);
  root.addEventListener('pointermove', onMove);
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointerup', onUp);
  root.addEventListener('pointerleave', onLeave);
  root.addEventListener('pointercancel', onCancel);
  root.addEventListener('dragstart', onDragStart);

  // 小屏进入页面即展开并开始自动滚动
  if (shouldAutoExpand()) {
    state.expanded = true;
    root.dataset.expanded = 'true';
    state.hoverAt = settings.hoverDelay;
  }
  wake();

  let resizeRaf = 0;
  const onResize = () => {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      settings = makeSettings();
      applyCss();
      if (shouldAutoExpand() && !state.expanded) {
        state.expanded = true;
        root.dataset.expanded = 'true';
        state.hovered = -1;
        state.hoverAt = state.time + settings.hoverDelay;
      }
      wake();
    });
  };
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
  ro?.observe(root);
  window.addEventListener('resize', onResize);

  return {
    destroy() {
      alive = false;
      cancelAnimationFrame(raf);
      cancelAnimationFrame(resizeRaf);
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
      root.removeEventListener('pointerenter', onEnter);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointerup', onUp);
      root.removeEventListener('pointerleave', onLeave);
      root.removeEventListener('pointercancel', onCancel);
      root.removeEventListener('dragstart', onDragStart);
    }
  };
}
