// DSH overlays its sidebar and new-session buttons when the host rail collapses.
// On macOS the traffic lights occupy a separate strip BEFORE those buttons.
const hostControls = 88;
const macWindowControls = 92;
const titleRow = 48;

export function headerInset(left:number, top:number, mac=false) {
  return top < titleRow ? Math.max(0, Math.ceil(hostControls + (mac ? macWindowControls : 0) - left)) : 0;
}

export function createHostHeaderRef() {
  let cleanup: (() => void) | undefined;
  return (header:HTMLElement | null) => {
    cleanup?.();
    cleanup=undefined;
    if (!header) return;
    const win=header.ownerDocument.defaultView || window;
    const mac=/Mac/i.test(win.navigator.platform) || /Macintosh/i.test(win.navigator.userAgent);
    const measure=()=>{
      const {left,top,width}=header.getBoundingClientRect();
      const inset=headerInset(left,top,mac);
      // Leave a complete row for the host if the remaining width cannot fit the plugin controls.
      const below=inset>0 && width-inset<390;
      header.style.setProperty('--mov-host-inset',(below?0:inset)+'px');
      header.style.setProperty('--mov-host-offset',(below?Math.ceil(titleRow-top):0)+'px');
    };
    measure();
    const observer=typeof ResizeObserver==='undefined' ? null : new ResizeObserver(measure);
    observer?.observe(header);
    if (header.parentElement) observer?.observe(header.parentElement);
    win.addEventListener('resize',measure);
    const doc=header.ownerDocument;
    doc.addEventListener('transitionend',measure,true);
    doc.addEventListener('transitioncancel',measure,true);
    cleanup=()=>{
      observer?.disconnect();
      win.removeEventListener('resize',measure);
      doc.removeEventListener('transitionend',measure,true);
      doc.removeEventListener('transitioncancel',measure,true);
    };
  };
}
