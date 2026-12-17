/** 浏览器端 theme：由入口注入宿主 React 与共享依赖。 */
export function createTheme() {
const TOKENS = {
      text: 'var(--dsw-alias-label-primary, #18181b)',
      muted: 'var(--dsw-alias-label-caption, #71717a)',
      border: 'var(--dsw-alias-border-l2, #e5e5e8)',
      cardFill: 'var(--dsw-alias-settings-card-fill, transparent)',
      controlFill: 'var(--dsw-specific-input-major, transparent)',
      primaryFill: 'var(--dsw-alias-button-primary-fill, #18181b)',
      accent: 'var(--dsw-alias-link, #2563eb)',
      error: 'var(--dsw-alias-state-error-primary, #d9534f)',
      success: 'var(--dsw-alias-state-success-primary, #2e9e5b)',
    };

    // 控件的外观（边框 / 圆角 / 高度 / 聚焦圈）统一放进 PAGE_CSS 的 .mov-input，
    // 内联样式只留布局（宽度），免得改一处样式要在两处同步。
    const inputStyle = { width: '100%', boxSizing: 'border-box' };

    /**
     * 页面静态样式：能 hover / focus 的效果（按钮、表格行、输入聚焦圈）内联样式表达不了，
     * 所以集中在这张表里；class 统一 mov- 前缀，避免和宿主其他插件串味。
     */
    const PAGE_CSS = `
      /* 仅收紧包含本插件设置的宿主详情区，不依赖宿主生成的 CSS 类名。 */
      div:has(> section[data-plugin-config] .mov-page) { margin-top: 12px; gap: 16px; }
      /* 整页纵向排布：块与块之间统一 16px，比一整片表单好扫 */
      .mov-page { display: flex; flex-direction: column; gap: 24px; width: 100%; max-width: 960px; margin: 0 auto; padding: 0; color: ${TOKENS.text}; }
      /* 分组靠留白和分割线组织，不再把每组内容装进一张卡片 */
      .mov-section { display: flex; flex-direction: column; gap: 16px; padding: 20px 0; border: 0; border-bottom: 1px solid ${TOKENS.border}; border-radius: 0; background: transparent; }
      .mov-section:first-of-type { padding-top: 0; }
      .mov-interface { border-bottom: 0; padding-bottom: 0; }
      .mov-model-card { background: ${TOKENS.cardFill}; }
      .mov-advanced { display: block; }
      .mov-advanced-toggle { cursor: pointer; font-size: 14px; font-weight: 600; color: ${TOKENS.text}; }
      .mov-advanced-toggle .mov-hint { display: block; margin: 4px 0 0; font-weight: 400; }
      .mov-advanced-toggle:focus-visible { outline: 2px solid ${TOKENS.accent}; outline-offset: 5px; border-radius: 4px; }
      .mov-advanced-body { display: flex; flex-direction: column; gap: 20px; border-top: 1px solid ${TOKENS.border}; margin-top: 16px; padding-top: 16px; }
      .mov-advanced-body .mov-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 20px; align-items: start; }
      .mov-advanced-body .mov-field-wide { grid-column: auto; }
      .mov-advanced-group { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
      .mov-advanced-group + .mov-advanced-group { border-top: 1px solid ${TOKENS.border}; padding-top: 20px; }
      .mov-advanced-group .mov-label { min-height: 30px; display: flex; align-items: flex-end; }
      .mov-advanced-tools .mov-grid { grid-template-columns: minmax(0, 1fr); }
      .mov-advanced-tools .mov-label { min-height: 0; }
      .mov-interface .mov-grid,
      .mov-advanced-group[data-group="advancedPicture"] .mov-grid { grid-template-columns: minmax(0, 1fr); }

      @container (max-width: 480px) { .mov-advanced-body .mov-grid { grid-template-columns: minmax(0, 1fr); } .mov-advanced-group .mov-label { min-height: 0; } }
      .mov-advanced { container-type: inline-size; }
      .mov-section-head { display: flex; align-items: center; gap: 16px; min-width: 0; }
      .mov-section-head::after { content: ""; flex: 1 1 auto; height: 1px; background: ${TOKENS.border}; }
      .mov-section-head > .mov-section-title { flex: 0 0 auto; }
      .mov-section-head > .mov-section-title::after { display: none; }
      .mov-section-title { display: flex; align-items: center; gap: 12px; font-size: 15px; font-weight: 600; line-height: 1.4; color: ${TOKENS.text}; }
      .mov-section-title::after { content: ""; flex: 1 1 auto; height: 1px; background: ${TOKENS.border}; }
      /* 两列自适应：单列至少 240px，窄面板自动落成一列 */
      .mov-parameter-group { container-type: inline-size; display: flex; flex-direction: column; gap: 12px; min-width: 0; }
      .mov-parameter-group + .mov-parameter-group { border-top: 1px solid ${TOKENS.border}; padding-top: 16px; }
      .mov-parameter-heading { font-size: 12px; font-weight: 600; color: ${TOKENS.muted}; }
      .mov-parameter-group .mov-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; }
      @container (max-width: 480px) { .mov-parameter-group .mov-grid { grid-template-columns: minmax(0, 1fr); } }
      .mov-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 16px 20px; }
      .mov-field { display: flex; flex-direction: column; min-width: 0; }
      .mov-model-settings { display: flex; flex-direction: column; gap: 16px; min-width: 0; padding: 16px; border: 1px solid ${TOKENS.border}; border-radius: 10px; background: var(--dsw-alias-settings-card-fill, transparent); }
      .mov-model-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
      .mov-model-grid-single { grid-template-columns: minmax(0, 1fr); }
      .mov-model-settings > .mov-model-grid { padding-top: 16px; border-top: 1px solid ${TOKENS.border}; }
      .mov-model-settings > .mov-model-card { padding-top: 16px; border-top: 1px solid ${TOKENS.border}; }
      .mov-model-card { display: flex; flex-direction: column; gap: 12px; padding: 0; border: 0; border-radius: 0; background: transparent; min-width: 0; }
      .mov-parameter-group > .mov-card { border: 0; padding: 0; background: transparent; }
      @container (max-width: 600px) { .mov-model-grid { grid-template-columns: minmax(0, 1fr); } }

      .mov-av-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; container-type: inline-size; }
      .mov-av-card { display: flex; flex-direction: column; min-width: 0; padding: 0; gap: 8px; border: 0; border-radius: 0; background: transparent; }
      .mov-av-card + .mov-av-card { border-left: 1px solid ${TOKENS.border}; padding-left: 24px; }
      .mov-av-card > .mov-label { margin-bottom: -2px; }
      .mov-av-card .mov-hint { margin-top: auto; }
      .mov-switch { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 36px; padding: 0; border: 0; background: transparent; font-size: 13px; color: ${TOKENS.text}; cursor: pointer; }
      .mov-switch span { order: 0; }
      /* 跟随 Harness 插件启用开关，轨道与滑块均退出宿主全局超椭圆样式。 */
      .mov-switch input { appearance: none; cursor: pointer; order: 1; flex: 0 0 36px; width: 36px; height: 20px; min-height: 20px; max-height: 20px; box-sizing: border-box; padding: 2px; margin: 0; border: 0; border-radius: 999px; corner-shape: round; background: var(--dsw-alias-border-l3, #8884); position: relative; }
      .mov-switch input::after { content: ''; position: absolute; width: 16px; height: 16px; left: 2px; top: 2px; border-radius: 50%; corner-shape: round; background: var(--dsw-alias-switch-thumb, #fff); transition: transform .12s ease; }
      .mov-switch input:checked { background: var(--dsw-alias-brand-primary, #18181b); }
      .mov-switch input:checked::after { transform: translateX(16px); background: var(--dsw-alias-label-primary-foreground, #fff); }
      .mov-switch input:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, ${TOKENS.accent})); outline-offset: 2px; }
      @container (max-width: 480px) { .mov-av-grid { grid-template-columns: minmax(0, 1fr); } .mov-av-card + .mov-av-card { border-left: 0; border-top: 1px solid ${TOKENS.border}; padding-left: 0; padding-top: 16px; } }
      @media (prefers-reduced-motion: reduce) { .mov-switch input, .mov-switch input::after { transition: none; } }

      /* 开关没有标签行，靠底对齐才能跟旁边输入框的控制线齐平 */
      .mov-field-switch { justify-content: flex-end; }
      .mov-field-wide { grid-column: 1 / -1; }
      .mov-label { display: block; font-size: 12px; color: ${TOKENS.muted}; margin-bottom: 4px; }
      .mov-input { padding: 6px 10px; border-radius: 7px; border: .5px solid ${TOKENS.border}; background: ${TOKENS.controlFill}; color: ${TOKENS.text}; font: inherit; font-size: 13px; height: 32px; transition: border-color .14s ease, box-shadow .14s ease; }
      .mov-key-control { display: flex; align-items: center; gap: 6px; min-width: 0; }
      .mov-key-control .mov-input { flex: 1 1 0; width: 0; min-width: 0; }
      .mov-key-eye { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 32px; height: 32px; padding: 0; border: 0; border-radius: 6px; color: ${TOKENS.muted}; background: transparent; cursor: pointer; }
      .mov-key-eye:hover { color: ${TOKENS.text}; background: ${TOKENS.controlFill}; }
      .mov-key-eye:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
      .mov-key-verify { flex: 0 0 auto; height: 32px; min-height: 32px; white-space: nowrap; }
      .mov-input:focus, .mov-input:focus-visible { outline: none; border-color: ${TOKENS.accent}; box-shadow: 0 0 0 3px color-mix(in srgb, ${TOKENS.accent} 16%, transparent); }
      /* 模型 ID 与可执行文件路径很长：等宽字体 + 省略，不把整行撑变形 */
      .mov-mono { font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace; font-size: 12.5px; }
      .mov-card { display: flex; flex-direction: column; gap: 12px; padding: 20px 0 0; border: 0; border-top: 1px solid ${TOKENS.border}; border-radius: 0; background: transparent; }
      .mov-current-version { display: inline-flex; align-items: center; gap: 6px; flex: 1 1 120px; }
      .mov-update-bell { display: inline-flex; flex: 0 0 auto; color: ${TOKENS.text}; transform-origin: 50% 10%; animation: mov-bell-swing 1.6s ease-in-out infinite; }
      @keyframes mov-bell-swing { 0%, 60%, 100% { transform: rotate(0deg); } 10%, 30% { transform: rotate(-18deg); } 20%, 40% { transform: rotate(18deg); } 50% { transform: rotate(-8deg); } }
      @media (prefers-reduced-motion: reduce) { .mov-update-bell { animation: none; } }
      .mov-card-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
      .mov-card-title { font-size: 13px; font-weight: 600; color: ${TOKENS.text}; }
      .mov-hint { font-size: 12px; color: ${TOKENS.muted}; line-height: 1.5; }
      .mov-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; box-sizing: border-box; flex: 0 0 auto; width: auto; min-width: 80px; height: 32px; min-height: 32px; padding: 0 12px; border-radius: 7px; border: .5px solid ${TOKENS.border}; background: transparent; color: ${TOKENS.text}; font: inherit; font-size: 13px; font-weight: 500; line-height: 1; text-align: center; cursor: pointer; white-space: nowrap; transition: background .14s ease, border-color .14s ease, color .14s ease, opacity .14s ease; }
      .mov-support-action { flex: 0 0 auto; width: auto; min-width: 0; height: 28px; min-height: 28px; gap: 4px; padding: 0 10px; border: .5px solid transparent; box-shadow: inset 0 0 0 var(--dsh-hairline-width, .5px) var(--dsh-button-outline-color, var(--dsw-alias-border-l3)); border-radius: var(--dsw-radius-sm, 6px); font-size: 12px; line-height: 18px; white-space: nowrap; }
      .mov-sponsor-group { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
      .mov-sponsor-label { color: ${TOKENS.text}; font-size: 12px; line-height: 18px; }
      .mov-sponsor-logo { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 24px; color: inherit; text-decoration: none; overflow: visible; }
      .mov-sponsor-logo > img { display: block; width: 18px; height: 18px; object-fit: contain; }
      .mov-support-action[data-tooltip] { position:relative; overflow:visible; }
      .mov-support-action[data-tooltip]::after, .mov-sponsor-logo::after { content: attr(data-tooltip); position: absolute; z-index: 99999; left: 50%; bottom: calc(100% + 4px); padding: 5px 8px; border: 1px solid ${TOKENS.border}; border-radius: 6px; background: ${TOKENS.cardFill}; color: ${TOKENS.text}; box-shadow: 0 3px 10px rgba(0,0,0,.16); font-size: 12px; font-weight: 400; line-height: 1.4; white-space: nowrap; pointer-events: none; opacity: 0; visibility: hidden; transform: translate(-50%, 3px); transition: opacity .12s ease, transform .12s ease, visibility .12s; }
      .mov-support-action[data-tooltip]::after { background:var(--dsw-alias-tooltip-fill, Canvas); color:CanvasText; width:max-content; max-width:min(260px, 65vw); white-space:normal; text-align:center; }
      .mov-support-action[data-tooltip]:is(:hover,:focus-visible)::after,
      .mov-sponsor-logo:hover::after, .mov-sponsor-logo:focus-visible::after { opacity: 1; visibility: visible; transform: translate(-50%, 0); }
      .mov-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, #f0f0f2); border-color: ${TOKENS.border}; color: ${TOKENS.text}; }
      .mov-btn:active:not(:disabled) { background: var(--dsw-alias-interactive-bg-active, #e9e9ec); }
      .mov-btn:focus-visible { outline: 2px solid ${TOKENS.accent}; outline-offset: 2px; }
      .mov-btn:disabled { opacity: .45; cursor: default; pointer-events: none; }
      .mov-btn-sm { height: 28px; min-height: 28px; padding: 0 10px; font-size: 12px; }
      .mov-btn-primary { height: 36px; min-height: 36px; padding: 0 14px; border-color: ${TOKENS.primaryFill}; background: ${TOKENS.primaryFill}; color: var(--dsw-alias-label-primary-inverted, #fff); font-weight: 500; }
      .mov-btn-primary:hover:not(:disabled) { background: ${TOKENS.primaryFill}; color: var(--dsw-alias-label-primary-inverted, #fff); opacity: .88; }
      .mov-btn-primary:active:not(:disabled) { background: ${TOKENS.primaryFill}; opacity: .78; }
      .mov-quota-actions { display: flex; gap: 8px; flex: 0 0 auto; }
      .mov-support-dialog { width: min(420px, calc(100vw - 32px)); max-height: calc(100vh - 32px); padding: 0; border: 1px solid ${TOKENS.border}; border-radius: 12px; color: ${TOKENS.text}; background: ${TOKENS.cardFill}; overflow: auto; }
      .mov-support-dialog::backdrop { background: rgba(0, 0, 0, .45); }
      .mov-support-content { padding: 16px; display: flex; flex-direction: column; gap: 12px; }
      .mov-support-content p { margin: 0; }
      .mov-community-qr { display: block; width: min(100%, 320px); height: auto; align-self: center; background: white; }
      .mov-trailing { margin-left: auto; }
      /* 额度：三个数字块，一眼分清剩余 / 已用 / 总额度 */
      .mov-quota-compact { padding: 8px 12px; gap: 10px 14px; flex-direction: row; align-items: center; flex-wrap: wrap; }
      .mov-quota-compact .mov-card-head { min-height: 24px; flex: 0 0 auto; gap: 8px; }
      .mov-quota-compact .mov-stats { display: flex; flex: 1 1 auto; flex-wrap: wrap; gap: 8px 16px; min-width: 0; }
      .mov-quota-compact .mov-stat { flex-direction: row; align-items: baseline; justify-content: space-between; gap: 6px; padding: 0; border: 0; border-radius: 0; white-space: nowrap; }
      .mov-quota-compact .mov-stat-label { font-size: 11px; white-space: nowrap; }
      .mov-quota-compact .mov-stat-value { font-size: 14px; }
      .mov-quota-compact .mov-foot-note { font-size: 10px; white-space: nowrap; flex: 0 0 auto; }
      .mov-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 12px 24px; }
      .mov-stat { display: flex; flex-direction: column; gap: 4px; padding: 0; border: 0; border-radius: 0; }
      .mov-stat-label { font-size: 11.5px; color: ${TOKENS.muted}; }
      .mov-stat-value { font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
      .mov-foot-note { font-size: 11.5px; color: ${TOKENS.muted}; }
      /* ffmpeg 安装命令：一行等宽、可复制，不用撑满整行 */
      .mov-cmd-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
      .mov-tag { flex: 0 0 auto; min-width: 132px; font-size: 12px; color: ${TOKENS.muted}; }
      .mov-code { flex: 0 0 auto; max-width: 100%; padding: 6px 10px; border-radius: 8px; border: 1px solid ${TOKENS.border}; background: ${TOKENS.controlFill}; font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace; font-size: 12px; white-space: pre-wrap; word-break: break-all; }
      /* 使用记录：斑马纹 + 细表头，模型列吃掉剩余宽度 */
      /* 面板很窄时表格横向滚动，也不把「时间」挤成两行 */
      .mov-table { display: flex; flex-direction: column; margin: 0 -6px; overflow-x: auto; }
      .mov-table-head, .mov-table-row { display: grid; grid-template-columns: 106px 78px minmax(72px, 1fr) 84px 60px; align-items: center; gap: 10px; padding: 8px 10px; }
      .mov-table-head > :nth-child(1), .mov-table-row > :nth-child(1) { white-space: nowrap; }
      .mov-table-head { font-size: 11px; letter-spacing: .03em; color: ${TOKENS.muted}; border-bottom: 1px solid ${TOKENS.border}; }
      .mov-table-row { font-size: 12.5px; border-radius: 8px; }
      .mov-table-row:nth-child(even) { background: transparent; }
      .mov-table-row:hover { background: var(--dsw-alias-interactive-bg-hover, #f0f0f2); }
      /* 费用与结果两列右对齐，数字竖着对得齐 */
      .mov-table-head > :nth-child(4), .mov-table-row > :nth-child(4),
      .mov-table-head > :nth-child(5), .mov-table-row > :nth-child(5) { text-align: right; }
      .mov-model { min-width: 0; overflow: hidden; color: ${TOKENS.muted}; white-space: nowrap; text-overflow: ellipsis; font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace; }
      .mov-num { font-variant-numeric: tabular-nums; }
      /* 结果用胶囊标签，比裸文字更容易一眼扫到 */
      .mov-chip { display: inline-flex; align-items: center; justify-content: center; padding: 1px 8px; border-radius: 999px; font-size: 11.5px; line-height: 1.7; }
      .mov-chip-ok { color: ${TOKENS.success}; background: rgba(46, 158, 91, .12); }
      .mov-chip-bad { color: ${TOKENS.error}; background: rgba(217, 83, 79, .12); }
      /* 注册表单：输入框吃掉多余宽度，两个按钮不换行 */
      .mov-register-form { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
      /* 底部操作条：上边线把「保存」和配置内容分开 */
      .mov-footer { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 12px 2px 2px; border-top: 1px solid ${TOKENS.border}; }
      .mov-notice { margin: 0; font-size: 12px; color: ${TOKENS.muted}; line-height: 1.5; }
    `;
  return { TOKENS, inputStyle, PAGE_CSS };
}
