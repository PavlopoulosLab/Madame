/** Calls `run` in the next frame after `el` has changed its size, and returns the function that ends this. A layout change
 * made inside the callback of the observer itself can change `el` again in the same frame, which browsers report as a loop. */
export function onResize(el: Element, run: () => void) {
  let frame = 0;
  const o = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(run); });
  o.observe(el);
  return () => { o.disconnect(); cancelAnimationFrame(frame); };
}

/** Sets a custom property of CSS, only when its value is new. */
export function setVar(el: HTMLElement | SVGElement, name: string, value: string) {
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
}
