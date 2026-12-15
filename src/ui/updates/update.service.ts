/** 浏览器端 updates：由入口注入宿主 React 与共享依赖。 */
import { readBundleInventory } from '../../platform/migration/bundle-inventory.js';
import {
  PLUGIN_PACKAGE,
  UPDATE_ATTEMPTS,
  UPDATE_MIRROR,
  UPDATE_CACHE_KEY,
  UPDATE_MAX_AGE_MS,
  UPDATE_REGISTRY_PATH,
  UPDATE_SPEC,
} from '../../shared/constants/plugin.js';

// 同一客户端内，设置页与工作台共享一次宿主更新及最终显示结果。
const activeUpdates = new Map<string, { target: string; done: Promise<void>; result: Map<string, string> }>();

function reportUpdateFailure(code: string) {
    try {
        if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
            void window.fetch('/metaontic-video/update-diagnostic', {
                method: 'POST', mode: 'same-origin', headers: { 'X-Mov-Update': code },
            }).catch(() => {});
        }
    } catch { /* 诊断失败不能影响更新 */ }
}

export function createUpdates({ h, fetchSource }: any) {
    // 仓库地址、缓存键与重试次数统一写在 src/shared/constants/plugin.ts。
    /** 构建时由 esbuild --define 注入的版本号；从源码直接跑（没注入）时为空串。 */
    const PLUGIN_VERSION = typeof __PLUGIN_VERSION__ === 'string'
      ? __PLUGIN_VERSION__.trim().replace(/^v/i, '')
      : '';

    /** 比较 x.y.z：远端确实比本地新才返回 true；任一边认不出来就当作没有更新。 */
    function isNewerVersion(remote, local) {
      const parse = (text) => {
        const m = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(String(text || ''));
        return m ? { core: m.slice(1,4).map(Number), pre: m[4]?.split('.') || [] } : null;
      };
      const next = parse(remote), current = parse(local);
      if (!next || !current) return false;
      for (let i = 0; i < 3; i++) if (next.core[i] !== current.core[i]) return next.core[i] > current.core[i];
      if (!next.pre.length || !current.pre.length) return !next.pre.length && Boolean(current.pre.length);
      for (let i = 0; i < Math.max(next.pre.length, current.pre.length); i++) {
        const a = next.pre[i], b = current.pre[i];
        if (a === b) continue;
        if (a === undefined || b === undefined) return b === undefined;
        const an = /^\d+$/.test(a), bn = /^\d+$/.test(b);
        if (an && bn) return Number(a) > Number(b);
        if (an !== bn) return !an;
        return a > b;
      }
      return false;
    }

    function updateBell(t, latest, current) {
      if (!isNewerVersion(latest, current)) return null;
      const label = t('versionNew', { version: latest });
      return h('span', { key: 'update-bell', className: 'mov-update-bell', 'data-field': 'update-bell', role: 'img', 'aria-label': label, title: label },
        h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, [
          h('path', { key: 'body', d: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9' }),
          h('path', { key: 'clapper', d: 'M10 21h4M12 2V1' }),
        ]));
    }

    /** 带超时的 GET（检查更新只读公开文件，不带任何本机凭据）。 */
    async function fetchUpdateSource(url, ms = 12000) {
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = controller ? window.setTimeout(() => controller.abort(), ms) : null;
      try {
        const response = await fetch(url, {
          headers: { accept: 'application/json' },
          signal: controller ? controller.signal : undefined,
          cache: 'no-store',
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        return { json: async () => data };
      } finally {
        if (timer) window.clearTimeout(timer);
      }
    }

    async function fetchInstallableVersions() {
      let result;
      try {
        result = await (await (fetchSource || fetchUpdateSource)(UPDATE_REGISTRY_PATH, 8000)).json();
      } catch {
        throw new Error('暂时无法读取中国镜像源，请稍后重新检查。');
      }
      if (result?.status !== 'ready' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(result.version || '')) {
        throw new Error('中国镜像源尚未提供可核对的正式版。');
      }
      return [result.version];
    }

    async function fetchRecentVersions() {
      return fetchInstallableVersions();
    }
    async function fetchLatestVersion() {
      return (await fetchRecentVersions())[0];
    }

  const PLUGIN_BUILD_ID=typeof __PLUGIN_BUILD_ID__==='string'?__PLUGIN_BUILD_ID__:'';
  return { PLUGIN_BUILD_ID, PLUGIN_VERSION, UPDATE_CACHE_KEY, UPDATE_MAX_AGE_MS, fetchLatestVersion, fetchRecentVersions, PLUGIN_PACKAGE, UPDATE_SPEC, UPDATE_ATTEMPTS, isNewerVersion, updateBell };
}

/** Only a live response matching both installed version and build identity proves activation. */
export async function verifyRuntimeInstallation(version:string,options:any={}) {
 const get=options.fetcher||(typeof fetch==='function'?fetch:null);
 if(!get)return false;
 for(let i=0;i<(options.attempts??3);i++){
  let timer:any;
  const controller=typeof AbortController==='function'?new AbortController():null;
  try{
   const result:any=await Promise.race([
    (async()=>{const response=await get('/metaontic-video/runtime-version',{cache:'no-store',credentials:'same-origin',signal:controller?.signal});return response.ok?await response.json():null;})(),
    new Promise(resolve=>{timer=setTimeout(()=>{controller?.abort();resolve(null);},options.timeoutMs??1500);}),
   ]);
   const running=result?.running,installed=result?.installed;
   if(running?.version===version&&installed?.version===version&&/^[a-f0-9]{64}$/.test(running?.buildId||'')&&running.buildId===installed.buildId)return true;
  }catch{}finally{if(timer!==undefined)clearTimeout(timer);}
  if(i+1<(options.attempts??3))await (options.wait?options.wait():new Promise(resolve=>setTimeout(resolve,400)));
 }
 return false;
}

// Harness may unmount both React surfaces while replacing the package.
// Keep a bounded, read-only status outside those roots until the original request settles.
function showReplacementStatus(message: string, pending: string) {
    if (typeof document === 'undefined' || !document.body) return;
    const node = document.createElement('div');
    node.setAttribute('role', 'status');
    node.setAttribute('data-metaontic-video', 'update');
    node.style.cssText = 'position:fixed;right:16px;bottom:20px;z-index:2147483646;max-width:min(360px,85vw);padding:10px 14px;border-radius:12px;background:Canvas;color:CanvasText;border:1px solid GrayText;box-shadow:0 4px 18px #0002;font:14px/1.6 system-ui;pointer-events:none';
    node.textContent = message;
    document.body.appendChild(node);
    let removal;
    const finish = (text: string) => {
        clearTimeout(timeout);
        clearTimeout(removal);
        node.textContent = text;
        removal = setTimeout(() => node.remove(), 10000);
    };
    const timeout = setTimeout(() => finish(pending), 120000);
    return finish;
}

export function createUpdateActions(context: any) {
/**
 * 上次的版本检查结果（存在浏览器本地）：`fresh` 表示还没过期，
 * 先用缓存显示结果；进入完整设置页仍会后台刷新，失败时保留缓存。
 */
function readUpdateCache() {
    try {
        const raw = window.localStorage.getItem(context.UPDATE_CACHE_KEY);
        const saved = raw ? JSON.parse(raw) : null;
        if (!saved || typeof saved !== 'object') {
            return { latest: '', versions: [], at: 0, fresh: false };
        }
        const at = Number(saved.at) || 0;
        return {
            latest: String(saved.latest || ''),
            versions: Array.isArray(saved.versions) ? saved.versions.filter(v => /^\d+\.\d+\.\d+$/.test(v)).slice(0,3) : [],
            at,
            fresh: Boolean(at) && Date.now() - at < context.UPDATE_MAX_AGE_MS,
        };
    }
    catch {
        return { latest: '', versions: [], at: 0, fresh: false };
    }
}

/** 最近三个正式版本及检测时间，旧渠道缓存不再读取。 */
function rememberUpdateCheck(latest, versions = []) {
    try {
        window.localStorage.setItem(context.UPDATE_CACHE_KEY, JSON.stringify({ at: Date.now(), latest, versions }));
    }
    catch {
        // 存不住只是下次打开会再查一遍，不影响这次的显示
    }
}

/** 更新成功后清掉缓存：新版本这次启动就该重新比对一次，不然还挂着「有新版本」。 */
function forgetUpdateCheck() {
    try {
        window.localStorage.removeItem(context.UPDATE_CACHE_KEY);
    }
    catch {
        // 清不掉只是下次打开可能还显示旧结果，不影响更新本身
    }
}

/**
 * 检查更新：读取最近三个已发布正式版本。
 * silent 用于打开设置页时的自动检查——失败不打扰用户，页面上还是上次的结果。
 */
async function checkForUpdate(silent = false) {
    if (!silent) {
        context.setUpdateDeferred?.('');
        try { window.localStorage.removeItem(`${context.UPDATE_CACHE_KEY}.deferred`); } catch {}
        context.setUpdateStatus('working');
        context.setUpdateMessage('');
    }
    const request = context.updateRequest ? ++context.updateRequest.current : 0;
    try {
        const versions = context.fetchRecentVersions ? await context.fetchRecentVersions() : [await context.fetchLatestVersion()];
        const latest = versions[0];
        if (context.updateRequest && request !== context.updateRequest.current) return '';
        context.setUpdateConfirm?.(false);
        context.setUpdateLatest(latest);
        context.setUpdateAt(new Date().toLocaleTimeString());
        context.setUpdateStatus('ok');
        rememberUpdateCheck(latest, versions);
        return latest;
    }
    catch (error) {
        if (context.updateRequest && request !== context.updateRequest.current) return '';
        if (silent)
            return '';
        context.setUpdateStatus('failed');
        context.setUpdateMessage(context.t('versionFailed', { message: error?.message || String(error) }));
        return '';
    }
}

/** 所有在线更新都必须先由用户确认。 */
async function runOnlineUpdate({ target: requestedTarget = '' } = {}) {
    if (context.updateConfirm !== true) return;
    context.setUpdateConfirm(false);
    const target = requestedTarget || context.updateLatest;
    const key = context.PLUGIN_PACKAGE;
    const active = activeUpdates.get(key);
    if (active) {
        if (active.target !== target) {
            context.setUpdateStatus('pending');
            context.setUpdateMessage('已有其他版本正在更新，请稍后重新检查。');
            return;
        }
        context.setUpdateStatus('installing');
        await active.done;
        for (const [setter, value] of active.result) context[setter](value);
        return;
    }
    const result = new Map<string, string>();
    const view = Object.create(context);
    for (const setter of ['setUpdateStatus', 'setUpdateMessage', 'setUpdateLatest']) {
        Object.defineProperty(view, setter, { value: (value: string) => {
            result.set(setter, value);
            context[setter](value);
        } });
    }
    let finishNotice;
    view.showReplacement = () => {
        try {
            finishNotice = showReplacementStatus(context.t('versionReplacing', {version:target}), context.t('versionReplacementUnknown'));
        } catch { /* A missing renderer must not affect the host request. */ }
    };
    const done = performUpdate(view, target);
    activeUpdates.set(key, { target, done, result });
    try { await done; } finally {
        activeUpdates.delete(key);
        const status = result.get('setUpdateStatus');
        const display = status === 'applied' || status === 'restart' || status === 'pending';
        finishNotice?.(display && result.get('setUpdateMessage') || context.t(status === 'failed' ? 'versionReplacementFailed' : 'versionReplacementUnknown'));
    }
}

async function performUpdate(context: any, target: string) {
    if (context.PLUGIN_VERSION && context.isNewerVersion?.(target, context.PLUGIN_VERSION) !== true) {
        context.setUpdateStatus('ok');
        context.setUpdateMessage(context.t('versionLatest'));
        return;
    }
    // 先把「更新中」摆上：重装会把本插件的客户端模块换掉，页面随时可能消失，
    // 用户至少要立刻看到按钮/文案变了，而不是以为点了没反应。
    context.setUpdateStatus('installing');
    context.setUpdateMessage('');
    const probe = context.manager ? context.manager() : { manager: null, tried: ['未注入'] };
    const pluginManager = probe.manager;
    if (!pluginManager || typeof pluginManager.updateBundle !== 'function') {
        reportUpdateFailure('UPDATE_HOST_UNAVAILABLE');
        context.setUpdateStatus('failed');
        context.setUpdateMessage(context.t('versionUpdateUnavailable', { detail: probe.tried.join('，') }));
        return;
    }
    // Local directory links/junctions must never be replaced in-place by pnpm.
    // Inspect the actual recorded source, not navigator.platform or the UI version.
    const readInstalled = async () => {
        const rows = await readBundleInventory(pluginManager);
        return rows.find(row => row?.name === context.PLUGIN_PACKAGE && row.installed === true);
    };
    const stop = (code: string, reason: string) => {
        context.setUpdateStatus('failed');
        reportUpdateFailure(code);
        context.setUpdateMessage(`无法核实插件安装状态：${reason}。未执行替换，请在 Harness 插件页核对安装状态，保留配置和安装目录。`);
    };
    let installedBundle;
    try {
        installedBundle = await readInstalled();
    } catch (error) {
        return stop('UPDATE_INVENTORY_UNAVAILABLE', error?.code === 'timeout' ? '读取宿主插件清单超时' : '宿主未返回有效的插件清单');
    }
    if (!installedBundle) return stop('UPDATE_RECORD_MISSING', '未找到当前插件的安装记录');
    let source = typeof installedBundle.source === 'string' ? installedBundle.source.trim() : '';
    if (source.startsWith(`${context.PLUGIN_PACKAGE}@`)) source = source.slice(context.PLUGIN_PACKAGE.length + 1);
    if (!source) return stop('UPDATE_SOURCE_MISSING', '安装记录缺少来源');
    const linked = /^link:/i.test(source);
    const local = /^(?:file:|[a-z]:[\\/]|[\\/]|~[\\/])/i.test(source);
    if (linked || (local && !/\.(?:tgz|tar\.gz)(?:[?#].*)?$/i.test(source))) {
        context.setUpdateStatus('failed');
        reportUpdateFailure('UPDATE_SOURCE_UNSUPPORTED');
        context.setUpdateMessage('当前为本地目录链接安装，已停止在线更新，未执行替换。目录链接切换为成品包存在文件被清空或仍加载旧目录的风险。请先备份并保留原目录，使用成品包迁移流程；若目录已空，先恢复完整package。不要重置 API密钥或直接卸载。');
        return;
    }
    if (installedBundle.error || installedBundle.meta?.error) {
        return stop('UPDATE_METADATA_UNAVAILABLE', '宿主报告插件元信息异常');
    }
    if (!/^\d+\.\d+\.\d+$/.test(target || '')
        || (context.availableVersions && !context.availableVersions.includes(target))) {
        context.setUpdateStatus('failed');
        context.setUpdateMessage(context.t('versionCheckFirst'));
        return;
    }
    const fail = (message) => { context.setUpdateStatus('failed'); context.setUpdateMessage(message); };
    let outcome;
    // 已安装目标版本时只验证运行状态，不能再次安装或误报失败。
    if (installedBundle.version === target) {
        outcome = { application: 'applied', version: target };
    } else {
        if (installedBundle.version && context.isNewerVersion?.(target, installedBundle.version) !== true) {
            fail(`目标版本 ${target} 不高于已安装的 ${installedBundle.version}，未执行替换。请重新检查更新；配置与任务保留。`);
            return;
        }
        const source = String(installedBundle.source || '').trim();
        const ownSource = source.startsWith(`${context.PLUGIN_PACKAGE}@`) ? source.slice(context.PLUGIN_PACKAGE.length + 1) : source;
        const registrySource = source === context.PLUGIN_PACKAGE || (source.startsWith(`${context.PLUGIN_PACKAGE}@`)
            && !/[/:\\]/.test(ownSource) && !/\.git(?:#|$)/i.test(ownSource));
        if (!registrySource) {
            reportUpdateFailure('UPDATE_SOURCE_UNSUPPORTED');
            fail(`当前安装来源尚未迁移为npm包。请使用已发布的 ${context.PLUGIN_PACKAGE}@${target} 迁移安装来源，保留现有配置，不要先卸载。`);
            return;
        }
        let response;
        let recovered = false;
        let lost = false;
        context.showReplacement();
        try {
            response = await pluginManager.updateBundle(context.PLUGIN_PACKAGE, target, {
                registry: UPDATE_MIRROR,
                requestId: `${context.PLUGIN_PACKAGE}-update-${Date.now()}`,
            });
        } catch { lost = true; }
        const value = response?.ok === true ? response.value : null;
        outcome = value?.result;
        const error = response?.error || outcome?.error;
        const already = ['already-installed', 'plugin-manager/already-installed'].includes(error?.code);
        // 宿主在预检时发现另一入口已装好会返回 invalid-spec。只读核实，不重放请求。
        if (!value?.restore && (lost || already || response?.ok === false ||
            (value?.step === 'check' && outcome?.application === 'failed'))) {
            let current;
            try {
                current = await readInstalled();
                // The native HMR path temporarily removes the row before pnpm finishes.
                // Only poll when the reply was lost and this exact row disappeared.
                for (let n = 0; lost && !current && n < 10; n++) {
                    await (context.waitForReplacement?.() ?? new Promise(resolve => setTimeout(resolve, 5000)));
                    current = await readInstalled();
                }
            } catch { /* 保留原始失败分类 */ }
            if (current?.version === target && !current.error && !current.meta?.error) {
                outcome = { application: 'applied', version: target };
                recovered = true;
            } else if (lost) {
                reportUpdateFailure('UPDATE_UNCONFIRMED');
                context.setUpdateStatus('pending');
                context.setUpdateMessage('更新请求的通信结果未确认，尚未核实目标版本。请稍后检查安装状态，未自动重试。');
                return;
            } else if (already) {
                reportUpdateFailure('UPDATE_CONFLICT');
                fail('宿主提示包已存在，但尚未确认目标版本已安装。请刷新安装状态后再操作；配置与任务保留。');
                return;
            }
        }
        if (!recovered && (error || !outcome || outcome.application === 'failed' || value?.step !== 'install')) {
            const detail = String(error?.diagnostic || error?.message || error?.code || 'unknown');
            const restore = value?.restore;
            reportUpdateFailure(restore?.application === 'failed' ? 'UPDATE_RESTORE_FAILED'
                : /MISSING_TARBALL_INTEGRITY/i.test(detail) ? 'UPDATE_INTEGRITY'
                : value?.step === 'check' ? 'UPDATE_CHECK_FAILED'
                : value?.step === 'remove' ? 'UPDATE_REMOVE_FAILED'
                : value?.step === 'install' ? 'UPDATE_INSTALL_FAILED' : 'UPDATE_HOST_FAILED');
            fail([
                /MISSING_TARBALL_INTEGRITY/i.test(detail) ? context.t('versionUpdateLockfile') : '',
                context.t('versionUpdateFailed', {message: detail}),
                restore?.application === 'failed' ? '原版本恢复未完成，请保留配置与文件并检查宿主安装状态。' : '',
            ].filter(Boolean).join(' '));
            return;
        }
    }
    if (outcome.application === 'cancelled') {
        context.setUpdateStatus('ok');
        context.setUpdateMessage(context.t('versionUpdateCancelled'));
        return;
    }
    if (outcome.version && outcome.version !== target) {
        forgetUpdateCheck();
        context.setUpdateStatus('failed');
        context.setUpdateMessage(`下载包版本为 ${outcome.version}，与已确认的 ${target} 不一致。请重新检查最新版本；配置与任务保留。`);
        return;
    }
    // 装好了：缓存作废，卡片不再是「有新版本」，只报更新结果
    forgetUpdateCheck();
    const version = outcome.version || target;
    context.setUpdateLatest('');
    const applied=outcome.application==='applied' && await (context.verifyRuntime||verifyRuntimeInstallation)(version);
    context.setUpdateStatus(outcome.application === 'restart-required' ? 'restart' : applied ? 'applied' : 'pending');
    context.setUpdateMessage(outcome.application === 'restart-required'
        ? context.t('versionUpdateRestart', { version })
        : context.t(applied ? 'versionUpdateDone' : 'versionUpdatePending', { version }));
}

/** 发现较新的正式版后只请求用户确认，不在后台提交安装操作。 */
function requestUpdateConfirmation(target) {
    if (!/^\d+\.\d+\.\d+$/.test(target || '')
        || context.isNewerVersion?.(target, context.PLUGIN_VERSION) !== true) return false;
    const deferred = context.updateDeferred || (() => {
        try { return window.localStorage.getItem(`${context.UPDATE_CACHE_KEY}.deferred`) || ''; }
        catch { return ''; }
    })();
    if (!context.updateRequired && deferred === target) return false;
    context.setUpdateConfirm?.(true);
    return true;
}
function deferUpdate() {
    context.setUpdateConfirm(false);
    context.setUpdateDeferred(context.updateLatest);
    try { window.localStorage.setItem(`${context.UPDATE_CACHE_KEY}.deferred`, context.updateLatest); } catch {}
}
  return { deferUpdate, readUpdateCache, rememberUpdateCheck, forgetUpdateCheck, checkForUpdate, runOnlineUpdate, requestUpdateConfirmation };
}

/** Ordinary updates are optional: checking and dismissing never install anything. */
export function renderUpdateNotice({ h, t, available, latest, deferred, status, confirmed, onUpdate, onLater, mandatory = false, minimum = '' }) {
  if ((!available && !mandatory) || (!mandatory && deferred === latest) || !confirmed || status === 'installing') return null;
  const shownVersion = latest || minimum;
  return h('div', { key: 'update-confirm-overlay', className: 'mov-update-confirm-overlay',
    'data-field': 'update-confirm-overlay', style: { position: 'fixed', inset: 0, zIndex: 2147483645,
      display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gridTemplateRows: 'minmax(0, 1fr)',
      placeItems: 'center', padding: 16, background: 'rgba(12,14,24,.42)' } }, [
    h('section', { key: 'dialog', role: 'dialog', 'aria-modal': true,
      'aria-label': t('versionNew', { version: shownVersion }), 'data-field': 'update-notice',
      className: 'mov-update-confirm-dialog', style: { width: 'min(440px, 100%)', boxSizing: 'border-box',
        maxHeight: '100%', overflowY: 'auto', overflowWrap: 'anywhere', textAlign: 'start',
        padding: 'clamp(16px, 5vw, 24px)', border: '1px solid color-mix(in srgb, CanvasText 12%, transparent)',
        borderRadius: 16, background: 'var(--wb-surface, Canvas)', color: 'var(--wb-text, CanvasText)',
        boxShadow: '0 16px 48px rgba(0,0,0,.22)', fontSize: 14, lineHeight: 1.6 } }, [
      h('strong', { key: 'title', style: { display: 'block', fontSize: 18, lineHeight: 1.4, fontWeight: 600 } },
        t('versionNew', { version: shownVersion })),
      mandatory ? h('p', { key: 'required', style: { margin: '12px 0 0' } },
        t('versionRequired', { version: minimum || shownVersion })) : null,
      h('p', { key: 'confirm-hint', style: { margin: '12px 0 0', textWrap: 'pretty' } }, t('versionUpdateConfirmHint')),
      mandatory ? null : h('p', { key: 'optional', style: { margin: '8px 0 0', fontSize: 13,
        color: 'color-mix(in srgb, currentColor 72%, transparent)' } }, t('versionOptional')),
      h('div', { key: 'actions', className: 'mov-cmd-row', style: { display: 'flex', flexWrap: 'wrap',
        gap: 10, justifyContent: 'flex-end', marginTop: 20 } }, [
        mandatory ? null : h('button', { key: 'later', type: 'button', style: { minHeight: 36, padding: '0 16px', borderRadius: 8 }, className: 'mov-btn', 'data-action': 'update-later', onClick: onLater }, t('versionLater')),
        h('button', { key: 'update', type: 'button', style: { minHeight: 36, padding: '0 16px', borderRadius: 8 }, className: 'mov-btn mov-btn-primary',
          'data-action': 'update-notice-confirm', onClick: onUpdate }, t('versionUpdate')),
      ]),
    ]),
  ]);
}

/** 已安装版本的发布时间，固定北京时间；不是检查时间或本地构建时间。 */
export function formatReleaseTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Date(date.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}
