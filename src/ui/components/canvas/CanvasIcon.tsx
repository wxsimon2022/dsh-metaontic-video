const paths = {
  plan:'M10 3q0 8-8 9 8 1 8 9 1-8 9-9-8-1-9-9ZM19 2v5m-2.5-2.5h5',
  character:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2c0-7 16-7 16 0v2',
  template:'M3 3h7v8H3zM14 3h7v5h-7zM3 15h7v6H3zM14 12h7v9h-7z',
  image:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l5-5 4 4 5-6 4 5M10 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z',
  video:'M5 5h9q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM16 10l6-4v12l-6-4',
  storyboard:'M3 5h18v14H3zM9 5v14m6-14v14',
  prompt:'M4 8V4h16v4M12 4v16m-4 0h8',
  run:'M6 4l14 8-14 8Z',
  assets:'M3 7V5q0-1 2-1h5l3 3h6q2 0 2 2v9q0 2-2 2H5q-2 0-2-2ZM3 10h18',
  tasks:'M9 6h12M9 12h12M9 18h12M2 5l2 2 3-4M2 11l2 2 3-4M3 18h2',
  settings:'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM17 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  up:'m6 15 6-6 6 6', down:'m6 9 6 6 6-6', close:'M6 6l12 12M18 6 6 18',
  undo:'M9 5 3 11l6 6M3 11h11q6 0 6 6v2',
  redo:'m15 5 6 6-6 6M21 11H10q-6 0-6 6v2',
  layout:'M3 3h7v7H3zM14 14h7v7h-7zM10 6h5q3 0 3 3v5M14 18H9q-3 0-3-3v-5',
  fit:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6M8 8h8v8H8z',
};

export function CanvasIcon({name}:{name:keyof typeof paths}) {
  return <svg className="mov-canvas-icon" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]}/>
  </svg>;
}
