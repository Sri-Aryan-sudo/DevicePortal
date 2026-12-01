import React from 'react';
import HoverPopover from './HoverPopover';
import DeviceInfoContent from './DeviceInfoContent';

/**
 * Hover-triggered device info popover. Wraps a device row/name/MAC/identifier
 * element anywhere in the portal (Explorer, Dashboard, drill-downs, etc.)
 * and shows its comments and metadata on hover; disappears when the
 * cursor/focus moves away. Pass `as="tr"` (plus the row's existing onClick/
 * style/etc. as extra props) to make an entire table row the hover trigger
 * instead of just its children.
 */
function DeviceInfoPopover({ device, children, className = '', as: Tag = 'span', ...rest }) {
  if (!device) {
    return <Tag className={className} {...rest}>{children}</Tag>;
  }

  return (
    <HoverPopover
      as={Tag}
      className={className}
      content={<DeviceInfoContent device={device} compact />}
      {...rest}
    >
      {children}
    </HoverPopover>
  );
}

export default DeviceInfoPopover;
