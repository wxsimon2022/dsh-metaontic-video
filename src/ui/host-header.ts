// DSH floats sidebar and new-session controls at the top left when its rail collapses.
// Measure the host slot rather than the independent project rail inside the plugin.
export function headerInset(left:number, top:number) {
  return top < 44 ? Math.max(0, Math.ceil(88 - left)) : 0;
}

export function createHostHeaderRef() {
  let cleanup: (() => void) | undefined;
  return (header:HTMLElement | null) => {
    cleanup?.();
    cleanup=undefined;
    if (!header) return;
    const measure=()=>{
      const {left,top}=header.getBoundingClientRect();
      header.style.setProperty('--mov-host-inset',headerInset(left,top)+'px');
    };
    measure();
    const observer=typeof ResizeObserver==='undefined' ? null : new ResizeObserver(measure);
    observer?.observe(header);
    window.addEventListener('resize',measure);
    document.addEventListener('transitionend',measure,true);
    cleanup=()=>{
      observer?.disconnect();
      window.removeEventListener('resize',measure);
      document.removeEventListener('transitionend',measure,true);
    };
  };
}
