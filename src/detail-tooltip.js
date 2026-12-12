const targets = '[data-detail-trait], [data-detail-champion]';

export function attachDetailTooltip(render) {
  const tip = document.createElement('div');
  tip.className = 'detail-tooltip';
  tip.id = 'detail-tooltip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  let anchor;
  let previousDescription;
  let timer;
  let dismiss;

  function targetOf(node) {
    return node instanceof Element ? node.closest(targets) : null;
  }

  function inside(node) {
    return node instanceof Node && tip.contains(node);
  }

  function hide() {
    clearTimeout(timer);
    clearTimeout(dismiss);
    if (anchor && !tip.hidden) {
      if (previousDescription) anchor.setAttribute('aria-describedby', previousDescription);
      else anchor.removeAttribute('aria-describedby');
    }
    anchor = null;
    tip.hidden = true;
  }

  function place(target) {
    const edge = 9;
    const rect = target.getBoundingClientRect();
    const { width, height } = tip.getBoundingClientRect();
    const clamp = (value, maximum) => Math.min(Math.max(edge, value), Math.max(edge, maximum - edge));
    const right = rect.right + edge + width < innerWidth;
    const left = rect.left - edge - width >= 0;
    const x = right ? rect.right + edge : left ? rect.left - width - edge : rect.left;
    const y = right || left ? rect.top : rect.bottom + edge + height < innerHeight ? rect.bottom + edge : rect.top - height - edge;
    tip.style.left = `${clamp(x, innerWidth - width)}px`;
    tip.style.top = `${clamp(y, innerHeight - height)}px`;
  }

  function show(target, delay) {
    clearTimeout(dismiss);
    if (target === anchor) return;
    hide();
    anchor = target;
    timer = setTimeout(async () => {
      const contents = await render(target).catch(() => null);
      if (!contents || anchor !== target || !target.isConnected) return;
      (target.closest('dialog[open]') ?? document.body).append(tip);
      tip.replaceChildren(contents);
      tip.hidden = false;
      tip.scrollTop = 0;
      place(target);
      previousDescription = target.getAttribute('aria-describedby');
      target.setAttribute('aria-describedby', [previousDescription, tip.id].filter(Boolean).join(' '));
    }, delay);
  }

  function leave() {
    clearTimeout(dismiss);
    dismiss = setTimeout(hide, 140);
  }

  document.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch') return;
    if (inside(event.target)) {
      clearTimeout(dismiss);
      return;
    }
    const target = targetOf(event.target);
    if (target) show(target, 180);
  });
  document.addEventListener('pointerout', (event) => {
    if (event.pointerType === 'touch' || inside(event.relatedTarget)) return;
    if ((targetOf(event.target) === anchor || inside(event.target)) && targetOf(event.relatedTarget) !== anchor) leave();
  });
  document.addEventListener('focusin', (event) => {
    const target = targetOf(event.target);
    if (target && event.target.matches(':focus-visible')) show(target, 0);
  });
  document.addEventListener('focusout', (event) => {
    if (targetOf(event.target) === anchor && targetOf(event.relatedTarget) !== anchor) leave();
  });
  document.addEventListener('pointerdown', (event) => { if (!inside(event.target)) hide(); });
  document.addEventListener('scroll', (event) => {
    if (!anchor || inside(event.target)) return;
    if (anchor.matches(':focus-visible, :hover')) {
      const { top, bottom, left, right } = anchor.getBoundingClientRect();
      if (bottom > 0 && top < innerHeight && right > 0 && left < innerWidth) {
        if (!tip.hidden) place(anchor);
        return;
      }
    }
    hide();
  }, true);
  window.addEventListener('resize', hide);
  document.addEventListener('close', hide, true);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !tip.hidden) {
      hide();
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  return (container) => { if (anchor && container.contains(anchor)) hide(); };
}
