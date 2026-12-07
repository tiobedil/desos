// The short message that appears above the bottom toolbar. Any code that sets the text of
// #canvas-status shows it; it goes away by itself after a few seconds, or when it is dismissed.
// Pointing at it, or focusing its button, holds it open, so there is time to read it.
const SECONDS = 5;

// A toast is a wrapper, its message element, and a close button. The one above the toolbar is the
// default; the Load drawer has its own, because the page behind a modal drawer cannot be reached.
// onHide runs whenever the message goes away, by itself or dismissed.
export function watchToast({ toast = document.querySelector('#canvas-toast'), text = document.querySelector('#canvas-status'), close = document.querySelector('#canvas-toast-close'), onHide } = {}) {
  let timer = 0, held = false;
  const hide = () => { clearTimeout(timer); timer = 0; text.textContent = ''; };
  const arm = () => { clearTimeout(timer); if (!held && text.textContent) timer = setTimeout(hide, SECONDS * 1000); };
  new MutationObserver(() => {
    const shown = text.textContent !== '';
    if (toast.hidden === shown) toast.hidden = !shown;
    if (!shown) onHide?.();
    arm();
  }).observe(text, { childList: true, characterData: true, subtree: true });
  close.addEventListener('click', hide);
  const hold = value => () => { held = value; if (value) { clearTimeout(timer); timer = 0; } else arm(); };
  toast.addEventListener('pointerenter', hold(true)); toast.addEventListener('pointerleave', hold(false));
  toast.addEventListener('focusin', hold(true)); toast.addEventListener('focusout', event => { if (!toast.contains(event.relatedTarget)) hold(false)(); });
}
