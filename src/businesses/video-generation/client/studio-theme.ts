import summit from './summit.jpg';

export const STUDIO_CSS = `
.mov-panel .mov-st-page :is(article,summary,p,strong,small){overflow-wrap:anywhere}
.mov-panel .mov-st-page summary{cursor:pointer}
.mov-panel .mov-st-page details p{white-space:pre-wrap;max-height:12em;overflow:auto}
.mov-panel .mov-st-page footer:empty{display:none}
.mov-panel .mov-st-page .mov-wb-button:not(.mov-ws-primary),.mov-panel .mov-project-library .mov-st-actions .mov-ws-secondary{color:var(--home-text);background:var(--home-surface)}
.mov-panel .mov-st-page .mov-st-cards .mov-wb-button[aria-pressed=true]{color:var(--home-brand-text);background:var(--home-brand-soft);border-color:var(--home-brand)}
.mov-panel .mov-project-library .mov-project-item>label{padding:8px 12px;cursor:pointer}
.mov-panel .mov-project-library .mov-st-project-actions{padding-right:40px}
.mov-panel .mov-st-page .mov-st-task p{line-height:1.6}
.mov-panel .mov-st-page .mov-st-task video{max-width:100%}
.mov-panel[data-rail=collapsed] .mov-panel-grid{grid-template-columns:minmax(0,1fr)}
.mov-panel[data-layout=workspace] .mov-panel-toolbar{height:58px;padding-inline:max(2.4cqw,var(--mov-host-inset,0px)) 2.4cqw}
.mov-panel[data-layout=project] .mov-panel-toolbar{padding-left:max(16px,var(--mov-host-inset,0px))}
.mov-panel .mov-panel-toolbar{padding-top:var(--mov-host-offset,0px);min-height:calc(48px + var(--mov-host-offset,0px))}
.mov-panel-toolbar .mov-panel-actions{flex:none}
.mov-panel-toolbar .mov-panel-brand h1{overflow:hidden;text-overflow:ellipsis}
@container mov-panel-width (max-width:380px){.mov-panel[data-layout=workspace] .mov-panel-brand h1{display:none}}
.mov-panel[data-layout=workspace] .mov-panel-path h1{font-size:20px;letter-spacing:-.04em}
.mov-studio-brand{padding-left:12px;border-left:1px solid var(--home-border);white-space:nowrap;font-size:14px}
.mov-studio-nav{display:flex;align-self:stretch;gap:clamp(10px,2.6cqw,48px);overflow:auto;scrollbar-width:none}
.mov-studio-nav button{white-space:nowrap;padding:3px 2px 0;border:0;border-bottom:3px solid transparent;background:none;color:var(--home-secondary);cursor:pointer}
.mov-studio-nav button:hover{color:var(--home-brand-text)}
.mov-studio-nav button[aria-current]{color:var(--home-text);font-weight:600;border-color:var(--home-brand)}
.mov-studio-nav button:focus-visible{outline-offset:-3px}
@container mov-panel-width (max-width:980px){
  .mov-studio-brand{display:none}
  .mov-panel[data-layout=workspace] .mov-panel-toolbar{flex-wrap:wrap;gap:0 8px;height:auto;padding-top:calc(6px + var(--mov-host-offset,0px));padding-inline:2.4cqw}
  .mov-panel[data-layout=workspace] .mov-panel-path{margin-left:max(0px,calc(var(--mov-host-inset,0px) - 2.4cqw))}
  .mov-studio-nav{order:3;width:100%;min-height:40px;gap:4cqw}
  .mov-studio-nav button{font-size:13px}
  .mov-panel[data-layout=workspace] .mov-panel-path h1{font-size:16px}
  .mov-panel[data-layout=workspace] .mov-panel-actions{gap:0}
}
.mov-panel-home{position:relative;isolation:isolate;min-height:100%;padding:0 max(5cqw, (100% - 1440px)/2) 36px;background:var(--home-surface)}
.mov-panel-home::before{content:'';position:absolute;inset:0 0 auto;height:clamp(280px,34cqw,550px);z-index:-1;
  background:linear-gradient(0deg,var(--home-surface),transparent 34%),
    linear-gradient(90deg,var(--home-surface) 4%,color-mix(in srgb,var(--home-surface) 88%,transparent) 25%,transparent 68%),
    url("${summit}") 83% center/cover}
.mov-panel-home-intro{padding:clamp(38px,6cqw,94px) 4% clamp(32px,6cqw,90px)}
.mov-panel-home .mov-panel-eyebrow,.mov-studio-mode{display:flex;align-items:center;gap:8px;color:var(--home-secondary);font-weight:500}
.mov-panel-home .mov-panel-eyebrow{font-size:clamp(14px,1.4cqw,20px)}
.mov-panel-home .mov-panel-eyebrow .mov-wb-icon{width:1.4em;height:1.4em;color:var(--home-brand)}
.mov-panel-home h2{font-size:clamp(26px,3.8cqw,60px);line-height:1.2;margin:16px 0 8px;letter-spacing:-.035em}
.mov-panel-home-intro p{margin:0;font-size:clamp(14px,1.38cqw,20px);color:var(--home-secondary)}
.mov-panel-composer{margin:0 3%;padding:18px 20px;border:1px solid var(--home-border-strong);border-radius:18px;background:var(--home-surface);box-shadow:0 8px 32px rgb(31 45 77 / .08)}
.mov-panel-composer:focus-within{border-color:var(--home-brand)}
.mov-panel-composer textarea{display:block;width:100%;height:clamp(70px,6cqw,102px);padding:0 3px;border:0;resize:none;background:transparent;color:var(--home-text);font-size:clamp(15px,1.35cqw,20px)}
.mov-panel-composer textarea:focus-visible{outline:none}
.mov-panel-composer textarea::placeholder{color:var(--home-muted)}
.mov-panel-composer-footer,.mov-panel-section-head,.mov-studio-templates{display:flex;align-items:center;flex-wrap:wrap;gap:8px 1cqw}
.mov-studio-mode{padding-right:1.6cqw;border-right:1px solid var(--home-border)}
.mov-panel-composer select{font:inherit;background:var(--home-surface);color:var(--home-secondary);border:0;border-radius:6px;height:34px;cursor:pointer}
.mov-panel-composer select:hover{background:var(--home-hover)}
.mov-panel-composer .mov-studio-file{max-width:100%;white-space:normal;overflow-wrap:anywhere;margin:0 6px 8px 0}
.mov-panel[data-layout=workspace] .mov-panel-start[data-primary]{margin-left:auto;height:40px;border-color:transparent;padding:0 18px;background:var(--home-brand);color:var(--home-on-brand);font-size:15px}
.mov-panel[data-layout=workspace] .mov-panel-start[data-primary]:hover:not(:disabled){background:var(--home-brand-hover)}
.mov-studio-templates{justify-content:space-around;margin:22px 3% 0}
.mov-panel-home :is(.mov-studio-templates,.mov-panel-section-head) .mov-wb-button{border-color:transparent;color:var(--home-secondary);font-size:14px}
.mov-panel-home :is(.mov-studio-templates,.mov-panel-section-head) .mov-wb-button:hover{color:var(--home-brand-text);background:var(--home-brand-soft)}
.mov-studio-templates .mov-wb-icon{width:19px;height:19px}
.mov-panel-section-head{margin:clamp(24px,3.4cqw,56px) 0 14px;justify-content:space-between}
.mov-panel-section-head h3{margin:0;font-size:clamp(19px,2cqw,28px)}
.mov-panel-continue-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;list-style:none;margin:0;padding:0}
.mov-panel-continue-item{width:100%;display:grid;grid-template-columns:minmax(0,1fr);gap:6px;background:transparent;border:0;padding:0;text-align:left;cursor:pointer;color:var(--home-text)}
.mov-studio-cover{position:relative;display:grid;place-items:center;overflow:hidden;aspect-ratio:16/9;border-radius:12px;background:linear-gradient(150deg,var(--home-brand-soft),var(--home-hover));color:var(--home-brand-text)}
.mov-studio-cover .mov-wb-icon{width:30px;height:30px}
.mov-studio-cover img{position:absolute;width:100%;height:100%;object-fit:cover}
.mov-panel-continue-item:hover .mov-studio-cover{outline:2px solid var(--home-brand)}
.mov-panel-continue-copy{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0}
.mov-panel-continue-copy strong{font-size:15px;font-weight:600}
.mov-panel-continue-copy time,.mov-panel-continue-empty,.mov-panel-continue-state{color:var(--home-muted);font-size:12px;white-space:nowrap}
.mov-panel-continue-empty{white-space:normal;padding:24px;text-align:center;background:var(--home-canvas);border-radius:12px}
@container(max-width:860px){
  .mov-panel-continue-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .mov-panel-home-intro,.mov-panel-composer{margin:0;padding-inline:12px}
  .mov-panel-home::before{background-position:center,center,64% center}
  .mov-studio-templates{margin:14px 0 0;justify-content:center}
}
@container(max-width:560px){
  .mov-panel-home::before{opacity:.42}
  .mov-panel-home-intro{padding:28px 0}
  .mov-panel-composer-footer{gap:6px;font-size:12px}
  .mov-studio-mode,.mov-panel-continue-copy time{display:none}
  .mov-panel-composer .mov-panel-start[data-primary]{width:100%}
  .mov-panel-home .mov-studio-templates .mov-wb-button{font-size:13px;padding-inline:5px}
}
@container(max-width:360px){.mov-panel-continue-grid{grid-template-columns:1fr}}
`;

export const STUDIO_TOOLS_CSS = `
.mov-st-page{max-width:1440px;margin:auto;padding:24px clamp(12px,4cqw,56px)}
.mov-st-page .mov-project-library{padding:22px 0}
.mov-st-page :is(input,select){min-width:0;max-width:100%}
.mov-st-page p,.mov-st-page small,.mov-st-helper{color:var(--home-secondary);font-size:13px}
.mov-st-page :is(h2,p){margin:6px 0}
.mov-st-actions,.mov-st-page footer,.mov-st-mentions,.mov-st-refs,.mov-st-options,.mov-st-helper{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.mov-st-actions h2{margin-right:auto}
.mov-st-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,250px),1fr));gap:16px;margin:20px 0}
.mov-st-cards article,.mov-st-task{display:grid;gap:10px;padding:14px;border:1px solid var(--home-border);border-radius:14px;background:var(--home-surface);overflow-wrap:anywhere}
.mov-st-cards article{grid-template-columns:minmax(0,1fr);align-content:start}
.mov-st-cards :is(img,video),.mov-st-map{width:100%;height:154px;object-fit:contain;background:var(--home-brand-soft);border-radius:10px}
.mov-st-map{padding:16px;display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:6px;overflow:hidden;background-image:radial-gradient(var(--home-border-strong) 1px,transparent 1px);background-size:14px 14px}
.mov-st-map span,.mov-st-mentions span{font-size:12px;color:var(--home-brand-text);background:var(--home-hover);padding:3px 7px;border-radius:6px}
.mov-st-task{display:flex;align-items:center;flex-wrap:wrap;margin:12px 0}
.mov-st-task div{flex:1 1 190px;min-width:0}
.mov-st-task :is(img,video){width:156px;max-height:100px}
.mov-st-polish textarea{width:100%;min-height:200px;color:inherit;background:var(--home-canvas)}
.mov-st-polish p{white-space:pre-wrap;overflow-wrap:anywhere}
.mov-st-refs>div{width:144px;max-width:100%;display:grid;grid-template-columns:minmax(0,1fr);margin-bottom:12px}
.mov-st-refs :is(img,video){width:100%;height:80px;object-fit:contain;background:var(--home-hover);border-radius:8px}
.mov-st-refs button{overflow:hidden}
.mov-st-options{flex-basis:100%;max-height:120px;overflow:auto}
.mov-st-helper{margin:10px 3%;font-size:12px}
.mov-st-helper button,.mov-st-mentions .mov-wb-button,.mov-st-helper .mov-wb-button{font-size:12px;border-color:transparent}
.mov-st-helper details{flex-basis:100%;cursor:pointer}
.mov-st-helper details p{white-space:pre-line}
.mov-st-helper>span{margin-left:auto}
.mov-st-project-actions{display:flex;gap:4px;flex-wrap:wrap;padding:6px}
.mov-st-project-actions .mov-wb-button{font-size:12px;padding:0 6px}
.mov-panel .mov-studio-nav{gap:clamp(10px,1.6cqw,32px)}
.mov-studio-nav{scrollbar-width:thin}
@container mov-panel-width (max-width:760px){.mov-studio-nav{flex-wrap:wrap;height:auto;gap:0 12px}.mov-studio-nav button{min-height:34px}}
@container(max-width:600px){.mov-st-helper{margin-inline:0}.mov-st-helper>span{margin-left:0}}
`;
