import { createCanvasPage } from '../../ui/pages/canvas/CanvasPage.js';
import { requestWorkbench } from './client/workbench-reader.js';
import { createWorkbenchSessions, isVideoWorkbenchSession } from './client/workbench-sessions.js';
import { createProjectWorkbench } from './client/project-workbench.js';
import { createAssetLibrary, registerSessionAssetLibrary } from './client/asset-library.js';
import { createNotificationBanner } from '../../ui/components/notifications.js';
import { followConfiguredEntries } from '../../ui/components/configured-entries.js';
import { createSupportAction, renderProductSuggestion } from '../../ui/components/support-action.js';
import { registerAuthNotice } from '../../ui/components/auth-notice.js';
import { createToolResultView } from './client/tool-result.js';
import { createMediaPreview } from './client/media-preview.js';
import { VIDEO_DELIVERY_NODE_KIND, VIDEO_RESULT_NODE_KIND, createVideoDeliveryDefinition, createVideoDeliveryNode, createVideoResultDefinition, createVideoResultNode } from './client/conversation-media.js';
import { createComposerMedia } from './client/composer-media.js';
/** Harness 浏览器入口：装配设置页、进度视图和宿主服务。 */
import { createTheme } from '../../ui/components/theme.js';
import { createVideoProgress } from './client/progress.js';
import { createClientConfig } from './client/config.js';
import { createDictionaries } from './client/locale.js';
import { createSettingsState } from './client/state.js';
import { createUpdates } from '../../ui/updates/update.service.js';
import { createPolicyHook } from '../../ui/updates/update-policy.js';
import { createSettingsPage } from './client/settings.js';
import { createUpdateHint, createUpdateHintView, ensureUpdateHintStyles } from '../../ui/updates/update-notice.js';
import { createSidebarPanel } from './client/panel.js';
import dramaCover from './client/template-covers/drama.jpg';
import productCover from './client/template-covers/product.jpg';
import documentaryCover from './client/template-covers/documentary.jpg';
import presenterCover from './client/template-covers/presenter.jpg';
import sceneryCover from './client/template-covers/scenery.jpg';
import freeCover from './client/template-covers/free.jpg';
import iconMark from '../../../icon.svg';

import { GUIDE_URL, PANEL_ID } from '../../shared/constants/plugin.js';

export function createVideoClient(require) {
    const React = require('react');
    const h = React.createElement;
    const { TOKENS, inputStyle, PAGE_CSS } = createTheme();
    const { MediaPreview } = createMediaPreview({ React, h });
    const VideoResultNode = createVideoResultNode({ h, MediaPreview });
    const { videoExecutionSource, VideoProgressDock, InlineVideoProgress } = createVideoProgress({ React, h, TOKENS });
    const { PLUGIN_OWNED_KEYS, SELECTS, optionLabel, FIELD_BY_KEY, SECTIONS, formatMoney, NS, NAMESPACE } = createClientConfig();
    const { zh, en } = createDictionaries();
    const { useSnapshot, same, validateSettings, persistConnection, persistBatch } = createSettingsState({ React });
    const { PLUGIN_VERSION, UPDATE_CACHE_KEY, UPDATE_MAX_AGE_MS, fetchLatestVersion, fetchRecentVersions, PLUGIN_PACKAGE, UPDATE_SPEC, UPDATE_ATTEMPTS, isNewerVersion, updateBell } = createUpdates({ h });
    // 设置页的依赖统一走一个对象：宿主 React（React/h/useSnapshot）、主题与字段
    // （TOKENS/inputStyle/SELECTS/optionLabel/FIELD_BY_KEY/SECTIONS/formatMoney/PAGE_CSS）、
    // 设置状态（same/validateSettings/persistConnection/persistBatch/PLUGIN_OWNED_KEYS）、
    const NotificationBanner = createNotificationBanner({ React, h, TOKENS });
    const useVersionPolicy = createPolicyHook(React, PLUGIN_VERSION);
    const { makePage } = createSettingsPage({ NotificationBanner, useVersionPolicy, useSnapshot, React, h, TOKENS, same, validateSettings, persistConnection, PLUGIN_OWNED_KEYS, persistBatch, PLUGIN_VERSION, UPDATE_CACHE_KEY, UPDATE_MAX_AGE_MS, fetchLatestVersion, SELECTS, inputStyle, optionLabel, FIELD_BY_KEY, SECTIONS, formatMoney, PLUGIN_PACKAGE, UPDATE_SPEC, UPDATE_ATTEMPTS, isNewerVersion, updateBell, PAGE_CSS });
    return {
      inject: ['slots', 'locale', 'configForms', 'uiSession'],
      apply(ctx, { settings }) {
        ctx.effect(() => ctx.uiSession.provide({
          hooks: ['videoExecutions'],
          resolve: (binding) => ({ hooks: { videoExecutions: videoExecutionSource(binding.eventSource, binding.sessionId) } }),
        }), 'metaontic-video: actual video execution');
        const t = ctx.locale.bind(NS);
        const suggestion = () => renderProductSuggestion(h, t);
        const { ToolResultView } = createToolResultView({ h, MediaPreview, suggestion, InlineVideoProgress });
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'metaontic-video: dictionaries');
        const sessions = ctx.get?.('sessions');
        let storage;
        try { storage = window.localStorage; } catch { /* Desktop policies can disable storage. */ }
        const workbenchSessions = createWorkbenchSessions(storage);
        ctx.effect(() => {
          if (!sessions?.list) return;
          const observe = () => workbenchSessions.observe(sessions.list.getSnapshot());
          const unsubscribe = sessions.list.subscribe(observe);
          observe();
          return unsubscribe;
        }, 'metaontic-video: new workbench sessions');
        const AssetLibrary = createAssetLibrary({ React, h, MediaPreview, t });
        ctx.effect(() => registerSessionAssetLibrary(ctx, AssetLibrary, t, {
          current: ctx.uiSession?.adapter?.current,
          sessions,
          isEligible: (id: string) => isVideoWorkbenchSession(sessions?.list?.getSnapshot?.()?.byId?.[id]),
        }), 'metaontic-video: session-scoped asset library');
        const mountPromotedVideo = (owner: any) => {
          const conversation = owner?.get?.('uiConversation') ?? ctx.get?.('uiConversation');
          if (typeof conversation?.events?.register !== 'function' || typeof owner?.slots?.inject !== 'function') return;
          const VideoDeliveryNode = createVideoDeliveryNode({ h, MediaPreview, suggestion });
          owner.effect(() => conversation.events.register(createVideoResultDefinition()), 'metaontic-video: promoted video result node');
          owner.effect(() => conversation.events.register(createVideoDeliveryDefinition()), 'metaontic-video: promoted video delivery node');
          owner.slots.inject('conversation.chat.node', () => owner.slots.register({
            name: 'conversation.chat.node', key: VIDEO_RESULT_NODE_KIND,
          }, VideoResultNode));
          owner.slots.inject('conversation.chat.node', () => owner.slots.register({
            name: 'conversation.chat.node', key: VIDEO_DELIVERY_NODE_KIND,
          }, VideoDeliveryNode));
        };
        if (typeof ctx.inject === 'function') ctx.inject(['uiConversation'], mountPromotedVideo);
        else mountPromotedVideo(ctx);
        const ProjectWorkbench = createProjectWorkbench({ React, h, t, MediaPreview, VideoProgressDock, suggestion });
        const ComposerMedia = createComposerMedia({ React, h, t });
        ctx.effect(() => ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock', id: 'metaontic-video-draft-media', order: -21,
        }, ComposerMedia)), 'metaontic-video: referenced media preview');
        const SupportAction = createSupportAction({ React, t, PAGE_CSS });
        ctx.effect(() => ctx.slots.inject('plugins.detail.actions', () => ctx.slots.register({
          name: 'plugins.detail.actions', id: 'metaontic-video-support', locale: NS,
        }, SupportAction)), 'metaontic-video: support action');
        ctx.effect(() => ctx.slots.inject('conversation.chat.node', () => registerAuthNotice(ctx, h, t)), 'metaontic-video: friendly service authentication notice');
        const form = ctx.configForms.get(NAMESPACE);
        for (const tool of ['video_generate', 'video_extend', 'video_status', 'video_prepare_image', 'video_project', 'video_estimate', 'video_script']) {
          ctx.effect(() => ctx.slots.inject('tool.call.toolview', () =>
            ctx.slots.register({ name: 'tool.call.toolview', key: tool, locale: NS }, ToolResultView)),
          `metaontic-video: ${tool} progress`);
        }
        ctx.effect(() => ctx.slots.inject('conversation.input.dock', () =>
          ctx.slots.register({ name: 'conversation.input.dock', id: 'metaontic-video-progress', order: -20 },
            VideoProgressDock)), 'metaontic-video: visible video progress');
        // 在线更新要用宿主的插件管理服务。它不是一个 `remote` 上的属性，而是宿主远程层按
        // 「命名空间服务」注册的独立服务，名字就是带点的 `remote.pluginManager`（cordis 的
        // `ctx.get()` 认这种名字）；所以先按全名取，取不到再退回属性写法，两条都记下来，
        // 失败时把结果写进提示里，省得又变成「点了没反应」。
        // 包一层 getter：点击时才取，重装过程里本插件马上会被卸掉，引用要赶在卸载之前拿到。
        const pluginManager = () => {
          const tried = [];
          const shape = (value) => (value === undefined ? 'undefined' : (value === null ? 'null' : typeof value));
          try {
            const direct = typeof ctx.get === 'function' ? ctx.get('remote.pluginManager') : undefined;
            if (direct && typeof direct.listBundles === 'function' && typeof direct.updateBundle === 'function') return { manager: direct, tried };
            tried.push(`remote.pluginManager=${shape(direct)}`);
          } catch (error) {
            tried.push(`remote.pluginManager 抛错：${error && error.message ? error.message : String(error)}`);
          }
          try {
            const remote = typeof ctx.get === 'function' ? ctx.get('remote') : undefined;
            const nested = remote && remote.pluginManager;
            if (nested && typeof nested.listBundles === 'function' && typeof nested.updateBundle === 'function') return { manager: nested, tried };
            tried.push(`remote=${shape(remote)}`);
          } catch (error) {
            tried.push(`remote 抛错：${error && error.message ? error.message : String(error)}`);
          }
          return { manager: null, tried };
        };
        const getWorkspaces = () => {
          try { return ctx.get?.('workspaces'); }
          catch { return undefined; }
        };
        const Page = makePage({ form, t, manager: pluginManager });
        // 第三方 bundle 的配置页注册到 plugins.bundle.config，以 npm 包名为 key；
        // 打开「已安装插件」里的 metaontic-video 详情页时显示在描述与组件行之间。
        settings.register({ id: 'video', namespace: PLUGIN_PACKAGE, locale: NS, Page });
        // 面板组件要用当前配置快照与界面字典（form/t 在 apply 里才有），所以在这里构造。
        const { PanelIcon, VideoPanel } = createSidebarPanel({ React, h, t, PANEL_ID, GUIDE_URL, LOGO_SVG: iconMark, ProjectWorkbench, CanvasPage:createCanvasPage(React), videoExecutionSource,
          templateCovers: { drama:dramaCover, product:productCover, documentary:documentaryCover, presenter:presenterCover, scenery:sceneryCover, free:freeCover }, });
        // 有更新时只在入口那一行点一个红点：展开时贴在这行右端（原来写「有更新」的位置），收起时落在图标角上，
        // 入口名字本身不带文字。状态放在 update-hint 的轻量 store 里：宿主渲染那一行，拿不到设置页的 state。
        ensureUpdateHintStyles();
        const updateHint = createUpdateHint({ version: PLUGIN_VERSION, isNewerVersion, fetchRecentVersions, cacheKey: UPDATE_CACHE_KEY, maxAge: UPDATE_MAX_AGE_MS });
        const { UpdateHintDot, UpdateHintBanner } = createUpdateHintView({
          React, h, t, useVersionPolicy, hint: updateHint, version: PLUGIN_VERSION, isNewerVersion, manager: pluginManager,
          pluginPackage: PLUGIN_PACKAGE, updateSpec: UPDATE_SPEC, updateAttempts: UPDATE_ATTEMPTS,
          cacheKey: UPDATE_CACHE_KEY, maxAge: UPDATE_MAX_AGE_MS,
        });
        const railIcon = (props: any) => h('span', { className: 'mov-rail-hint' },
          [h(PanelIcon, { key: 'icon', ...props }), h(UpdateHintDot, { key: 'dot' })]);
        // 左侧栏入口与面板本体是宿主 root 作用域的两个 slot，用同一个 id 关联：
        // sidebar.panellist 只放一行图标（收到 {size, active}），点它切到 main 里同 id 的面板。
        // 老版本宿主没有这两个 slot 时 inject 不会触发，其余界面与工具不受影响。
        ctx.effect(() => followConfiguredEntries(form, 'sidebarAssistantEnabled', [
          () => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 30,
            locale: NS,
            // 左侧那一行显示的名字，比面板标题更完整，方便在图标列表里认出来；有更新只加红点，不改文字。
            label: () => t('panelSidebarLabel'),
          }, railIcon)),
          () => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
          // 面板要的两个动作都按需取服务：老宿主没有这些服务时按钮自然失效，不报错。
          inject: () => ({
          sessions, workbenchSessions, requestWorkbench, currentSession: ctx.uiSession?.adapter?.current,
            conversation: ctx.get('uiConversation'),
            workspaces: getWorkspaces(),
            startWorkbenchSession: (workspaceId: string | undefined, prompt: string, preset = 'video-director') => {
              const workspace = ctx.get?.('uiWorkspace');
              if (typeof workspace?.startSession !== 'function') throw new Error('workspace_session_unavailable');
              return workspace.startSession(workspaceId, { agentPreset: preset === 'image-creator' ? 'image-creator' : 'video-director', prompt, whenDraftExists: 'append' });
            },
            openWorkbenchSession: (sessionId: string) => {
              const workspace = ctx.get?.('uiWorkspace');
              if (typeof workspace?.openSession !== 'function') throw new Error('workspace_session_unavailable');
              workspace.openSession(sessionId);
            },
            openSettings: () => ctx.get('pluginNavigation')?.openBundle(PLUGIN_PACKAGE),
            form,
            // 面板顶部的更新入口：与设置页同一套两步确认，点左侧栏的「有更新」进来就能更新。
            noticeBanner: () => h(NotificationBanner, { key: 'activity-notice' }),
            updateBanner: () => h(UpdateHintBanner, { key: 'update-hint' }),
          }),
        }, VideoPanel)),
        ], false), 'metaontic-video: sidebar entry and panel follow saved preference');
        void updateHint.refresh(false);
      },
    };
}
