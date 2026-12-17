import { CUSTOMER_SERVICE_URL, GITEE, GITHUB, PLUGIN_PACKAGE, RELAY } from '../../shared/constants/plugin.js';
import communityQr from '../../assets/support/wecom-community.jpg';
import sponsorLogo from '../../assets/sponsors/metaontic-ai.png';

const suggestionLink = { href: GITEE.web + '/issues/new', target: '_blank', rel: 'noopener noreferrer' };

export function renderProductSuggestion(h, t) {
  return h('p', { 'data-field': 'product-suggestion', style: { fontSize: 13, lineHeight: 1.6, margin: '8px 0' } },
    h('a', { ...suggestionLink, style: { color:'inherit', textDecoration:'underline', marginRight:8 } }, t('suggestionAction')),
    t('suggestionHint'));
}

const SPONSOR_LINKS = [
  { id: 'metaontic-ai', href: RELAY.signupUrl, logo: sponsorLogo, tooltip: '多模型聚合平台', ariaLabel: '多模型聚合平台' },
];

/** Official Host action slot keeps support on the same row as uninstall. */
export function createSupportAction({ React, t, PAGE_CSS }: any) {
  const h = React.createElement;
  return function SupportAction({ subject }: any) {
    const [open, setOpen] = React.useState(false);
    const dialog = React.useRef(null);
    const ownBundle = subject?.kind === 'bundle' && subject.pkg?.name === PLUGIN_PACKAGE;
    React.useEffect(() => { setOpen(false); }, [ownBundle]);
    React.useEffect(() => {
      if (open && dialog.current && !dialog.current.open) dialog.current.showModal();
    }, [open]);
    if (!ownBundle) return null;
    return h(React.Fragment, null,
      h('style', null, PAGE_CSS),
      h('a', { className: 'mov-btn mov-support-action', 'data-action': 'contact-support', href: CUSTOMER_SERVICE_URL,
        target: '_blank', rel: 'noopener noreferrer', referrerPolicy: 'no-referrer',
        style: { alignSelf: 'center', whiteSpace: 'nowrap', textDecoration: 'none' } }, t('supportContact')),
      h('button', { type: 'button', className: 'mov-btn mov-support-action', 'data-action': 'contact-community',
        style: { alignSelf: 'center', whiteSpace: 'nowrap' }, 'aria-haspopup': 'dialog', 'aria-expanded': open,
        onClick: () => setOpen(true),
      }, t('communityContact')),
      h('a', { className: 'mov-btn mov-support-action', 'data-action': 'submit-feedback',
        'data-tooltip': t('suggestionHint'), 'aria-description': t('suggestionHint'),
        ...suggestionLink, style: { alignSelf: 'center', whiteSpace: 'nowrap', textDecoration: 'none' } }, t('submitFeedback')),
      h('div', { className: 'mov-sponsor-group', style: { alignSelf: 'center' } },
        h('span', { className: 'mov-sponsor-label' }, t('sponsor')),
        ...SPONSOR_LINKS.map((sponsor) => h('a', { key: sponsor.id, className: 'mov-sponsor-logo', href: sponsor.href,
          target: '_blank', rel: 'noopener noreferrer', 'data-tooltip': sponsor.tooltip, 'aria-label': sponsor.ariaLabel,
        }, h('img', { src: sponsor.logo, alt: '', 'aria-hidden': true })))),
      h('a', { className: 'mov-btn mov-support-action', 'data-action': 'github-star', href: GITHUB.web,
        target: '_blank', rel: 'noopener noreferrer', referrerPolicy: 'no-referrer',
        title: t('githubStarHint'), 'aria-label': t('githubStarHint'),
        style: { alignSelf: 'center', whiteSpace: 'nowrap', textDecoration: 'none' },
      }, h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M12 2.5 15 9l7 1-5 4.9 1.2 7L12 18.5l-6.2 3.4L7 14.9 2 10l7-1Z' })),
      t('githubStar')),
      open ? h('dialog', { ref: dialog, className: 'mov-support-dialog', 'aria-labelledby': 'mov-support-title',
        onCancel: () => setOpen(false), onClose: () => setOpen(false),
        onClick: (event: any) => { if (event.target === event.currentTarget) { const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) setOpen(false); } },
      }, h('div', { className: 'mov-support-content' },
        h('div', { className: 'mov-card-head' },
          h('strong', { id: 'mov-support-title' }, t('communityContact')),
          h('button', { type: 'button', className: 'mov-btn mov-btn-sm mov-trailing', 'aria-label': t('supportClose'), onClick: () => setOpen(false) }, t('supportClose'))),
        h('p', { className: 'mov-hint' }, t('communityScan')),
        h('img', { className: 'mov-community-qr', src: communityQr, alt: t('communityQrAlt'), width: 396, height: 396 }),
      )) : null);
  };
}
