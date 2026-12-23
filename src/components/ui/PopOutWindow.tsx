/**
 * PopOutWindow - Renders children into a separate browser window via React Portal.
 *
 * Because Zustand stores are module-level singletons (no Context wrapping),
 * window.open() + createPortal shares the same JS context. Knob changes in
 * the popup instantly update the main window — zero state sync needed.
 *
 * Clones all stylesheets from the parent window so Tailwind + CSS vars work.
 * Uses MutationObserver to mirror Vite HMR style injections during dev.
 */

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { notify } from '@stores/useNotificationStore';

/** Attributes on <html> that theme stylesheets select on (`data-silver-look`: the Silver 303 themes). */
const LOOK_ATTRIBUTES = ['data-theme', 'data-silver-look'];
/** Hidden svg paint servers (knob gradients of a drawn theme): `url(#id)` only resolves inside its own document. */
const PAINTS = 'svg[width="0"][height="0"]';

/**
 * Copy what the active theme paints with from the app document to a pop-out document: the token variables on <html>,
 * the theme attributes (removed when the theme drops them) and the svg paint servers.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function mirrorLook(from: Document, to: Document): void {
  to.documentElement.style.cssText = from.documentElement.style.cssText;
  for (const name of LOOK_ATTRIBUTES) {
    const value = from.documentElement.getAttribute(name);
    if (value === null) to.documentElement.removeAttribute(name);
    else to.documentElement.setAttribute(name, value);
  }
  const paints = from.body.querySelectorAll(PAINTS);
  const clones = to.body.querySelectorAll('[data-cloned-paint]');
  // shortcut: compares the count only, re-clone on content when a theme starts to change its gradients at run time
  if (paints.length === clones.length) return;
  clones.forEach((clone) => clone.remove());
  paints.forEach((paint) => {
    const clone = to.importNode(paint, true);
    clone.setAttribute('data-cloned-paint', '');
    to.body.appendChild(clone);
  });
}

/** Registry of open popout windows by name, used to focus existing windows */
const openPopouts = new Map<string, Window>();

/** Focus an existing popout window by name. Returns true if found and focused. */
// eslint-disable-next-line react-refresh/only-export-components
export function focusPopout(name: string): boolean {
  const win = openPopouts.get(name);
  if (win && !win.closed) {
    win.focus();
    return true;
  }
  return false;
}

interface PopOutWindowProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  width?: number;
  height?: number;
  children: React.ReactNode;
}

export const PopOutWindow: React.FC<PopOutWindowProps> = ({
  isOpen,
  onClose,
  title = 'DEViLBOX',
  width = 900,
  height = 600,
  children,
}) => {
  const popupRef = useRef<Window | null>(null);
  const closingRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [mountEl, setMountEl] = useState<HTMLDivElement | null>(null);

  // Stable ref for onClose so effect doesn't re-run on every render
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!isOpen) {
      // Close popup when isOpen goes false
      if (popupRef.current && !popupRef.current.closed) {
        popupRef.current.close();
      }
      popupRef.current = null;
      // Defer state updates to avoid synchronous setState in effect
      const frame = requestAnimationFrame(() => {
        setMountEl(null);
        setReady(false);
      });
      return () => cancelAnimationFrame(frame);
    }

    // If popup already exists and is open, just bring it to front
    if (popupRef.current && !popupRef.current.closed) {
      popupRef.current.focus();
      return;
    }

    // Center on screen
    const left = Math.round(screen.width / 2 - width / 2);
    const top = Math.round(screen.height / 2 - height / 2);

    const features = [
      'popup=yes',
      `width=${width}`,
      `height=${height}`,
      `left=${left}`,
      `top=${top}`,
      'toolbar=no',
      'location=no',
      'menubar=no',
      'status=no',
    ].join(',');

    // Open a real same-origin URL so the title bar shows the page title, not "about:blank".
    // The static HTML at /popout.html reads the title from the query param.
    // Because it's same-origin, createPortal and shared Zustand stores still work.
    const popoutUrl = `/popout.html?t=${encodeURIComponent(title)}`;
    const popup = window.open(popoutUrl, '', features);

    if (!popup) {
      console.error('[PopOutWindow] Popup blocked by browser');
      notify.warning('Popup blocked — please allow popups for this site');
      onClose();
      return;
    }

    popupRef.current = popup;
    openPopouts.set(title, popup);

    // Wait for the static HTML document to finish loading, then set up the portal mount
    const setupPopup = () => {
      const mount = popup.document.getElementById('popout-root') as HTMLDivElement;
      if (!mount) {
        // Document not ready yet (still on about:blank during navigation) — retry
        setTimeout(setupPopup, 30);
        return;
      }

      // Clone all stylesheets from parent window
      const popupHead = popup.document.head;
      // A theme rewrites its stylesheet in place (Silver day to night): the clone of each style follows its source.
      const styleClones = new Map<Node, HTMLStyleElement>();

      // Clone <style> tags (Vite-injected Tailwind, CSS modules, etc.)
      document.head.querySelectorAll('style').forEach((style) => {
        const clone = popup.document.createElement('style');
        clone.textContent = style.textContent;
        clone.dataset.cloned = 'true';
        popupHead.appendChild(clone);
        styleClones.set(style, clone);
      });

      // Clone <link rel="stylesheet"> tags
      document.head.querySelectorAll('link[rel="stylesheet"]').forEach((link) => {
        const clone = popup.document.createElement('link');
        clone.rel = 'stylesheet';
        clone.href = (link as HTMLLinkElement).href;
        clone.dataset.cloned = 'true';
        popupHead.appendChild(clone);
      });

      // Clone CSS custom properties (theme tokens) from <html> element
      // applyTheme() sets --color-* vars on document.documentElement.style
      // plus the theme attributes and svg paints the theme stylesheets point at
      mirrorLook(document, popup.document);

      // Defer state updates to next frame to avoid synchronous setState in effect
      requestAnimationFrame(() => {
        setMountEl(mount);
        setReady(true);
      });

      // MutationObserver: mirror theme CSS variable changes on <html>
      const themeObserver = new MutationObserver((mutations) => {
        if (popup.closed) return;
        // A theme that starts while the pop-out is open mounts its paints in a new body child, filled a moment later.
        for (const mutation of mutations) {
          if (mutation.target !== document.body) continue;
          for (const node of mutation.addedNodes) if (node instanceof HTMLElement) themeObserver.observe(node, { childList: true, subtree: true });
        }
        mirrorLook(document, popup.document);
      });
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['style', ...LOOK_ATTRIBUTES] });
      themeObserver.observe(document.body, { childList: true });

      // MutationObserver: mirror Vite HMR style injections during dev
      const observer = new MutationObserver((mutations) => {
        if (popup.closed) return;
        for (const mutation of mutations) {
          if (mutation.target !== document.head) {
            // The text of a style changed in place.
            const source = mutation.target instanceof HTMLStyleElement ? mutation.target : mutation.target.parentNode;
            const clone = source && styleClones.get(source);
            if (clone && source) clone.textContent = source.textContent;
            continue;
          }
          for (const node of mutation.addedNodes) {
            if (node instanceof HTMLStyleElement) {
              const clone = popup.document.createElement('style');
              clone.textContent = node.textContent;
              clone.dataset.cloned = 'true';
              popup.document.head.appendChild(clone);
              styleClones.set(node, clone);
            }
            if (node instanceof HTMLLinkElement && node.rel === 'stylesheet') {
              const clone = popup.document.createElement('link');
              clone.rel = 'stylesheet';
              clone.href = node.href;
              clone.dataset.cloned = 'true';
              popup.document.head.appendChild(clone);
            }
          }
          for (const node of mutation.removedNodes) {
            if (popup.closed) return;
            if (node instanceof HTMLStyleElement || node instanceof HTMLLinkElement) {
              const clones = popup.document.head.querySelectorAll('[data-cloned="true"]');
              clones.forEach((clone) => {
                if (
                  (clone instanceof HTMLStyleElement && node instanceof HTMLStyleElement &&
                    clone.textContent === node.textContent) ||
                  (clone instanceof HTMLLinkElement && node instanceof HTMLLinkElement &&
                    clone.href === node.href)
                ) {
                  clone.remove();
                }
              });
            }
          }
        }
      });
      observer.observe(document.head, { childList: true, subtree: true, characterData: true });

      // Handle popup close
      closingRef.current = false;
      const handlePopupClose = () => {
        if (closingRef.current) return;
        closingRef.current = true;
        setMountEl(null);
        setReady(false);
        setTimeout(() => onCloseRef.current(), 0);
      };
      popup.addEventListener('pagehide', handlePopupClose);
      popup.onbeforeunload = handlePopupClose;

      // Store cleanup references for the effect cleanup
      (popup as any).__themeObserver = themeObserver;
      (popup as any).__observer = observer;
      (popup as any).__handleClose = handlePopupClose;
    };

    // Wait for the static HTML to finish loading before setting up
    popup.addEventListener('load', setupPopup);
    // Fallback: if popout.html loads from cache before the listener is attached,
    // the load event is missed. Poll briefly to catch this race condition.
    const fallbackTimer = setTimeout(() => {
      if (!popup.closed) setupPopup();
    }, 100);

    // Cleanup on unmount
    return () => {
      clearTimeout(fallbackTimer);
      const themeObs = (popup as any).__themeObserver as MutationObserver | undefined;
      const obs = (popup as any).__observer as MutationObserver | undefined;
      const handleClose = (popup as any).__handleClose as (() => void) | undefined;
      closingRef.current = true;
      openPopouts.delete(title);
      themeObs?.disconnect();
      obs?.disconnect();
      if (popup && !popup.closed) {
        if (handleClose) {
          popup.removeEventListener('pagehide', handleClose);
          popup.onbeforeunload = null;
        }
        popup.close();
      }
      popupRef.current = null;
      setMountEl(null);
      setReady(false);
    };
  }, [isOpen, title, width, height]);

  if (!isOpen || !ready || !mountEl) return null;

  return createPortal(children, mountEl);
};
