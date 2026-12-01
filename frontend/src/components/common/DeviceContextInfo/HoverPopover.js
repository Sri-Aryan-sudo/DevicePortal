import React, { useState, useRef, useCallback, useLayoutEffect, useEffect, useId } from 'react';
import ReactDOM from 'react-dom';

const SHOW_DELAY_MS = 150;
const HIDE_DELAY_MS = 120;
const VIEWPORT_MARGIN = 12;
const OFFSCREEN_POSITION = { top: -9999, left: -9999 };

// Avoid React's "useLayoutEffect does nothing on the server" warning when
// this component is rendered outside a browser (e.g. renderToStaticMarkup
// in tests); the app itself only ever renders client-side.
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * Generic, accessible hover/focus-triggered popover.
 * Renders its children as the trigger and portals `content` to document.body
 * so it is never clipped by scrollable/overflow-hidden ancestors (tables, panels, etc).
 * Works across the whole portal - used wherever a short info popup is needed on hover.
 * Any other props (e.g. onClick, style) are forwarded to the trigger element,
 * so `as="tr"` can turn an entire table row into the hover trigger while
 * keeping its existing click handling/animation delay.
 */
function HoverPopover({ content, children, className = '', as: Tag = 'span', ...rest }) {
  const [visible, setVisible] = useState(false);
  const [coords, setCoords] = useState(OFFSCREEN_POSITION);
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const showTimer = useRef(null);
  const hideTimer = useRef(null);
  const popoverId = useId();

  const hasContent = Boolean(content);

  const clearTimers = () => {
    if (showTimer.current) clearTimeout(showTimer.current);
    if (hideTimer.current) clearTimeout(hideTimer.current);
  };

  const open = useCallback(() => {
    if (!hasContent) return;
    clearTimers();
    showTimer.current = setTimeout(() => setVisible(true), SHOW_DELAY_MS);
  }, [hasContent]);

  const scheduleClose = useCallback(() => {
    clearTimers();
    hideTimer.current = setTimeout(() => setVisible(false), HIDE_DELAY_MS);
  }, []);

  const closeImmediately = useCallback(() => {
    clearTimers();
    setVisible(false);
  }, []);

  // Position the portaled popover relative to the trigger once it is visible
  // and measured, clamping it to stay within the viewport.
  useIsomorphicLayoutEffect(() => {
    if (!visible || !triggerRef.current) return;

    const rect = triggerRef.current.getBoundingClientRect();
    const popoverEl = popoverRef.current;
    const popoverWidth = popoverEl ? popoverEl.offsetWidth : 300;
    const popoverHeight = popoverEl ? popoverEl.offsetHeight : 120;

    let top = rect.bottom + 8;
    let left = rect.left;

    if (left + popoverWidth + VIEWPORT_MARGIN > window.innerWidth) {
      left = Math.max(VIEWPORT_MARGIN, window.innerWidth - popoverWidth - VIEWPORT_MARGIN);
    }
    if (top + popoverHeight + VIEWPORT_MARGIN > window.innerHeight) {
      top = Math.max(VIEWPORT_MARGIN, rect.top - popoverHeight - 8);
    }

    setCoords({ top, left });
  }, [visible, content]);

  useEffect(() => {
    if (!visible) setCoords(OFFSCREEN_POSITION);
  }, [visible]);

  useEffect(() => () => clearTimers(), []);

  const handleKeyDown = (e) => {
    if (e.key === 'Escape' && visible) {
      e.stopPropagation();
      closeImmediately();
    }
  };

  return (
    <Tag
      {...rest}
      ref={triggerRef}
      className={`hover-popover-trigger ${className}`.trim()}
      tabIndex={hasContent ? 0 : undefined}
      aria-describedby={visible ? popoverId : undefined}
      onMouseEnter={open}
      onMouseLeave={scheduleClose}
      onFocus={open}
      onBlur={scheduleClose}
      onKeyDown={handleKeyDown}
    >
      {children}
      {visible && hasContent && ReactDOM.createPortal(
        <div
          id={popoverId}
          role="tooltip"
          ref={popoverRef}
          className="hover-popover-bubble"
          style={{ top: coords.top, left: coords.left }}
          onMouseEnter={clearTimers}
          onMouseLeave={scheduleClose}
        >
          {content}
        </div>,
        document.body
      )}
    </Tag>
  );
}

export default HoverPopover;
