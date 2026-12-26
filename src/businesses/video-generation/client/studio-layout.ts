import artwork from './studio-art.jpg';

export function studioLayout(h:any, t:any, view:string, page:any, totals:any, commerceRoute:string) {
  const section = {
    projects:[0,'panelAllProjects','projectLibraryDescription','PROJECTS'],
    pickCanvas:[1,'studioCanvas','stBoardHint','CANVAS'],
    target:[1,'studioTarget','stPickBoard','CANVAS'],
    roles:[2,'studioRoles','stRoleLead','CHARACTERS'],
    works:[5,'stWorks','stWorksHint','OUTPUTS'],
    assets:[3,'stAssets','stAssetLead','MEDIA'],
    commerce:[4,commerceRoute==='home'?'commerceHeadline':'commerceNav','commerceSubhead','COMMERCE'],
    tasks:[5,'stTasks','stTaskLead','ACTIVITY'],
  }[view];
  if (!section) return page;
  const [index,label,hint,eyebrow] = section;
  return h('div',{className:'mov-st-layout','data-section':view},
    h('header',{className:'mov-st-heading'},
      h('div',null,h('small',null,'METAONTIC  /  '+eyebrow),
        h('h2',null,t(label),totals[view] != null && h('span',null,totals[view])),
        h('p',null,t(hint))),
      h('span',{className:'mov-st-art','aria-hidden':true,style:{backgroundPosition:(Number(index)%3)*50+'% '+(Number(index)>2?100:0)+'%'}})),
    page);
}

export const LAYOUT_CSS = `
.mov-st-layout{max-width:1520px;margin:auto;padding:clamp(16px,2.4cqw,38px) clamp(14px,5cqw,80px) 52px}
.mov-st-layout :is(.mov-st-page,.mov-studio-roles,.mov-commerce,.mov-project-library){padding:0;max-width:none}
.mov-st-heading{isolation:isolate;position:relative;display:flex;align-items:center;min-height:clamp(154px,15cqw,216px);padding:26px 4%;border-radius:22px;overflow:hidden;background:linear-gradient(108deg,var(--home-brand-soft),var(--home-surface) 65%,var(--home-brand-soft));margin-bottom:26px}
.mov-st-heading>div{max-width:66%;z-index:1}
.mov-st-heading small{display:block;letter-spacing:.15em;font-size:11px;font-weight:650;color:var(--home-brand-text)}
.mov-st-heading h2{display:flex;gap:14px;align-items:center;font-size:clamp(26px,3cqw,44px);line-height:1.22;letter-spacing:-.04em;margin:10px 0 8px}
.mov-st-heading h2 span{font-size:14px;font-weight:500;padding:5px 11px;color:var(--home-brand-text);border:1px solid var(--home-border);border-radius:30px;letter-spacing:0;background:var(--home-surface)}
.mov-st-heading p{margin:0;font-size:14px;color:var(--home-secondary)}
.mov-st-art{position:absolute;width:clamp(190px,21cqw,288px);aspect-ratio:1;right:9%;background:url("${artwork}") no-repeat;background-size:300% 200%;mix-blend-mode:multiply}
:where(.dark,[data-theme=dark],[data-color-scheme=dark]) .mov-st-art{filter:invert(1) hue-rotate(180deg);mix-blend-mode:screen}
.mov-st-layout .mov-wb-button{min-height:34px;border-radius:9px}
.mov-st-layout .mov-ws-primary{padding-inline:17px;border-color:transparent}
.mov-st-layout :is(.mov-st-actions,.mov-ws-section-header){align-items:center;gap:10px;margin-bottom:20px}
.mov-st-layout .mov-st-actions>small{margin-left:auto}
.mov-st-layout .mov-st-actions h2{font-size:20px}
.mov-st-layout :is(.mov-ws-select,.mov-ws-search){border-radius:10px;min-height:36px}
.mov-st-layout :is(.mov-role-grid article,.mov-project-item,.mov-st-cards article,.mov-commerce-compose,.mov-commerce-form,.mov-commerce-product,.mov-st-task){border-radius:16px;box-shadow:0 3px 14px rgb(37 52 100/.035)}
.mov-st-layout :is(.mov-role-grid article,.mov-project-item,.mov-st-cards article,.mov-commerce-product,.mov-st-task):hover{border-color:color-mix(in srgb,var(--home-brand) 45%,var(--home-border));box-shadow:0 8px 22px rgb(37 52 100/.08)}
.mov-st-layout :is(.mov-ws-empty,.mov-commerce-empty,.mov-st-empty){background:var(--home-surface);border:1px dashed var(--home-border-strong);border-radius:16px;min-height:185px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;padding:22px}
.mov-st-layout .mov-st-empty strong{font-size:18px}
.mov-st-layout .mov-st-empty svg{height:34px;width:34px;color:var(--home-brand)}
.mov-st-layout .mov-project-toolbar{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap}
.mov-st-layout .mov-project-tools{flex:1;justify-content:flex-end}
.mov-st-layout .mov-ws-search{max-width:340px}
.mov-st-layout .mov-project-results[data-mode=grid] .mov-project-media{aspect-ratio:16/9;border-radius:15px 15px 0 0}
.mov-st-layout .mov-project-title{font-size:16px}
.mov-st-layout .mov-project-item .mov-project-copy{padding:14px 16px 8px}
.mov-st-layout .mov-project-item .mov-st-project-actions{padding:6px 12px 12px;gap:3px;align-items:center}
.mov-st-project-actions .mov-wb-button{border-color:transparent;color:var(--home-secondary);min-height:28px}
.mov-st-layout .mov-st-project-actions .mov-wb-button{min-height:28px;font-size:12px}
.mov-st-project-actions .mov-wb-button:first-child{background:var(--home-brand-soft);color:var(--home-brand-text)}
.mov-st-layout .mov-project-actions.mov-panel-open{opacity:1;bottom:12px}
.mov-st-layout .mov-project-results[data-mode=list] .mov-project-item{display:flex;flex-wrap:wrap;align-items:center;padding-right:38px}
.mov-st-layout .mov-project-results[data-mode=list] .mov-project-open{flex:1 1 300px}
.mov-st-layout .mov-project-results[data-mode=list] .mov-project-actions{bottom:auto}
.mov-st-layout .mov-role-grid{grid-template-columns:repeat(auto-fill,minmax(min(100%,240px),1fr));gap:20px}
.mov-st-layout .mov-role-card>span{aspect-ratio:4/4.7;background:radial-gradient(ellipse at 50% 20%,var(--home-brand-soft),var(--home-hover));font-size:62px}
.mov-st-layout .mov-role-card strong{font-size:18px;margin-top:6px}
.mov-st-layout .mov-role-grid footer{justify-content:space-between}
.mov-st-layout .mov-role-grid footer button:not(:first-child){border-color:transparent;color:var(--home-muted)}
.mov-st-layout .mov-role-grid footer button:first-child{margin-right:auto}
.mov-st-layout .mov-role-fields{grid-template-columns:repeat(auto-fit,minmax(min(100%,215px),1fr))}
.mov-st-layout .mov-st-cards :is(img,video){height:auto;aspect-ratio:16/10;object-fit:contain}
.mov-st-layout .mov-st-cards strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mov-st-layout .mov-st-cards article{align-content:space-between}
.mov-st-layout .mov-st-cards footer{gap:6px}
.mov-st-layout .mov-st-cards footer button{font-size:12px;padding:0 8px}
.mov-st-layout .mov-st-map svg{width:100%;height:100%}
.mov-st-layout .mov-st-page>.mov-project-library{margin-top:32px;padding-top:26px;border-top:1px solid var(--home-border)}
.mov-st-layout .mov-project-heading h2{font-size:21px}
.mov-st-layout .mov-st-task{padding:16px;gap:18px}
.mov-st-task video,.mov-st-task img{border-radius:10px}
.mov-st-task p{white-space:pre-wrap;max-height:84px;overflow:auto}
.mov-st-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(132px,100%),1fr));gap:14px;margin:16px 0 24px}
.mov-st-metrics button{display:grid;text-align:left;gap:6px;border:1px solid var(--home-border);color:var(--home-secondary);border-radius:14px;background:var(--home-surface);padding:14px 20px;cursor:pointer}
.mov-st-metrics button:hover,.mov-st-metrics button[aria-pressed=true]{border-color:var(--home-brand)}
.mov-st-metrics strong{color:var(--home-text);font-size:24px}
.mov-st-metrics [data-state=failed] strong{color:var(--wb-error)}
.mov-st-layout .mov-commerce-tabs{border:none;gap:14px;margin-bottom:24px;flex-wrap:wrap}
.mov-st-layout .mov-commerce-tabs button{padding:8px 16px;font-size:14px;border:0;background:transparent}
.mov-st-layout .mov-commerce-tabs button[aria-current=page]{color:var(--home-brand-text);background:var(--home-brand-soft)}
.mov-st-layout .mov-commerce-compose{padding:clamp(14px,2cqw,28px)}
.mov-st-layout .mov-commerce-compose h3,.mov-st-layout .mov-commerce-section-head h3{font-size:18px;margin:0 0 12px}
.mov-st-layout .mov-commerce-drop{min-height:128px;border-radius:14px}
.mov-st-layout .mov-commerce-input{min-height:98px;padding:16px;font-size:15px;border-radius:12px}
.mov-st-layout .mov-commerce-saved-product{margin-block:14px;background:transparent;border:none;padding:0}
.mov-st-layout .mov-commerce-actions{margin-top:18px}
.mov-st-layout .mov-commerce-primary{min-height:38px;padding-inline:18px}
.mov-st-layout .mov-commerce-product-media{height:175px}
.mov-st-layout .mov-commerce-form{max-width:none;padding:24px}
.mov-st-layout .mov-commerce-section{margin-top:28px}
.mov-st-layout .mov-commerce-direction{border-radius:14px;overflow:hidden}
@container(min-width:960px){
  .mov-st-layout .mov-commerce[data-commerce-home]{display:grid;grid-template-columns:minmax(0,1fr) 32%;gap:20px 24px}
  .mov-st-layout .mov-commerce-tabs{grid-column:1/-1;margin:0}
  .mov-st-layout .mov-commerce[data-commerce-home] .mov-commerce-section{margin:0}
  .mov-st-layout .mov-commerce-directions{grid-template-columns:1fr;gap:12px}
  .mov-st-layout .mov-commerce-direction{position:relative;height:136px;background:var(--home-brand-soft)}
  .mov-st-layout .mov-commerce-direction img{width:100%;height:100%;object-fit:cover}
  .mov-st-layout .mov-commerce-direction strong{position:absolute;left:10px;bottom:10px;padding:5px 12px;border-radius:10px;background:var(--home-surface)}
}
@container(max-width:760px){
  .mov-st-heading{padding:18px}
  .mov-st-heading>div{max-width:70%}
  .mov-st-art{width:38cqw;right:0}
  .mov-st-layout .mov-st-actions>small{margin:0;flex-basis:100%}
  .mov-st-layout .mov-ws-search{max-width:100%}
  .mov-st-layout .mov-st-actions>*{max-width:100%}
  .mov-st-layout .mov-project-tools{justify-content:start}
  .mov-st-layout .mov-project-select select{max-width:48cqw}
}
@container(max-width:490px){.mov-st-heading p{font-size:12px}.mov-st-heading h2{font-size:22px}.mov-st-heading small{font-size:9px}.mov-st-heading>div{max-width:78%}.mov-st-art{right:-4%;width:32cqw;opacity:.78}.mov-st-layout .mov-commerce-tabs{gap:4px}.mov-st-layout .mov-commerce-tabs button{padding:6px 9px;font-size:13px}}
`;

export const DESIGN_CSS = `
.mov-role-editor.mov-design{width:min(1000px,96vw);padding:clamp(14px,3vw,32px);max-height:92vh;overscroll-behavior:contain;container:designer/inline-size}
.mov-design h2{margin:0 0 20px}
.mov-role-steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.mov-role-steps button{display:grid;gap:4px;padding:10px 4px;cursor:pointer;border-radius:12px;border:1px solid var(--home-border);color:inherit;background:var(--home-surface);font:inherit;overflow-wrap:anywhere}
.mov-role-steps button[aria-pressed=true]{border-color:var(--home-brand);background:var(--home-brand-soft);color:var(--home-brand-text)}
.mov-role-steps button:disabled{opacity:.58;cursor:default}
.mov-design-grid{display:grid;grid-template-columns:39% minmax(0,1fr);gap:26px;min-width:0;border:0;padding:0;margin:0}
.mov-design-stage{display:flex;align-items:center;justify-content:center;align-content:start;gap:12px;flex-wrap:wrap;min-width:0}
.mov-design-stage>a,.mov-design-placeholder{width:100%;display:grid;justify-items:center;align-content:center;min-height:310px;border-radius:16px;background:var(--home-brand-soft);color:var(--home-brand-text)}
.mov-design-stage>a img{width:100%;max-height:44vh;object-fit:contain}
.mov-design-placeholder .mov-st-art{position:static;width:min(100%,240px);background-position:100% 0}
.mov-design-versions{display:flex;gap:6px;max-width:100%;overflow:auto}
.mov-design-versions button{position:relative;border-radius:8px;padding:2px;border:2px solid transparent;background:none;cursor:pointer}
.mov-design-versions button[aria-pressed=true]{border-color:var(--home-brand)}
.mov-design-versions img{width:58px;height:68px;object-fit:cover;border-radius:6px}
.mov-design-versions small{position:absolute;bottom:4px;left:4px;color:white;background:#1c2255bb}
.mov-design label{font-size:13px;color:var(--home-secondary)}
.mov-design select{display:block;width:100%;max-width:100%;text-overflow:ellipsis}
.mov-design .mov-role-fields{gap:12px;grid-template-columns:repeat(2,minmax(0,1fr))}
.mov-design .mov-ws-select{min-height:37px;margin-top:4px}
.mov-design-options{margin:16px 0}
.mov-design footer{padding-top:16px;border-top:1px solid var(--home-border)}
.mov-design-confirm img{max-width:100%;max-height:26vh}
.mov-design-confirm blockquote{margin:16px 0;background:var(--home-hover);border-radius:12px;padding:16px;white-space:pre-wrap;overflow-wrap:anywhere}
@container designer (max-width:670px){.mov-design-grid{grid-template-columns:minmax(0,1fr)}.mov-design-placeholder,.mov-design-stage>a{min-height:110px}.mov-design-placeholder .mov-st-art{width:120px}.mov-design footer{position:sticky;bottom:0;background:var(--home-surface);padding:10px 0}}
`;
